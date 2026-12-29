// Finanzas: textos y cuentas de pantalla. Los meses son AAAA-MM y las fechas
// AAAA-MM-DD, siempre como texto (día de Bolivia).
import { monthName } from '../stats/statsRules';

export const CATEGORIES = ['Sueldos', 'Alquiler', 'Servicios', 'Transporte', 'Mantenimiento', 'Herramientas', 'Publicidad', 'Software', 'Impuestos', 'Material', 'Operativo', 'Otro'];
export const INCOME_CATEGORIES = ['Retazos', 'Servicios', 'Alquiler', 'Préstamo', 'Aporte', 'Otros'];
export const DEPARTMENTS = ['Administración', 'Ventas', 'Almacén', 'Producción', 'Marketing'];
export const PERIODS = { weekly: 'Cada semana', monthly: 'Cada mes', quarterly: 'Cada 3 meses', yearly: 'Cada año' };
const plain = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// «Administracion» guardado sin tilde se ve bien escrito.
export const departmentName = (value) => DEPARTMENTS.find((name) => plain(name) === plain(value)) || value;

// El mes de la dirección, si es uno de verdad y no del futuro.
export const validMonth = (asked, current) => (/^20\d{2}-(0[1-9]|1[0-2])$/.test(asked || '') && asked <= current ? asked : current);

export const bs = (value) => `${Math.round(Number(value) || 0).toLocaleString('es-BO')} Bs`;
export const monthTitle = (key) => { const name = monthName(key); return name.charAt(0).toUpperCase() + name.slice(1); };
// «12 planchas», «25 kg»: las abreviaturas y nombres compuestos quedan igual.
export const quantity = (value, unit) => {
  const n = Number(value) || 0;
  const name = String(unit || 'unidad').trim();
  const many = n === 1 || name.length <= 3 || /\s/.test(name) ? name : /[aeiouáéó]$/i.test(name) ? `${name}s` : /[dlnr]$/i.test(name) ? `${name}es` : name;
  return `${n.toLocaleString('es-BO')} ${many}`;
};
export const minus = (value) => (value > 0 ? `−${bs(value)}` : bs(value));
export const compact = (value) => {
  const n = Math.abs(Number(value) || 0);
  const text = n >= 10000 ? `${Math.round(n / 1000)} mil` : n >= 1000 ? `${(n / 1000).toLocaleString('es-BO', { maximumFractionDigits: 1 })} mil` : String(Math.round(n));
  return value < 0 ? `−${text}` : text;
};
export const change = (now, before) => {
  if (!(before > 0)) return '';
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? 'igual' : `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`;
};

// Las líneas del mes, de lo que entra a lo que sale.
export const statement = (data) => ({
  income: [
    { key: 'sales', label: 'Ventas cobradas', detail: `${data.orders} ${data.orders === 1 ? 'venta' : 'ventas'}`, value: data.sales, before: data.before?.sales },
    { key: 'other', label: 'Otros ingresos', value: data.other_income, before: data.before?.other_income }
  ],
  costs: [
    { key: 'cost', label: 'Costo de lo vendido', detail: 'material y mano de obra, estimado', value: data.product_cost, before: data.before?.product_cost },
    { key: 'commissions', label: 'Comisiones', value: data.commissions, before: data.before?.commissions },
    { key: 'expenses', label: 'Gastos', value: data.expenses, before: data.before?.expenses },
    { key: 'campaigns', label: 'Inversión en campañas', value: data.campaigns, before: data.before?.campaigns }
  ].filter((row) => row.key !== 'campaigns' || row.value > 0 || row.before > 0)
});

// Qué se muestra en la reunión. El resultado empieza apagado a propósito.
export const SHARE_PARTS = [
  { key: 'income', label: 'Ingresos', on: true },
  { key: 'expenses', label: 'Gastos', on: true },
  { key: 'trend', label: 'Últimos meses', on: true },
  { key: 'result', label: 'Costos y resultado', on: false },
  { key: 'notes', label: 'Notas', on: true }
];
export const defaultParts = () => Object.fromEntries(SHARE_PARTS.map((part) => [part.key, part.on]));
// Sin el resultado, la tendencia muestra solo lo que entró: con los costos al
// lado cualquiera calcula la ganancia.
export const trendSeries = (parts) => (parts.result ? ['income', 'costs'] : ['income']);

export const dayTitle = (date, today) => {
  if (date === today) return 'Hoy';
  const [, month, day] = date.split('-').map(Number);
  const weekday = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][new Date(`${date}T00:00:00Z`).getUTCDay()];
  return `${weekday} ${day} de ${monthName(`2026-${String(month).padStart(2, '0')}`).split(' ')[0]}`;
};
export const expenseView = (rows, { query = '', category = '' } = {}) => {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const inBs = rows.filter((row) => row.currency === 'BS');
  const groups = [...inBs.reduce((map, row) => map.set(row.category, (map.get(row.category) || 0) + row.amount), new Map())]
    .map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount);
  const shown = rows.filter((row) => (!category || row.category === category) && words.every((word) => plain(`${row.concept} ${row.vendor || ''} ${row.category} ${row.department} ${row.notes || ''}`).includes(word)));
  const days = [];
  for (const row of shown) {
    const last = days[days.length - 1];
    if (last?.date === row.expense_date) last.rows.push(row); else days.push({ date: row.expense_date, rows: [row] });
  }
  return { total: inBs.reduce((sum, row) => sum + row.amount, 0), groups, days, shown: shown.length };
};
// La fecha que toca al repetir un gasto en otro mes: el mismo día, si existe.
export const repeatDate = (date, month, today) => {
  if (today.slice(0, 7) === month) return today;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  return `${month}-${String(Math.min(Number(date.slice(8, 10)), last)).padStart(2, '0')}`;
};
