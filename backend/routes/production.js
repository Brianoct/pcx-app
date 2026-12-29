const express = require('express');
const { pool } = require('../db');
const { authenticateToken, requireRole } = require('../lib/authMiddleware');
const { getProductionKanbanAccessScope, resolveInventoryScopeByCity } = require('../lib/inventory');
const { PRODUCTION_KANBAN_STAGES, cardsShareVariantGroup, getRouteStagesForSku, mapProductionKanbanCardRow, normalizeProductionKanbanStage, normalizeProductionStartProcess, replaceProductProcessSteps, syncProductionKanbanFromInventory } = require('../lib/kanban');
const { validateProductSku } = require('../lib/products');
const { getProductStructure, loadProcessRates, loadProductionSettings, saveProcessRates, saveProductStructure, saveProductionSettings } = require('../lib/productStructure');
const { loadMeasuredMinutesBySku, loadStandardMinutesBySku } = require('../lib/productionTimes');
const { countPendingTasksByCard, getVarianceReport, listCardTasks, maybeCreateSamplingTasks, resolveTask } = require('../lib/productionSampling');
const { ensureQcProductSettingsSeeded } = require('../lib/qc');
const { loadSchedule, normalizeOrder, saveSchedule } = require('../lib/productionSchedule');
const { loadLotCosts } = require('../lib/lotCost');
const { STATION_STAGES, loadWorkByCard, startWork, stopWork } = require('../lib/productionWork');
const { parseVariantSku } = require('../lib/kanban');
const { STALE_LOT, cardsToApprove, lockCards, shareProgress } = require('../lib/productionMoves');
const { sanitizePanelAccess } = require('../lib/rbac');
const { loadUserContext } = require('../lib/users');
const { createHttpError } = require('../lib/util');

const router = express.Router();

// Planning cards whose tentative date arrived (America/La_Paz) enter the
// board automatically: quantity freezes and the lote moves to its first route
// stage. Grouped by SKU so mother cards activate complete.
const activateDueProductionCards = async (userId) => {
  const dueRes = await pool.query(
    `SELECT id, sku, product_name, store_location, required_qty, processed_count, qty_frozen, stage, start_process
     FROM production_kanban_cards
     WHERE is_active = TRUE
       AND source = 'min_stock'
       AND stage = 'planificacion'
       AND planned_date IS NOT NULL
       AND planned_date <= (NOW() AT TIME ZONE 'America/La_Paz')::date`
  );
  if (dueRes.rowCount === 0) return false;
  const bySku = new Map();
  for (const card of dueRes.rows) {
    const sku = String(card.sku || '').toUpperCase();
    if (!bySku.has(sku)) bySku.set(sku, []);
    bySku.get(sku).push(card);
  }
  for (const [sku, cards] of bySku) {
    const route = await getRouteStagesForSku(sku, cards[0].start_process || 'corte_laser');
    const nextStage = route[route.indexOf('planificacion') + 1] || route[1];
    if (!nextStage || nextStage === 'planificacion') continue;
    await moveCardsToStage({ cards, nextStage, userId });
  }
  return true;
};

