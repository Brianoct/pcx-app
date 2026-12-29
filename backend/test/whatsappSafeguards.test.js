const test = require('node:test');
const assert = require('node:assert/strict');
const { checkSendLimit, windowState, runWebhookEvent, retryWebhookEvents } = require('../lib/whatsappSafeguards');
const { requireInboxAdmin } = require('../lib/whatsapp');
const { ROLE_KEYS } = require('../lib/rbac');

test('ventana de 24 horas: abierta hasta 24 h después del último mensaje del cliente', () => {
  const now = new Date('2027-01-05T12:00:00Z');
  assert.equal(windowState('2027-01-04T12:00:01Z', now).open, true);
  assert.equal(windowState('2027-01-04T12:00:00Z', now).open, false);
  assert.equal(windowState('2027-01-04T13:00:00Z', now).closes_at, '2027-01-05T13:00:00.000Z');
  // Sin mensajes del cliente no hay ventana.
  assert.deepEqual(windowState(null, now), { open: false, closes_at: null, last_inbound_at: null });
});

test('límite de envío: frena ráfagas por chat, por persona y del equipo', () => {
  const limits = { userPerMinute: 20, userPerHour: 200, conversationPerMinute: 10, teamPerDay: 2000 };
  assert.equal(checkSendLimit({ conversationMinute: 9, userMinute: 19, userHour: 199, teamDay: 1999 }, limits), null);
  assert.match(checkSendLimit({ conversationMinute: 10 }, limits).message, /este cliente/);
  assert.match(checkSendLimit({ userMinute: 20 }, limits).message, /demasiado rápido/);
  assert.match(checkSendLimit({ userHour: 200 }, limits).message, /por hora/);
  assert.match(checkSendLimit({ teamDay: 2000 }, limits).message, /equipo/);
  assert.equal(checkSendLimit({ userMinute: 20 }, limits).status, 429);
});

// Base de datos de mentira: guarda las consultas para revisar qué se marcó.
const fakeDb = (claimedRows = []) => {
  const calls = [];
  return { calls, query: async (sql, params) => { calls.push({ sql, params }); return /RETURNING id, payload/.test(sql) ? { rows: claimedRows, rowCount: claimedRows.length } : { rows: [], rowCount: 0 }; } };
};

test('cola del webhook: un evento que falla queda marcado y no lanza', async () => {
  const original = console.error; console.error = () => {};
  try {
    const { pool } = require('../db');
    const real = pool.query; const calls = [];
    pool.query = async (sql, params) => { calls.push({ sql, params }); return { rows: [], rowCount: 0 }; };
    try {
      assert.equal(await runWebhookEvent(7, { a: 1 }, async () => { throw new Error('se cayó'); }), false);
      assert.match(calls[0].sql, /status = 'failed'/);
      assert.deepEqual(calls[0].params, [7, 'se cayó']);
      calls.length = 0;
      assert.equal(await runWebhookEvent(8, { a: 1 }, async () => {}), true);
      assert.match(calls[0].sql, /status = 'done'/);
    } finally { pool.query = real; }
  } finally { console.error = original; }
});

test('cola del webhook: el reintento procesa lo pendiente y limpia lo viejo', async () => {
  const db = fakeDb([{ id: 3, payload: { entry: [] } }]);
  const { pool } = require('../db');
  const real = pool.query; pool.query = async () => ({ rows: [], rowCount: 0 });
  try {
    const seen = [];
    const result = await retryWebhookEvents(async (payload) => { seen.push(payload); }, { db });
    assert.deepEqual(result, { retried: 1, ok: 1 });
    assert.deepEqual(seen, [{ entry: [] }]);
    assert.match(db.calls[0].sql, /attempts < \$1/);
    assert.match(db.calls[db.calls.length - 1].sql, /DELETE FROM whatsapp_webhook_events/);
  } finally { pool.query = real; }
});

test('respuestas rápidas: solo Admin las cambia', () => {
  const run = (role) => {
    const out = { next: false, status: null };
    const res = { status: (code) => { out.status = code; return res; }, json: () => res };
    requireInboxAdmin({ inboxAccess: role ? { role } : undefined }, res, () => { out.next = true; });
    return out;
  };
  assert.deepEqual(run(ROLE_KEYS.admin), { next: true, status: null });
  assert.deepEqual(run('ventas'), { next: false, status: 403 });
  assert.deepEqual(run(null), { next: false, status: 403 });
});
