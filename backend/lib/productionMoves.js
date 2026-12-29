// Reglas de los movimientos de lotes, separadas de las rutas para probarlas.
const { createHttpError } = require('./util');

const STALE_LOT = 'Este lote ya cambió de estación. La lista se actualizó: revisa dónde está.';

// Vuelve a leer las tarjetas bloqueándolas: dos personas que tocan el mismo
// lote a la vez se atienden una después de la otra. Con `fromStage`, solo se
// mueve si el lote sigue donde lo veía quien tocó el botón.
const lockCards = async (client, ids, fromStage = null) => {
  const res = await client.query(
    `SELECT id, sku, product_name, store_location, required_qty, processed_count, stage
     FROM production_kanban_cards
     WHERE id = ANY($1::bigint[]) AND is_active = TRUE
     ORDER BY id
     FOR UPDATE`,
    [ids]
  );
  if (res.rows.length !== ids.length || (fromStage && res.rows.some((card) => card.stage !== fromStage))) throw createHttpError(409, STALE_LOT);
  return res.rows;
};

// Entrar a Embalado aprueba las piezas una sola vez por vuelta del lote. Si se
// devuelve y vuelve a entrar, ya están contadas.
const cardsToApprove = async (client, cards) => {
  if (cards.length === 0) return [];
  const res = await client.query(
    `SELECT DISTINCT e.card_id
     FROM production_stage_events e
     WHERE e.card_id = ANY($1::int[]) AND e.to_stage = 'embalado'
       AND e.moved_at >= COALESCE((SELECT MAX(p.moved_at) FROM production_stage_events p WHERE p.card_id = e.card_id AND p.from_stage = 'planificacion'), '-infinity')`,
    [cards.map((card) => card.id)]
  );
  const done = new Set(res.rows.map((row) => Number(row.card_id)));
  return cards.filter((card) => !done.has(Number(card.id)));
};

// Reparte `target` piezas hechas entre las tarjetas del lote, en orden.
const shareProgress = (cards, target) => {
  let left = target;
  return [...cards].sort((a, b) => Number(a.id) - Number(b.id)).map((card) => {
    const share = Math.min(left, Number(card.required_qty || 0));
    left -= share;
    return { id: card.id, share };
  });
};

module.exports = { STALE_LOT, cardsToApprove, lockCards, shareProgress };
