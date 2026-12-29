// Cotización que el cliente termina en el sitio público. Se guarda como una
// cotización normal en estado «Cotizado», igual que el pedido del catálogo
// compartido (routes/customerMenu.js), pero sin vendedor: queda sin asignar.
// Los precios se calculan aquí con el catálogo; lo que mande el navegador
// como precio se ignora. En «Cotizado» no se descuenta stock.
// El único descuento que se guarda es el de la campaña vigente del sitio
// (lib/siteCampaign.js), decidido aquí por la fecha del servidor.
const { parseAndNormalizeQuoteRows } = require('./quotes');
const { createHttpError } = require('./util');
const { campaignPricing } = require('./siteCampaign');

const SITE_CITIES = ['La Paz', 'El Alto', 'Cochabamba', 'Santa Cruz', 'Oruro', 'Potosí', 'Sucre', 'Tarija', 'Trinidad', 'Cobija', 'Otra ciudad'];
const SITE_STORE_CITIES = ['Cochabamba', 'Santa Cruz'];
const OTHER_CITY = 'Otra ciudad';
const DEPARTMENT_BY_CITY = {
  'La Paz': 'La Paz', 'El Alto': 'La Paz', Cochabamba: 'Cochabamba', 'Santa Cruz': 'Santa Cruz', Oruro: 'Oruro',
  'Potosí': 'Potosí', Sucre: 'Chuquisaca', Tarija: 'Tarija', Trinidad: 'Beni', Cobija: 'Pando'
};
const SITE_VENDOR = 'Sitio web';
const DEFAULT_STORE = 'Cochabamba';
const MAX_LINES = 30;
const MAX_QTY = 999;
const DEDUPE_DAYS = 8;

const oneLine = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
// La marca con la que se reconoce un reintento del mismo envío.
const originDetail = (requestKey) => `sitio web · ${requestKey}`;

// Revisa lo que mandó el navegador. Lanza un error 400 con un texto para el
// cliente si algo falta; nunca completa datos por su cuenta.
const NOTE_MAX = 600;
const UNSUPPORTED_ITEM_FIELDS = ['comboItems', 'combo_items', 'components', 'color', 'colors', 'colorChoices', 'color_choices', 'variant'];

const validateSiteQuoteInput = (body = {}) => {
  const requestKey = String(body.request_key || '').trim();
  if (!/^[a-z0-9-]{16,64}$/i.test(requestKey)) throw createHttpError(400, 'Solicitud inválida. Recarga la página e intenta de nuevo.');

  const customerName = oneLine(body.customer_name, 121);
  if (customerName.length < 2 || !/\p{L}{2}/u.test(customerName)) throw createHttpError(400, 'Escribe tu nombre para guardar la cotización');
  if (customerName.length > 120) throw createHttpError(400, 'Nombre demasiado largo (máx 120)');
  const phoneRaw = oneLine(body.customer_phone, 40);
  const digits = phoneRaw.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15 || /[^\d+\s()-]/.test(phoneRaw)) throw createHttpError(400, 'Escribe un número de celular válido');
  const customerPhone = `${phoneRaw.trim().startsWith('+') ? '+' : ''}${digits}`;

  const ventaType = body.venta_type === 'cf' ? 'cf' : body.venta_type === 'sf' ? 'sf' : '';
  if (!ventaType) throw createHttpError(400, 'Elige con o sin factura');

  const mode = body.delivery === 'recojo' ? 'recojo' : body.delivery === 'entrega' ? 'entrega' : '';
  const city = String(body.city || '').trim();
  if (!mode) throw createHttpError(400, 'Elige cómo recibes tu pedido');
  if (mode === 'recojo' && !SITE_STORE_CITIES.includes(city)) throw createHttpError(400, 'Elige la tienda donde recoges');
  if (mode === 'entrega' && !SITE_CITIES.includes(city)) throw createHttpError(400, 'Elige la ciudad de entrega');
  const place = city === OTHER_CITY ? oneLine(body.place, 40) : '';
  if (city === OTHER_CITY && !/\p{L}{2}/u.test(place)) throw createHttpError(400, 'Escribe a qué ciudad o localidad lo enviamos');

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) throw createHttpError(400, 'Agrega al menos un producto');
  const qtyBySku = new Map();
  for (const item of rawItems) {
    const sku = String(item?.sku || '').trim().toUpperCase();
    const qty = Number(item?.qty);
    // La web no ofrece elegir colores ni piezas dentro de un combo (el color de
    // un tablero suelto es su propio código). Si llega una elección así, se
    // rechaza: guardarla a medias sería perderla sin avisar.
    if (item && typeof item === 'object' && UNSUPPORTED_ITEM_FIELDS.some((field) => item[field] !== undefined && item[field] !== null)) {
      throw createHttpError(400, 'La web todavía no guarda colores elegidos dentro de un combo. Pide ayuda por WhatsApp para ese combo.');
    }
    if (!/^[A-Z0-9_.-]{1,50}$/.test(sku) || !Number.isInteger(qty) || qty <= 0 || qty > MAX_QTY) throw createHttpError(400, 'Hay productos o cantidades inválidas en la cotización');
    qtyBySku.set(sku, (qtyBySku.get(sku) || 0) + qty);
    if (qtyBySku.get(sku) > MAX_QTY) throw createHttpError(400, 'Hay productos o cantidades inválidas en la cotización');
  }
  if (qtyBySku.size > MAX_LINES) throw createHttpError(400, `Demasiados productos distintos (máx ${MAX_LINES})`);

  const replaces = Number.isInteger(body.replaces) && body.replaces > 0 ? body.replaces : null;
  // La nota no se recorta en silencio: si excede el máximo, se rechaza.
  const clientNote = oneLine(body.note, NOTE_MAX + 1);
  if (clientNote.length > NOTE_MAX) throw createHttpError(400, 'La nota de la cotización es demasiado larga');
  // Ubicación para cotizar la entrega local: solo vale en ciudades con tienda.
  // El precio nunca viene del navegador: lo calcula el servidor con este punto.
  let gps = null;
  if (body.gps !== undefined && body.gps !== null) {
    const lat = Number(body.gps?.lat);
    const lng = Number(body.gps?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) throw createHttpError(400, 'La ubicación de entrega no es válida');
    if (mode === 'entrega' && SITE_STORE_CITIES.includes(city)) gps = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
  }
  return { requestKey, customerName, customerPhone, ventaType, mode, city, place, qtyBySku, replaces, clientNote, gps };
};

