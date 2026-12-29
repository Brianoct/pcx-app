// Reglas de las páginas de producción y recepción (sin React, para probarlas).
import { formatWhen, localIso } from './productionLine';
import { COLOR_SWATCH, STAGE_LABEL, formatShortDate, parseVariantSku, stockRatio } from './productionShared';

const DAY_MS = 86400000;
const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const utc = (iso) => Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / DAY_MS);

// "2026-12-30" → "hoy" · "mañana" · "mié 30 dic"
export const dayText = (iso, today) => {
  if (!iso) return '';
  const days = daysBetween(today, iso);
  if (days === 0) return 'hoy';
  if (days === 1) return 'mañana';
  return `${DAYS[new Date(utc(iso)).getUTCDay()]} ${formatShortDate(iso)}`;
};

export const nextStage = (lot) => lot.route[lot.route.indexOf(lot.stage) + 1] || null;
export const prevStage = (lot) => {
  const stage = lot.route[lot.route.indexOf(lot.stage) - 1];
  return stage && stage !== 'planificacion' ? stage : null;
};
export const lotCode = (lot) => `L-${Math.min(...lot.members.map((card) => Number(card.id)))}`;

// Cómo va el lote contra su entrega. Manda lo que ya se sabe (fecha vencida);
// después el pronóstico de la línea, solo si todos sus pasos tienen tiempo.
export const lotStatus = (entry, today) => {
  const due = entry.lot.due_date;
  if (!due) return { tone: 'none', text: 'Sin entrega' };
  const left = daysBetween(today, due);
  if (left < 0) return { tone: 'bad', text: `Atrasado ${count(-left, 'día')}` };
  if (entry.unknown === 0 && entry.due?.key === 'late') return { tone: 'bad', text: `Llegará ${count(entry.due.days, 'día')} tarde` };
  if (left === 0) return { tone: 'warn', text: 'Entrega hoy' };
  if (left === 1) return { tone: 'warn', text: 'Entrega mañana' };
  if (entry.unknown === 0 && entry.due?.key === 'tight') return { tone: 'warn', text: 'Llega justo' };
  return { tone: 'ok', text: `Entrega ${dayText(due, today)}` };
};

// Días que el lote lleva en su estación, si ya pasan de dos.
export const idleDays = (lot, now = new Date()) => {
  const days = lot.oldest_move ? Math.floor((now - new Date(lot.oldest_move)) / DAY_MS) : 0;
  return days >= 2 ? days : 0;
};

const colorName = (card) => parseVariantSku(card.sku)?.colorLabel || '';
// Qué tan urgente es fabricar: el color y almacén con menos stock frente a su mínimo.
export const stockNeed = (lot) => {
  const worst = [...lot.members].sort((a, b) => stockRatio(a) - stockRatio(b))[0];
  if (!worst) return { rank: 1, empty: false, text: '' };
  const stock = Number(worst.current_stock || 0);
  const who = lot.is_variant_group ? `${colorName(worst)}, ` : '';
  return { rank: stockRatio(worst), empty: stock <= 0, text: `${who}${worst.store_location}: ${stock <= 0 ? 'sin stock' : `quedan ${stock} de ${Number(worst.min_stock || 0)}`}` };
};

// Cuándo conviene que entre cada lote sin fecha: cuando se libera su primera
// estación. Sin minutos estándar no hay pronóstico y no se sugiere nada.
export const suggestStart = (entry, today) => {
  if (entry.lot.planned_date || entry.unknown > 0 || !entry.enterAt) return null;
  const day = localIso(entry.enterAt);
  return day > today ? day : today;
};
// Primero lo más urgente por stock, igual que la cola de la línea.
export const byNeed = (a, b) => stockNeed(a.lot).rank - stockNeed(b.lot).rank || b.lot.total_qty - a.lot.total_qty;

export const groupByDay = (entries) => {
  const days = new Map();
  entries.filter((entry) => entry.lot.planned_date).sort((a, b) => a.lot.planned_date.localeCompare(b.lot.planned_date))
    .forEach((entry) => days.set(entry.lot.planned_date, [...(days.get(entry.lot.planned_date) || []), entry]));
  return [...days.entries()].map(([day, list]) => ({ day, entries: list }));
};

