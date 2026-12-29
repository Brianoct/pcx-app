// Llamadas de WhatsApp desde la bandeja (Calling API de Meta).
//
// El audio no pasa por este servidor: va directo entre el navegador del
// vendedor y Meta (WebRTC). Aquí solo se intercambian los datos de conexión
// (SDP): los de una llamada entrante llegan por el webhook y se entregan al
// navegador que contesta; los del navegador se envían a Meta.
const { pool } = require('../db');
const { createHttpError } = require('./util');
const { isSandboxRequest } = require('./requestContext');

const CALLS_FLAG = 'whatsapp_calls';
const RING_SECONDS = 60; // Meta da entre 30 y 60 segundos para contestar
const MAX_SDP_LENGTH = 20000;

const digits = (value = '') => String(value || '').replace(/\D/g, '');
const toDate = (timestamp) => {
  const seconds = Number(timestamp);
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date();
};

// Lo que trae el webhook de llamadas, en una forma simple.
//   connect   : la llamada empieza. Si la inicia el cliente trae su oferta de
//               conexión; si la iniciamos nosotros trae la respuesta de Meta.
//   terminate : la llamada terminó (con duración si se habló).
//   status    : sonando / aceptada / rechazada, en llamadas que iniciamos.
const parseCallEvents = (value = {}) => {
  const names = new Map();
  (Array.isArray(value?.contacts) ? value.contacts : []).forEach((contact) => {
    const waId = digits(contact?.wa_id);
    if (waId) names.set(waId, String(contact?.profile?.name || '').trim());
  });
  const events = [];
  (Array.isArray(value?.calls) ? value.calls : []).forEach((call) => {
    const waCallId = String(call?.id || '').trim();
    const event = String(call?.event || '').trim().toLowerCase();
    if (!waCallId || !['connect', 'terminate'].includes(event)) return;
    const direction = String(call?.direction || '').toUpperCase() === 'BUSINESS_INITIATED' ? 'outbound' : 'inbound';
    const customerPhone = digits(direction === 'inbound' ? call?.from : call?.to);
    const session = call?.session || call?.connection || {};
    events.push({
      type: event,
      waCallId,
      direction,
      customerPhone,
      customerName: names.get(customerPhone) || '',
      sdpType: String(session?.sdp_type || '').toLowerCase(),
      sdp: typeof session?.sdp === 'string' ? session.sdp : '',
      status: String(call?.status || '').toUpperCase(),
      durationSeconds: Number.isFinite(Number(call?.duration)) ? Math.max(0, Math.round(Number(call.duration))) : null,
      at: toDate(call?.timestamp)
    });
  });
  (Array.isArray(value?.statuses) ? value.statuses : []).forEach((status) => {
    const waCallId = String(status?.id || '').trim();
    const name = String(status?.status || '').toUpperCase();
    if (!waCallId || String(status?.type || '').toLowerCase() !== 'call' || !['RINGING', 'ACCEPTED', 'REJECTED'].includes(name)) return;
    events.push({ type: 'status', waCallId, status: name, at: toDate(status?.timestamp) });
  });
  return events;
};

