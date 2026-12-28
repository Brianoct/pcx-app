const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_SCHEDULE, normalizeOrder, normalizeSchedule, parseWorkDays } = require('../lib/productionSchedule');

test('horario: completa con lo actual y rechaza lo imposible', () => {
  assert.deepEqual(normalizeSchedule({ work_minutes_per_day: 540 }), { work_start_minute: 480, work_minutes_per_day: 540, work_days: [1, 2, 3, 4, 5] });
  assert.deepEqual(normalizeSchedule({ work_days: '6,1,1,9' }, DEFAULT_SCHEDULE).work_days, [1, 6]);
  for (const bad of [{ work_start_minute: -5 }, { work_minutes_per_day: 30 }, { work_start_minute: 1200, work_minutes_per_day: 480 }, { work_days: [] }, { work_days: 'x' }]) {
    assert.throws(() => normalizeSchedule(bad), (err) => err.statusCode === 400, JSON.stringify(bad));
  }
  assert.deepEqual(parseWorkDays('7, 2,2,0'), [2, 7]);
});

test('orden: cada lote lleva una posición y todas sus tarjetas la comparten', () => {
  assert.deepEqual(normalizeOrder([[5, 6], 9, ['3']]), [{ id: 5, position: 1 }, { id: 6, position: 1 }, { id: 9, position: 2 }, { id: 3, position: 3 }]);
  for (const bad of [null, [], [[1], [1]], [[0]], [['a']], [[]]]) {
    assert.throws(() => normalizeOrder(bad), (err) => err.statusCode === 400, JSON.stringify(bad));
  }
});

test('minutos de trabajo: solo cuenta el horario de planta en hora de Bolivia', () => {
  const { workMinutesBetween } = require('../lib/productionSchedule');
  // Lunes 4 ene 2027. 08:00 en Bolivia = 12:00 UTC.
  assert.equal(workMinutesBetween('2027-01-04T13:00:00Z', '2027-01-04T14:30:00Z', DEFAULT_SCHEDULE), 90);
  // Cronómetro olvidado de lunes 15:00 a martes 09:00 (hora local): 1 h + 1 h.
  assert.equal(workMinutesBetween('2027-01-04T19:00:00Z', '2027-01-05T13:00:00Z', DEFAULT_SCHEDULE), 120);
  // Fin de semana entero no suma.
  assert.equal(workMinutesBetween('2027-01-02T12:00:00Z', '2027-01-03T22:00:00Z', DEFAULT_SCHEDULE), 0);
  assert.equal(workMinutesBetween('2027-01-04T14:00:00Z', '2027-01-04T13:00:00Z', DEFAULT_SCHEDULE), 0);
});

test('cronómetro: suma los tramos de la estación actual y marca el que corre', () => {
  const { summarizeWork } = require('../lib/productionWork');
  const cards = [{ id: 7, stage: 'pintado', last_moved_at: '2027-01-04T12:00:00Z' }, { id: 8, stage: 'lavado', last_moved_at: '2027-01-04T12:00:00Z' }];
  const segments = [
    { stage: 'pintado', card_ids: ['7'], started_at: '2027-01-04T13:00:00Z', ended_at: '2027-01-04T13:40:00Z' },
    { stage: 'pintado', card_ids: ['7'], started_at: '2027-01-04T14:00:00Z', ended_at: null, user_name: 'Rosa' },
    // Otra estación y una vuelta anterior del mismo producto: no cuentan.
    { stage: 'lavado', card_ids: ['7'], started_at: '2027-01-04T12:10:00Z', ended_at: '2027-01-04T12:40:00Z' },
    { stage: 'pintado', card_ids: ['7'], started_at: '2026-12-01T13:00:00Z', ended_at: '2026-12-01T15:00:00Z' }
  ];
  const work = summarizeWork(cards, segments, DEFAULT_SCHEDULE);
  assert.deepEqual(work.get(7), { worked_minutes: 40, running_since: '2027-01-04T14:00:00Z', running_by: 'Rosa' });
  assert.equal(work.has(8), false);
});
