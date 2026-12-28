// Análisis de costo por lote (solo Admin).
// Junta lo que ya existe en Estructura (materiales, tarifas de mano de obra,
// costo por hora de equipos, minutos estándar) con el tiempo REAL que el
// cronómetro de estación registró para cada lote.
//
//  - Un «lote» es una vuelta de un producto por la planta: sus tramos de
//    cronómetro seguidos. Empieza otro lote cuando el producto vuelve a una
//    estación anterior o pasan más de 30 días sin actividad.
//  - Por estación: minutos reales × tarifa de mano de obra de esa estación,
//    y × costo por hora del equipo del paso.
//  - Estación de la ruta sin cronómetro: se usa el estándar y queda marcada
//    como estimada, para no dejar el costo corto.
//  - Materiales: lista de materiales de Estructura × piezas, con merma.
const { pool } = require('../db');
const { PRODUCTION_KANBAN_STAGES } = require('./kanban');
const { getProductStructure } = require('./productStructure');
const { loadSchedule, workMinutesBetween } = require('./productionSchedule');

const RUN_GAP_MS = 30 * 86400000;
const round2 = (value) => Number((Number(value) || 0).toFixed(2));

// Agrupa los tramos en lotes. `segments` de cualquier producto, en cualquier orden.
const groupRuns = (segments, stageOrder = PRODUCTION_KANBAN_STAGES) => {
  const byGroup = new Map();
  for (const seg of segments) {
    if (!byGroup.has(seg.group_id)) byGroup.set(seg.group_id, []);
    byGroup.get(seg.group_id).push(seg);
  }
  const runs = [];
  for (const [groupId, list] of byGroup) {
    list.sort((a, b) => new Date(a.started_at) - new Date(b.started_at));
    let current = null;
    let lastIndex = -1;
    let lastTime = 0;
    for (const seg of list) {
      const index = stageOrder.indexOf(seg.stage);
      const started = new Date(seg.started_at).getTime();
      if (!current || index < lastIndex || started - lastTime > RUN_GAP_MS) {
        current = { group_id: groupId, segments: [] };
        runs.push(current);
      }
      current.segments.push(seg);
      lastIndex = index;
      lastTime = new Date(seg.ended_at || seg.started_at).getTime();
    }
  }
  for (const run of runs) {
    const biggest = run.segments.reduce((best, seg) => (Number(seg.qty) > Number(best.qty) ? seg : best), run.segments[0]);
    run.qty = Number(biggest.qty) || 0;
    run.sku_qty = biggest.sku_qty && Object.keys(biggest.sku_qty).length > 0 ? biggest.sku_qty : null;
    run.started_at = run.segments[0].started_at;
    const last = run.segments[run.segments.length - 1];
    run.last_at = last.ended_at || last.started_at;
    run.open = run.segments.some((seg) => !seg.ended_at);
    run.last_stage = last.stage;
    run.id = `${run.group_id}-${new Date(run.started_at).getTime()}`;
  }
  return runs.sort((a, b) => new Date(b.last_at) - new Date(a.last_at));
};