const durationLabel = (seconds = 0) => {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
// Texto que queda en la conversación cuando la llamada termina.
const callLogText = ({ direction, status, durationSeconds }) => {
  if (status === 'ended') return `Llamada ${direction === 'inbound' ? 'recibida' : 'realizada'} · ${durationLabel(durationSeconds)}`;
  if (status === 'rejected') return direction === 'inbound' ? 'Llamada rechazada' : 'El cliente rechazó la llamada';
  if (status === 'failed') return 'Llamada fallida';
  return direction === 'inbound' ? 'Llamada perdida' : 'Llamada sin contestar';
};
// Estado final según cómo iba la llamada cuando Meta avisa que terminó.
const finalStatus = (current, event) => {
  if (current === 'rejected') return 'rejected';
  if (event.status === 'FAILED') return 'failed';
  if (current === 'active' || (event.durationSeconds || 0) > 0) return 'ended';
  return 'missed';
};

const cleanSdp = (value) => {
  const sdp = typeof value === 'string' ? value : '';
  if (!sdp.startsWith('v=0') || sdp.length > MAX_SDP_LENGTH || !sdp.includes('m=audio')) {
    throw createHttpError(400, 'Los datos de conexión de la llamada no son válidos.');
  }
  return sdp;
};

const isCallsEnabled = async (db = pool) => {
  const res = await db.query('SELECT enabled FROM feature_flags WHERE key = $1', [CALLS_FLAG]);
  return res.rowCount > 0 && Boolean(res.rows[0].enabled);
};

// Servidores de apoyo para la conexión (STUN/TURN), opcionales. Se leen de
// WHATSAPP_CALL_ICE_SERVERS como JSON: [{"urls":"stun:..."}].
const iceServers = (env = process.env) => {
  try {
    const parsed = JSON.parse(String(env.WHATSAPP_CALL_ICE_SERVERS || '[]'));
    return Array.isArray(parsed) ? parsed.filter((item) => item && (typeof item.urls === 'string' || Array.isArray(item.urls))).slice(0, 4) : [];
  } catch { return []; }
};

// Pedido a Meta: POST /{número}/calls.
const postCallAction = async (body, { fetchImpl = fetch, env = process.env } = {}) => {
  if (isSandboxRequest()) return { success: true, calls: [{ id: `sandbox-call-${Date.now()}` }] };
  const token = String(env.WHATSAPP_ACCESS_TOKEN || env.WHATSAPP_TOKEN || '').trim();
  const numberId = String(env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  if (!token || !numberId) throw createHttpError(500, 'Configuración de WhatsApp incompleta en el servidor');
  const base = String(env.WHATSAPP_API_BASE || 'https://graph.facebook.com').trim();
  const version = String(env.WHATSAPP_GRAPH_VERSION || 'v20.0').trim();
  const response = await fetchImpl(`${base}/${version}/${numberId}/calls`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...body })
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const code = Number(payload?.error?.code) || 0;
    // 138006: el cliente todavía no dio permiso para que lo llamemos.
    if (code === 138006) {
      const err = createHttpError(409, 'El cliente todavía no dio permiso para recibir llamadas. Pídele permiso con el botón «Pedir permiso para llamar».');
      err.code = 'call_permission_required';
      throw err;
    }
    throw createHttpError(response.status >= 400 && response.status < 500 ? 409 : 502, payload?.error?.message || 'WhatsApp no aceptó el pedido de la llamada.');
  }
  return payload || {};
};

// A quién le suena una llamada: a quien atiende el chat; si nadie, a los Admin.
const recipientsFor = async (db, conversationId) => {
  const conv = (await db.query('SELECT assigned_user_id FROM whatsapp_conversations WHERE id = $1', [conversationId])).rows[0];
  if (conv?.assigned_user_id) return [Number(conv.assigned_user_id)];
  return (await db.query("SELECT id FROM users WHERE is_active = TRUE AND LOWER(role) = 'admin'")).rows.map((row) => Number(row.id));
};

const contactName = async (db, conversationId) => {
  const row = (await db.query(
    `SELECT COALESCE(NULLIF(ct.profile_name, ''), '+' || ct.wa_phone) AS name
     FROM whatsapp_conversations c JOIN whatsapp_contacts ct ON ct.id = c.contact_id WHERE c.id = $1`,
    [conversationId]
  )).rows[0];
  return String(row?.name || 'Cliente');
};

// Rechazar una llamada que suena. Lo usan el botón de la bandeja y el botón
// «Rechazar» del aviso del teléfono. Devuelve false si ya no estaba sonando.
const rejectRingingCall = async (call, userId, deps = {}) => {
  const whatsapp = require('./whatsapp');
  const { db = pool, postAction = postCallAction, notifyUsers = whatsapp.notifyWhatsAppUsers, stopRing = require('./callRinging').stopPushRinging } = deps;
  const updated = await db.query("UPDATE whatsapp_calls SET status = 'rejected', user_id = $2 WHERE id = $1 AND direction = 'inbound' AND status = 'ringing'", [call.id, userId]);
  if (updated.rowCount === 0) return false;
  // Meta confirma el cierre con su aviso «terminate», que deja la constancia en el chat.
  await postAction({ call_id: call.wa_call_id, action: 'reject' }).catch((err) => console.warn('Rechazo de llamada:', err.message));
  const recipients = await recipientsFor(db, call.conversation_id);
  notifyUsers(recipients, 'claimed', { call_id: Number(call.id), user_id: userId });
  Promise.resolve(stopRing({ callId: Number(call.id), recipients, name: await contactName(db, call.conversation_id), outcome: 'rejected' })).catch(() => {});
  return true;
};

