const test = require('node:test');
const assert = require('node:assert/strict');
const { addAccess, alsoSells, canHaveSecondRole, isSeller, parseSecondRole, removeAccess, secondCommission } = require('../lib/secondRole');
const { ordersScope, quoteScope } = require('../lib/navSummary');

const mixed = { id: 5, role: 'Almacen', second_role: 'Ventas', second_role_percent: '5.00', second_role_since: '2027-01-10', city: 'Santa Cruz' };

test('quién vende: ventas, y quien tiene Ventas de segundo puesto', () => {
  assert.equal(isSeller({ role: 'Ventas' }), true);
  assert.equal(isSeller({ role: 'Almacen' }), false);
  assert.equal(isSeller(mixed), true);
  assert.equal(alsoSells({ role: 'Ventas', second_role: 'Ventas' }), false);
  assert.equal(alsoSells({ role: 'Admin', second_role: 'Ventas' }), false);
  assert.deepEqual(['Almacen', 'Producción', 'Ventas Lider', 'Admin', ''].map(canHaveSecondRole), [true, true, false, false, false]);
});

test('el formulario: valores por defecto y datos inválidos', () => {
  assert.deepEqual(parseSecondRole({}, 'Almacen', '2027-01-10'), { role: null, percent: null, since: null });
  assert.deepEqual(parseSecondRole({ second_role: 'ventas' }, 'Almacen', '2027-01-10'), { role: 'Ventas', percent: 5, since: '2027-01-10' });
  assert.equal(parseSecondRole({ second_role: 'Ventas', second_role_percent: 0 }, 'Almacen', '2027-01-10').percent, 0);
  for (const body of [{ second_role: 'Admin' }, { second_role: 'Ventas', second_role_percent: 101 }, { second_role: 'Ventas', second_role_percent: 'x' }, { second_role: 'Ventas', second_role_since: '2027-02-31' }]) {
    assert.throws(() => parseSecondRole(body, 'Almacen', '2027-01-10'), { statusCode: 400 });
  }
  assert.throws(() => parseSecondRole({ second_role: 'Ventas' }, 'Ventas', '2027-01-10'), { statusCode: 400 });
});

test('permisos: suma los de Ventas y al quitarlo respeta los de su puesto', () => {
  const main = { cotizar: true, pedidos_individual: true, historial_individual: false };
  const sales = { cotizar: true, pedidos_individual: false, historial_individual: true };
  const both = addAccess(main, sales);
  assert.deepEqual(both, { cotizar: true, pedidos_individual: true, historial_individual: true });
  assert.deepEqual(removeAccess(both, sales, main), main);
});

test('su parte de Ventas: solo lo suyo, desde su fecha', async () => {
  const calls = [];
  const db = { query: async (sql, params) => { calls.push({ sql, params }); return { rows: [{ total: '1000.00' }] }; } };
  assert.deepEqual(await secondCommission(db, mixed, 1, 2027), { base: 1000, percent: 5, base_label: 'sus ventas', commission: 50, since: '2027-01-10' });
  assert.deepEqual(calls[0].params, [5, ['venta'], '2027-01-10', 1, 2027]);
  assert.equal(await secondCommission(db, { id: 6, role: 'Almacen' }, 1, 2027), null);
  assert.equal(calls.length, 1);
});

test('Pedidos sigue siendo su almacén; el buscador suma sus cotizaciones', () => {
  const access = { cotizar: true, pedidos_individual: true, historial_individual: true };
  assert.deepEqual(ordersScope(mixed, access).params, ['Santa Cruz', 'Sitio web']);
  const scope = quoteScope(mixed, access);
  assert.equal(scope.kind, 'mixed');
  assert.deepEqual(scope.params, [5, 'Sitio web', true, 'Santa Cruz']);
  assert.equal(quoteScope({ ...mixed, second_role: null }, access).kind, 'own');
});
