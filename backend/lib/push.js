// Avisos al teléfono o a la computadora (Web Push).
// El vendedor activa los avisos en su navegador; desde entonces el servidor
// puede avisarle de un mensaje nuevo aunque tenga la aplicación cerrada.
const webpush = require('web-push');
const { pool } = require('../db');
const { createHttpError } = require('./util');

const SUBJECT = 'https://www.pcxind.com';
const MAX_PER_USER = 10;
// Solo los servicios de avisos de los navegadores: el servidor nunca envía a
// una dirección cualquiera que mande un navegador.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];

let cachedKeys = null;
// Llaves del servidor: las del entorno si están; si no, se generan una vez y
// se guardan en la base.
const loadKeys = async (db = pool, env = process.env) => {
  if (cachedKeys) return cachedKeys;
  const publicKey = String(env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(env.VAPID_PRIVATE_KEY || '').trim();
  if (publicKey && privateKey) { cachedKeys = { publicKey, privateKey }; return cachedKeys; }
  const fresh = webpush.generateVAPIDKeys();
  await db.query(
    'INSERT INTO push_keys (id, public_key, private_key) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING',
    [fresh.publicKey, fresh.privateKey]
  );
  const row = (await db.query('SELECT public_key, private_key FROM push_keys WHERE id = 1')).rows[0];
  cachedKeys = { publicKey: row.public_key, privateKey: row.private_key };
  return cachedKeys;
};

const parseSubscription = (subscription = {}) => {
  const endpoint = String(subscription?.endpoint || '').trim();
  const p256dh = String(subscription?.keys?.p256dh || '').trim();
  const auth = String(subscription?.keys?.auth || '').trim();
  let host = '';
  try { const url = new URL(endpoint); if (url.protocol === 'https:') host = url.hostname; } catch { host = ''; }
  if (!host || !PUSH_HOSTS.some((pattern) => pattern.test(host)) || endpoint.length > 1000) throw createHttpError(400, 'Este navegador no admite avisos.');
  if (!p256dh || !auth || p256dh.length > 200 || auth.length > 100) throw createHttpError(400, 'El registro de avisos está incompleto.');
  return { endpoint, p256dh, auth };
};

const saveSubscription = async (userId, subscription, userAgent = '', db = pool) => {
  const { endpoint, p256dh, auth } = parseSubscription(subscription);
  await db.query(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent`,
    [userId, endpoint, p256dh, auth, String(userAgent || '').slice(0, 300)]
  );
  // Un usuario conserva sus registros más recientes.
  await db.query(
    `DELETE FROM push_subscriptions WHERE user_id = $1 AND id NOT IN (
       SELECT id FROM push_subscriptions WHERE user_id = $1 ORDER BY id DESC LIMIT $2)`,
    [userId, MAX_PER_USER]
  );
};

const removeSubscription = async (userId, endpoint, db = pool) => {
  await db.query('DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2', [userId, String(endpoint || '')]);
};

// Envía un aviso a todos los equipos de esos usuarios. Nunca lanza error: un
// aviso que falla no debe frenar la entrada de un mensaje. Devuelve cuántos
// salieron. Los registros que el navegador ya dio de baja se borran.
const sendPushToUsers = async (userIds = [], notice = {}, { db = pool, send = webpush.sendNotification, keys = null } = {}) => {
  const ids = [...new Set((userIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (ids.length === 0) return 0;
  try {
    const rows = (await db.query('SELECT id, user_id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ANY($1::int[])', [ids])).rows;
    if (rows.length === 0) return 0;
    const vapid = keys || await loadKeys(db);
    const base = {
      title: String(notice.title || 'PCX').slice(0, 80),
      body: String(notice.body || '').slice(0, 160),
      url: String(notice.url || '/#/whatsapp').slice(0, 200),
      tag: String(notice.tag || 'pcx').slice(0, 60)
    };
    // Avisos de llamada: `kind` le dice al teléfono que suene como llamada
    // ('call') o que retire ese aviso ('call_end'). `perUser` agrega datos
    // propios de cada persona (su enlace para rechazar).
    if (notice.kind) base.kind = String(notice.kind).slice(0, 20);
    const payloadFor = (userId) => JSON.stringify({ ...base, ...(typeof notice.perUser === 'function' ? notice.perUser(userId) : {}) });
    const ttl = Number.isFinite(Number(notice.ttl)) ? Math.max(0, Math.round(Number(notice.ttl))) : 3600;
    let sent = 0;
    await Promise.all(rows.map(async (row) => {
      try {
        await send(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payloadFor(Number(row.user_id)),
          { TTL: ttl, urgency: 'high', vapidDetails: { subject: SUBJECT, publicKey: vapid.publicKey, privateKey: vapid.privateKey } }
        );
        sent += 1;
        await db.query('UPDATE push_subscriptions SET last_ok_at = NOW() WHERE id = $1', [row.id]);
      } catch (err) {
        if (err?.statusCode === 404 || err?.statusCode === 410) await db.query('DELETE FROM push_subscriptions WHERE id = $1', [row.id]);
        else console.warn('Aviso push no enviado:', err?.statusCode || err?.message);
      }
    }));
    return sent;
  } catch (err) {
    console.warn('Avisos push: error al enviar:', err?.message);
    return 0;
  }
};

// Mensaje nuevo de un cliente: avisa a quien atiende el chat; si nadie lo
// atiende todavía, a los Admin.
const notifyInboundWhatsApp = async ({ conversationId, contactName = '', preview = '' }, { db = pool, sendTo = sendPushToUsers } = {}) => {
  try {
    const conv = (await db.query('SELECT assigned_user_id FROM whatsapp_conversations WHERE id = $1', [conversationId])).rows[0];
    let recipients = conv?.assigned_user_id ? [Number(conv.assigned_user_id)] : [];
    if (recipients.length === 0) {
      recipients = (await db.query("SELECT id FROM users WHERE is_active = TRUE AND LOWER(role) = 'admin'")).rows.map((row) => Number(row.id));
    }
    return await sendTo(recipients, {
      title: String(contactName || '').trim() || 'Mensaje nuevo de WhatsApp',
      body: String(preview || '').trim() || 'Mensaje nuevo',
      url: '/#/whatsapp',
      tag: `wa-${conversationId}`
    }, { db });
  } catch (err) {
    console.warn('Avisos push: no se pudo avisar del mensaje:', err?.message);
    return 0;
  }
};

// Pedido nuevo del sitio web: avisa al vendedor que le tocó; si quedó sin
// vendedor, a los Admin. El cliente ya no tiene que escribir por WhatsApp para
// que ventas se entere.
const notifySiteOrder = async ({ quoteId, ownerId = null, customerName = '', total = 0 }, { db = pool, sendTo = sendPushToUsers } = {}) => {
  try {
    let recipients = Number(ownerId) > 0 ? [Number(ownerId)] : [];
    if (recipients.length === 0) {
      recipients = (await db.query("SELECT id FROM users WHERE is_active = TRUE AND LOWER(role) = 'admin'")).rows.map((row) => Number(row.id));
    }
    const amount = Number(total || 0).toLocaleString('es-BO', { maximumFractionDigits: 2 });
    return await sendTo(recipients, {
      title: `Pedido web N.º ${quoteId}`,
      body: `${String(customerName || '').trim() || 'Un cliente'} · Bs ${amount}. Escríbele por WhatsApp.`,
      url: `/#/history?n=${quoteId}`,
      tag: `web-${quoteId}`
    }, { db });
  } catch (err) {
    console.warn('Avisos push: no se pudo avisar del pedido web:', err?.message);
    return 0;
  }
};

module.exports = { loadKeys, notifySiteOrder, notifyInboundWhatsApp, parseSubscription, removeSubscription, saveSubscription, sendPushToUsers };
