const test = require('node:test');
const assert = require('node:assert/strict');
const { notifyInboundWhatsApp, notifySiteOrder, parseSubscription, sendPushToUsers } = require('../lib/push');

const sub = (endpoint) => ({ endpoint, keys: { p256dh: 'BKey', auth: 'secreto' } });

test('avisos: solo se aceptan registros de los servicios de avisos de los navegadores', () => {
  assert.equal(parseSubscription(sub('https://fcm.googleapis.com/fcm/send/abc')).endpoint, 'https://fcm.googleapis.com/fcm/send/abc');
  parseSubscription(sub('https://web.push.apple.com/abc'));
  parseSubscription(sub('https://updates.push.services.mozilla.com/wpush/v2/abc'));
  // Direcciones internas o ajenas: el servidor no les enviaría nada.
  for (const bad of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com.evil.com/x', 'nada']) {
    assert.throws(() => parseSubscription(sub(bad)), /no admite avisos/, bad);
  }
  assert.throws(() => parseSubscription({ endpoint: 'https://fcm.googleapis.com/x', keys: {} }), /incompleto/);
});

const fakeDb = (subscriptions, extra = {}) => {
  const log = [];
  return {
    log,
    query: async (sql, params = []) => {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      log.push([text.slice(0, 40), params]);
      if (text.startsWith('SELECT id, user_id, endpoint')) return { rows: subscriptions.filter((row) => params[0].includes(row.user_id)) };
      if (text.startsWith('SELECT assigned_user_id')) return { rows: [{ assigned_user_id: extra.assigned ?? null }] };
      if (text.startsWith('SELECT id FROM users')) return { rows: (extra.admins || []).map((id) => ({ id })) };
      return { rows: [], rowCount: 1 };
    }
  };
};
const keys = { publicKey: 'pub', privateKey: 'priv' };

test('avisos: envía a los equipos del usuario, borra los dados de baja y nunca lanza error', async () => {
  const db = fakeDb([
    { id: 1, user_id: 5, endpoint: 'https://fcm.googleapis.com/a', p256dh: 'k', auth: 'a' },
    { id: 2, user_id: 5, endpoint: 'https://fcm.googleapis.com/gone', p256dh: 'k', auth: 'a' },
    { id: 3, user_id: 5, endpoint: 'https://fcm.googleapis.com/caido', p256dh: 'k', auth: 'a' },
    { id: 4, user_id: 9, endpoint: 'https://fcm.googleapis.com/otro', p256dh: 'k', auth: 'a' }
  ]);
  const sentTo = [];
  const send = async (target, payload, options) => {
    if (target.endpoint.endsWith('gone')) { const err = new Error('gone'); err.statusCode = 410; throw err; }
    if (target.endpoint.endsWith('caido')) throw new Error('sin red');
    sentTo.push([target.endpoint, JSON.parse(payload), options.vapidDetails.publicKey]);
  };
  const original = console.warn; console.warn = () => {};
  try {
    assert.equal(await sendPushToUsers([5, 5, 'x'], { title: 'Marco', body: 'Hola', tag: 'wa-7' }, { db, send, keys }), 1);
  } finally { console.warn = original; }
  assert.deepEqual(sentTo, [['https://fcm.googleapis.com/a', { title: 'Marco', body: 'Hola', url: '/#/whatsapp', tag: 'wa-7' }, 'pub']]);
  assert.ok(db.log.some(([text, params]) => text.startsWith('DELETE FROM push_subscriptions') && params[0] === 2));
  assert.ok(!db.log.some(([text, params]) => text.startsWith('DELETE FROM push_subscriptions') && params[0] === 3));
  assert.equal(await sendPushToUsers([], {}, { db, send, keys }), 0);
  // Aviso de llamada: lleva su tipo, vence pronto y trae datos propios de cada persona.
  sentTo.length = 0;
  let ttl = null;
  const sendCall = async (target, payload, options) => { ttl = options.TTL; sentTo.push(JSON.parse(payload)); };
  const one = fakeDb([{ id: 1, user_id: 5, endpoint: 'https://fcm.googleapis.com/a', p256dh: 'k', auth: 'a' }]);
  await sendPushToUsers([5], { title: 'Llamada de Marco', kind: 'call', ttl: 20, tag: 'call-7', perUser: (userId) => ({ call_id: 7, reject_url: `https://x/${userId}` }) }, { db: one, send: sendCall, keys });
  assert.deepEqual([sentTo[0].kind, sentTo[0].call_id, sentTo[0].reject_url, ttl], ['call', 7, 'https://x/5', 20]);
});

test('avisos de WhatsApp: a quien atiende el chat; sin dueño, a los Admin', async () => {
  const calls = [];
  const sendTo = async (ids, notice) => { calls.push([ids, notice]); return ids.length; };
  await notifyInboundWhatsApp({ conversationId: 7, contactName: 'Marco', preview: 'Hola' }, { db: fakeDb([], { assigned: 5 }), sendTo });
  await notifyInboundWhatsApp({ conversationId: 8, contactName: '', preview: '' }, { db: fakeDb([], { admins: [1, 2] }), sendTo });
  assert.deepEqual(calls[0], [[5], { title: 'Marco', body: 'Hola', url: '/#/whatsapp', tag: 'wa-7' }]);
  assert.deepEqual(calls[1], [[1, 2], { title: 'Mensaje nuevo de WhatsApp', body: 'Mensaje nuevo', url: '/#/whatsapp', tag: 'wa-8' }]);
});

test('aviso de pedido web: a quien le toca; sin dueño, a los Admin; un fallo nunca rompe el pedido', async () => {
  const calls = [];
  const sendTo = async (ids, notice) => { calls.push([ids, notice]); return ids.length; };
  await notifySiteOrder({ quoteId: 4501, ownerId: 5, customerName: 'Ana Prueba', total: 360 }, { db: fakeDb([]), sendTo });
  await notifySiteOrder({ quoteId: 4502, ownerId: null, customerName: '', total: 54 }, { db: fakeDb([], { admins: [1, 2] }), sendTo });
  assert.deepEqual(calls[0], [[5], { title: 'Pedido web N.º 4501', body: 'Ana Prueba · Bs 360. Escríbele por WhatsApp.', url: '/#/history?n=4501', tag: 'web-4501' }]);
  assert.deepEqual([calls[1][0], calls[1][1].body], [[1, 2], 'Un cliente · Bs 54. Escríbele por WhatsApp.']);
  const original = console.warn; console.warn = () => {};
  try { assert.equal(await notifySiteOrder({ quoteId: 1, ownerId: 5 }, { db: fakeDb([]), sendTo: async () => { throw new Error('sin red'); } }), 0); } finally { console.warn = original; }
});