// Costea un lote. `structures`: { SKU: resultado de getProductStructure }.
const costRun = (run, structures, schedule, now = new Date()) => {
  const skuQty = run.sku_qty || {};
  const skus = Object.keys(skuQty).filter((sku) => structures[sku]);
  const qty = skus.reduce((sum, sku) => sum + Number(skuQty[sku] || 0), 0) || run.qty;
  const main = structures[skus[0]] || null;

  // Tiempo real por estación.
  const real = new Map();
  for (const seg of run.segments) {
    const minutes = workMinutesBetween(seg.started_at, seg.ended_at || now, schedule);
    const entry = real.get(seg.stage) || { minutes: 0, sessions: 0, people: new Set() };
    entry.minutes += minutes;
    entry.sessions += 1;
    if (seg.user_name) entry.people.add(seg.user_name);
    real.set(seg.stage, entry);
  }

  // Estándar por estación, sumando cada color con su cantidad.
  const stationMap = new Map();
  for (const sku of skus) {
    const pieces = Number(skuQty[sku] || 0);
    for (const step of structures[sku].steps) {
      const entry = stationMap.get(step.process) || { stage: step.process, order: step.step_order, std_minutes: 0, std_known: false, labor_minutes_std: 0, rate: step.rate_bs_hour, equipment_rate: step.equipment_rate_bs_hour, equipment_name: step.equipment_name, std_labor: 0, std_equipment: 0 };
      if (step.std_minutes !== null) entry.std_known = true;
      entry.std_minutes += pieces * step.machine_minutes_per_piece;
      entry.std_labor += pieces * step.labor_cost_per_unit;
      entry.std_equipment += pieces * step.equipment_cost_per_unit;
      stationMap.set(step.process, entry);
    }
  }
  for (const stage of real.keys()) {
    if (!stationMap.has(stage)) stationMap.set(stage, { stage, order: 99, std_minutes: 0, std_known: false, rate: 0, equipment_rate: null, equipment_name: null, std_labor: 0, std_equipment: 0 });
  }

  const stations = [...stationMap.values()].sort((a, b) => a.order - b.order).map((entry) => {
    const measured = real.get(entry.stage);
    const realMinutes = measured ? measured.minutes : null;
    const labor = measured ? (realMinutes / 60) * Number(entry.rate || 0) : entry.std_labor;
    const equipment = measured ? (realMinutes / 60) * Number(entry.equipment_rate || 0) : entry.std_equipment;
    return {
      stage: entry.stage,
      measured: Boolean(measured),
      real_minutes: measured ? round2(realMinutes) : null,
      std_minutes: entry.std_known ? round2(entry.std_minutes) : null,
      minutes_per_piece: measured && qty > 0 ? round2(realMinutes / qty) : null,
      variance_pct: measured && entry.std_known && entry.std_minutes > 0 ? Math.round(((realMinutes - entry.std_minutes) / entry.std_minutes) * 100) : null,
      rate_bs_hour: round2(entry.rate),
      equipment_rate_bs_hour: entry.equipment_rate === null ? null : round2(entry.equipment_rate),
      equipment_name: entry.equipment_name || null,
      labor_cost: round2(labor),
      equipment_cost: round2(equipment),
      sessions: measured ? measured.sessions : 0,
      people: measured ? [...measured.people] : []
    };
  });

  // Materiales: mismo material en varios colores se suma.
  const materialMap = new Map();
  for (const sku of skus) {
    const pieces = Number(skuQty[sku] || 0);
    for (const m of structures[sku].materials) {
      const entry = materialMap.get(m.material_id) || { name: m.name, unit_measure: m.unit_measure, unit_cost_bs: m.unit_cost_bs, waste_pct: m.waste_pct, qty: 0, cost: 0 };
      entry.qty += pieces * m.qty_per_unit;
      entry.cost += pieces * m.cost_per_unit;
      materialMap.set(m.material_id, entry);
    }
  }
  const materials = [...materialMap.values()].map((m) => ({ ...m, qty: round2(m.qty), cost: round2(m.cost) })).sort((a, b) => b.cost - a.cost);

  const materialsCost = materials.reduce((sum, m) => sum + m.cost, 0);
  const laborCost = stations.reduce((sum, s) => sum + s.labor_cost, 0);
  const equipmentCost = stations.reduce((sum, s) => sum + s.equipment_cost, 0);
  const total = materialsCost + laborCost + equipmentCost;
  const stdTotal = skus.reduce((sum, sku) => sum + Number(skuQty[sku] || 0) * structures[sku].costing.computed_cost, 0);
  const revenue = skus.reduce((sum, sku) => sum + Number(skuQty[sku] || 0) * structures[sku].costing.current_price, 0);
  const perPiece = qty > 0 ? total / qty : 0;
  const price = qty > 0 ? revenue / qty : 0;

  const notes = [];
  if (skus.length === 0) notes.push('No se encontró la estructura del producto: solo se muestran los tiempos.');
  if (materials.length === 0 && skus.length > 0) notes.push('El producto no tiene materiales cargados en Estructura: el costo no incluye material.');
  const estimated = stations.filter((s) => !s.measured);
  if (estimated.length > 0) notes.push(`Sin cronómetro en ${estimated.length} ${estimated.length === 1 ? 'estación' : 'estaciones'}: ahí se usa el estándar.`);
  if (stations.some((s) => s.measured && !s.rate_bs_hour)) notes.push('Hay estaciones sin tarifa de mano de obra: su mano de obra cuenta cero.');
  if (stations.some((s) => s.measured && s.equipment_name && !s.equipment_rate_bs_hour)) notes.push('Hay equipos sin horas por mes: su costo cuenta cero.');

  return {
    id: run.id,
    group_id: run.group_id,
    name: main ? main.name : run.group_id,
    skus: skus.length > 0 ? skus.map((sku) => ({ sku, qty: Number(skuQty[sku] || 0) })) : [],
    qty,
    started_at: run.started_at,
    last_at: run.last_at,
    in_progress: run.open || run.last_stage !== 'embalado',
    last_stage: run.last_stage,
    stations,
    materials,
    totals: {
      materials: round2(materialsCost), labor: round2(laborCost), equipment: round2(equipmentCost), total: round2(total),
      per_piece: round2(perPiece), std_per_piece: qty > 0 ? round2(stdTotal / qty) : 0,
      price: round2(price), margin: round2(price - perPiece), margin_pct: price > 0 ? Math.round(((price - perPiece) / price) * 1000) / 10 : null,
      real_minutes: round2(stations.reduce((sum, s) => sum + (s.real_minutes || 0), 0))
    },
    notes
  };
};

