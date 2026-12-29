const test = require('node:test');
const assert = require('node:assert/strict');
const { compareGroups, parseMonth, shiftMonth, toMonth, warningsOf } = require('../lib/finance');
const { mapExpenseRow, pendingRecurring } = require('../lib/expenses');

const stats = (result) => ({ period: { in_progress: false }, totals: { orders: 12 }, result: {
  sales: 50000, other_income: 0, product_cost: 18000, commissions: 1500, expenses: 9000, campaigns: 1000, expense_groups: [{ label: 'Alquiler', amount: 3800 }], uncosted: { count: 0, pct: 0 }, overlap: 0, foreign_expenses: 0, ...result
} });

test('entró menos salió es lo que quedó, y cuadra línea por línea', () => {
  const month = toMonth('2026-11', stats({ other_income: 500 }));
  assert.equal(month.income, 50500);
  assert.equal(month.costs, 29500);
  assert.equal(month.total, 21000);
  assert.equal(month.margin_pct, 41.6);
  assert.equal(toMonth('2026-11', stats({ sales: 0, product_cost: 0, commissions: 0, expenses: 0, campaigns: 0 })).margin_pct, null);
});

test('avisa lo que falta antes de mostrar el número', () => {
  assert.deepEqual(warningsOf(toMonth('2026-11', stats({}))).map((w) => w.key), ['sueldos']);
  assert.deepEqual(warningsOf(toMonth('2026-11', stats({ expenses: 0, expense_groups: [] }))).map((w) => w.key), ['gastos']);
  const full = toMonth('2026-11', stats({ expense_groups: [{ label: 'Sueldos', amount: 6000 }], uncosted: { count: 2, pct: 14.4 }, overlap: 300, foreign_expenses: 1 }));
  assert.deepEqual(warningsOf(full).map((w) => w.key), ['costos', 'doble', 'moneda']);
});

test('las categorías se comparan con el mes anterior, también las que ya no están', () => {
  assert.deepEqual(compareGroups([{ label: 'Alquiler', amount: 3800 }], [{ label: 'Alquiler', amount: 3700 }, { label: 'Flete', amount: 200 }]), [
    { label: 'Alquiler', amount: 3800, before: 3700 }, { label: 'Flete', amount: 0, before: 200 }
  ]);
});

test('meses: valida y cruza el año', () => {
  assert.equal(shiftMonth('2027-01', -1), '2026-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.throws(() => parseMonth('2026-13'));
  assert.throws(() => parseMonth("2026-1' OR 1=1"));
});

test('gastos que se repiten: solo los que faltan este mes', () => {
  const row = (concept, date, period = 'monthly', extra = {}) => ({ department: 'Administración', concept, expense_date: date, is_recurring: true, recurrence_period: period, amount: 100, ...extra });
  const rows = [
    row('Alquiler', '2026-11-03'), row('Alquiler', '2026-12-03'),
    row('Internet', '2026-10-12', 'monthly', { amount: 280 }), row('Internet', '2026-11-12', 'monthly', { amount: 290 }),
    row('Cable', '2026-08-01'), row('Impuesto', '2026-09-20', 'quarterly'), row('Seguro', '2025-12-05', 'yearly'),
    row('Contador', '2026-11-01', 'quarterly'), row('Flete', '2026-11-02', null, { is_recurring: false })
  ];
  const pending = pendingRecurring(rows, '2026-12');
  assert.deepEqual(pending.map((r) => r.concept), ['Seguro', 'Internet', 'Impuesto']);
  assert.equal(pending[1].amount, 290);
  // Volver a un mes anterior no mira lo que se registró después.
  assert.deepEqual(pendingRecurring(rows, '2026-10').map((r) => r.concept), ['Cable']);
});

test('la fecha del gasto sale como día, sin horas', () => {
  assert.equal(mapExpenseRow({ expense_date: new Date('2026-12-09T00:00:00Z') }).expense_date, '2026-12-09');
});
