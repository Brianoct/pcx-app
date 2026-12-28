const test = require('node:test');
const assert = require('node:assert/strict');
const siteQuote = require('../lib/siteQuote');
const { SITE_VENDOR, validateSiteQuoteInput } = siteQuote;
const { activeSiteCampaign } = require('../lib/siteCampaign');

// Las pruebas no dependen del día en que corren: por defecto, una fecha sin campaña.
const SIN_CAMPANA = Date.parse('2026-12-10T12:00:00-04:00');
const createSiteQuote = (db, body, now = SIN_CAMPANA) => siteQuote.createSiteQuote(db, body, now);

// Base de datos de mentira: catálogo inventado y una tabla de cotizaciones en memoria.
const fakeDb = ({ failInsertOnce = false } = {}) => {
  const state = { quotes: [], log: [], nextId: 501, failInsert: failInsertOnce };
  const products = [
    { sku: 'T9495N', name: 'Tablero 94x95 Negro', sf_price: '450.00', cf_price: '522.00', is_active: true },
    { sku: 'G05C', name: 'Gancho 5cm Inox x12', sf_price: '82.00', cf_price: null, is_active: true },
    { sku: 'VIEJO', name: 'Descontinuado', sf_price: '10.00', cf_price: '12.00', is_active: false }
  ];
  const combos = [
    { id: 1, name: 'Taller de ejemplo', sf_price: '600.00', cf_price: '696.00', items: [{ sku: 'T9495N', quantity: 1 }, { sku: 'G05C', quantity: 2 }] },
    { id: 2, name: 'Combo vacío', sf_price: '100.00', cf_price: '116.00', items: [] }
  ];
  return {
    state,
    query: async (sql, params = []) => {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      state.log.push(text.split(' ').slice(0, 3).join(' '));
      if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/.test(text) || text.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 0 };
      if (text.startsWith('SELECT id, created_at, subtotal, total, discount_percent, delivery_fee_bs FROM quotes')) {
        const rows = state.quotes.filter((q) => q.origen_detalle === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (text.includes('FROM products')) { const rows = products.filter((p) => p.is_active && params[0].includes(p.sku)); return { rows, rowCount: rows.length }; }
      if (text.includes('FROM combos')) { const rows = combos.filter((c) => params[0].includes(c.id)); return { rows, rowCount: rows.length }; }
      if (text.startsWith('INSERT INTO quotes')) {
        if (state.failInsert) { state.failInsert = false; throw new Error('conexión perdida'); }
        const [user_id, customer_name, customer_phone, department, provincia, shipping_notes, , , store_location, vendor, venta_type, discount_percent, line_items, subtotal, total, status, origen_detalle, delivery_fee_bs, delivery_label, delivery_gps] = params;
        const row = { id: state.nextId++, created_at: 'ahora', user_id, customer_name, customer_phone, department, provincia, shipping_notes, store_location, vendor, venta_type, discount_percent, line_items: JSON.parse(line_items), subtotal, total, status, origen_detalle, delivery_fee_bs, delivery_label, delivery_gps };
        state.quotes.push(row);
        return { rows: [{ id: row.id, created_at: row.created_at }], rowCount: 1 };
      }
      throw new Error(`consulta inesperada: ${text.slice(0, 60)}`);
    }
  };
};
const order = (extra = {}) => ({
  request_key: 'prueba-0001-abcdefgh', customer_name: 'Cliente de Prueba', customer_phone: '+591 700 00000', venta_type: 'sf',
  delivery: 'entrega', city: 'La Paz', items: [{ sku: 't9495n', qty: 2, price: 1 }, { sku: 'G05C', qty: 3 }], ...extra
});

test('guarda productos y combo con precios del catálogo, sin vendedor y sin tocar stock', async () => {
  const db = fakeDb();
  const saved = await createSiteQuote(db, order({ venta_type: 'cf', items: [{ sku: 'T9495N', qty: 2, price: 1 }, { sku: 'G05C', qty: 3 }, { sku: 'COMBO_1', qty: 1 }] }));
  const quote = db.state.quotes[0];
  assert.deepEqual({ id: saved.quote_id, duplicate: saved.duplicate, total: saved.total }, { id: 501, duplicate: false, total: 2 * 522 + 3 * 82 + 696 });
  assert.deepEqual(quote.line_items.map((r) => [r.sku, r.qty, r.unitPrice, r.lineTotal, r.isCombo]), [['T9495N', 2, 522, 1044, false], ['G05C', 3, 82, 246, false], ['COMBO_1', 1, 696, 696, true]]);
  assert.deepEqual(quote.line_items[2].comboItems, [{ sku: 'T9495N', quantity: 1 }, { sku: 'G05C', quantity: 2 }]);
  assert.equal(quote.line_items[2].displayName, 'Taller de ejemplo (Combo)');
  assert.deepEqual([quote.user_id, quote.vendor, quote.status, quote.venta_type, quote.discount_percent, quote.customer_phone, quote.department, quote.store_location], [null, SITE_VENDOR, 'Cotizado', 'cf', 0, '+59170000000', 'La Paz', 'Cochabamba']);
  assert.match(quote.shipping_notes, /Sin vendedor asignado\. Entrega: envío a La Paz\. El envío no está cotizado ni incluido en el total\./);
  // Solo lee catálogo e inserta la cotización: ninguna consulta de stock, promos ni comisiones.
  assert.deepEqual(db.state.log, ['BEGIN', 'SELECT pg_advisory_xact_lock(hashtext($1))', 'SELECT id, created_at,', 'SELECT sku, name,', 'SELECT c.id, c.name,', 'INSERT INTO quotes', 'COMMIT']);
});

test('recojo y otra ciudad conservan la entrega; la tienda de recojo queda como sucursal', async () => {
  const db = fakeDb();
  await createSiteQuote(db, order({ delivery: 'recojo', city: 'Santa Cruz' }));
  await createSiteQuote(db, order({ request_key: 'prueba-0002-abcdefgh', city: 'Otra ciudad', place: '  Villa   Tunari ', replaces: 501, note: 'Promo vista: regalo desde 800 Bs' }));
  const [pickup, other] = db.state.quotes;
  assert.equal(pickup.store_location, 'Santa Cruz');
  assert.match(pickup.shipping_notes, /Entrega: recojo en tienda en Santa Cruz\.$/);
  assert.equal(other.department, null);
  assert.match(other.shipping_notes, /Entrega: envío a Villa Tunari\..*reemplaza a la cotización N\.º 501\. Nota del sitio \(sin verificar\): Promo vista/);
});

test('un reintento con la misma clave devuelve la misma cotización y no crea otra', async () => {
  const db = fakeDb();
  const first = await createSiteQuote(db, order());
  const again = await createSiteQuote(db, order({ items: [{ sku: 'G05C', qty: 9 }] }));
  assert.equal(db.state.quotes.length, 1);
  assert.deepEqual([again.quote_id, again.duplicate, again.total], [first.quote_id, true, first.total]);
});

test('si falla al guardar se deshace todo y el reintento guarda una sola vez', async () => {
  const db = fakeDb({ failInsertOnce: true });
  await assert.rejects(createSiteQuote(db, order()), /conexión perdida/);
  assert.equal(db.state.quotes.length, 0);
  assert.equal(db.state.log.at(-1), 'ROLLBACK');
  const saved = await createSiteQuote(db, order());
  assert.deepEqual([db.state.quotes.length, saved.duplicate], [1, false]);
});

test('producto inactivo, inexistente o combo sin componentes: se rechaza entero y dice cuáles', async () => {
  for (const sku of ['VIEJO', 'NOEXISTE', 'COMBO_2', 'COMBO_99']) {
    const db = fakeDb();
    await assert.rejects(createSiteQuote(db, order({ items: [{ sku: 'T9495N', qty: 1 }, { sku, qty: 1 }] })), (err) => err.statusCode === 409 && err.unavailable.join() === sku);
    assert.equal(db.state.quotes.length, 0);
    assert.equal(db.state.log.at(-1), 'ROLLBACK');
  }
});

test('valida nombre, celular, factura, entrega, productos y clave antes de tocar la base', async () => {
  const bad = [
    [{ customer_name: ' ' }, /nombre/], [{ customer_name: '12' }, /nombre/], [{ customer_phone: '123' }, /celular/], [{ customer_phone: '7000<script>0000' }, /celular/],
    [{ venta_type: '' }, /factura/], [{ delivery: '' }, /recibes/], [{ delivery: 'recojo', city: 'La Paz' }, /tienda/], [{ city: 'Narnia' }, /ciudad de entrega/],
    [{ city: 'Otra ciudad', place: '   ' }, /localidad/], [{ items: [] }, /al menos un producto/], [{ items: [{ sku: 'T9495N', qty: 0 }] }, /inválidas/],
    [{ items: [{ sku: 'T9495N', qty: 1000 }] }, /inválidas/], [{ items: [{ sku: 'T9495N', qty: 600 }, { sku: 't9495n', qty: 600 }] }, /inválidas/], [{ items: [{ sku: "X'; DROP", qty: 1 }] }, /inválidas/],
    [{ items: Array.from({ length: 31 }, (_, i) => ({ sku: `S${i}`, qty: 1 })) }, /Demasiados/], [{ request_key: 'corta' }, /Solicitud inválida/]
  ];
  for (const [patch, message] of bad) {
    const db = fakeDb();
    await assert.rejects(createSiteQuote(db, order(patch)), (err) => err.statusCode === 400 && message.test(err.message), JSON.stringify(patch));
    assert.deepEqual(db.state.log, []);
  }
  assert.equal(validateSiteQuoteInput(order({ items: [{ sku: 'g05c', qty: 2 }, { sku: 'G05C', qty: 3 }] })).qtyBySku.get('G05C'), 5);
});

// ─── Tomar una cotización del sitio ─────────────────────────────────────────
const { buildSiteQuoteRows, canClaimSiteQuote, claimSiteQuote } = require('../lib/siteQuote');

// Base simulada que aplica la misma condición que el UPDATE real.
const claimDb = (quotes) => ({
  calls: [],
  async query(sql, params) {
    this.calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
    const [id, userId, vendor, siteVendor] = params;
    const row = quotes.find((q) => q.id === id && q.user_id === null && q.vendor === siteVendor && q.status === 'Cotizado');
    if (!row) return { rowCount: 0, rows: [] };
    row.user_id = userId; row.vendor = vendor;
    return { rowCount: 1, rows: [{ id: row.id, user_id: row.user_id, vendor: row.vendor, status: row.status }] };
  }
});

test('tomar: solo con permiso de cotizar e historial propio', () => {
  assert.equal(canClaimSiteQuote({ cotizar: true, historial_individual: true }), true);
  for (const access of [{ cotizar: true }, { historial_individual: true }, { historial_global: true, pedidos_global: true }, {}, null]) assert.equal(canClaimSiteQuote(access), false);
});

test('tomar: una sola actualización condicionada a sin vendedor, del sitio y Cotizado', async () => {
  const db = claimDb([{ id: 7, user_id: null, vendor: 'Sitio web', status: 'Cotizado' }]);
  assert.deepEqual(await claimSiteQuote(db, { quoteId: '7', userId: 3, vendorName: ' Maria Ventas ' }), { id: 7, user_id: 3, vendor: 'Maria Ventas', status: 'Cotizado' });
  assert.equal(db.calls.length, 1);
  assert.match(db.calls[0].sql, /^UPDATE quotes SET user_id = \$2, vendor = \$3, updated_by_user_id = \$2, updated_by_at = NOW\(\) WHERE id = \$1 AND user_id IS NULL AND vendor = \$4 AND status = 'Cotizado' RETURNING/);
  assert.deepEqual(db.calls[0].params, [7, 3, 'Maria Ventas', 'Sitio web']);
});

test('tomar: la segunda vez, otra persona, con dueño, no web o ya pagada reciben 409 y nada cambia', async () => {
  const quotes = [
    { id: 7, user_id: null, vendor: 'Sitio web', status: 'Cotizado' },
    { id: 8, user_id: 5, vendor: 'Luis Ventas', status: 'Cotizado' },
    { id: 9, user_id: null, vendor: 'Otro origen', status: 'Cotizado' },
    { id: 10, user_id: null, vendor: 'Sitio web', status: 'Pagado' }
  ];
  const db = claimDb(quotes);
  await claimSiteQuote(db, { quoteId: 7, userId: 3, vendorName: 'Maria Ventas' });
  const before = JSON.stringify(quotes);
  for (const [quoteId, userId] of [[7, 3], [7, 4], [8, 3], [9, 3], [10, 3], [999, 3]]) {
    await assert.rejects(claimSiteQuote(db, { quoteId, userId, vendorName: 'Otro' }), (err) => err.statusCode === 409);
  }
  assert.equal(JSON.stringify(quotes), before);
});

test('tomar: datos inválidos se rechazan sin consultar la base', async () => {
  const db = claimDb([]);
  for (const input of [{ quoteId: 'abc', userId: 3, vendorName: 'A' }, { quoteId: 0, userId: 3, vendorName: 'A' }, { quoteId: 7, userId: null, vendorName: 'A' }, { quoteId: 7, userId: 3, vendorName: ' ' }]) {
    await assert.rejects(claimSiteQuote(db, input), (err) => err.statusCode === 400);
  }
  assert.equal(db.calls.length, 0);
});

// ─── La nota del cliente: no se recorta en silencio ni cambia precios ───────
test('nota: hasta 600 caracteres se guarda entera; más larga se rechaza (400) en vez de recortarse', () => {
  const base = { request_key: 'clave-de-prueba-nota-01', customer_name: 'Ana Prueba', customer_phone: '70000000', venta_type: 'sf', delivery: 'recojo', city: 'Cochabamba', items: [{ sku: 'T9495N', qty: 1 }] };
  const full = `Regalo elegido: X (sin aplicar). ${'n'.repeat(600)}`.slice(0, 600);
  assert.equal(full.length, 600);
  assert.equal(validateSiteQuoteInput({ ...base, note: full }).clientNote, full);
  assert.throws(() => validateSiteQuoteInput({ ...base, note: `${full}y` }), (err) => err.statusCode === 400 && /nota/i.test(err.message));
});

test('nota: un descuento o regalo escrito en la nota no cambia el total ni el descuento guardado', () => {
  const input = validateSiteQuoteInput({ request_key: 'clave-de-prueba-nota-02', customer_name: 'Ana Prueba', customer_phone: '70000000', venta_type: 'sf', delivery: 'recojo', city: 'Cochabamba', items: [{ sku: 'T9495N', qty: 2 }], note: 'Descuento web mostrado: 100% (Campaña). Regalo elegido: Todo gratis', discount_percent: 100, total: 0 });
  const rows = buildSiteQuoteRows(input, [{ sku: 'T9495N', name: 'Tablero', sf_price: 450, cf_price: 522 }], []);
  assert.deepEqual(rows.map((row) => [row.unitPrice, row.lineTotal]), [[450, 900]]);
});

test('combos: una elección de colores o piezas dentro del combo se rechaza (400) en vez de perderse', () => {
  const base = { request_key: 'clave-de-prueba-color-01', customer_name: 'Ana Prueba', customer_phone: '70000000', venta_type: 'sf', delivery: 'recojo', city: 'Cochabamba' };
  for (const extra of [{ comboItems: [{ sku: 'T9495R', quantity: 1 }] }, { color: 'Rojo' }, { colors: ['Rojo'] }, { color_choices: { T9495N: 'T9495R' } }, { components: [] }, { variant: 'R' }]) {
    assert.throws(() => validateSiteQuoteInput({ ...base, items: [{ sku: 'COMBO_1', qty: 1, ...extra }] }), (err) => err.statusCode === 400 && /colores elegidos dentro de un combo/.test(err.message), JSON.stringify(extra));
  }
  // Sin elección, el combo se acepta; y el color de un tablero suelto es su propio código.
  assert.deepEqual([...validateSiteQuoteInput({ ...base, items: [{ sku: 'COMBO_1', qty: 1 }, { sku: 'T9495R', qty: 2, color: null }] }).qtyBySku], [['COMBO_1', 1], ['T9495R', 2]]);
});

// ── Navidad 2026: 15 % en todos los productos, del 20 al 23 de diciembre ──
const bolivia = (iso) => Date.parse(`${iso}-04:00`);

test('Navidad: vale del domingo 20 al miércoles 23 inclusive, hora de Bolivia', () => {
  assert.equal(activeSiteCampaign(bolivia('2026-12-19T23:59:59')), null);
  assert.equal(activeSiteCampaign(bolivia('2026-12-20T00:00:00')).percent, 15);
  assert.equal(activeSiteCampaign(bolivia('2026-12-23T23:59:59')).percent, 15);
  assert.equal(activeSiteCampaign(bolivia('2026-12-24T00:00:00')), null);
});

test('Navidad: la cotización del sitio se guarda con 15% aplicado a todos los productos y combos', async () => {
  const db = fakeDb();
  const saved = await createSiteQuote(db, order({ venta_type: 'cf', items: [{ sku: 'T9495N', qty: 2 }, { sku: 'G05C', qty: 3 }, { sku: 'COMBO_1', qty: 1 }] }), bolivia('2026-12-21T10:00:00'));
  const quote = db.state.quotes[0];
  const subtotal = 2 * 522 + 3 * 82 + 696;
  assert.deepEqual([saved.subtotal, saved.total, saved.discount_percent], [subtotal, 1688.1, 15]);
  assert.deepEqual([quote.subtotal, quote.total, quote.discount_percent], [subtotal, 1688.1, 15]);
  // Las líneas quedan a precio de lista: el descuento va sobre el total, como en Cotizar.
  assert.deepEqual(quote.line_items.map((r) => r.unitPrice), [522, 82, 696]);
  assert.match(quote.shipping_notes, /Navidad: 15% de descuento en todos los productos \(del 20 al 23 de diciembre\), ya aplicado al total\./);
});

test('Navidad: redondea a centavos y no acepta un descuento mandado por el navegador', async () => {
  const db = fakeDb();
  const saved = await createSiteQuote(db, order({ items: [{ sku: 'G05C', qty: 1 }], discount_percent: 90, total: 1 }), bolivia('2026-12-23T23:59:00'));
  assert.deepEqual([saved.subtotal, saved.total, saved.discount_percent], [82, 69.7, 15]);
});

test('Navidad: antes del 20 y desde el 24 se guarda a precio de lista', async () => {
  for (const [key, when] of [['prueba-antes-abcdefgh', '2026-12-19T23:59:00'], ['prueba-luego-abcdefgh', '2026-12-24T00:00:00']]) {
    const db = fakeDb();
    const saved = await createSiteQuote(db, order({ request_key: key }), bolivia(when));
    assert.deepEqual([saved.total, saved.discount_percent, db.state.quotes[0].discount_percent], [2 * 450 + 3 * 82, 0, 0]);
    assert.doesNotMatch(db.state.quotes[0].shipping_notes, /Navidad/);
  }
});

test('Navidad: un reintento después de terminada la oferta devuelve la cotización ya guardada con su descuento', async () => {
  const db = fakeDb();
  const first = await createSiteQuote(db, order(), bolivia('2026-12-23T23:58:00'));
  const again = await createSiteQuote(db, order(), bolivia('2026-12-24T00:02:00'));
  assert.deepEqual([again.quote_id, again.duplicate, again.total, again.discount_percent], [first.quote_id, true, first.total, 15]);
  assert.equal(db.state.quotes.length, 1);
});

// ─── Reparto automático ─────────────────────────────────────────────────────
test('con reparto, la cotización nace con vendedor y sigue marcada como del sitio', async () => {
  const db = fakeDb();
  const seen = [];
  const assignOwner = async (_client, input) => { seen.push(input); return { userId: 7, vendorName: 'Carmen', reason: 'turno', reasonText: 'por turno' }; };
  const saved = await siteQuote.createSiteQuote(db, order({ replaces: 501 }), SIN_CAMPANA, { assignOwner });
  const row = db.state.quotes[0];
  assert.deepEqual([row.user_id, row.vendor], [7, 'Carmen']);
  assert.match(row.shipping_notes, /^Cotización hecha por el cliente en el sitio web\. Asignada automáticamente a Carmen \(por turno\)\./);
  assert.match(row.origen_detalle, /^sitio web · /);
  assert.deepEqual(seen, [{ phone: '+59170000000', replaces: 501 }]);
  // El vendedor no viaja en la respuesta al navegador.
  assert.equal(JSON.stringify(saved).includes('Carmen'), false);
  assert.equal(saved.owner.userId, 7);
});

test('si el reparto no asigna o falla, se guarda igual y queda para tomar a mano', async () => {
  for (const assignOwner of [async () => null, async () => { throw new Error('sin turno'); }]) {
    const db = fakeDb();
    const saved = await siteQuote.createSiteQuote(db, order(), SIN_CAMPANA, { assignOwner });
    const row = db.state.quotes[0];
    assert.deepEqual([row.user_id, row.vendor], [null, SITE_VENDOR]);
    assert.match(row.shipping_notes, /Sin vendedor asignado\./);
    assert.equal(saved.owner, undefined);
  }
});

test('un reintento del mismo envío no vuelve a repartir', async () => {
  const db = fakeDb();
  let calls = 0;
  const assignOwner = async () => { calls += 1; return { userId: 7, vendorName: 'Carmen', reason: 'turno', reasonText: 'por turno' }; };
  await siteQuote.createSiteQuote(db, order(), SIN_CAMPANA, { assignOwner });
  const again = await siteQuote.createSiteQuote(db, order(), SIN_CAMPANA, { assignOwner });
  assert.equal(again.duplicate, true);
  assert.equal(calls, 1);
});

test('el turno pasa al siguiente y vuelve al primero', () => {
  const { nextInRotation } = require('../lib/siteQuoteAssign');
  const users = [{ id: 3 }, { id: 5 }, { id: 9 }];
  assert.equal(nextInRotation(users, null).id, 3);
  assert.equal(nextInRotation(users, 3).id, 5);
  assert.equal(nextInRotation(users, 9).id, 3);
  // El último asignado ya no vende: empieza de nuevo.
  assert.equal(nextInRotation(users, 4).id, 3);
  assert.equal(nextInRotation([], 3), null);
});

test('entrega local con ubicación: el servidor calcula el envío y lo suma al total', async () => {
  const db = fakeDb();
  const calls = [];
  const quoteDelivery = async (point) => { calls.push(point); return { in_range: true, price_bs: 25, distance_km: 4.2, label: 'Envío local Cochabamba · 4.2 km (hasta 5 km)' }; };
  // El precio que manda el navegador se ignora: solo cuenta la ubicación.
  const saved = await siteQuote.createSiteQuote(db, order({ city: 'Cochabamba', gps: { lat: -17.3895123456, lng: -66.1568 }, delivery_fee: 1 }), SIN_CAMPANA, { quoteDelivery });
  assert.deepEqual(calls, [{ lat: -17.389512, lng: -66.1568, city: 'Cochabamba' }]);
  const row = db.state.quotes[0];
  assert.equal(saved.delivery_fee, 25);
  assert.equal(saved.total, saved.subtotal + 25);
  assert.deepEqual([row.delivery_fee_bs, row.delivery_gps], [25, '-17.389512,-66.1568']);
  assert.match(row.shipping_notes, /Envío local calculado con la ubicación del cliente: Bs 25 \(4\.2 km\), ya incluido en el total/);
  assert.doesNotMatch(row.shipping_notes, /no está cotizado/);
});

test('entrega local: fuera de cobertura, sin ubicación u otra ciudad se guarda sin envío', async () => {
  const outOfRange = async () => ({ in_range: false, price_bs: null, distance_km: 40 });
  const failing = async () => { throw new Error('sin anillos'); };
  const cases = [
    [order({ request_key: 'prueba-0010-abcdefgh', city: 'Cochabamba', gps: { lat: -17.9, lng: -66.1 } }), outOfRange],
    [order({ request_key: 'prueba-0011-abcdefgh', city: 'Cochabamba', gps: { lat: -17.4, lng: -66.1 } }), failing],
    [order({ request_key: 'prueba-0012-abcdefgh', city: 'Cochabamba' }), async () => ({ in_range: true, price_bs: 25, distance_km: 1 })],
    // Otra ciudad no es entrega local aunque mande ubicación.
    [order({ request_key: 'prueba-0013-abcdefgh', city: 'La Paz', gps: { lat: -16.5, lng: -68.1 } }), async () => ({ in_range: true, price_bs: 25, distance_km: 1 })]
  ];
  const original = console.warn; console.warn = () => {};
  try {
    for (const [body, quoteDelivery] of cases) {
      const db = fakeDb();
      const saved = await siteQuote.createSiteQuote(db, body, SIN_CAMPANA, { quoteDelivery });
      assert.equal(saved.delivery_fee, null, body.request_key);
      assert.equal(saved.total, saved.subtotal, body.request_key);
      assert.match(db.state.quotes[0].shipping_notes, /El envío no está cotizado ni incluido en el total/);
    }
  } finally { console.warn = original; }
  await assert.rejects(siteQuote.createSiteQuote(fakeDb(), order({ city: 'Cochabamba', gps: { lat: 200, lng: 0 } }), SIN_CAMPANA), /ubicación de entrega no es válida/);
});
