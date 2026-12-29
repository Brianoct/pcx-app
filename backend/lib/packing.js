// Lista de empaque de un pedido: qué se arma, qué ya se marcó y quién puede
// saltársela.
const { normalizeGiftItems, resolveComboComponents } = require('./quotes');
const { normalizeRole } = require('./rbac');

const PACKED_STATUSES = ['Embalado', 'Enviado'];
const isPacked = (status) => PACKED_STATUSES.includes(String(status || ''));
// Embalar o enviar sin completar la lista: solo Admin y líder de almacén.
const canSkipChecklist = (role) => ['admin', 'almacen lider'].includes(normalizeRole(role || ''));

// Clave estable de cada línea (producto + cantidad + repetición). Si el pedido
// se edita, lo que cambió queda sin marcar. Igual a frontend/src/pedidoRules.js.
const withPackKeys = (items) => {
  const seen = new Map();
  return items.map((item) => {
    if (!item.isCheckable) return item;
    const base = `${item.isGift ? 'R' : 'P'}|${String(item.sku || item.displayName || '').trim().toUpperCase()}|${item.qty}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return { ...item, key: `${base}|${n}` };
  });
};

const formatRowLabel = (row) => {
  const rawLabel = String(row?.displayName || row?.skuDisplay || row?.sku || 'Producto desconocido').trim() || 'Producto desconocido';
  const comboMatch = String(row?.sku || '').trim().toUpperCase().match(/^COMBO_(\d+)$/);
  if (!comboMatch) return rawLabel;
  const cleaned = rawLabel.replace(/^COMBO_\d+\s*-\s*/i, '').trim();
  return cleaned || rawLabel;
};

const normalizeSkuName = (skuValue = '', nameValue = '') => {
  const normalizedSku = String(skuValue || '').trim().toUpperCase();
  const rawName = String(nameValue || '').trim();
  if (!normalizedSku) return rawName || 'Producto desconocido';
  if (!rawName) return 'Producto desconocido';
  const withoutDuplicatePrefix = rawName.replace(new RegExp(`^${normalizedSku}\\s*-\\s*`, 'i'), '').trim();
  if (!withoutDuplicatePrefix || withoutDuplicatePrefix.toUpperCase() === normalizedSku) return 'Producto desconocido';
  return withoutDuplicatePrefix;
};

const resolveComboItems = async (db, row) => {
  const components = await resolveComboComponents(db, row);
  if (components.length === 0) return [];
  const namesRes = await db.query(
    'SELECT sku, name FROM products WHERE UPPER(sku) = ANY($1::text[])',
    [components.map((component) => component.sku)]
  );
  const namesBySku = new Map((namesRes.rows || []).map((product) => [
    String(product?.sku || '').trim().toUpperCase(), String(product?.name || '').trim()
  ]));
  return components.map((component) => ({ ...component, name: namesBySku.get(component.sku) || component.sku }));
};

const buildPackingItems = async (db, quote) => {
  const items = [];
  for (const row of Array.isArray(quote?.line_items) ? quote.line_items : []) {
    const rowQty = Number.parseInt(row?.qty, 10);
    if (!Number.isInteger(rowQty) || rowQty <= 0) continue;
    const displayName = formatRowLabel(row);
    const comboItems = await resolveComboItems(db, row);
    if (comboItems.length > 0) {
      items.push({ displayName, qty: rowQty, isComboHeader: true, isIndented: false, isCheckable: false });
      for (const comboItem of comboItems) {
        items.push({
          displayName: normalizeSkuName(comboItem.sku, comboItem.name), sku: comboItem.sku,
          qty: comboItem.quantity * rowQty, isComboHeader: false, isIndented: true, isCheckable: true
        });
      }
      continue;
    }
    items.push({
      displayName, sku: String(row?.sku || '').trim().toUpperCase() || null, qty: rowQty,
      isComboHeader: false, isIndented: false, isCheckable: true
    });
  }

  // El regalo también se empaca: es una línea que se marca. Un paquete de
  // regalo (promo «Regalo por compra») genera una línea por producto.
  const gift = { isComboHeader: false, isIndented: false, isCheckable: true, isGift: true };
  const giftItems = normalizeGiftItems(quote?.gift_items);
  if (giftItems) {
    for (const item of giftItems) items.push({ displayName: `REGALO — ${item.name || item.sku}`, sku: item.sku, qty: item.qty, ...gift });
  } else if (quote?.gift_name || quote?.gift_sku) {
    items.push({
      displayName: `REGALO — ${String(quote.gift_name || quote.gift_sku).trim()}`,
      sku: String(quote.gift_sku || '').trim().toUpperCase() || null,
      qty: Math.max(1, Number.parseInt(quote.gift_qty, 10) || 1), ...gift
    });
  }
  return withPackKeys(items);
};

// Error 409 si faltan líneas por marcar al embalar o enviar. `checkedKeys`:
// las que manda la pantalla al confirmar, además de las ya guardadas.
const assertChecklistDone = async (db, { quote, nextStatus, role, checkedKeys = [] }) => {
  if (!isPacked(nextStatus) || isPacked(quote.status) || canSkipChecklist(role)) return;
  const done = new Set([
    ...(Array.isArray(quote.prep_checked) ? quote.prep_checked : []),
    ...(Array.isArray(checkedKeys) ? checkedKeys : [])
  ]);
  const missing = (await buildPackingItems(db, quote)).filter((item) => item.isCheckable && !done.has(item.key));
  if (missing.length === 0) return;
  const err = new Error(`Falta completar la lista de empaque en Pedidos (${missing.length} sin marcar).`);
  err.statusCode = 409;
  throw err;
};

// Productos que se venden por paquete (docena de ganchos): cuántas piezas trae.
const addPackSizes = async (db, items) => {
  const skus = [...new Set(items.map((item) => item.sku).filter(Boolean))];
  if (skus.length === 0) return items;
  const res = await db.query(
    `SELECT UPPER(sku) AS sku, attributes->>'unidades_por_lote' AS pieces, attributes->>'presentacion' AS label
       FROM products WHERE UPPER(sku) = ANY($1::text[])`,
    [skus]
  );
  const bySku = new Map((res.rows || []).map((row) => [row.sku, row]));
  return items.map((item) => {
    const pack = bySku.get(item.sku);
    const pieces = Number.parseInt(pack?.pieces, 10);
    return pieces > 1 ? { ...item, pack_pieces: pieces, pack_label: String(pack.label || '').trim() || null } : item;
  });
};

// Bultos: entero de 1 a 20, o null si no sirve.
const MAX_PACKAGES = 20;
const parsePackageCount = (value) => {
  const count = Number(value);
  return value !== null && value !== '' && Number.isInteger(count) && count >= 1 && count <= MAX_PACKAGES ? count : null;
};

module.exports = { addPackSizes, assertChecklistDone, buildPackingItems, canSkipChecklist, isPacked, parsePackageCount, withPackKeys };
