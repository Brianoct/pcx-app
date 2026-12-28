import { describe, expect, it } from 'vitest';
import { addWorkMinutes, buildLine, formatLoad, formatTimer, formatWhen, lotWorkedMinutes, moveItem, workMinutesBetween } from './productionLine';

const SCHEDULE = { work_start_minute: 480, work_minutes_per_day: 480, work_days: [1, 2, 3, 4, 5] };
const at = (text) => new Date(text);
// Martes 29 dic 2026, 10:00.
const NOW = at('2026-12-29T10:00:00');
const route = ['planificacion', 'corte_laser', 'plegado', 'pintado', 'embalado', 'recepcion'];
const card = (id, sku, stage, qty, extra = {}) => ({
  id, sku, product_name: `Producto ${sku}`, store_location: 'Cochabamba', required_qty: qty, processed_count: 0, stage, route,
  std_minutes: { corte_laser: 1, plegado: 0.5, pintado: 2, embalado: 0.5 }, queue_position: null, ...extra
});

describe('horario de planta', () => {
  it('suma minutos solo dentro de la jornada y salta noches y fines de semana', () => {
    expect(addWorkMinutes(NOW, 60, SCHEDULE)).toEqual(at('2026-12-29T11:00:00'));
    // Quedan 6 h hoy; 7 h terminan mañana a las 09:00.
    expect(addWorkMinutes(NOW, 420, SCHEDULE)).toEqual(at('2026-12-30T09:00:00'));
    // Viernes 15:00 + 2 h = lunes 09:00.
    expect(addWorkMinutes(at('2027-01-01T15:00:00'), 120, SCHEDULE)).toEqual(at('2027-01-04T09:00:00'));
    // Fuera de horario arranca en la siguiente jornada.
    expect(addWorkMinutes(at('2026-12-29T20:00:00'), 30, SCHEDULE)).toEqual(at('2026-12-30T08:30:00'));
  });
  it('cuenta los minutos de trabajo hasta una fecha', () => {
    expect(workMinutesBetween(NOW, at('2026-12-30T00:00:00'), SCHEDULE)).toBe(360);
    expect(workMinutesBetween(NOW, at('2026-12-31T00:00:00'), SCHEDULE)).toBe(840);
    expect(workMinutesBetween(NOW, at('2026-12-28T00:00:00'), SCHEDULE)).toBe(0);
  });
});

describe('línea de producción', () => {
  it('calcula la carga de cada estación y cuándo queda libre', () => {
    const line = buildLine([card(1, 'A1N', 'corte_laser', 60), card(2, 'B1N', 'corte_laser', 30, { queue_position: 1 })], SCHEDULE, NOW);
    const laser = line.stations.find((s) => s.key === 'corte_laser');
    // El ordenado a mano va primero.
    expect(laser.lots.map((e) => e.lot.group_id)).toEqual(['B1', 'A1']);
    expect(laser.loadMinutes).toBe(90);
    expect(laser.freeAt).toEqual(at('2026-12-29T11:30:00'));
    expect(line.kpis.inPlant).toBe(2);
    expect(line.kpis.bottleneck.key).toBe('corte_laser');
  });
  it('un lote espera a que la estación siguiente se libere', () => {
    // A está pintando 120 min; B sale del láser en 30 min pero plegado está libre.
    const line = buildLine([card(1, 'A1N', 'pintado', 60), card(2, 'B1N', 'corte_laser', 30)], SCHEDULE, NOW);
    const b = line.stations.find((s) => s.key === 'corte_laser').lots[0];
    const steps = Object.fromEntries(b.steps.map((s) => [s.stage, s]));
    expect(steps.plegado.start).toBe(30);
    expect(steps.plegado.end).toBe(45);
    // Pintado ocupado hasta el minuto 120.
    expect(steps.pintado.start).toBe(120);
    expect(steps.pintado.end).toBe(180);
    expect(b.finishAt).toEqual(at('2026-12-29T13:15:00'));
  });
  it('descuenta las piezas ya hechas en la estación actual', () => {
    const line = buildLine([card(1, 'A1N', 'pintado', 60, { processed_count: 30 })], SCHEDULE, NOW);
    expect(line.stations.find((s) => s.key === 'pintado').loadMinutes).toBe(60);
  });
  it('con cronómetro, lo que falta es el estándar menos lo trabajado', () => {
    // Estándar en pintado: 60 pzs × 2 = 120 min. Trabajó 50 y corre hace 10.
    const work = { worked_minutes: 50, running_since: '2026-12-29T09:50:00' };
    const line = buildLine([card(1, 'A1N', 'pintado', 60, { work })], SCHEDULE, NOW);
    const entry = line.stations.find((s) => s.key === 'pintado').lots[0];
    expect(lotWorkedMinutes(entry.lot, SCHEDULE, NOW)).toBe(60);
    expect(entry.here.minutes).toBe(60);
    expect(entry.here.standard).toBe(120);
    // Pasado del estándar: no queda tiempo negativo.
    const late = buildLine([card(1, 'A1N', 'pintado', 60, { work: { worked_minutes: 200, running_since: null } })], SCHEDULE, NOW);
    expect(late.stations.find((s) => s.key === 'pintado').lots[0].here.minutes).toBe(0);
    expect(formatTimer(75.5)).toBe('01:15:30');
  });
  it('la cola entra en su orden, respeta la fecha de inicio y avisa si llega tarde', () => {
    const line = buildLine([
      card(1, 'A1N', 'planificacion', 60, { queue_position: 2, due_date: '2026-12-29' }),
      card(2, 'B1N', 'planificacion', 60, { queue_position: 1, planned_date: '2026-12-30', due_date: '2027-01-08' })
    ], SCHEDULE, NOW);
    expect(line.queue.map((e) => e.lot.group_id)).toEqual(['B1', 'A1']);
    expect(line.queue[0].enterAt).toEqual(at('2026-12-30T08:00:00'));
    expect(line.queue[0].due.key).toBe('ok');
    // A va detrás de B en cada estación: termina después de su entrega.
    expect(line.queue[1].due.key).toBe('late');
    expect(line.kpis.inQueue).toBe(2);
  });
  it('marca como incompleto el lote sin minutos estándar', () => {
    const line = buildLine([card(1, 'A1N', 'corte_laser', 10, { std_minutes: { corte_laser: 1 } })], SCHEDULE, NOW);
    expect(line.stations.find((s) => s.key === 'corte_laser').lots[0].unknown).toBe(3);
    expect(line.kpis.missing).toBe(1);
  });
});

describe('formatos', () => {
  it('carga y momento', () => {
    expect(formatLoad(130)).toBe('2 h 10');
    expect(formatLoad(120)).toBe('2 h');
    expect(formatLoad(40)).toBe('40 min');
    expect(formatWhen(at('2026-12-29T13:40:00'), NOW)).toBe('hoy 13:40');
    expect(formatWhen(at('2026-12-30T09:05:00'), NOW)).toBe('mañana 09:05');
    expect(formatWhen(at('2026-12-31T15:30:00'), NOW)).toBe('jue 31, 15:30');
    expect(formatWhen(at('2026-12-31T15:30:00'), NOW, { time: false })).toBe('jue 31');
  });
  it('mover un elemento no cambia la lista original', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(list, 0, 5)).toBe(list);
    expect(list).toEqual(['a', 'b', 'c']);
  });
});