// Dónde se va el tiempo: real contra estándar por estación, solo lo medido.
const stationSummary = (lots) => {
  const map = new Map();
  for (const lot of lots) {
    for (const s of lot.stations) {
      if (!s.measured || s.std_minutes === null || s.std_minutes <= 0) continue;
      const entry = map.get(s.stage) || { stage: s.stage, real_minutes: 0, std_minutes: 0, lots: 0 };
      entry.real_minutes += s.real_minutes;
      entry.std_minutes += s.std_minutes;
      entry.lots += 1;
      map.set(s.stage, entry);
    }
  }
  return [...map.values()].map((entry) => ({
    ...entry, real_minutes: round2(entry.real_minutes), std_minutes: round2(entry.std_minutes),
    variance_pct: Math.round(((entry.real_minutes - entry.std_minutes) / entry.std_minutes) * 100)
  })).sort((a, b) => b.variance_pct - a.variance_pct);
};

const loadLotCosts = async ({ days = 90 } = {}) => {
  const window = Math.min(365, Math.max(7, Number.parseInt(days, 10) || 90));
  const res = await pool.query(
    `SELECT s.id, s.group_id, s.stage, s.card_ids, s.qty, s.sku_qty, s.started_at, s.ended_at,
            COALESCE(NULLIF(u.display_name, ''), SPLIT_PART(u.email, '@', 1)) AS user_name
     FROM production_work_segments s
     LEFT JOIN users u ON u.id = s.user_id
     WHERE s.started_at > NOW() - ($1::int * INTERVAL '1 day')
     ORDER BY s.started_at`,
    [window]
  );
  const runs = groupRuns(res.rows);
  // Tramos viejos sin desglose por SKU: se toma el SKU de sus tarjetas.
  const orphanIds = [...new Set(runs.filter((run) => !run.sku_qty).flatMap((run) => run.segments[0].card_ids.map(Number)))];
  if (orphanIds.length > 0) {
    const cards = await pool.query('SELECT id, sku FROM production_kanban_cards WHERE id = ANY($1::bigint[])', [orphanIds]);
    const skuById = new Map(cards.rows.map((row) => [Number(row.id), String(row.sku).toUpperCase()]));
    for (const run of runs.filter((r) => !r.sku_qty)) {
      const sku = skuById.get(Number(run.segments[0].card_ids[0]));
      if (sku) run.sku_qty = { [sku]: run.qty };
    }
  }
  const skus = [...new Set(runs.flatMap((run) => Object.keys(run.sku_qty || {})))];
  const structures = {};
  for (const sku of skus) {
    try { structures[sku] = await getProductStructure(sku); } catch { /* producto borrado: sin estructura */ }
  }
  const schedule = await loadSchedule();
  const lots = runs.map((run) => costRun(run, structures, schedule));
  return { days: window, lots, stations: stationSummary(lots) };
};

module.exports = { costRun, groupRuns, loadLotCosts, stationSummary };
