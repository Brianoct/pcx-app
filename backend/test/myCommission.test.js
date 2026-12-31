const test = require('node:test');
const assert = require('node:assert/strict');
const { loadMyCommission, noteOf, partsOf } = require('../lib/myCommission');

const second = { base: 1000, percent: 5, base_label: 'sus ventas', commission: 50, since: '2027-01-10' };
const store = { user_id: 5, role: 'Almacen', city: 'Santa Cruz', commission: 1050, base: 20000, percent: 5, base_label: 'envíos de Santa Cruz', second };

test('las partes: su puesto más sus ventas, y meses cerrados antes', () => {
  assert.deepEqual(partsOf(store).map((p) => [p.key, p.orders, p.commission]), [['puesto', 'envio', 1000], ['ventas', 'venta', 50]]);
  const old = partsOf({ role: 'Ventas', commission: 80, source: 'Asesor de ventas (8%)' });
  assert.deepEqual([old.length, old[0].percent, old[0].base, old[0].source, old[0].commission], [1, null, null, 'Asesor de ventas (8%)', 80]);
  assert.equal(partsOf({ role: 'Produccion', commission: 9, base: 900, percent: 1, base_label: 'todas las ventas' })[0].orders, null);
  assert.deepEqual(partsOf(null), []);
});

test('solo pide sus ventas y los envíos de su almacén', async () => {
  const calls = [];
  const db = { query: async (sql, params) => { calls.push(params); return { rows: [{ id: calls.length, quote_id: 7, total: '200.00', reason: 'pago', date: '2027-01-12', customer_name: 'Cliente', deleted: false, moved: false }] }; } };
  const compute = async () => ({ users: [{ user_id: 6, role: 'Ventas', commission: 999 }, store], closed: false });
  const out = await loadMyCommission({ id: 5, role: 'Almacen', second_role: 'Ventas' }, 1, 2027, { db, compute, loadSettings: async () => ({}) });
  assert.deepEqual(calls, [['envio', 'Santa Cruz', 1, 2027], ['venta', 5, '2027-01-10', 1, 2027]]);
  assert.equal(out.commission, 1050);
  assert.deepEqual(out.orders.map((row) => [row.part, row.pays]).sort(), [['puesto', 10], ['ventas', 10]]);
  assert.equal(out.top_rule, null);
});

test('quien gana de todas las ventas no recibe la lista de clientes', async () => {
  const db = { query: async () => { throw new Error('no debía consultar'); } };
  const compute = async () => ({ users: [{ user_id: 8, role: 'Produccion', commission: 9, base: 900, percent: 1, base_label: 'todas las ventas' }] });
  const out = await loadMyCommission({ id: 8, role: 'Produccion' }, 1, 2027, { db, compute, loadSettings: async () => ({}) });
  assert.deepEqual([out.commission, out.orders], [9, []]);
  assert.equal((await loadMyCommission({ id: 77, role: 'Ventas' }, 1, 2027, { db, compute, loadSettings: async () => ({}) })).commission, 0);
  await assert.rejects(loadMyCommission({ id: 8 }, undefined, 2027, { db, compute }), { statusCode: 400 });
});

test('explica los movimientos que no son un cobro común', () => {
  assert.equal(noteOf({ reason: 'pago', total: 10 }, 'venta'), '');
  assert.equal(noteOf({ reason: 'reverso', total: -10 }, 'venta'), 'Se anuló el cobro');
  assert.equal(noteOf({ reason: 'reverso', total: -10 }, 'envio'), 'Se anuló el envío');
  assert.equal(noteOf({ reason: 'ajuste', total: -10, moved: true }, 'venta'), 'Pasó a otro vendedor');
  assert.equal(noteOf({ reason: 'reverso', total: -10, deleted: true }, 'venta'), 'Cotización eliminada');
});