const deliverySummary = ({ mode, city, place }) => {
  if (mode === 'recojo') return `recojo en tienda en ${city}`;
  if (SITE_STORE_CITIES.includes(city)) return `entrega en ${city}`;
  return `envío a ${city === OTHER_CITY ? place : city}`;
};

// Arma las líneas con nombre y precio del catálogo. Un producto o combo que
// ya no está (o no tiene precio) detiene todo: nada se guarda a medias.
const buildSiteQuoteRows = ({ qtyBySku, ventaType }, products, combos) => {
  const productBySku = new Map(products.map((row) => [String(row.sku || '').toUpperCase(), row]));
  const comboById = new Map(combos.map((row) => [Number(row.id), row]));
  const missing = [];
  const rows = [];
  for (const [sku, qty] of qtyBySku) {
    const comboMatch = sku.match(/^COMBO_(\d+)$/);
    const source = comboMatch ? comboById.get(Number(comboMatch[1])) : productBySku.get(sku);
    const sf = Number(source?.sf_price || 0);
    if (!source || !(sf > 0)) { missing.push(sku); continue; }
    const unitPrice = ventaType === 'cf' ? Number(source.cf_price || 0) || sf : sf;
    if (comboMatch) {
      const comboItems = (Array.isArray(source.items) ? source.items : [])
        .map((part) => ({ sku: String(part?.sku || '').trim().toUpperCase(), quantity: Number.parseInt(part?.quantity, 10) || 1 }))
        .filter((part) => part.sku);
      // Un combo sin componentes no se puede preparar: se rechaza en vez de guardarlo incompleto.
      if (comboItems.length === 0) { missing.push(sku); continue; }
      rows.push({ sku, displayName: `${String(source.name || sku).trim()} (Combo)`, qty, unitPrice, lineTotal: unitPrice * qty, isCombo: true, comboItems });
    } else {
      rows.push({ sku, displayName: String(source.name || sku), qty, unitPrice, lineTotal: unitPrice * qty, isCombo: false, comboItems: [] });
    }
  }
  if (missing.length > 0) {
    const err = createHttpError(409, 'Uno o más productos ya no están disponibles. Quítalos y vuelve a guardar.');
    err.unavailable = missing;
    throw err;
  }
  return parseAndNormalizeQuoteRows(rows);
};