router.get('/api/production/kanban', authenticateToken, requireRole(['Produccion', 'Almacen Lider', 'Almacen', 'Admin']), async (req, res) => {
  try {
    const userContext = await loadUserContext(req.user.id);
    if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
    const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
    const kanbanScope = getProductionKanbanAccessScope(userContext, access);
    if (kanbanScope.error) return res.status(403).json({ error: kanbanScope.error });

    let cards = await syncProductionKanbanFromInventory();
    if (await activateDueProductionCards(req.user.id)) {
      cards = await syncProductionKanbanFromInventory();
    }
    const pendingTasks = await countPendingTasksByCard(cards.map((card) => card.id));
    // Tiempos por proceso (min/pza): estándar de la estructura y mediana
    // medida en el tablero. Con ellos la tarjeta estima cuánto trabajo queda.
    const skus = cards.map((card) => card.sku);
    const [stdBySku, measuredBySku] = await Promise.all([loadStandardMinutesBySku(skus), loadMeasuredMinutesBySku(skus)]);
    for (const card of cards) {
      card.pending_tasks = pendingTasks.get(card.id) || 0;
      card.std_minutes = stdBySku[card.sku] || {};
      card.measured_minutes = measuredBySku[card.sku] || {};
    }
    await attachStageDistributions(cards);
    // Cronómetro: minutos ya trabajados en la estación actual y si corre ahora.
    const schedule = await loadSchedule();
    const workByCard = await loadWorkByCard(cards, schedule);
    for (const card of cards) card.work = workByCard.get(Number(card.id)) || null;
    const totalRequired = cards.reduce((sum, card) => sum + Number(card.required_qty || 0), 0);
    const byStage = Object.fromEntries(PRODUCTION_KANBAN_STAGES.map((stage) => [stage, 0]));
    for (const card of cards) {
      byStage[card.stage] = (byStage[card.stage] || 0) + 1;
    }

    res.json({
      stages: PRODUCTION_KANBAN_STAGES,
      schedule,
      cards,
      summary: {
        cards_count: cards.length,
        total_required_qty: totalRequired,
        by_stage: byStage
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo cargar kanban de producción' });
  }
});

const ensureKanbanAccess = async (req, res) => {
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) {
    res.status(401).json({ error: 'Usuario no encontrado' });
    return null;
  }
  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
  const kanbanScope = getProductionKanbanAccessScope(userContext, access);
  if (kanbanScope.error) {
    res.status(403).json({ error: kanbanScope.error });
    return null;
  }
  return userContext;
};

const loadActiveCards = async (cardIds) => {
  const ids = [...new Set((Array.isArray(cardIds) ? cardIds : [])
    .map((id) => Number.parseInt(id, 10))
    .filter((id) => Number.isInteger(id) && id > 0))];
  if (ids.length === 0) return [];
  const result = await pool.query(
    `SELECT id, sku, product_name, store_location, required_qty, processed_count, qty_frozen, stage, start_process, last_moved_at
     FROM production_kanban_cards
     WHERE id = ANY($1::bigint[])
       AND is_active = TRUE
       AND source = 'min_stock'`,
    [ids]
  );
  return result.rows;
};

// Adjunta a cada tarjeta su distribución de piezas por etapa (stage_qty).
// Tarjetas en fabricación que aún no tienen filas (activadas antes de esta
// función) se siembran con todas sus piezas en la etapa actual.
const attachStageDistributions = async (cards) => {
  for (const card of cards) card.stage_qty = {};
  const eligible = cards.filter((card) => card.stage && card.stage !== 'planificacion');
  if (eligible.length === 0) return;
  const res = await pool.query(
    `SELECT card_id, stage, qty
     FROM production_kanban_stage_qty
     WHERE card_id = ANY($1::int[])`,
    [eligible.map((card) => card.id)]
  );
  const byCard = new Map();
  for (const row of res.rows) {
    const cardId = Number(row.card_id);
    if (!byCard.has(cardId)) byCard.set(cardId, {});
    if (Number(row.qty) > 0) byCard.get(cardId)[row.stage] = Number(row.qty);
  }
  for (const card of eligible) {
    let dist = byCard.get(Number(card.id)) || {};
    const total = Object.values(dist).reduce((sum, qty) => sum + qty, 0);
    if (total === 0 && Number(card.required_qty || 0) > 0) {
      await pool.query(
        `INSERT INTO production_kanban_stage_qty (card_id, stage, qty)
         VALUES ($1, $2, $3)
         ON CONFLICT (card_id, stage) DO UPDATE SET qty = EXCLUDED.qty, updated_at = NOW()`,
        [card.id, card.stage, Number(card.required_qty || 0)]
      );
      dist = { [card.stage]: Number(card.required_qty || 0) };
    }
    card.stage_qty = dist;
  }
};

// Moves one or many cards (the board's "mother card" = all sede cards of one
// SKU in the same stage) in a single transaction. Leaving Planificación
// freezes the quantity: from then on it is a fixed production order.
// Entrar a Embalado registra el lote como aprobado en quality_control_records
// (sin paso visible de calidad — el registro alimenta las comisiones de QC).
// `undo` deshace un toque equivocado: el lote vuelve y conserva la hora en que
// entró a esa estación, así su cronómetro sigue donde estaba.
const moveCardsToStage = async ({ cards: requested, nextStage, userId, fromStage = null, undo = false }) => {
  if (nextStage === 'embalado') await ensureQcProductSettingsSeeded();
  const client = await pool.connect();
  const movedCards = [];
  let cards = requested;
  try {
    await client.query('BEGIN');
    cards = await lockCards(client, requested.map((card) => card.id), fromStage);
    const enteringEmbalado = nextStage === 'embalado' ? await cardsToApprove(client, cards.filter((card) => card.stage !== 'embalado')) : [];
    if (enteringEmbalado.length > 0) {
      // Un registro 'passed' por SKU (color): mover el lote a embalar ES
      // aprobarlo, igual que en el flujo de conteo anterior.
      const bySku = new Map();
      for (const card of enteringEmbalado) {
        const sku = String(card.sku || '').toUpperCase();
        if (!bySku.has(sku)) bySku.set(sku, { qty: 0, name: String(card.product_name || sku).trim() || sku });
        bySku.get(sku).qty += Number(card.required_qty || 0);
      }
      for (const [sku, info] of bySku.entries()) {
        if (info.qty <= 0) continue;
        await client.query(
          `INSERT INTO quality_control_records (user_id, sku, product_name, quantity, result)
           VALUES ($1, $2, $3, $4, 'passed')`,
          [userId, sku, info.name, info.qty]
        );
      }
    }
    // Cambiar de estación detiene el cronómetro del lote.
    await stopWork(cards.filter((card) => card.stage !== nextStage).map((card) => card.id), 'moved', client);
    for (const card of cards) {
      const leavingPlanning = card.stage === 'planificacion' && nextStage !== 'planificacion';
      const updatedRes = await client.query(
        `UPDATE production_kanban_cards
         SET stage = $2,
             qty_frozen = CASE WHEN $3 THEN TRUE WHEN $2 = 'planificacion' THEN FALSE ELSE qty_frozen END,
             planned_date = CASE WHEN $2 = 'planificacion' AND planned_date <= (NOW() AT TIME ZONE 'America/La_Paz')::date THEN NULL ELSE planned_date END,
             processed_count = CASE WHEN stage IS DISTINCT FROM $2 THEN 0 ELSE processed_count END,
             queue_position = CASE WHEN stage IS DISTINCT FROM $2 THEN NULL ELSE queue_position END,
             last_moved_at = CASE WHEN $4 THEN COALESCE((SELECT MAX(e.moved_at) FROM production_stage_events e WHERE e.card_id = $1 AND e.to_stage = $2), NOW()) ELSE NOW() END,
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, sku, product_name, store_location, current_stock, min_stock, required_qty,
                   processed_count, qty_frozen, start_process, stage, source, planned_date, due_date, queue_position, last_moved_at, created_at, updated_at`,
        [card.id, nextStage, leavingPlanning, undo]
      );
      movedCards.push(updatedRes.rows[0]);
      // Movimiento de lote completo: la distribución pieza-a-etapa se
      // reinicia con todas las piezas en la nueva etapa (o vacía si vuelve a
      // planificación, donde la cantidad sigue fluida).
      await client.query('DELETE FROM production_kanban_stage_qty WHERE card_id = $1', [card.id]);
      if (nextStage !== 'planificacion') {
        await client.query(
          `INSERT INTO production_kanban_stage_qty (card_id, stage, qty)
           VALUES ($1, $2, $3)
           ON CONFLICT (card_id, stage) DO UPDATE SET qty = EXCLUDED.qty, updated_at = NOW()`,
          [card.id, nextStage, Number(card.required_qty || 0)]
        );
      }
      if (card.stage !== nextStage) {
        // Movement log: durations per stage feed cost/throughput baselines.
        await client.query(
          `INSERT INTO production_stage_events (card_id, sku, store_location, from_stage, to_stage, qty, moved_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [card.id, String(card.sku || '').toUpperCase(), card.store_location, card.stage || null, nextStage, Number(card.required_qty || 0), userId]
        );
      }
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  // Random measurement task, once per batch move (the batch is physically one
  // production run) — evaluated on the largest member.
  const biggest = [...cards].sort((a, b) => Number(b.required_qty || 0) - Number(a.required_qty || 0))[0];
  if (biggest && biggest.stage !== nextStage && !undo) {
    await maybeCreateSamplingTasks({
      cardId: biggest.id,
      sku: biggest.sku,
      storeLocation: biggest.store_location,
      process: nextStage,
      batchQty: cards.reduce((sum, card) => sum + Number(card.required_qty || 0), 0)
    });
  }
  return movedCards;
};

const validateStageMove = async ({ cards, nextStage }) => {
  if (cards.length === 0) return 'Tarjetas no encontradas o inactivas';
  if (!cardsShareVariantGroup(cards)) return 'Todas las tarjetas del lote deben ser del mismo producto o variantes de color del mismo';
  const first = cards[0];
  const allowedStages = await getRouteStagesForSku(first.sku, first.start_process || 'corte_laser');
  if (!allowedStages.includes(nextStage)) {
    return `La etapa ${nextStage} no aplica para este producto (${first.start_process || 'corte_laser'})`;
  }
  return null;
};

router.patch('/api/production/kanban/cards/:id/stage', authenticateToken, requireRole(['Produccion', 'Almacen Lider', 'Almacen', 'Admin']), async (req, res) => {
  try {
    if (!(await ensureKanbanAccess(req, res))) return;
    const nextStage = normalizeProductionKanbanStage(req.body?.stage || '');
    if (!nextStage) return res.status(400).json({ error: 'Etapa inválida' });
    const cards = await loadActiveCards([req.params.id]);
    const problem = await validateStageMove({ cards, nextStage });
    if (problem) return res.status(cards.length === 0 ? 404 : 400).json({ error: problem });
    const moved = await moveCardsToStage({ cards, nextStage, userId: req.user.id });
    res.json({ message: 'Etapa actualizada', card: mapProductionKanbanCardRow(moved[0]) });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudo actualizar etapa de la tarjeta' });
  }
});

// Mother-card move: all sede cards of the same SKU travel together.
router.patch('/api/production/kanban/batch-stage', authenticateToken, requireRole(['Produccion', 'Almacen Lider', 'Almacen', 'Admin']), async (req, res) => {
  try {
    if (!(await ensureKanbanAccess(req, res))) return;
    const nextStage = normalizeProductionKanbanStage(req.body?.stage || '');
    if (!nextStage) return res.status(400).json({ error: 'Etapa inválida' });
    const cards = await loadActiveCards(req.body?.card_ids);
    const problem = await validateStageMove({ cards, nextStage });
    if (problem) return res.status(cards.length === 0 ? 404 : 400).json({ error: problem });
    const fromStage = normalizeProductionKanbanStage(req.body?.from_stage || '') || null;
    const moved = await moveCardsToStage({ cards, nextStage, userId: req.user.id, fromStage, undo: req.body?.undo === true });
    res.json({ message: 'Etapa actualizada', cards: moved.map((row) => mapProductionKanbanCardRow(row)) });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudo mover el lote' });
  }
});

// Orden de producción: Producción arrastra los lotes en la cola o dentro de
// una estación. Llega la lista completa de esa columna, lote por lote (cada
// lote con todas sus tarjetas), y se guarda la posición de cada uno.
router.patch('/api/production/kanban/order', authenticateToken, requireRole(['Produccion', 'Almacen Lider', 'Almacen', 'Admin']), async (req, res) => {
  try {
    if (!(await ensureKanbanAccess(req, res))) return;
    const order = normalizeOrder(req.body?.lots);
    const cards = await loadActiveCards(order.map((entry) => entry.id));
    if (cards.length !== order.length) return res.status(409).json({ error: 'La lista cambió. Recarga y vuelve a ordenar.' });
    if (new Set(cards.map((card) => card.stage)).size > 1) return res.status(400).json({ error: 'Se ordena una sola estación a la vez' });
    await pool.query(
      `UPDATE production_kanban_cards AS c
       SET queue_position = o.position, updated_at = NOW()
       FROM UNNEST($1::bigint[], $2::int[]) AS o(id, position)
       WHERE c.id = o.id`,
      [order.map((entry) => entry.id), order.map((entry) => entry.position)]
    );
    res.json({ message: 'Orden guardado' });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudo guardar el orden' });
  }
});

// Cronómetro de estación: el operario empieza o pausa el trabajo de un lote.
// «Terminar» es mover el lote a la siguiente etapa (batch-stage), que también
// detiene el cronómetro.
const workAction = (action) => async (req, res) => {
  try {
    if (!(await ensureKanbanAccess(req, res))) return;
    const cards = await loadActiveCards(req.body?.card_ids);
    if (cards.length === 0) return res.status(404).json({ error: 'Lote no encontrado o ya no está activo' });
    if (!cardsShareVariantGroup(cards)) return res.status(400).json({ error: 'El cronómetro va por lote de un solo producto' });
    if (new Set(cards.map((card) => card.stage)).size > 1 || !STATION_STAGES.has(cards[0].stage)) {
      return res.status(400).json({ error: 'El lote no está en una estación de trabajo' });
    }
    if (action === 'start') {
      const sku = String(cards[0].sku || '').toUpperCase();
      await startWork({ cards, groupId: parseVariantSku(sku)?.base || sku, userId: req.user.id });
    } else {
      await stopWork(cards.map((card) => card.id), 'pause');
    }
    const work = await loadWorkByCard(cards.map((card) => ({ ...card, last_moved_at: card.last_moved_at })), await loadSchedule());
    res.json({ message: action === 'start' ? 'Trabajo iniciado' : 'Trabajo en pausa', work: Object.fromEntries(work) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo registrar el tiempo' });
  }
};
router.post('/api/production/work/start', authenticateToken, requireRole(['Produccion', 'Almacen Lider', 'Almacen', 'Admin']), workAction('start'));
router.post('/api/production/work/pause', authenticateToken, requireRole(['Produccion', 'Almacen Lider', 'Almacen', 'Admin']), workAction('pause'));

// Horario de planta: lo define Admin. Con él se calculan las horas de término.
router.patch('/api/production/schedule', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    res.json({ schedule: await saveSchedule(req.body || {}, req.user.id) });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudo guardar el horario' });
  }
});

// Tentative production date, set from the Planificación page. NULL = the
// lote keeps accumulating indefinitely; a date = it enters the board (and
// freezes) the day the date arrives in America/La_Paz.
router.patch('/api/production/kanban/batch-planned-date', authenticateToken, requireRole(['Produccion', 'Almacen Lider', 'Almacen', 'Admin']), async (req, res) => {
  try {
    if (!(await ensureKanbanAccess(req, res))) return;
    const raw = req.body?.planned_date;
    let plannedDate = null;
    if (raw !== null && raw !== undefined && raw !== '') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(raw))) {
        return res.status(400).json({ error: 'Fecha inválida. Usa formato AAAA-MM-DD' });
      }
      plannedDate = String(raw);
    }
    const cards = await loadActiveCards(req.body?.card_ids);
    if (cards.length === 0) return res.status(404).json({ error: 'Tarjetas no encontradas o inactivas' });
    if (!cardsShareVariantGroup(cards)) return res.status(400).json({ error: 'La fecha se asigna por lote de un solo producto o sus variantes de color' });
    if (cards.some((card) => card.stage !== 'planificacion')) {
      return res.status(400).json({ error: 'Solo se programan lotes que siguen en planificación' });
    }
    await pool.query(
      `UPDATE production_kanban_cards
       SET planned_date = $2, updated_at = NOW()
       WHERE id = ANY($1::bigint[])`,
      [cards.map((card) => card.id), plannedDate]
    );
    res.json({ message: plannedDate ? 'Fecha de producción asignada' : 'Fecha de producción quitada', planned_date: plannedDate });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo asignar la fecha de producción' });
  }
});

// Fecha de entrega del lote (due_date). Se fija en Planificación junto con la
// fecha de inicio, pero también se puede poner o corregir con el lote ya en
// producción. Vive en cada tarjeta miembro: si el lote se reparte entre
// estaciones, cada parte conserva la misma entrega.
router.patch('/api/production/kanban/batch-due-date', authenticateToken, requireRole(['Produccion', 'Almacen Lider', 'Almacen', 'Admin']), async (req, res) => {
  try {
    if (!(await ensureKanbanAccess(req, res))) return;
    const raw = req.body?.due_date;
    let dueDate = null;
    if (raw !== null && raw !== undefined && raw !== '') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(raw))) {
        return res.status(400).json({ error: 'Fecha inválida. Usa formato AAAA-MM-DD' });
      }
      dueDate = String(raw);
    }
    const cards = await loadActiveCards(req.body?.card_ids);
    if (cards.length === 0) return res.status(404).json({ error: 'Tarjetas no encontradas o inactivas' });
    if (!cardsShareVariantGroup(cards)) return res.status(400).json({ error: 'La entrega se asigna por lote de un solo producto o sus variantes de color' });
    if (dueDate) {
      const startRes = await pool.query(
        'SELECT MIN(planned_date) AS start FROM production_kanban_cards WHERE id = ANY($1::bigint[])',
        [cards.map((card) => card.id)]
      );
      const start = startRes.rows[0]?.start;
      const startText = start ? (start instanceof Date ? start.toISOString().slice(0, 10) : String(start).slice(0, 10)) : null;
      if (startText && dueDate < startText) {
        return res.status(400).json({ error: 'La entrega no puede ser antes de la fecha de inicio' });
      }
    }
    await pool.query(
      `UPDATE production_kanban_cards
       SET due_date = $2, updated_at = NOW()
       WHERE id = ANY($1::bigint[])`,
      [cards.map((card) => card.id), dueDate]
    );
    res.json({ message: dueDate ? 'Fecha de entrega asignada' : 'Fecha de entrega quitada', due_date: dueDate });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo asignar la fecha de entrega' });
  }
});

// Batch progress counter: the operator ticks pieces as they finish them in
// the current stage. The total lives distributed across the sede cards (each
// capped at its own qty, filled in id order) so a batch split keeps sane
// numbers. Clamped to [0, lote total]; stage moves reset it to 0. `processed`
// sets the total outright; `delta` adjusts it.
router.patch('/api/production/kanban/batch-progress', authenticateToken, requireRole(['Produccion', 'Almacen Lider', 'Almacen', 'Admin']), async (req, res) => {
  try {
    if (!(await ensureKanbanAccess(req, res))) return;
    const processed = req.body?.processed === undefined ? null : Number(req.body.processed);
    const delta = Number.parseInt(req.body?.delta, 10);
    if (processed === null ? (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10000) : (!Number.isInteger(processed) || processed < 0)) {
      return res.status(400).json({ error: 'Ajuste inválido' });
    }
    const cards = await loadActiveCards(req.body?.card_ids);
    if (cards.length === 0) return res.status(404).json({ error: 'Tarjetas no encontradas o inactivas' });
    if (!cardsShareVariantGroup(cards)) return res.status(400).json({ error: 'El avance se registra por lote de un solo producto o sus variantes de color' });
    if (cards.some((card) => card.stage === 'planificacion')) {
      return res.status(400).json({ error: 'El avance se registra cuando el lote ya está en producción' });
    }
    if (req.body?.stage && cards.some((card) => card.stage !== req.body.stage)) return res.status(409).json({ error: STALE_LOT });
    const totalQty = cards.reduce((sum, card) => sum + Number(card.required_qty || 0), 0);
    const current = cards.reduce((sum, card) => sum + Number(card.processed_count || 0), 0);
    const target = Math.min(totalQty, Math.max(0, processed === null ? current + delta : processed));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const { id, share } of shareProgress(cards, target)) {
        await client.query(
          `UPDATE production_kanban_cards
           SET processed_count = $2, updated_at = NOW()
           WHERE id = $1`,
          [id, share]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    res.json({ processed: target, total: totalQty });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo registrar el avance del lote' });
  }
});

const parseCount = (value) => {
  if (value === undefined || value === null || value === '') return 0;
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n >= 0 ? n : NaN;
};



// Warehouse reception: the end of the card's life. Only pieces confirmed
// intact enter the sede's stock; transit damage is logged, and the next
// inventory sync regenerates any remaining need automatically.
router.post('/api/production/kanban/cards/:id/receive', authenticateToken, requireRole(['Almacen Lider', 'Almacen', 'Admin']), async (req, res) => {
  try {
    if (!(await ensureKanbanAccess(req, res))) return;
    const intact = parseCount(req.body?.intact);
    const damaged = parseCount(req.body?.damaged);
    if (Number.isNaN(intact) || Number.isNaN(damaged)) {
      return res.status(400).json({ error: 'Cantidades inválidas. Usa enteros mayores o iguales a 0' });
    }
    if (intact <= 0 && damaged <= 0) {
      return res.status(400).json({ error: 'Registra al menos una pieza recibida o dañada' });
    }
    const cards = await loadActiveCards([req.params.id]);
    if (cards.length === 0) return res.status(404).json({ error: 'Tarjeta no encontrada o inactiva' });
    const card = cards[0];
    if (card.stage !== 'recepcion') {
      return res.status(400).json({ error: 'La tarjeta debe estar en Recepción para confirmar la llegada' });
    }
    const sku = String(card.sku || '').toUpperCase();
    const stockScope = resolveInventoryScopeByCity(card.store_location);
    let newStock = null;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Bloquea la tarjeta: si dos personas confirman a la vez, el stock entra una sola vez.
      const still = await client.query("SELECT id FROM production_kanban_cards WHERE id = $1 AND is_active = TRUE AND stage = 'recepcion' FOR UPDATE", [card.id]);
      if (still.rowCount === 0) throw createHttpError(409, 'Alguien ya confirmó la llegada de este lote. La lista se actualizó.');
      if (intact > 0 && stockScope) {
        const stockRes = await client.query(
          `UPDATE products
           SET ${stockScope.stockField} = ${stockScope.stockField} + $2,
               last_updated = NOW()
           WHERE UPPER(sku) = $1
           RETURNING ${stockScope.stockField} AS new_stock`,
          [sku, intact]
        );
        newStock = stockRes.rows[0] ? Number(stockRes.rows[0].new_stock) : null;
      }
      await client.query(
        `INSERT INTO production_stage_events (card_id, sku, store_location, from_stage, to_stage, qty, moved_by)
         VALUES ($1, $2, $3, 'recepcion', 'recibido', $4, $5)`,
        [card.id, sku, card.store_location, intact, req.user.id]
      );
      if (damaged > 0) {
        await client.query(
          `INSERT INTO production_stage_events (card_id, sku, store_location, from_stage, to_stage, qty, moved_by)
           VALUES ($1, $2, $3, 'recepcion', 'danado_transito', $4, $5)`,
          [card.id, sku, card.store_location, damaged, req.user.id]
        );
      }
      await client.query(
        `UPDATE production_kanban_cards
         SET is_active = FALSE, qty_frozen = FALSE, updated_at = NOW()
         WHERE id = $1`,
        [card.id]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    res.status(201).json({
      message: 'Recepción confirmada',
      sku,
      store_location: card.store_location,
      intact,
      damaged,
      stock_added: intact > 0 && stockScope ? intact : 0,
      new_stock: newStock
    });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudo confirmar la recepción' });
  }
});

// Lo recibido en los últimos 7 días, para revisar qué entró y quién lo contó.
router.get('/api/production/receptions', authenticateToken, requireRole(['Almacen Lider', 'Almacen', 'Admin']), async (req, res) => {
  try {
    if (!(await ensureKanbanAccess(req, res))) return;
    const result = await pool.query(
      `SELECT e.card_id, e.sku, COALESCE(MAX(p.name), e.sku) AS name, e.store_location, e.moved_at,
              COALESCE(SUM(e.qty) FILTER (WHERE e.to_stage = 'recibido'), 0)::int AS intact,
              COALESCE(SUM(e.qty) FILTER (WHERE e.to_stage = 'danado_transito'), 0)::int AS damaged,
              MAX(COALESCE(NULLIF(TRIM(u.display_name), ''), SPLIT_PART(u.email, '@', 1))) AS received_by
       FROM production_stage_events e
       LEFT JOIN products p ON UPPER(p.sku) = e.sku
       LEFT JOIN users u ON u.id = e.moved_by
       WHERE e.from_stage = 'recepcion' AND e.to_stage IN ('recibido', 'danado_transito') AND e.moved_at > NOW() - INTERVAL '7 days'
       GROUP BY e.card_id, e.sku, e.store_location, e.moved_at
       ORDER BY e.moved_at DESC LIMIT 30`
    );
    res.json({ receptions: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo cargar lo recibido' });
  }
});

router.patch('/api/production/kanban/routes/:sku', authenticateToken, requireRole(['Produccion', 'Almacen Lider', 'Almacen', 'Admin']), async (req, res) => {
  try {
    const userContext = await loadUserContext(req.user.id);
    if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
    const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
    const kanbanScope = getProductionKanbanAccessScope(userContext, access);
    if (kanbanScope.error) return res.status(403).json({ error: kanbanScope.error });

    const sku = validateProductSku(req.params.sku);
    const startProcess = normalizeProductionStartProcess(req.body?.start_process || '');
    if (!startProcess) {
      return res.status(400).json({ error: 'Proceso inicial inválido. Usa corte_laser, impresion_3d o punzonado' });
    }
    const existsRes = await pool.query(
      `SELECT sku
       FROM products
       WHERE UPPER(sku) = $1
         AND is_active = TRUE`,
      [sku]
    );
    if (existsRes.rowCount === 0) {
      return res.status(404).json({ error: 'Producto no encontrado o inactivo' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO production_process_routes (sku, start_process, updated_by, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (sku) DO UPDATE
         SET start_process = EXCLUDED.start_process,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`,
        [sku, startProcess, req.user.id]
      );
      // The steps table is the route source of truth; regenerate it for the
      // new start so the board and validations pick it up immediately.
      await replaceProductProcessSteps(client, sku, startProcess);
      await client.query(
        `UPDATE production_kanban_cards
         SET start_process = $2,
             stage = CASE
               WHEN stage IN ('corte_laser', 'impresion_3d', 'punzonado') THEN $2
               ELSE stage
             END,
             updated_at = NOW()
         WHERE UPPER(sku) = $1
           AND source = 'min_stock'`,
        [sku, startProcess]
      );
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }
    const cards = await syncProductionKanbanFromInventory();
    const affectedCards = cards.filter((card) => card.sku === sku);
    res.json({
      message: 'Proceso inicial actualizado',
      route: { sku, start_process: startProcess },
      cards: affectedCards
    });
  } catch (err) {
    console.error(err);
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    res.status(500).json({ error: 'No se pudo actualizar proceso inicial' });
  }
});

// ─── Measurement tasks (random sampling of real material usage) ──────────────

const PRODUCTION_BOARD_ROLES = ['Produccion', 'Almacen Lider', 'Almacen', 'Admin'];

router.get('/api/production/kanban/cards/:id/tasks', authenticateToken, requireRole(PRODUCTION_BOARD_ROLES), async (req, res) => {
  try {
    const cardId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(cardId) || cardId <= 0) {
      return res.status(400).json({ error: 'ID de tarjeta inválido' });
    }
    res.json({ tasks: await listCardTasks(cardId) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudieron cargar tareas de medición' });
  }
});

router.post('/api/production/tasks/:id/complete', authenticateToken, requireRole(PRODUCTION_BOARD_ROLES), async (req, res) => {
  try {
    const task = await resolveTask(req.params.id, { qtyUsed: req.body?.qty_used, userId: req.user.id });
    res.json({ message: 'Medición registrada', task });
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudo registrar la medición' });
  }
});

router.post('/api/production/tasks/:id/skip', authenticateToken, requireRole(PRODUCTION_BOARD_ROLES), async (req, res) => {
  try {
    const task = await resolveTask(req.params.id, { skip: true, userId: req.user.id });
    res.json({ message: 'Tarea omitida', task });
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudo omitir la tarea' });
  }
});

// Análisis de costo por lote: materiales + tiempo real por estación.
router.get('/api/production/lot-costs', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    res.json(await loadLotCosts({ days: req.query.days }));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo calcular el costo de los lotes' });
  }
});

router.get('/api/production/variance', authenticateToken, requireRole(['admin']), async (_req, res) => {
  try {
    res.json(await getVarianceReport());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo cargar el reporte de variaciones' });
  }
});

// ─── Product structure (route steps + BOM) and derived costing ───────────────

router.get('/api/products/:sku/structure', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const structure = await getProductStructure(req.params.sku);
    res.json(structure);
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudo cargar la estructura del producto' });
  }
});

