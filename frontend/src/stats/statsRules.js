// Textos y cuentas de Estadísticas, sin pantalla.
export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const PERIODS = [[1, 'Mes'], [3, '3 meses'], [12, '12 meses']];
const DAY = 86400000;

export const monthName = (key, short = false) => {
  const [year, month] = String(key).split('-').map(Number);
  const name = MONTHS[month - 1] || '';
  return short ? name.slice(0, 3) : `${name} ${year}`;
};

export const shiftMonth = (key, n) => {
  const [year, month] = String(key).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + n, 1)).toISOString().slice(0, 7);
};

// Del mes en curso hacia atrás, sin pasar de cuando empezó a usarse la app.
export const monthOptions = (current, count = 24) => Array.from({ length: count }, (_, i) => shiftMonth(current, -i)).filter((key) => key >= '2024-01');

export const readParams = (params, current) => {
  const month = params.get('mes');
  const months = Number(params.get('periodo'));
  return {
    month: /^\d{4}-(0[1-9]|1[0-2])$/.test(month || '') && month <= current ? month : current,
    months: PERIODS.some(([value]) => value === months) ? months : 1
  };
};

const dayText = (date) => `${Number(String(date).slice(8, 10))} de ${MONTHS[Number(String(date).slice(5, 7)) - 1]}`;

// Con qué se compara: a mitad de mes, los mismos días del anterior.
export const compareText = (period) => {
  if (period.months === 1) {
    const before = MONTHS[Number(period.prev_from.slice(5, 7)) - 1];
    return period.in_progress ? `${before} a esta altura` : before;
  }
  return `los ${period.months} meses anteriores`;
};
export const periodText = (period) => {
  if (!period.in_progress) return `Comparado con ${compareText(period)}.`;
  const year = period.prev_until.slice(0, 4);
  return `Hasta hoy, ${dayText(period.until)}. Comparado con el ${dayText(period.prev_from)} al ${dayText(period.prev_until)}${year === period.until.slice(0, 4) ? '' : ` de ${year}`}.`;
};

// Curva acumulada: día 1..n, en Bs. `until` corta la del mes en curso en hoy.
export const cumulative = (daily, from, days, until = null) => {
  const start = Date.parse(`${from}T00:00:00Z`);
  const limit = until ? Math.round((Date.parse(`${until}T00:00:00Z`) - start) / DAY) + 1 : days;
  const byDay = new Map((daily || []).map((row) => [row.day, Number(row.sales || 0)]));
  let total = 0;
  return Array.from({ length: Math.min(days, limit) }, (_, i) => {
    total += byDay.get(new Date(start + i * DAY).toISOString().slice(0, 10)) || 0;
    return total;
  });
};
export const daysInMonth = (date) => {
  const [year, month] = String(date).split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
};

// Vistas de la tabla de productos.
export const PRODUCT_VIEWS = [
  ['ganancia', 'Más ganancia'], ['vendidos', 'Más vendidos'], ['margen', 'Margen bajo'], ['sincosto', 'Sin costo'], ['catalogo', 'Todo el catálogo']
];
export const LOW_MARGIN = 20;
export const productView = (products, view) => {
  const sold = products.filter((p) => p.units > 0);
  if (view === 'vendidos') return [...sold].sort((a, b) => b.units - a.units || b.revenue - a.revenue);
  if (view === 'margen') return sold.filter((p) => p.margin_pct !== null && p.margin_pct < LOW_MARGIN).sort((a, b) => a.margin_pct - b.margin_pct);
  if (view === 'sincosto') return products.filter((p) => p.direct_cost === null).sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));
  if (view === 'catalogo') return [...products].sort((a, b) => a.name.localeCompare(b.name));
  return sold.filter((p) => p.profit !== null);
};

// Tono del margen: siempre va con el número, el color solo ayuda.
export const marginTone = (value) => (value === null || value === undefined ? '' : value < LOW_MARGIN ? 'is-low' : value >= 40 ? 'is-good' : '');

export const unitChange = (units, before) => {
  const diff = Math.round(units - before);
  return diff === 0 || (!before && !units) ? '' : `${diff > 0 ? '+' : '−'}${Math.abs(diff)}`;
};

// El resultado en escalones: cada resta con su parte de las ventas.
export const resultRows = (result) => [
  ...(result.other_income > 0 ? [{ key: 'other', label: 'Otros ingresos', value: result.other_income, plus: true }] : []),
  { key: 'cost', label: 'Costo de productos', value: result.product_cost },
  { key: 'commissions', label: 'Comisiones', value: result.commissions },
  { key: 'expenses', label: 'Gastos', value: result.expenses },
  ...(result.campaigns > 0 ? [{ key: 'campaigns', label: 'Inversión en campañas', value: result.campaigns }] : [])
];
