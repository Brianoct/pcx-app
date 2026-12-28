const express = require('express');
const { pool } = require('../db');
const { authenticateToken } = require('../lib/authMiddleware');
const { requireWhatsAppInboxAccess, normalizeWhatsAppPhone, notifyWhatsAppInboxRealtime, notifyWhatsAppUsers } = require('../lib/whatsapp');
const {
  RING_SECONDS, canHandleCall, cleanSdp, contactName, rejectRingingCall, expireStaleCalls, iceServers, isCallsEnabled, logCallInConversation, postCallAction, recipientsFor
} = require('../lib/whatsappCalls');

const { stopPushRinging, verifyRejectToken } = require('../lib/callRinging');
const { loadKeys } = require('../lib/push');

const router = express.Router();
const OPEN = ['ringing', 'answering', 'active'];

const requireCalls = async (req, res, next) => {
  try {
    if (!(await isCallsEnabled())) return res.status(409).json({ error: 'Las llamadas desde la bandeja todavía no están activadas.' });
    return next();
  } catch (err) { return next(err); }
};
const fail = (res, err, fallback) => {
  if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
  console.error(err);
  return res.status(500).json({ error: fallback });
};
const user = (req) => ({ id: Number(req.user.id), scope: req.inboxAccess?.scope || 'assigned' });
// Llamada por id, solo si este usuario puede atenderla.
const loadCall = async (req) => {
  const id = Number.parseInt(req.params.callId, 10);
  if (!Number.isInteger(id) || id <= 0) return null;
  const call = (await pool.query('SELECT * FROM whatsapp_calls WHERE id = $1', [id])).rows[0];
  if (!call || !(await canHandleCall(pool, call, user(req)))) return null;
  return call;
};

// ¿Están activas las llamadas? y servidores de apoyo para la conexión.
router.get('/api/whatsapp/calls/config', authenticateToken, requireWhatsAppInboxAccess, async (req, res) => {
  try {
    res.json({ enabled: await isCallsEnabled(), ice_servers: iceServers(), ring_seconds: RING_SECONDS });
  } catch (err) { fail(res, err, 'No se pudo leer la configuración de llamadas'); }
});

// Llamadas que están sonando para mí ahora (por si abrí la bandeja tarde).
router.get('/api/whatsapp/calls/ringing', authenticateToken, requireWhatsAppInboxAccess, requireCalls, async (req, res) => {
  try {
    await expireStaleCalls();
    const me = user(req);
    const rows = (await pool.query(
      `SELECT k.id AS call_id, k.conversation_id, ct.wa_phone AS phone, COALESCE(NULLIF(ct.profile_name, ''), '+' || ct.wa_phone) AS name
       FROM whatsapp_calls k
       JOIN whatsapp_conversations c ON c.id = k.conversation_id
       JOIN whatsapp_contacts ct ON ct.id = c.contact_id
       WHERE k.direction = 'inbound' AND k.status = 'ringing' AND k.created_at > NOW() - make_interval(secs => $1)
         AND ($2::boolean OR c.assigned_user_id = $3)
       ORDER BY k.id DESC LIMIT 3`,
      [RING_SECONDS, me.scope === 'all', me.id]
    )).rows;
    res.json({ calls: rows.map((row) => ({ ...row, call_id: Number(row.call_id), conversation_id: Number(row.conversation_id) })) });
  } catch (err) { fail(res, err, 'No se pudieron leer las llamadas'); }
});

