import { describe, expect, it } from 'vitest';
import { quantity, change, compact, dayTitle, defaultParts, departmentName, expenseView, repeatDate, statement, trendSeries } from './financeRules';

describe('finanzas', () => {
  it('al compartir, la ganancia no sale sola ni se deduce de la tendencia', () => {
    expect(defaultParts().result).toBe(false);
    expect(trendSeries(defaultParts())).toEqual(['income']);
    expect(trendSeries({ result: true })).toEqual(['income', 'costs']);
  });
  it('las líneas suman lo que entró y lo que salió', () => {
    const data = { orders: 1, sales: 900, other_income: 100, product_cost: 300, commissions: 90, expenses: 200, campaigns: 0, before: { campaigns: 0 } };
    const { income, costs } = statement(data);
    expect(income.reduce((sum, row) => sum + row.value, 0)).toBe(1000);
    expect(costs.map((row) => row.key)).toEqual(['cost', 'commissions', 'expenses']);
    expect(statement({ ...data, before: { campaigns: 50 } }).costs).toHaveLength(4);
  });
  it('escribe cantidades', () => {
    expect(['plancha', 'unidad', 'kg', 'metro lineal', 'bolsas'].map((unit) => quantity(12, unit))).toEqual(['12 planchas', '12 unidades', '12 kg', '12 metro lineal', '12 bolsas']);
    expect(quantity(1, 'bolsa')).toBe('1 bolsa');
  });
  it('compara y abrevia', () => {
    expect(change(120, 100)).toBe('+20%');
    expect(change(50, 100)).toBe('−50%');
    expect(change(50, 0)).toBe('');
    expect(compact(-12600)).toBe('−13 mil');
    expect(compact(1550)).toBe('1,6 mil');
  });
  it('agrupa los gastos por día, busca sin tildes y no suma otra moneda', () => {
    const row = (id, date, category, concept, amount, currency = 'BS') => ({ id, expense_date: date, category, concept, amount, currency, department: 'Producción' });
    const rows = [row(1, '2026-12-09', 'Transporte', 'Flete', 450), row(2, '2026-12-09', 'Servicios', 'Luz', 600), row(3, '2026-12-03', 'Alquiler', 'Alquiler taller', 3800), row(4, '2026-12-01', 'Software', 'Diseño', 15, 'USD')];
    const view = expenseView(rows);
    expect(view.total).toBe(4850);
    expect(view.days.map((day) => day.rows.length)).toEqual([2, 1, 1]);
    expect(view.groups[0]).toEqual({ label: 'Alquiler', amount: 3800 });
    expect(expenseView(rows, { query: 'diseno' }).shown).toBe(1);
    expect(expenseView(rows, { category: 'Servicios' }).shown).toBe(1);
  });
  it('fechas y áreas', () => {
    expect(dayTitle('2026-12-09', '2026-12-29')).toBe('Miércoles 9 de diciembre');
    expect(dayTitle('2026-12-29', '2026-12-29')).toBe('Hoy');
    expect(repeatDate('2026-01-31', '2026-02', '2026-12-29')).toBe('2026-02-28');
    expect(repeatDate('2026-11-12', '2026-12', '2026-12-29')).toBe('2026-12-29');
    expect(departmentName('Administracion')).toBe('Administración');
  });
});
