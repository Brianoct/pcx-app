// Cronómetro por estación (production_work_segments). Ver la migración.
const { pool } = require('../db');
const { workMinutesBetween } = require('./productionSchedule');

const STATION_STAGES = new Set(['impresion_3d', 'corte_laser', 'punzonado', 'plegado', 'soldado', 'lavado', 'pintado', 'embalado']);
// Los tramos de una vuelta anterior del mismo producto no cuentan: solo los
// que empezaron desde que el lote entró a la estación (con 5 s de holgura).
const ENTRY_TOLERANCE_MS = 5000;

// Suma por tarjeta el trabajo en su estación actual.
// Devuelve Map(cardId → { worked_minutes, running_since, running_by }).
const summarizeWork = (cards, segments, schedule, now = new Date()) => {
  const out = new Map();
  for (const card of cards) {
    const entered = card.last_moved_at ? new Date(card.last_moved_at).getTime() - ENTRY_TOLERANCE_MS : 0;
    let worked = 0;
    let runningSince = null;
    let runningBy = null;
    for (const seg of segments) {
      if (seg.stage !== card.stage) continue;
      if (!seg.card_ids.map(Number).includes(Number(card.id))) continue;
      const started = new Date(seg.started_at).getTime();
      if (started < entered) continue;
      if (seg.ended_at) worked += workMinutesBetween(seg.started_at, seg.ended_at, schedule);
      else if (!runningSince || started < new Date(runningSince).getTime()) { runningSince = seg.started_at; runningBy = seg.user_name || null; }
    }
    if (worked > 0 || runningSince) {
      out.set(Number(card.id), { worked_minutes: Number(worked.toFixed(2)), running_since: runningSince, running_by: runningBy });
    }
  }
  void now;
  return out;
};

const loadWorkByCard = async (cards, schedule, db = pool) => {
  const inStation = cards.filter((card) => STATION_STAGES.has(card.stage));
  if (inStation.length === 0) return new Map();
  const res = await db.query(
    `SELECT s.stage, s.card_ids, s.started_at, s.ended_at,
            COALESCE(NULLIF(u.display_name, ''), SPLIT_PART(u.email, '@', 1)) AS user_name
     FROM production_work_segments s
     LEFT JOIN users u ON u.id = s.user_id
     WHERE s.card_ids && $1::bigint[]
       AND (s.ended_at IS NULL OR s.started_at > NOW() - INTERVAL '60 days')`,
    [inStation.map((card) => card.id)]
  );
  return summarizeWork(inStation, res.rows, schedule);
};

// Empieza (o retoma) el trabajo de un lote en su estación. Si ya corre, no duplica.
const startWork = async ({ cards, groupId, userId }, db = pool) => {
  const ids = cards.map((card) => Number(card.id));
  const open = await db.query('SELECT id FROM production_work_segments WHERE ended_at IS NULL AND card_ids && $1::bigint[] LIMIT 1', [ids]);
  if (open.rowCount > 0) return false;
  const skuQty = {};
  for (const card of cards) {
    const sku = String(card.sku || '').toUpperCase();
    skuQty[sku] = (skuQty[sku] || 0) + Number(card.required_qty || 0);
  }
  await db.query(
    'INSERT INTO production_work_segments (group_id, stage, card_ids, qty, user_id, sku_qty) VALUES ($1, $2, $3::bigint[], $4, $5, $6::jsonb)',
    [groupId, cards[0].stage, ids, cards.reduce((sum, card) => sum + Number(card.required_qty || 0), 0), userId || null, JSON.stringify(skuQty)]
  );
  return true;
};

// Cierra los tramos abiertos de esas tarjetas. `reason`: pause | moved.
const stopWork = async (cardIds, reason, db = pool) => {
  const ids = (cardIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length === 0) return 0;
  const res = await db.query(
    'UPDATE production_work_segments SET ended_at = NOW(), end_reason = $2 WHERE ended_at IS NULL AND card_ids && $1::bigint[]',
    [ids, reason]
  );
  return res.rowCount;
};

module.exports = { STATION_STAGES, loadWorkByCard, startWork, stopWork, summarizeWork };