// Cuántas piezas de cada color van a cada almacén.
export const lotBreakdown = (members) => {
  const sedes = [...new Set(members.map((card) => card.store_location || '—'))].sort();
  const colors = new Map();
  members.forEach((card) => {
    const sku = String(card.sku || '').toUpperCase();
    const variant = parseVariantSku(sku);
    const row = colors.get(sku) || { sku, label: variant?.colorLabel || card.product_name, swatch: COLOR_SWATCH[variant?.colorCode] || null, qty: 0, done: 0, members: [], bySede: {} };
    const qty = Number(card.required_qty || 0);
    row.qty += qty;
    row.done += Number(card.processed_count || 0);
    row.members.push(card);
    row.bySede[card.store_location || '—'] = (row.bySede[card.store_location || '—'] || 0) + qty;
    colors.set(sku, row);
  });
  return { sedes, rows: [...colors.values()].sort((a, b) => a.label.localeCompare(b.label)) };
};

// Los lotes que todavía no llegan a una estación y pasarán por ella.
export const comingTo = (line, station, limit = 3) => [...line.stations.flatMap((entry) => entry.lots), ...line.queue]
  .filter((entry) => entry.lot.stage !== station && (entry.lot.stage !== 'planificacion' || entry.lot.planned_date))
  .map((entry) => ({ entry, step: entry.steps.find((step) => step.stage === station) }))
  .filter(({ step }) => step)
  .sort((a, b) => a.step.startAt - b.step.startAt)
  .slice(0, limit);

// "hoy 14:00 a 15:30" · "hoy 14:00 a mañana 09:10"
export const spanText = ({ startAt, endAt }, now) => {
  const end = formatWhen(endAt, now);
  return `${formatWhen(startAt, now)} a ${localIso(startAt) === localIso(endAt) ? end.split(' ').pop() : end}`;
};

// Entre qué estaciones se puede arrastrar un lote: la siguiente o la anterior.
export const canDrop = (lot, stage) => Boolean(stage) && (stage === nextStage(lot) || stage === prevStage(lot));
export const stageName = (stage) => STAGE_LABEL[stage] || stage;

// ── Recepción ──
export const arrivals = (cards, city = '') => cards
  .filter((card) => card.stage === 'recepcion' && (!city || card.store_location === city))
  .sort((a, b) => String(a.last_moved_at || a.created_at).localeCompare(String(b.last_moved_at || b.created_at)));

// Lo que saldrá pronto de la planta hacia un almacén (ya en su última estación).
export const onTheWay = (line, city = '') => line.stations.filter((station) => station.key === 'embalado' || station.key === 'pintado').flatMap((station) => station.lots)
  .map((entry) => ({ entry, qty: entry.lot.members.filter((card) => !city || card.store_location === city).reduce((sum, card) => sum + Number(card.required_qty || 0), 0) }))
  .filter(({ qty }) => qty > 0)
  .sort((a, b) => a.entry.finishAt - b.entry.finishAt);

const whole = (value) => (String(value ?? '').trim() === '' ? 0 : Number(value));
// Compara lo contado con lo que venía en camino.
export const checkCount = (form, expected) => {
  const intact = whole(form.intact);
  const damaged = whole(form.damaged);
  if (![intact, damaged].every((n) => Number.isInteger(n) && n >= 0)) return { error: 'Usa números enteros' };
  if (intact + damaged === 0) return { error: 'Anota al menos una pieza' };
  return { intact, damaged, missing: Math.max(0, expected - intact - damaged), extra: Math.max(0, intact + damaged - expected) };
};
export const waitText = (since, now = new Date()) => {
  const hours = since ? Math.floor((now - new Date(since)) / 3600000) : NaN;
  if (!Number.isFinite(hours)) return '';
  if (hours < 1) return 'hace un momento';
  return hours < 24 ? `hace ${hours} h` : `hace ${count(Math.floor(hours / 24), 'día')}`;
};

// ── Costo por lote ──
export const costSummary = (lots) => {
  const priced = lots.filter((lot) => lot.totals.price > 0 && lot.totals.total > 0);
  const pieces = priced.reduce((sum, lot) => sum + lot.qty, 0);
  const margin = priced.reduce((sum, lot) => sum + lot.totals.margin * lot.qty, 0);
  const revenue = priced.reduce((sum, lot) => sum + lot.totals.price * lot.qty, 0);
  return { pieces, marginPct: revenue > 0 ? Math.round((margin / revenue) * 100) : null, losing: priced.filter((lot) => lot.totals.margin < 0).length };
};
