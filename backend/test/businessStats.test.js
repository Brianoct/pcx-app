const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAlerts, buildPeriod, customerStats, productRows, productTotals, saleSign, splitSale, stockOutlook, totalsOf } = require('../lib/businessStats');

const day = (date) => date.toISOString().slice(0, 10);

test('un mes en curso se compara con los mismos días del anterior', () => {
  const p = buildPeriod({ now: new Date('2026-05-15T14:00:00Z') });
  assert.deepEqual([p.month, p.year, p.in_progress], [5, 2026, true]);
  assert.equal(p.prev_until.toISOString(), '2026-04-15T10:00:00.000Z'); // 10:00 en Bolivia
  assert.equal(day(p.prev_start), '2026-04-01');
});

test('el 31 de marzo se compara con todo febrero, sin entrar a marzo', () => {
  const p = buildPeriod({ now: new Date('2026-03-31T16:00:00Z') });
  assert.equal(day(p.prev_until), '2026-02-28');
  assert.ok(p.prev_until <= p.start);
});

test('de noche en Bolivia sigue siendo el mismo mes', () => {
  const p = buildPeriod({ now: new Date('2026-06-01T02:00:00Z') });
  assert.equal(p.month, 5);
});

test('un mes cerrado va completo; 3 meses cruza el año; lo inválido se rechaza', () => {
  const closed = buildPeriod({ month: 1, year: 2026, now: new Date('2026-05-15T14:00:00Z') });
  assert.deepEqual([closed.in_progress, day(closed.until), day(closed.prev_until)], [false, '2026-02-01', '2026-01-01']);
  assert.equal(day(buildPeriod({ month: 2, year: 2026, months: 3 }).start), '2025-12-01');
  assert.throws(() => buildPeriod({ month: 13, year: 2026 }), /Mes inválido/);
  assert.throws(() => buildPeriod({ months: 7 }), /Periodo inválido/);
});

test('cobro, devolución y ajuste de total', () => {
  assert.equal(saleSign({ net: 100, total: 100 }), 1);
  assert.equal(saleSign({ net: -100, total: 100 }), -1);
  assert.equal(saleSign({ net: 10, total: 100 }), 0);
  assert.deepEqual(totalsOf([{ net: 100, total: 100 }, { net: 50, total: 50 }, { net: -50, total: 50 }]), { sales: 100, orders: 1, avg_ticket: 100 });
});

test('el descuento se reparte entre las líneas y el envío queda aparte', () => {
  // 300 en productos, 20% de descuento y 10 de envío: se cobró 250.
  const sale = { net: 250, total: 250, delivery_fee_bs: 10, line_items: [{ sku: 'a1', qty: 2, lineTotal: 200 }, { sku: 'B2', qty: 1, line_total: 100 }] };
  const split = splitSale(sale);
  assert.equal(split.delivery, 10);
  assert.deepEqual(split.lines.map((l) => [l.sku, l.units, l.revenue]), [['A1', 2, 160], ['B2', 1, 80]]);
  const { bySku } = productTotals([sale, { ...sale, net: -250 }]);
  assert.deepEqual([bySku.get('A1').units, bySku.get('A1').revenue], [0, 0]);
});

test('ganancia de cada producto: sin costo no se inventa', () => {
  const now = productTotals([{ net: 300, total: 300, line_items: [{ sku: 'A1', qty: 2, lineTotal: 200 }, { sku: 'B2', qty: 1, lineTotal: 100 }] }]);
  const rows = productRows(now, productTotals([]), [{ sku: 'A1', name: 'Con costo', sf: 100, direct_cost: 40 }, { sku: 'B2', name: 'Sin costo', sf: 100, direct_cost: null }], 0.1);
  assert.deepEqual(rows.map((r) => [r.sku, r.profit, r.margin_pct]), [['A1', 100, 50], ['B2', null, null]]);
  assert.equal(rows[0].list_margin_pct, 50);
});

test('repite quien ya había pagado, no quien solo cotizó antes', () => {
  const firstPaid = new Map([['1', '2026-01-10'], ['2', '2026-05-02']]);
  const stats = customerStats([
    { phone: '1', customer_name: 'Vuelve', net: 300, total: 300, paid_at: '2026-05-03' },
    { phone: '2', customer_name: 'Primera', net: 100, total: 100, paid_at: '2026-05-02' }
  ], firstPaid);
  assert.deepEqual([stats.repeat, stats.fresh, stats.repeat_pct], [300, 100, 75]);
  assert.equal(stats.top[0].name, 'Vuelve');
});

test('stock: lo que se acaba y lo que no se mueve', () => {
  const stock = [{ sku: 'R', name: 'Rápido', stock: 5, sf_price: 10 }, { sku: 'Q', name: 'Quieto', stock: 8, sf_price: 50 }, { sku: 'N', name: 'Normal', stock: 100, sf_price: 10 }];
  const out = stockOutlook(stock, new Map([['R', 30], ['N', 30]]), new Map([['R', 90], ['N', 90]]));
  assert.deepEqual(out.runout.map((p) => [p.sku, p.days]), [['R', 5]]);
  assert.deepEqual([out.still.count, out.still.value], [1, 400]);
});

test('alertas: primero lo urgente, y lo de hoy no sale en meses pasados', () => {
  const data = {
    totals: { sales: 500 }, before: { sales: 1000 }, result: { uncosted: { count: 0 }, expenses: 10 }, sellers: [], quality: { total: 0, rejected: 0 }, origins: [],
    products: [{ sku: 'X', name: 'Pierde', units: 2, profit: -20, margin_pct: -10 }],
    stock: { runout: [], still: { count: 1, value: 400, items: [{ name: 'Quieto', stock: 8 }] } }, open_quotes: { count: 2, total: 300 }, period: { in_progress: true }
  };
  assert.deepEqual(buildAlerts(data).map((a) => a.key), ['perdida', 'ritmo', 'porcerrar', 'quieto']);
  assert.deepEqual(buildAlerts({ ...data, period: { in_progress: false } }).map((a) => a.key), ['perdida']);
});
