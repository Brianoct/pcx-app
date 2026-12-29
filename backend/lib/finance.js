// Finanzas: el mismo resultado de Estadísticas, mes a mes, listo para la
// reunión. Aquí no se vuelve a calcular nada: cada línea sale de businessStats
// para que las dos páginas digan siempre lo mismo.
const { pool } = require('../db');
const { loadBusinessStats } = require('./businessStats');
const { isSandboxRequest } = require('./requestContext');
const { createHttpError } = require('./util');

const TREND_MONTHS = 6;
const CACHE_MS = 60000;
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

const parseMonth = (value) => {
  const text = String(value || '').trim();
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(text)) throw createHttpError(400, 'Mes inválido (AAAA-MM)');
  return text;
};
const shiftMonth = (key, n) => {
  const [year, month] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + n, 1)).toISOString().slice(0, 7);
};
const boliviaMonth = (now = Date.now()) => new Date(now - 4 * 3600000).toISOString().slice(0, 7);

// Del resultado de Estadísticas a «entró, salió y quedó».
const toMonth = (key, stats) => {
  const r = stats.result;
  const income = round2(r.sales + (r.other_income || 0));
  const costs = round2(r.product_cost + r.commissions + r.expenses + r.campaigns);
  return {
    month: key, in_progress: Boolean(stats.period.in_progress), orders: stats.totals.orders || 0,
    sales: r.sales, other_income: round2(r.other_income), income,
    product_cost: r.product_cost, commissions: r.commissions, expenses: r.expenses, campaigns: r.campaigns, costs,
    total: round2(income - costs), margin_pct: income > 0 ? Math.round(((income - costs) / income) * 1000) / 10 : null,
    expense_groups: r.expense_groups, uncosted: r.uncosted, overlap: r.overlap, foreign_expenses: r.foreign_expenses
  };
};

// Los meses de atrás casi no cambian: se guardan un minuto para la tendencia.
// Los de práctica van aparte: nunca se mezclan con los reales.
const cache = new Map();
const loadMonth = async (key, { fresh = false } = {}) => {
  const slot = `${isSandboxRequest() ? 'practica' : 'real'}:${key}`;
  const hit = cache.get(slot);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const [year, month] = key.split('-').map(Number);
  const data = toMonth(key, await loadBusinessStats({ month, year, months: 1 }));
  cache.set(slot, { at: Date.now(), data });
  if (cache.size > 40) cache.delete(cache.keys().next().value);
  return data;
};
const clearFinanceCache = () => cache.clear();

// Categorías del mes con lo que fueron el mes anterior, también las que
// desaparecieron.
const compareGroups = (now = [], before = []) => {
  const labels = [...new Set([...now, ...before].map((row) => row.label))];
  const amount = (rows, label) => rows.find((row) => row.label === label)?.amount || 0;
  return labels.map((label) => ({ label, amount: amount(now, label), before: amount(before, label) })).sort((a, b) => b.amount - a.amount || b.before - a.before);
};

// Lo que conviene saber antes de mostrar el número a otros.
const warningsOf = (data) => {
  const list = [];
  if (data.uncosted?.count > 0) list.push({ key: 'costos', text: `${data.uncosted.count === 1 ? 'Un producto vendido no tiene' : `${data.uncosted.count} productos vendidos no tienen`} costo cargado (${Math.round(data.uncosted.pct)}% de las ventas). El resultado real es menor.`, to: '/admin?tab=estructura', action: 'Cargar costos' });
  if (data.expenses === 0) list.push({ key: 'gastos', text: 'No hay gastos registrados este mes.', to: '/gastos', action: 'Registrar gastos' });
  else if (!(data.expense_groups || []).some((row) => /sueld|salari|planilla|personal/i.test(row.label))) list.push({ key: 'sueldos', text: 'No hay sueldos en los gastos del mes. Si se pagaron, el resultado real es menor.', to: '/gastos', action: 'Registrar sueldos' });
  if (data.overlap > 0) list.push({ key: 'doble', text: `En Gastos hay ${Math.round(data.overlap).toLocaleString('es-BO')} Bs de material o comisiones que ya se restan en otra línea.`, to: '/gastos', action: 'Revisar' });
  if (data.foreign_expenses > 0) list.push({ key: 'moneda', text: 'Los gastos en otra moneda no están incluidos.', to: '/gastos', action: 'Revisar' });
  return list;
};

const loadFinance = async (key, db = pool) => {
  const first = `${key}-01`;
  const next = `${shiftMonth(key, 1)}-01`;
  const [now, before, income, notes, purchases] = await Promise.all([
    loadMonth(key, { fresh: true }),
    loadMonth(shiftMonth(key, -1)),
    db.query('SELECT id, income_date::text AS income_date, concept, category, amount, notes FROM other_income WHERE income_date >= $1::date AND income_date < $2::date ORDER BY income_date DESC, id DESC', [first, next]),
    db.query('SELECT notes FROM finance_month_notes WHERE month = $1', [key]),
    db.query(
      `SELECT COUNT(*)::int AS n, COALESCE(SUM(quantity * unit_price_bs), 0) AS total, COUNT(*) FILTER (WHERE unit_price_bs IS NULL)::int AS unpriced
       FROM material_purchase_requests WHERE purchased_at >= $1::date + INTERVAL '4 hours' AND purchased_at < $2::date + INTERVAL '4 hours'`, [first, next]
    )
  ]);
  return {
    ...now, expense_groups: compareGroups(now.expense_groups, before.expense_groups),
    before: { ...before, expense_groups: undefined, uncosted: undefined },
    income_rows: income.rows.map((row) => ({ ...row, id: Number(row.id), amount: Number(row.amount) })),
    notes: notes.rows[0]?.notes || '',
    purchases: { count: purchases.rows[0].n, total: round2(purchases.rows[0].total), unpriced: purchases.rows[0].unpriced },
    warnings: warningsOf(now)
  };
};

// De a dos meses a la vez para no ocupar toda la conexión con la base.
const loadTrend = async (key) => {
  const months = Array.from({ length: TREND_MONTHS }, (_, i) => shiftMonth(key, i + 1 - TREND_MONTHS));
  const rows = [];
  for (let i = 0; i < months.length; i += 2) rows.push(...await Promise.all(months.slice(i, i + 2).map((month) => loadMonth(month))));
  const from = rows.findIndex((row) => row.income !== 0 || row.expenses !== 0);
  return (from === -1 ? [] : rows.slice(from)).map(({ month, in_progress: open, income, costs, total }) => ({ month, in_progress: open, income, costs, total }));
};

module.exports = { boliviaMonth, clearFinanceCache, compareGroups, loadFinance, loadTrend, parseMonth, shiftMonth, toMonth, warningsOf };