// ¿Puede este usuario contestar o ver esta llamada?
const canHandleCall = async (db, call, user) => {
  if (user?.scope === 'all') return true;
  const conv = (await db.query('SELECT assigned_user_id FROM whatsapp_conversations WHERE id = $1', [call.conversation_id])).rows[0];
  return Number(conv?.assigned_user_id) === Number(user?.id);
};

// Deja constancia de la llamada en la conversación, como un mensaje más.
const logCallInConversation = async (db, call, status, durationSeconds) => {
  if (!call.conversation_id) return;
  const text = callLogText({ direction: call.direction, status, durationSeconds });
  const inserted = await db.query(
    `INSERT INTO whatsapp_messages (conversation_id, wa_message_id, direction, message_type, text_body, status, raw_payload, source, sent_by_user_id, created_at, updated_at)
     VALUES ($1, $2, $3, 'call', $4, $5, $6::jsonb, 'call', $7, NOW(), NOW())
     ON CONFLICT DO NOTHING`,
    [call.conversation_id, `call:${call.wa_call_id}`, call.direction, text, call.direction === 'inbound' ? 'received' : 'sent',
      JSON.stringify({ call_status: status, duration_seconds: durationSeconds }), call.user_id || null]
  ).catch(() => ({ rowCount: 0 }));
  if (inserted.rowCount === 0) return;
  await db.query(
    `UPDATE whatsapp_conversations
     SET last_message_preview = $2, last_message_at = NOW(), updated_at = NOW(),
         unread_count = COALESCE(unread_count, 0) + $3
     WHERE id = $1`,
    [call.conversation_id, text, call.direction === 'inbound' && status === 'missed' ? 1 : 0]
  );
};