// Contestar, paso 1: tomar la llamada. Solo una persona la toma; recibe los
// datos de conexión del cliente para preparar el audio en su navegador.
router.post('/api/whatsapp/calls/:callId/claim', authenticateToken, requireWhatsAppInboxAccess, requireCalls, async (req, res) => {
  try {
    const call = await loadCall(req);
    if (!call) return res.status(404).json({ error: 'Llamada no encontrada' });
    const claimed = await pool.query(
      `UPDATE whatsapp_calls SET status = 'answering', user_id = $2
       WHERE id = $1 AND direction = 'inbound' AND status = 'ringing' RETURNING offer_sdp`,
      [call.id, Number(req.user.id)]
    );
    if (claimed.rowCount === 0) return res.status(409).json({ error: 'La llamada ya fue contestada o terminó.' });
    // Deja de sonar en los demás equipos, y en los teléfonos.
    const recipients = await recipientsFor(pool, call.conversation_id);
    notifyWhatsAppUsers(recipients, 'claimed', { call_id: Number(call.id), user_id: Number(req.user.id) });
    stopPushRinging({ callId: Number(call.id), recipients, name: await contactName(pool, call.conversation_id), outcome: 'answered' });
    return res.json({ call_id: Number(call.id), sdp: claimed.rows[0].offer_sdp });
  } catch (err) { return fail(res, err, 'No se pudo contestar la llamada'); }
});

// Contestar, paso 2: el navegador ya preparó el audio. Se avisa a Meta
// (primero «pre_accept», que prepara la conexión, y luego «accept»).
router.post('/api/whatsapp/calls/:callId/accept', authenticateToken, requireWhatsAppInboxAccess, requireCalls, async (req, res) => {
  try {
    const call = await loadCall(req);
    if (!call || call.status !== 'answering' || Number(call.user_id) !== Number(req.user.id)) return res.status(409).json({ error: 'La llamada ya no está disponible.' });
    const session = { sdp_type: 'answer', sdp: cleanSdp(req.body?.sdp) };
    try {
      await postCallAction({ call_id: call.wa_call_id, action: 'pre_accept', session });
      await postCallAction({ call_id: call.wa_call_id, action: 'accept', session });
    } catch (err) {
      await pool.query("UPDATE whatsapp_calls SET status = 'failed', ended_at = NOW(), offer_sdp = NULL WHERE id = $1 AND status = 'answering'", [call.id]);
      await logCallInConversation(pool, { ...call, user_id: Number(req.user.id) }, 'failed', null);
      throw err;
    }
    await pool.query("UPDATE whatsapp_calls SET status = 'active', answered_at = NOW(), answer_sdp = NULL, offer_sdp = NULL WHERE id = $1 AND status = 'answering'", [call.id]);
    return res.json({ ok: true });
  } catch (err) { return fail(res, err, 'No se pudo contestar la llamada'); }
});

// Rechazar una llamada que suena, o colgar una en curso.
router.post('/api/whatsapp/calls/:callId/end', authenticateToken, requireWhatsAppInboxAccess, requireCalls, async (req, res) => {
  try {
    const call = await loadCall(req);
    if (!call) return res.status(404).json({ error: 'Llamada no encontrada' });
    if (!OPEN.includes(call.status)) return res.json({ ok: true });
    if (call.status !== 'ringing' && call.user_id && Number(call.user_id) !== Number(req.user.id) && user(req).scope !== 'all') {
      return res.status(403).json({ error: 'Esta llamada la atiende otra persona.' });
    }
    if (call.direction === 'inbound' && call.status === 'ringing') {
      await rejectRingingCall(call, Number(req.user.id));
      return res.json({ ok: true });
    }
    // Meta confirma el cierre con su aviso «terminate», que deja la constancia en el chat.
    await postCallAction({ call_id: call.wa_call_id, action: 'terminate' }).catch((err) => console.warn('Cierre de llamada:', err.message));
    return res.json({ ok: true });
  } catch (err) { return fail(res, err, 'No se pudo terminar la llamada'); }
});

