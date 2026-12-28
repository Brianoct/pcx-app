const test = require('node:test');
const assert = require('node:assert/strict');
const { RING_ROUNDS, endNotice, publicApiBase, rejectToken, ringNotice, startPushRinging, verifyRejectToken } = require('../lib/callRinging');

test('timbre: el pase para rechazar vale para una llamada, una persona y dos minutos', () => {
  const now = 1_800_000_000_000;
  const token = rejectToken('llave', 7, 5, now);
  assert.equal(verifyRejectToken('llave', 7, 5, token, now + 60_000), true);
  assert.equal(verifyRejectToken('llave', 7, 5, token, now + 121_000), false, 'vencido');
  assert.equal(verifyRejectToken('llave', 8, 5, token, now), false, 'otra llamada');
  assert.equal(verifyRejectToken('llave', 7, 6, token, now), false, 'otra persona');
  assert.equal(verifyRejectToken('otra', 7, 5, token, now), false, 'otra llave');
  const [exp, signature] = token.split('.');
  assert.equal(verifyRejectToken('llave', 7, 5, `${Number(exp) + 9999}.${signature}`, now), false, 'vencimiento alterado');
  for (const bad of ['', 'x', '1.', null]) assert.equal(verifyRejectToken('llave', 7, 5, bad, now), false);
});

test('timbre: dirección pública del servidor', () => {
  assert.equal(publicApiBase({ RENDER_EXTERNAL_URL: 'https://pcx-backend.onrender.com/' }), 'https://pcx-backend.onrender.com');
  assert.equal(publicApiBase({ PUBLIC_API_URL: 'https://api.ejemplo.com', RENDER_EXTERNAL_URL: 'https://otro.com' }), 'https://api.ejemplo.com');
  assert.equal(publicApiBase({ PUBLIC_API_URL: 'http://localhost:4100' }), 'http://localhost:4100');
  assert.equal(publicApiBase({ PUBLIC_API_URL: 'http://inseguro.com' }), '');
  assert.equal(publicApiBase({ PUBLIC_API_URL: 'https://x.com/ruta?a=1' }), '');
  assert.equal(publicApiBase({}), '');
});

test('timbre: contenido de los avisos', () => {
  const notice = ringNotice({ callId: 7, name: 'Marco', key: 'llave', base: 'https://api.ejemplo.com' });
  assert.deepEqual([notice.kind, notice.title, notice.url, notice.tag, notice.ttl], ['call', 'Llamada de Marco', '/#/whatsapp?call=7', 'call-7', 20]);
  const mine = notice.perUser(5);
  assert.equal(mine.call_id, 7);
  assert.match(mine.reject_url, /^https:\/\/api\.ejemplo\.com\/api\/whatsapp\/calls\/7\/reject\?u=5&t=\d+\.[\w-]+$/);
  assert.notEqual(notice.perUser(6).reject_url, mine.reject_url, 'cada persona recibe su propio pase');
  // Sin dirección pública no hay botón de rechazar.
  assert.equal(ringNotice({ callId: 7, name: 'Marco', key: 'llave', base: '' }).perUser(5).reject_url, undefined);
  assert.deepEqual([endNotice({ callId: 7, name: 'Marco', outcome: 'missed' }).title, endNotice({ callId: 7, name: 'Marco', outcome: 'answered' }).title, endNotice({ callId: 7, name: 'Marco', outcome: 'rejected' }).title],
    ['Llamada perdida de Marco', 'Llamada atendida', 'Llamada rechazada']);
  assert.equal(endNotice({ callId: 7, name: 'Marco', outcome: 'missed' }).tag, 'call-7');
});

test('timbre: se repite mientras la llamada suena y se detiene cuando la contestan', async () => {
  let status = 'ringing';
  const db = { query: async () => ({ rows: [{ status }] }) };
  const pushes = [];
  const pending = [];
  const deps = { db, base: '', loadKeys: async () => ({ privateKey: 'llave' }), push: async (ids, notice) => { pushes.push([ids, notice.kind]); }, schedule: (fn, ms) => { pending.push([fn, ms]); } };
  await startPushRinging({ callId: 7, recipients: [5], name: 'Marco' }, deps);
  assert.deepEqual(pushes, [[[5], 'call']]);
  assert.equal(pending[0][1], 8000);
  await pending.shift()[0]();
  assert.equal(pushes.length, 2);
  status = 'answering';
  await pending.shift()[0]();
  assert.equal(pushes.length, 2, 'ya no suena');
  assert.equal(pending.length, 0);

  // Sin contestar, suena un número fijo de veces y para.
  status = 'ringing'; pushes.length = 0;
  await startPushRinging({ callId: 8, recipients: [5], name: 'Marco' }, deps);
  while (pending.length) await pending.shift()[0]();
  assert.equal(pushes.length, RING_ROUNDS);
});