// Procesa lo que llega por el webhook de llamadas. Puede repetirse para el
// mismo evento (reintentos de Meta): cada paso se aplica una sola vez.
const handleCallWebhook = async (value, deps = {}) => {
  const whatsapp = require('./whatsapp');
  const {
    db = pool,
    notifyUsers = whatsapp.notifyWhatsAppUsers,
    notifyInbox = whatsapp.notifyWhatsAppInboxRealtime,
    ensureConversation = whatsapp.ensureConversationForPhone,
    autoAssign = whatsapp.autoAssignInboundConversation,
    ring = require('./callRinging').startPushRinging,
    stopRing = require('./callRinging').stopPushRinging
  } = deps;

  for (const event of parseCallEvents(value)) {
    if (event.type === 'connect' && event.direction === 'inbound') {
      if (!event.customerPhone || event.sdpType !== 'offer' || !event.sdp) continue;
      const { conversationId, assignedUserId } = await ensureConversation(db, event.customerPhone, event.customerName || null);
      if (!assignedUserId) await autoAssign(db, conversationId, event.customerPhone);
      const inserted = await db.query(
        `INSERT INTO whatsapp_calls (wa_call_id, conversation_id, direction, status, offer_sdp, created_at)
         VALUES ($1, $2, 'inbound', 'ringing', $3, $4) ON CONFLICT (wa_call_id) DO NOTHING RETURNING id`,
        [event.waCallId, conversationId, event.sdp.slice(0, MAX_SDP_LENGTH), event.at]
      );
      if (inserted.rowCount === 0) continue;
      const recipients = await recipientsFor(db, conversationId);
      const name = event.customerName || `+${event.customerPhone}`;
      notifyUsers(recipients, 'incoming', { call_id: Number(inserted.rows[0].id), conversation_id: conversationId, name, phone: event.customerPhone });
      notifyInbox('conversation_updated', { conversation_id: conversationId, reason: 'incoming_call' });
      // Timbre en el teléfono con la aplicación cerrada (no se espera).
      Promise.resolve(ring({ callId: Number(inserted.rows[0].id), recipients, name })).catch(() => {});
      continue;
    }

    const found = await db.query('SELECT * FROM whatsapp_calls WHERE wa_call_id = $1', [event.waCallId]);
    const call = found.rows[0];
    if (!call) continue;

    if (event.type === 'connect' && event.direction === 'outbound') {
      // Respuesta de Meta a una llamada que iniciamos: se entrega al navegador que llama.
      if (event.sdpType !== 'answer' || !event.sdp || call.answer_sdp) continue;
      await db.query('UPDATE whatsapp_calls SET answer_sdp = $2 WHERE id = $1', [call.id, event.sdp.slice(0, MAX_SDP_LENGTH)]);
      if (call.user_id) notifyUsers([Number(call.user_id)], 'answer', { call_id: Number(call.id), sdp: event.sdp });
    } else if (event.type === 'status') {
      if (['ended', 'missed', 'rejected', 'failed'].includes(call.status)) continue;
      if (event.status === 'ACCEPTED') await db.query("UPDATE whatsapp_calls SET status = 'active', answered_at = COALESCE(answered_at, $2) WHERE id = $1", [call.id, event.at]);
      if (event.status === 'REJECTED') await db.query("UPDATE whatsapp_calls SET status = 'rejected' WHERE id = $1", [call.id]);
      if (call.user_id) notifyUsers([Number(call.user_id)], 'status', { call_id: Number(call.id), status: event.status.toLowerCase() });
    } else if (event.type === 'terminate') {
      if (call.ended_at) continue;
      const status = finalStatus(call.status, event);
      const duration = status === 'ended' ? (event.durationSeconds ?? Math.max(0, Math.round((Date.now() - new Date(call.answered_at || Date.now()).getTime()) / 1000))) : null;
      await db.query(
        'UPDATE whatsapp_calls SET status = $2, duration_seconds = $3, ended_at = NOW(), offer_sdp = NULL, answer_sdp = NULL WHERE id = $1',
        [call.id, status, duration]
      );
      await logCallInConversation(db, call, status, duration);
      const recipients = call.user_id ? [Number(call.user_id)] : await recipientsFor(db, call.conversation_id);
      notifyUsers(recipients, 'ended', { call_id: Number(call.id), status });
      // Si nadie contestó, el timbre del teléfono pasa a «llamada perdida».
      if (call.direction === 'inbound' && status === 'missed') {
        Promise.resolve(stopRing({ callId: Number(call.id), recipients, name: await contactName(db, call.conversation_id), outcome: 'missed' })).catch(() => {});
      }
      notifyInbox('conversation_updated', { conversation_id: call.conversation_id, reason: 'call_ended' });
    }
  }
};

// Una llamada que nadie cerró (Meta no avisó, o se cayó la conexión) no
// debe quedar «sonando» para siempre.
const expireStaleCalls = async (db = pool) => {
  const stale = await db.query(
    `UPDATE whatsapp_calls SET status = CASE WHEN status = 'active' THEN 'ended' ELSE 'missed' END,
            ended_at = NOW(), offer_sdp = NULL, answer_sdp = NULL
     WHERE (status IN ('ringing', 'answering') AND created_at < NOW() - INTERVAL '3 minutes')
        OR (status = 'active' AND created_at < NOW() - INTERVAL '4 hours')
     RETURNING *`
  );
  for (const call of stale.rows) await logCallInConversation(db, call, call.status, call.duration_seconds);
  return stale.rowCount;
};

module.exports = {
  CALLS_FLAG, RING_SECONDS, callLogText, canHandleCall, cleanSdp, contactName, rejectRingingCall, expireStaleCalls, finalStatus, handleCallWebhook,
  iceServers, isCallsEnabled, logCallInConversation, parseCallEvents, postCallAction, recipientsFor
};