// Rechazar desde el botón del aviso del teléfono, con la aplicación cerrada.
// No hay sesión: vale el pase que viajó en el aviso (una llamada, una
// persona, dos minutos). Solo puede rechazar una llamada que aún suena.
router.post('/api/whatsapp/calls/:callId/reject', async (req, res) => {
  try {
    const callId = Number.parseInt(req.params.callId, 10);
    const userId = Number.parseInt(req.query.u, 10);
    if (!Number.isInteger(callId) || !Number.isInteger(userId) || callId <= 0 || userId <= 0) return res.status(400).json({ error: 'Pedido inválido' });
    const keys = await loadKeys();
    if (!verifyRejectToken(keys.privateKey, callId, userId, req.query.t)) return res.status(403).json({ error: 'El aviso ya venció.' });
    const call = (await pool.query('SELECT * FROM whatsapp_calls WHERE id = $1', [callId])).rows[0];
    if (!call || !(await isCallsEnabled())) return res.status(404).json({ error: 'Llamada no encontrada' });
    // La persona del pase tiene que seguir siendo a quien le suena la llamada.
    if (!(await recipientsFor(pool, call.conversation_id)).includes(userId)) return res.status(403).json({ error: 'Esta llamada ya no es tuya.' });
    await rejectRingingCall(call, userId);
    return res.json({ ok: true });
  } catch (err) { return fail(res, err, 'No se pudo rechazar la llamada'); }
});

// Llamar al cliente de una conversación. WhatsApp solo lo permite si el
// cliente dio permiso antes (si no, responde que falta el permiso).
router.post('/api/whatsapp/inbox/conversations/:id/call', authenticateToken, requireWhatsAppInboxAccess, requireCalls, async (req, res) => {
  try {
    const conversationId = Number.parseInt(req.params.id, 10);
    const found = await pool.query(
      'SELECT ct.wa_phone FROM whatsapp_conversations c JOIN whatsapp_contacts ct ON ct.id = c.contact_id WHERE c.id = $1',
      [conversationId]
    );
    const phone = normalizeWhatsAppPhone(found.rows[0]?.wa_phone || '');
    if (!phone) return res.status(404).json({ error: 'Conversación no encontrada' });
    await expireStaleCalls();
    const busy = await pool.query("SELECT 1 FROM whatsapp_calls WHERE conversation_id = $1 AND status = ANY($2::text[])", [conversationId, OPEN]);
    if (busy.rowCount > 0) return res.status(409).json({ error: 'Ya hay una llamada en curso con este cliente.' });
    const sdp = cleanSdp(req.body?.sdp);
    const result = await postCallAction({ to: phone, action: 'connect', session: { sdp_type: 'offer', sdp } });
    const waCallId = String(result?.calls?.[0]?.id || '').trim();
    if (!waCallId) return res.status(502).json({ error: 'WhatsApp no devolvió el identificador de la llamada.' });
    const inserted = await pool.query(
      `INSERT INTO whatsapp_calls (wa_call_id, conversation_id, direction, status, user_id)
       VALUES ($1, $2, 'outbound', 'ringing', $3) RETURNING id`,
      [waCallId, conversationId, Number(req.user.id)]
    );
    notifyWhatsAppInboxRealtime('conversation_updated', { conversation_id: conversationId, reason: 'outgoing_call' });
    return res.status(201).json({ call_id: Number(inserted.rows[0].id) });
  } catch (err) { return fail(res, err, 'No se pudo iniciar la llamada'); }
});

// Por si la respuesta de Meta llegó antes de que el navegador escuchara.
router.get('/api/whatsapp/calls/:callId', authenticateToken, requireWhatsAppInboxAccess, requireCalls, async (req, res) => {
  try {
    const call = await loadCall(req);
    if (!call) return res.status(404).json({ error: 'Llamada no encontrada' });
    const mine = Number(call.user_id) === Number(req.user.id);
    return res.json({ call_id: Number(call.id), status: call.status, direction: call.direction, answer_sdp: mine && call.direction === 'outbound' ? call.answer_sdp : null });
  } catch (err) { return fail(res, err, 'No se pudo leer la llamada'); }
});

module.exports = router;
