const test = require('node:test');
const assert = require('node:assert/strict');
const { notifyWhatsAppInboxRealtime, whatsappWsClients } = require('../lib/whatsapp');

const fakeClient = (scope) => ({ readyState: 1, user: scope ? { id: 1, scope } : null, sent: [], send(raw) { this.sent.push(JSON.parse(raw)); } });

test('aviso en vivo: Admin recibe el evento; un vendedor solo «algo cambió», sin datos', () => {
  const admin = fakeClient('all');
  const seller = fakeClient('assigned');
  const unknown = fakeClient(null);
  const closed = { ...fakeClient('all'), readyState: 3 };
  [admin, seller, unknown, closed].forEach((client) => whatsappWsClients.add(client));
  try {
    notifyWhatsAppInboxRealtime('message_created', { conversation_id: 7, text: 'precio secreto', from_phone: '59170000000' });
    assert.equal(admin.sent[0].event, 'message_created');
    assert.equal(admin.sent[0].payload.conversation_id, 7);
    for (const limited of [seller, unknown]) {
      assert.equal(limited.sent.length, 1);
      assert.equal(limited.sent[0].event, 'refresh');
      assert.deepEqual(limited.sent[0].payload, {});
      assert.doesNotMatch(JSON.stringify(limited.sent[0]), /secreto|5917|"conversation_id"/);
    }
    assert.equal(closed.sent.length, 0);
  } finally {
    [admin, seller, unknown, closed].forEach((client) => whatsappWsClients.delete(client));
  }
});
