import { describe, expect, it } from 'vitest';
import { arrivals, byNeed, canDrop, checkCount, comingTo, costSummary, dayText, groupByDay, idleDays, lotBreakdown, lotStatus, nextStage, onTheWay, prevStage, spanText, stockNeed, suggestStart, waitText } from './prodRules';
import { buildLine } from './productionLine';

const TODAY = '2026-12-29';
const card = (id, extra = {}) => ({ id, sku: 'XX10N', product_name: 'Pieza Negro', store_location: 'Cochabamba', stage: 'planificacion', required_qty: 10, processed_count: 0, min_stock: 20, current_stock: 5, process_route: ['planificacion', 'corte_laser', 'pintado', 'embalado', 'recepcion'], ...extra });
const lot = (stage, extra = {}) => ({ stage, route: ['planificacion', 'corte_laser', 'pintado', 'embalado', 'recepcion'], due_date: null, members: [], ...extra });

describe('fechas y estado de un lote', () => {
  it('nombra los días y las horas', () => {
    expect([dayText(TODAY, TODAY), dayText('2026-12-30', TODAY), dayText('2027-01-04', TODAY), dayText('', TODAY)]).toEqual(['hoy', 'mañana', 'lun 4 ene', '']);
    const now = new Date(2026, 11, 29, 9);
    expect(spanText({ startAt: new Date(2026, 11, 29, 10), endAt: new Date(2026, 11, 29, 11, 30) }, now)).toBe('hoy 10:00 a 11:30');
    expect(spanText({ startAt: new Date(2026, 11, 29, 15), endAt: new Date(2026, 11, 30, 8, 5) }, now)).toBe('hoy 15:00 a mañana 08:05');
  });
  it('un atraso manda; el pronóstico solo cuenta con todos los tiempos', () => {
    const entry = (due_date, unknown = 0, due = {}) => ({ lot: lot('pintado', { due_date }), unknown, due });
    expect(lotStatus(entry(null), TODAY).tone).toBe('none');
    expect(lotStatus(entry('2026-12-28'), TODAY)).toEqual({ tone: 'bad', text: 'Atrasado 1 día' });
    expect(lotStatus(entry('2027-01-05', 0, { key: 'late', days: 2 }), TODAY).text).toBe('Llegará 2 días tarde');
    expect(lotStatus(entry('2027-01-05', 1, { key: 'late', days: 2 }), TODAY).tone).toBe('ok');
    expect(lotStatus(entry(TODAY), TODAY).text).toBe('Entrega hoy');
  });
  it('marca lo que lleva dos días o más sin moverse', () => {
    const now = new Date('2026-12-29T12:00:00Z');
    expect(idleDays({ oldest_move: '2026-12-26T10:00:00Z' }, now)).toBe(3);
    expect(idleDays({ oldest_move: '2026-12-28T10:00:00Z' }, now)).toBe(0);
  });
});

describe('mover un lote', () => {
  it('solo a la estación de al lado, y nunca de vuelta a la cola', () => {
    expect([nextStage(lot('pintado')), prevStage(lot('pintado')), prevStage(lot('corte_laser'))]).toEqual(['embalado', 'corte_laser', null]);
    expect(canDrop(lot('pintado'), 'embalado')).toBe(true);
    expect(canDrop(lot('corte_laser'), 'embalado')).toBe(false);
    expect(canDrop(lot('corte_laser'), 'planificacion')).toBe(false);
  });
});

describe('planificación', () => {
  const entries = (cards) => buildLine(cards, null, new Date(2026, 11, 29, 9)).queue;
  it('ordena por lo más corto de stock, igual en la lista y en la cola', () => {
    const queue = entries([card(1, { sku: 'AA10N', product_name: 'Con algo', current_stock: 15, required_qty: 90 }), card(2, { sku: 'BB10N', product_name: 'Sin nada', current_stock: 0 })]);
    expect(queue.map((entry) => entry.lot.display_sku)).toEqual(['BB10N', 'AA10N']);
    expect([...queue].sort(byNeed)).toEqual(queue);
    expect(stockNeed(queue[0].lot)).toMatchObject({ empty: true, text: 'Cochabamba: sin stock' });
    expect(stockNeed(queue[1].lot).text).toBe('Cochabamba: quedan 15 de 20');
  });
  it('sin minutos o con fecha no sugiere; con minutos, nunca antes de hoy', () => {
    const base = { lot: lot('planificacion', { planned_date: null }), unknown: 0, enterAt: new Date(2026, 11, 31, 8) };
    expect(suggestStart(base, TODAY)).toBe('2026-12-31');
    expect(suggestStart({ ...base, enterAt: new Date(2026, 11, 28, 8) }, TODAY)).toBe(TODAY);
    expect(suggestStart({ ...base, unknown: 1 }, TODAY)).toBeNull();
    expect(suggestStart({ ...base, lot: { ...base.lot, planned_date: TODAY } }, TODAY)).toBeNull();
  });
  it('agrupa lo programado por día', () => {
    const entry = (planned_date) => ({ lot: { planned_date } });
    expect(groupByDay([entry('2027-01-02'), entry(null), entry('2026-12-30'), entry('2026-12-30')]).map((d) => [d.day, d.entries.length])).toEqual([['2026-12-30', 2], ['2027-01-02', 1]]);
  });
});