// Guarda la cotización. `client` es una conexión propia (pg): aquí se abre y
// se cierra la transacción. Un reintento con la misma `request_key` devuelve
// la cotización ya guardada en vez de crear otra.
// `assignOwner(client, { phone, replaces })`: reparto automático (ver
// lib/siteQuoteAssign.js). Sin él, o si falla o no asigna, la cotización queda
// sin vendedor y se toma a mano: el reparto nunca impide guardar.
// `quoteDelivery({ lat, lng, city })`: costo de la entrega local (anillos de
// Almacén). Sin él, o si falla o queda fuera de cobertura, se guarda sin envío.
const createSiteQuote = async (client, body, now = Date.now(), { assignOwner = null, quoteDelivery = null } = {}) => {
  const input = validateSiteQuoteInput(body);
  const detail = originDetail(input.requestKey);
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [detail]);
    const existing = await client.query(
      `SELECT id, created_at, subtotal, total, discount_percent, delivery_fee_bs FROM quotes
       WHERE origen_detalle = $1 AND created_at > NOW() - INTERVAL '${DEDUPE_DAYS} days'
       ORDER BY id LIMIT 1`,
      [detail]
    );
    if (existing.rowCount > 0) {
      await client.query('COMMIT');
      const row = existing.rows[0];
      return { quote_id: row.id, created_at: row.created_at, subtotal: Number(row.subtotal), total: Number(row.total), discount_percent: Number(row.discount_percent || 0), delivery_fee: row.delivery_fee_bs === null || row.delivery_fee_bs === undefined ? null : Number(row.delivery_fee_bs), duplicate: true };
    }

    const skus = [...input.qtyBySku.keys()];
    const comboIds = skus.map((sku) => sku.match(/^COMBO_(\d+)$/)).filter(Boolean).map((m) => Number(m[1]));
    const productSkus = skus.filter((sku) => !/^COMBO_\d+$/.test(sku));
    const products = productSkus.length === 0 ? { rows: [] } : await client.query(
      `SELECT sku, name, sf_price, cf_price FROM products
       WHERE UPPER(sku) = ANY($1::text[]) AND is_active = TRUE`,
      [productSkus]
    );
    const combos = comboIds.length === 0 ? { rows: [] } : await client.query(
      `SELECT c.id, c.name, c.sf_price, c.cf_price,
              COALESCE(json_agg(json_build_object('sku', ci.sku, 'quantity', ci.quantity)) FILTER (WHERE ci.sku IS NOT NULL), '[]') AS items
       FROM combos c LEFT JOIN combo_items ci ON ci.combo_id = c.id
       WHERE c.id = ANY($1::int[]) GROUP BY c.id`,
      [comboIds]
    );
    const lineItems = buildSiteQuoteRows(input, products.rows, combos.rows);
    const subtotal = lineItems.reduce((sum, row) => sum + Number(row.lineTotal || 0), 0);
    // Campaña vigente: el descuento queda aplicado en la cotización guardada.
    const { campaign, discountPercent, total: goodsTotal } = campaignPricing(subtotal, now);
    const ships = input.mode === 'entrega';
    // Entrega local con ubicación: el costo sale de los anillos de Almacén y
    // queda dentro del total. Si no se puede calcular, la cotización se
    // guarda igual sin envío, como antes.
    let delivery = null;
    if (ships && input.gps && quoteDelivery) {
      try {
        const quoted = await quoteDelivery({ lat: input.gps.lat, lng: input.gps.lng, city: input.city });
        if (quoted && quoted.in_range && Number(quoted.price_bs) >= 0) {
          delivery = { fee: Number(quoted.price_bs), km: Number(quoted.distance_km), label: String(quoted.label || 'Envío local').slice(0, 160), gps: `${input.gps.lat},${input.gps.lng}` };
        }
      } catch (err) {
        console.warn('Envío local del sitio no se pudo cotizar (queda sin envío):', err.message);
      }
    }
    const total = Math.round((goodsTotal + (delivery ? delivery.fee : 0)) * 100) / 100;
    let owner = null;
    if (assignOwner) {
      await client.query('SAVEPOINT reparto');
      try {
        owner = await assignOwner(client, { phone: input.customerPhone, replaces: input.replaces });
        await client.query('RELEASE SAVEPOINT reparto');
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT reparto');
        console.warn('Reparto de cotización del sitio falló (queda sin asignar):', err.message);
        owner = null;
      }
    }
    const notes = [
      `Cotización hecha por el cliente en el sitio web. ${owner ? `Asignada automáticamente a ${owner.vendorName}${owner.reasonText ? ` (${owner.reasonText})` : ''}.` : 'Sin vendedor asignado.'}`,
      `Entrega: ${deliverySummary(input)}.`,
      campaign ? `${campaign.name}: ${discountPercent}% de descuento en todos los productos (${campaign.datesLabel})${campaign.selfServeOnly ? ' por pedido armado en línea' : ''}, ya aplicado al total.` : null,
      delivery ? `Envío local calculado con la ubicación del cliente: Bs ${delivery.fee} (${delivery.km} km), ya incluido en el total.` : null,
      ships && !delivery ? 'El envío no está cotizado ni incluido en el total.' : null,
      input.replaces ? `El cliente la cambió: reemplaza a la cotización N.º ${input.replaces}.` : null,
      input.clientNote ? `Nota del sitio (sin verificar): ${input.clientNote}` : null
    ].filter(Boolean).join(' ');

    const inserted = await client.query(
      `INSERT INTO quotes (
        user_id, customer_name, customer_phone, department, provincia, shipping_notes,
        alternative_name, alternative_phone, store_location, vendor, venta_type, discount_percent, line_items, subtotal,
        total, status, created_at, origen, origen_detalle, delivery_fee_bs, delivery_label, delivery_gps, phone_status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW(), 'otro', $17, $18, $19, $20, 'sin_confirmar')
      RETURNING id, created_at`,
      [
        owner ? owner.userId : null, input.customerName, input.customerPhone, DEPARTMENT_BY_CITY[input.city] || null, null, notes,
        null, null, input.mode === 'recojo' ? input.city : DEFAULT_STORE, owner ? owner.vendorName : SITE_VENDOR, input.ventaType, discountPercent,
        JSON.stringify(lineItems), subtotal, total, 'Cotizado', detail,
        delivery ? delivery.fee : null, delivery ? delivery.label : null, delivery ? delivery.gps : null
      ]
    );
    await client.query('COMMIT');
    const saved = { quote_id: inserted.rows[0].id, created_at: inserted.rows[0].created_at, subtotal, total, discount_percent: discountPercent, delivery_fee: delivery ? delivery.fee : null, duplicate: false };
    // Para el servidor (cartera); no viaja en la respuesta al navegador.
    if (owner) Object.defineProperty(saved, 'owner', { value: { ...owner, customerName: input.customerName, customerPhone: input.customerPhone, department: DEPARTMENT_BY_CITY[input.city] || null }, enumerable: false });
    return saved;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* la conexión ya se cerró */ }
    throw err;
  }
};

