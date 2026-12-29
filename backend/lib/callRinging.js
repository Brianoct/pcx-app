// Timbre de una llamada con la aplicación cerrada.
// Una página web no puede sonar como una aplicación instalada, pero sí puede
// recibir avisos del servidor. Mientras la llamada sigue sin contestar, el
// servidor repite un aviso «de llamada» cada pocos segundos: el teléfono
// vuelve a sonar y vibrar con cada uno, y el aviso queda fijo en pantalla con
// los botones Contestar y Rechazar. Cuando alguien contesta, el cliente
// cuelga o se acaba el tiempo, otro aviso lo retira.
const crypto = require('crypto');
const { pool } = require('../db');

const RING_EVERY_MS = 8000;
const RING_ROUNDS = 6; // 6 avisos en unos 40 segundos; Meta corta la llamada cerca del minuto
const REJECT_TOKEN_SECONDS = 120;

// Dirección pública de este servidor, para que el botón «Rechazar» del aviso
// funcione sin abrir la aplicación. Render la define sola (RENDER_EXTERNAL_URL).
const publicApiBase = (env = process.env) => {
  const raw = String(env.PUBLIC_API_URL || env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(raw) || /^http:\/\/localhost(:\d+)?$/.test(raw) ? raw : '';
};

// Pase de un solo uso práctico para rechazar una llamada desde el aviso: vale
// para una llamada, una persona y dos minutos. El aviso no tiene la sesión
// del usuario, por eso no puede usar el inicio de sesión normal.
const sign = (key, callId, userId, exp) => crypto.createHmac('sha256', String(key)).update(`reject:${callId}:${userId}:${exp}`).digest('base64url');
const rejectToken = (key, callId, userId, now = Date.now()) => {
  const exp = Math.floor(now / 1000) + REJECT_TOKEN_SECONDS;
  return `${exp}.${sign(key, callId, userId, exp)}`;
};
const verifyRejectToken = (key, callId, userId, token, now = Date.now()) => {
  const [expRaw, signature] = String(token || '').split('.');
  const exp = Number(expRaw);
  if (!Number.isInteger(exp) || !signature || exp < Math.floor(now / 1000)) return false;
  const expected = Buffer.from(sign(key, callId, userId, exp));
  const given = Buffer.from(signature);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
};

const callTag = (callId) => `call-${callId}`;

// Aviso «está sonando».
const ringNotice = ({ callId, name, key, base = publicApiBase(), now = Date.now() }) => ({
  kind: 'call',
  title: `Llamada de ${name}`,
  body: 'Llamada de WhatsApp',
  url: `/#/whatsapp?call=${callId}`,
  tag: callTag(callId),
  ttl: 20, // un timbre que llega tarde ya no sirve
  perUser: (userId) => ({
    call_id: callId,
    ...(base && key ? { reject_url: `${base}/api/whatsapp/calls/${callId}/reject?u=${userId}&t=${rejectToken(key, callId, userId, now)}` } : {})
  })
});

// Aviso que retira el timbre. `outcome`: 'missed' | 'answered' | 'rejected'.
const endNotice = ({ callId, name, outcome }) => ({
  kind: 'call_end',
  title: outcome === 'missed' ? `Llamada perdida de ${name}` : outcome === 'rejected' ? 'Llamada rechazada' : 'Llamada atendida',
  body: outcome === 'missed' ? 'Toca para abrir el chat.' : name,
  url: '/#/whatsapp',
  tag: callTag(callId),
  ttl: outcome === 'missed' ? 3600 : 60,
  perUser: () => ({ call_id: callId, outcome })
});

// Repite el aviso mientras la llamada siga sonando. No se espera: corre aparte.
const startPushRinging = ({ callId, recipients, name }, deps = {}) => {
  const {
    db = pool,
    push = require('./push').sendPushToUsers,
    loadKeys = require('./push').loadKeys,
    schedule = (fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return timer; },
    base = publicApiBase()
  } = deps;
  let round = 0;
  const ring = async () => {
    try {
      const row = (await db.query('SELECT status FROM whatsapp_calls WHERE id = $1', [callId])).rows[0];
      if (!row || row.status !== 'ringing') return;
      const keys = await loadKeys(db).catch(() => null);
      await push(recipients, ringNotice({ callId, name, key: keys?.privateKey, base }), { db });
      round += 1;
      if (round < RING_ROUNDS) schedule(ring, RING_EVERY_MS);
    } catch (err) {
      console.warn('Timbre de llamada:', err?.message);
    }
  };
  return ring();
};

const stopPushRinging = ({ callId, recipients, name, outcome }, deps = {}) => {
  const { db = pool, push = require('./push').sendPushToUsers } = deps;
  return Promise.resolve(push(recipients, endNotice({ callId, name, outcome }), { db })).catch(() => 0);
};

module.exports = { RING_EVERY_MS, RING_ROUNDS, callTag, endNotice, publicApiBase, rejectToken, ringNotice, startPushRinging, stopPushRinging, verifyRejectToken };