describe('colores, destino y lo que viene', () => {
  it('suma por color y almacén', () => {
    const out = lotBreakdown([card(1), card(2, { store_location: 'Santa Cruz', required_qty: 4, processed_count: 3 }), card(3, { sku: 'XX10R', product_name: 'Pieza Rojo' })]);
    expect(out.sedes).toEqual(['Cochabamba', 'Santa Cruz']);
    expect(out.rows.map((r) => [r.label, r.qty, r.done])).toEqual([['Negro', 14, 3], ['Rojo', 10, 0]]);
  });
  it('una estación ve lo que está antes y lo programado, no lo que no tiene fecha', () => {
    const line = buildLine([card(1, { sku: 'AA10N', product_name: 'En corte', stage: 'corte_laser' }), card(2, { sku: 'BB10N', product_name: 'Sin fecha' }), card(3, { sku: 'CC10N', product_name: 'Programado', planned_date: '2026-12-30' }), card(4, { sku: 'DD10N', product_name: 'Ya aquí', stage: 'pintado' })], null, new Date(2026, 11, 29, 9));
    expect(comingTo(line, 'pintado').map(({ entry }) => entry.lot.display_sku).sort()).toEqual(['AA10N', 'CC10N']);
    expect(onTheWay(line, 'Cochabamba')).toHaveLength(1);
    expect(onTheWay(line, 'Santa Cruz')).toHaveLength(0);
  });
});

describe('recepción', () => {
  it('lista solo lo de su almacén, lo más antiguo primero', () => {
    const cards = [card(1, { stage: 'recepcion', last_moved_at: '2026-12-29T10:00:00Z' }), card(2, { stage: 'recepcion', last_moved_at: '2026-12-28T10:00:00Z' }), card(3, { stage: 'recepcion', store_location: 'Santa Cruz' }), card(4, { stage: 'embalado' })];
    expect(arrivals(cards, 'Cochabamba').map((c) => c.id)).toEqual([2, 1]);
    expect(arrivals(cards)).toHaveLength(3);
  });
  it('compara lo contado con lo que venía', () => {
    expect(checkCount({ intact: '18', damaged: '2' }, 21)).toEqual({ intact: 18, damaged: 2, missing: 1, extra: 0 });
    expect(checkCount({ intact: '25', damaged: '' }, 21)).toMatchObject({ missing: 0, extra: 4 });
    for (const bad of [{ intact: '', damaged: '' }, { intact: '1.5', damaged: '0' }, { intact: '-1', damaged: '3' }]) expect(checkCount(bad, 21).error).toBeTruthy();
  });
  it('dice hace cuánto salió', () => {
    const now = new Date('2026-12-29T12:00:00Z');
    expect([waitText('2026-12-29T11:40:00Z', now), waitText('2026-12-29T07:00:00Z', now), waitText('2026-12-27T07:00:00Z', now), waitText(null, now)]).toEqual(['hace un momento', 'hace 5 h', 'hace 2 días', '']);
  });
});

it('costo: margen ponderado por piezas, sin contar lotes sin precio', () => {
  const row = (qty, price, margin) => ({ qty, totals: { price, margin, total: 1 } });
  expect(costSummary([row(10, 100, 50), row(30, 20, -5), row(99, 0, 0)])).toEqual({ pieces: 40, marginPct: 22, losing: 1 });
  expect(costSummary([])).toEqual({ pieces: 0, marginPct: null, losing: 0 });
});
