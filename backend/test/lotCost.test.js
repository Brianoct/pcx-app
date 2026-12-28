const test = require('node:test');
const assert = require('node:assert/strict');
const { costRun, groupRuns, stationSummary } = require('../lib/lotCost');

const SCHEDULE = { work_start_minute: 480, work_minutes_per_day: 480, work_days: [1, 2, 3, 4, 5] };
// Lunes 4 ene 2027: 08:00 en Bolivia = 12:00 UTC.
const seg = (stage, from, to, extra = {}) => ({ group_id: 'T9495', stage, card_ids: [1], qty: 100, sku_qty: { T9495N: 100 }, started_at: `2027-01-04T${from}:00Z`, ended_at: to ? `2027-01-04T${to}:00Z` : null, user_name: 'Rosa', ...extra });
const structure = {
  name: 'Tablero 94x95 Negro',
  steps: [
    { step_order: 1, process: 'punzonado', std_minutes: 1, machine_minutes_per_piece: 1, labor_cost_per_unit: 0.4, equipment_cost_per_unit: 0.5, rate_bs_hour: 24, equipment_rate_bs_hour: 30, equipment_name: 'Punzonadora' },
    { step_order: 2, process: 'pintado', std_minutes: 2, machine_minutes_per_piece: 2, labor_cost_per_unit: 0.8, equipment_cost_per_unit: 0.2, rate_bs_hour: 24, equipment_rate_bs_hour: 6, equipment_name: 'Cabina' }
  ],
  materials: [{ material_id: 1, name: 'Plancha', unit_measure: 'm2', unit_cost_bs: 60, waste_pct: 5, qty_per_unit: 1, cost_per_unit: 63 }],
  costing: { computed_cost: 64.9, current_price: 450 }
};

test('agrupa los tramos en lotes: otra vuelta del producto es otro lote', () => {
  const runs = groupRuns([
    seg('pintado', '14:00', '15:00'), seg('punzonado', '12:00', '13:00'),
    // Vuelve a punzonado: lote nuevo.
    seg('punzonado', '16:00', '17:00', { qty: 40, sku_qty: { T9495N: 40 } }),
    seg('corte_laser', '12:00', '12:30', { group_id: 'R25' })
  ]);
  assert.equal(runs.length, 3);
  const first = runs.find((run) => run.group_id === 'T9495' && run.qty === 100);
  assert.deepEqual(first.segments.map((s) => s.stage), ['punzonado', 'pintado']);
  assert.equal(runs.find((run) => run.qty === 40).segments.length, 1);
});

test('costea con el tiempo real y usa el estándar donde no hubo cronómetro', () => {
  // Punzonado: dos tramos, 120 min reales contra 100 estándar. Pintado sin cronómetro.
  const [run] = groupRuns([seg('punzonado', '12:00', '13:00'), seg('punzonado', '13:30', '14:30')]);
  const lot = costRun(run, { T9495N: structure }, SCHEDULE);
  const punz = lot.stations.find((s) => s.stage === 'punzonado');
  assert.deepEqual([punz.real_minutes, punz.std_minutes, punz.variance_pct, punz.sessions], [120, 100, 20, 2]);
  assert.deepEqual([punz.labor_cost, punz.equipment_cost, punz.minutes_per_piece], [48, 60, 1.2]);
  const pint = lot.stations.find((s) => s.stage === 'pintado');
  assert.deepEqual([pint.measured, pint.real_minutes, pint.labor_cost, pint.equipment_cost], [false, null, 80, 20]);
  assert.equal(lot.totals.materials, 6300);
  assert.equal(lot.totals.total, 6300 + 48 + 60 + 80 + 20);
  assert.equal(lot.totals.per_piece, 65.08);
  assert.equal(lot.totals.std_per_piece, 64.9);
  assert.equal(lot.totals.margin, 384.92);
  assert.match(lot.notes.join(' '), /Sin cronómetro en 1 estación/);
  assert.equal(lot.in_progress, true);
});

test('un reloj abierto cuenta hasta ahora y solo en horario de planta', () => {
  const [run] = groupRuns([seg('punzonado', '19:00', null)]);
  // De lunes 15:00 a martes 09:00 hora local: 1 h + 1 h.
  const lot = costRun(run, { T9495N: structure }, SCHEDULE, new Date('2027-01-05T13:00:00Z'));
  assert.equal(lot.stations.find((s) => s.stage === 'punzonado').real_minutes, 120);
});

test('resumen por estación: real contra estándar de lo medido', () => {
  const [run] = groupRuns([seg('punzonado', '12:00', '14:00')]);
  const summary = stationSummary([costRun(run, { T9495N: structure }, SCHEDULE)]);
  assert.deepEqual(summary, [{ stage: 'punzonado', real_minutes: 120, std_minutes: 100, lots: 1, variance_pct: 20 }]);
});
