import { describe, expect, it } from 'vitest';
import { assignLanes, boardRange, boliviaNow, missingTypes, nextSlot, placePending, shiftDate, splitTeam, tasksOf, timeOptions } from './dayPlanRules';

const task = (id, start, end, more = {}) => ({ id, user_id: 1, start_minute: start * 60, end_minute: end * 60, task_type: 'tarea', participants: [], ...more });

describe('plan del día', () => {
  it('hoy y la hora son los de Bolivia', () => {
    expect(boliviaNow(new Date('2026-12-30T02:30:00Z'))).toEqual({ date: '2026-12-29', minute: 22 * 60 + 30 });
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('propone el primer hueco libre', () => {
    expect(nextSlot([])).toEqual({ start: 480, end: 540 });
    expect(nextSlot([task(1, 8, 9), task(2, 9.5, 11)], 480)).toEqual({ start: 660, end: 720 });
    expect(nextSlot([task(1, 8, 9), task(2, 10, 11)], 480)).toEqual({ start: 540, end: 600 });
    expect(nextSlot([], 10 * 60 + 5)).toEqual({ start: 630, end: 690 });
    // Un bloque corto dentro de uno largo no adelanta el hueco.
    expect(nextSlot([task(1, 8, 12), task(2, 9, 10)], 480).start).toBe(720);
    // Tarde en la noche: cae al final de la jornada, nunca fuera.
    expect(nextSlot([], 22 * 60)).toEqual({ start: 1080, end: 1140 });
  });

  it('pasa los pendientes a hoy sin encimarlos', () => {
    const placed = placePending([task(7, 15, 16), task(8, 9, 11)], [task(1, 8, 9)], 480);
    expect(placed).toEqual([{ id: 7, start_minute: 540, end_minute: 600 }, { id: 8, start_minute: 600, end_minute: 720 }]);
  });

  it('el selector incluye el cuarto de hora que dejó el arrastre', () => {
    expect(timeOptions(480, 540, 495)).toEqual([480, 495, 510, 540]);
    expect(timeOptions(495, 540)).toEqual([510, 540]);
  });

  it('el tablero se estira si hay algo fuera de la jornada', () => {
    expect(boardRange([])).toEqual({ from: 480, to: 1080 });
    expect(boardRange([task(1, 6.5, 7), task(2, 18, 20.25)])).toEqual({ from: 360, to: 1260 });
  });

  it('solo comparten ancho los bloques que se cruzan', () => {
    const lanes = assignLanes([task(1, 8, 10), task(2, 9, 11), task(3, 11, 12), task(4, 14, 15)]);
    expect(lanes.map((t) => [t.id, t.lane, t.laneCount])).toEqual([[1, 0, 2], [2, 1, 2], [3, 0, 1], [4, 0, 1]]);
  });

  it('mis bloques incluyen los de grupo; quien no planificó queda aparte', () => {
    const tasks = [task(1, 9, 10), task(2, 8, 9, { user_id: 2, participants: [{ id: 1, name: 'Yo' }] })];
    expect(tasksOf(tasks, 1).map((t) => t.id)).toEqual([2, 1]);
    const team = [{ id: 3, name: 'Beto' }, { id: 2, name: 'Zoe' }, { id: 1, name: 'Yo' }];
    const split = splitTeam(team, tasks, 1);
    expect(split.columns.map((m) => m.id)).toEqual([1, 2]);
    expect(split.missing.map((m) => m.id)).toEqual([3]);
    expect(split.planned).toBe(2);
    expect(missingTypes([task(1, 8, 9, { task_type: '3s' })]).map((t) => t.key)).toEqual(['mejora']);
  });
});
