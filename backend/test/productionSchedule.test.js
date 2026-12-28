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