// Quién puede tomar una cotización del sitio: quien cotiza y lleva su propio
// historial (ventas). No depende de permisos globales.
const canClaimSiteQuote = (access) => Boolean(access?.cotizar && access?.historial_individual);

// Tomar una cotización del sitio: una sola actualización condicionada. Solo
// tiene efecto si sigue sin vendedor, vino del sitio y está en Cotizado; si
// dos vendedores la piden a la vez, gana uno y el otro recibe 409. Nunca
// cambia una cotización que ya tiene dueño.
const claimSiteQuote = async (db, { quoteId, userId, vendorName }) => {
  const id = Number(quoteId);
  const owner = Number(userId);
  const vendor = String(vendorName || '').trim().slice(0, 50);
  if (!Number.isInteger(id) || id <= 0) throw createHttpError(400, 'Cotización inválida');
  if (!Number.isInteger(owner) || owner <= 0 || !vendor) throw createHttpError(400, 'Usuario inválido');
  const result = await db.query(
    `UPDATE quotes
        SET user_id = $2, vendor = $3, updated_by_user_id = $2, updated_by_at = NOW()
      WHERE id = $1 AND user_id IS NULL AND vendor = $4 AND status = 'Cotizado'
      RETURNING id, user_id, vendor, status`,
    [id, owner, vendor, SITE_VENDOR]
  );
  if (result.rowCount === 0) throw createHttpError(409, 'Esta cotización ya tiene vendedor o ya no está disponible para tomar');
  return result.rows[0];
};

module.exports = { SITE_VENDOR, buildSiteQuoteRows, canClaimSiteQuote, claimSiteQuote, createSiteQuote, deliverySummary, originDetail, validateSiteQuoteInput };