router.put('/api/products/:sku/structure', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    await saveProductStructure(req.params.sku, req.body || {}, req.user.id);
    const structure = await getProductStructure(req.params.sku);
    res.json({ message: 'Estructura actualizada', ...structure });
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudo guardar la estructura del producto' });
  }
});

// Encargado y tarifa (Bs/hora) por proceso. Solo Admin; devuelve también la
// lista de usuarios activos para el selector de encargado.
router.get('/api/production/process-rates', authenticateToken, requireRole(['admin']), async (_req, res) => {
  try {
    const [rates, usersRes] = await Promise.all([
      loadProcessRates(),
      pool.query(
        `SELECT id, email, display_name, role FROM users WHERE is_active = TRUE
         ORDER BY LOWER(COALESCE(NULLIF(TRIM(display_name), ''), email))`
      )
    ]);
    res.json({
      rates,
      users: usersRes.rows.map((row) => ({
        id: Number(row.id),
        name: String(row.display_name || '').trim() || String(row.email || '').split('@')[0],
        role: row.role || null
      }))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudieron cargar las tarifas por proceso' });
  }
});

router.put('/api/production/process-rates', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const rates = await saveProcessRates(req.body?.rates, req.user.id);
    res.json({ message: 'Tarifas por proceso guardadas', rates });
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudieron guardar las tarifas por proceso' });
  }
});

router.get('/api/production/settings', authenticateToken, requireRole(['admin']), async (_req, res) => {
  try {
    res.json(await loadProductionSettings());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo cargar configuración de producción' });
  }
});

router.patch('/api/production/settings', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const settings = await saveProductionSettings(req.body || {}, req.user.id);
    res.json({ message: 'Configuración actualizada', ...settings });
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudo guardar configuración de producción' });
  }
});

module.exports = router;
