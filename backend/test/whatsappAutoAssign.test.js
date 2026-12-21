const test = require('node:test');
const assert = require('node:assert/strict');
const { WHATSAPP_AUTO_ASSIGN_FLAG, autoAssignInboundConversation, isWhatsAppAutoAssignEnabled } = require('../lib/whatsapp');

// Cliente falso: solo responde la consulta del interruptor.
const flagClient = (rows) => {
  const queries = [];
  return {
    queries,
    query: async (sql, params) => { queries.push({ sql, params }); return { rowCount: rows.length, rows }; }
  };
};
const spies = ({ owner = null, next = 22 } = {}) => {
  const calls = [];
  return {
    calls,
    assignToOwner: async (_c, id, phone) => { calls.push(['cartera', id, phone]); return owner; },
    assignRoundRobin: async (_c, id, opts) => { calls.push(['round_robin', id, opts]); return next; }
  };
};

test('interruptor: apagado si no existe la fila, o si está en false', async () => {
  assert.equal(await isWhatsAppAutoAssignEnabled(flagClient([])), false);
  assert.equal(await isWhatsAppAutoAssignEnabled(flagClient([{ enabled: false }])), false);
  const client = flagClient([{ enabled: true }]);
  assert.equal(await isWhatsAppAutoAssignEnabled(client), true);
  assert.deepEqual(client.queries[0].params, [WHATSAPP_AUTO_ASSIGN_FLAG]);
  assert.equal(WHATSAPP_AUTO_ASSIGN_FLAG, 'whatsapp_auto_assign');
});

test('apagado: la conversación queda sin asignar y no se toca cartera ni el turno', async () => {
  for (const rows of [[], [{ enabled: false }]]) {
    const s = spies({ owner: 7 });
    const assigned = await autoAssignInboundConversation(flagClient(rows), 5, '59170000001', s);
    assert.equal(assigned, null);
    assert.deepEqual(s.calls, []);
  }
});

test('encendido: cliente de cartera va a su vendedor, sin gastar turno', async () => {
  const s = spies({ owner: 7 });
  const assigned = await autoAssignInboundConversation(flagClient([{ enabled: true }]), 5, '59170000001', s);
  assert.equal(assigned, 7);
  assert.deepEqual(s.calls, [['cartera', 5, '59170000001']]);
});

test('encendido: cliente nuevo va por round robin', async () => {
  const s = spies({ owner: null, next: 22 });
  const assigned = await autoAssignInboundConversation(flagClient([{ enabled: true }]), 5, '59170000002', s);
  assert.equal(assigned, 22);
  assert.deepEqual(s.calls, [
    ['cartera', 5, '59170000002'],
    ['round_robin', 5, { reason: 'auto_round_robin_inbound', changedBy: null }]
  ]);
});

test('encendido sin vendedores activos: queda sin asignar', async () => {
  const s = spies({ owner: null, next: null });
  assert.equal(await autoAssignInboundConversation(flagClient([{ enabled: true }]), 5, '59170000003', s), null);
});
