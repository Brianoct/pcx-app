// Resguardos de la bandeja de WhatsApp para no arriesgar el número:
//   1. Ventana de 24 horas: fuera de ella WhatsApp solo acepta plantillas
//      aprobadas; mandar texto libre falla y suma señales negativas.
//   2. Límite de envío: frena ráfagas (un error, un script o un envío masivo
//      a mano), que es lo que más rápido lleva a un bloqueo del número.
//   3. Cola del webhook: se guarda el evento, se responde a Meta al instante
//      y se procesa después, con reintentos.
const { pool } = require('../db');
const { createHttpError } = require('./util');

const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

const intEnv = (name, fallback) => {
  const value = Number.parseInt(process.env[name], 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};
const SEND_LIMITS = {
  userPerMinute: intEnv('WHATSAPP_LIMIT_USER_PER_MINUTE', 20),
  userPerHour: intEnv('WHATSAPP_LIMIT_USER_PER_HOUR', 200),
  conversationPerMinute: intEnv('WHATSAPP_LIMIT_CHAT_PER_MINUTE', 10),
  teamPerDay: intEnv('WHATSAPP_LIMIT_TEAM_PER_DAY', 2000)
};

// Estado de la ventana de atención a partir del último mensaje del cliente.
const windowState = (lastInboundAt, now = new Date()) => {
  const last = lastInboundAt ? new Date(lastInboundAt) : null;
  if (!last || Number.isNaN(last.getTime())) return { open: false, closes_at: null, last_inbound_at: null };
  const closes = new Date(last.getTime() + SERVICE_WINDOW_MS);
  return { open: closes.getTime() > new Date(now).getTime(), closes_at: closes.toISOString(), last_inbound_at: last.toISOString() };
};

const WINDOW_CLOSED_MESSAGE = 'Pasaron más de 24 horas desde el último mensaje del cliente. WhatsApp no permite escribirle por aquí hasta que el cliente vuelva a escribir. Puedes contactarlo desde el WhatsApp del teléfono.';
const WINDOW_NEVER_MESSAGE = 'Este cliente todavía no escribió por WhatsApp. Solo se le puede responder por aquí después de que escriba.';

// Devuelve null si se puede enviar, o { status, message } con el motivo.
const checkSendLimit = (counts = {}, limits = SEND_LIMITS) => {
  if (Number(counts.conversationMinute || 0) >= limits.conversationPerMinute) {
    return { status: 429, message: `Demasiados mensajes seguidos a este cliente (máximo ${limits.conversationPerMinute} por minuto). Espera un momento.` };
  }
  if (Number(counts.userMinute || 0) >= limits.userPerMinute) {
    return { status: 429, message: `Estás enviando demasiado rápido (máximo ${limits.userPerMinute} mensajes por minuto). Espera un momento.` };
  }
  if (Number(counts.userHour || 0) >= limits.userPerHour) {
    return { status: 429, message: `Llegaste al máximo de ${limits.userPerHour} mensajes por hora. Si necesitas más, avisa a Admin.` };
  }
  if (Number(counts.teamDay || 0) >= limits.teamPerDay) {
    return { status: 429, message: `El equipo llegó al máximo de ${limits.teamPerDay} mensajes en 24 horas. Avisa a Admin.` };
  }
  return null;
};

const loadWindowState = async (conversationId, db = pool) => {
  const res = await db.query(
    `SELECT MAX(created_at) AS last_inbound_at FROM whatsapp_messages WHERE conversation_id = $1 AND direction = 'inbound'`,
    [conversationId]
  );
  return windowState(res.rows[0]?.last_inbound_at || null);
};

// Antes de cada envío desde el panel. Lanza un error con mensaje claro.
const assertCanSend = async ({ conversationId, userId, messageType = 'text' }, db = pool) => {
  // Las plantillas aprobadas son la vía que WhatsApp sí permite fuera de la ventana.
  if (String(messageType).toLowerCase() !== 'template') {
    const state = await loadWindowState(conversationId, db);
    if (!state.open) throw createHttpError(409, state.last_inbound_at ? WINDOW_CLOSED_MESSAGE : WINDOW_NEVER_MESSAGE);
  }
  const res = await db.query(
    `SELECT
       COUNT(*) FILTER (WHERE conversation_id = $1 AND created_at > NOW() - INTERVAL '1 minute')::int AS conversation_minute,
       COUNT(*) FILTER (WHERE sent_by_user_id = $2 AND created_at > NOW() - INTERVAL '1 minute')::int AS user_minute,
       COUNT(*) FILTER (WHERE sent_by_user_id = $2 AND created_at > NOW() - INTERVAL '1 hour')::int AS user_hour,
       COUNT(*)::int AS team_day
     FROM whatsapp_messages
     WHERE direction = 'outbound' AND source = 'panel' AND created_at > NOW() - INTERVAL '24 hours'`,
    [conversationId, userId]
  );
  const row = res.rows[0] || {};
  const blocked = checkSendLimit({
    conversationMinute: row.conversation_minute, userMinute: row.user_minute, userHour: row.user_hour, teamDay: row.team_day
  });
  if (blocked) throw createHttpError(blocked.status, blocked.message);
};

// ── Cola del webhook ────────────────────────────────────────────────────────
const MAX_ATTEMPTS = 5;
const STUCK_AFTER_MINUTES = 5;

const storeWebhookEvent = async (payload, db = pool) => {
  const res = await db.query('INSERT INTO whatsapp_webhook_events (payload) VALUES ($1::jsonb) RETURNING id', [JSON.stringify(payload || {})]);
  return Number(res.rows[0].id);
};

const finishWebhookEvent = async (id, error = null, db = pool) => {
  if (!error) {
    await db.query(`UPDATE whatsapp_webhook_events SET status = 'done', processed_at = NOW(), last_error = NULL WHERE id = $1`, [id]);
    return;
  }
  await db.query(`UPDATE whatsapp_webhook_events SET status = 'failed', last_error = $2 WHERE id = $1`, [id, String(error?.message || error).slice(0, 500)]);
};

// Procesa un evento ya guardado. Nunca lanza: el fallo queda en la fila.
const runWebhookEvent = async (id, payload, processor) => {
  try {
    await processor(payload);
    await finishWebhookEvent(id);
    return true;
  } catch (err) {
    console.error(`WhatsApp webhook: evento ${id} falló:`, err);
    try { await finishWebhookEvent(id, err); } catch (markErr) { console.error('WhatsApp webhook: no se pudo marcar el fallo:', markErr.message); }
    return false;
  }
};

// Reintenta lo que falló o quedó a medias (por ejemplo, si el servidor se
// reinició mientras procesaba). Procesar dos veces no duplica mensajes: cada
// mensaje se guarda una sola vez por su id de WhatsApp.
const retryWebhookEvents = async (processor, { limit = 20, db = pool } = {}) => {
  const claimed = await db.query(
    `UPDATE whatsapp_webhook_events SET status = 'processing', attempts = attempts + 1, claimed_at = NOW()
     WHERE id IN (
       SELECT id FROM whatsapp_webhook_events
       WHERE status <> 'done' AND attempts < $1 AND claimed_at < NOW() - ($2::int * INTERVAL '1 minute')
       ORDER BY id LIMIT $3 FOR UPDATE SKIP LOCKED
     )
     RETURNING id, payload`,
    [MAX_ATTEMPTS, STUCK_AFTER_MINUTES, limit]
  );
  let ok = 0;
  for (const row of claimed.rows) {
    if (await runWebhookEvent(Number(row.id), row.payload, processor)) ok += 1;
  }
  // Los eventos traen mensajes de clientes: no se guardan más de lo necesario.
  await db.query(`DELETE FROM whatsapp_webhook_events WHERE (status = 'done' AND received_at < NOW() - INTERVAL '7 days') OR received_at < NOW() - INTERVAL '30 days'`);
  return { retried: claimed.rowCount, ok };
};

module.exports = {
  SEND_LIMITS, SERVICE_WINDOW_MS, WINDOW_CLOSED_MESSAGE,
  assertCanSend, checkSendLimit, loadWindowState, retryWebhookEvents, runWebhookEvent, storeWebhookEvent, windowState
};
