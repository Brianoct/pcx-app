const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeStartPhone, resolveStartChat } = require('../lib/whatsappStartChat');

test('celular para chat nuevo: Bolivia de 8 dígitos recibe el 591', () => {
  assert.equal(normalizeStartPhone('700 00041'), '59170000041');
  assert.equal(normalizeStartPhone('+591 700-00041'), '59170000041');
  assert.equal(normalizeStartPhone('0054 9 11 5555 1234'), '5491155551234');
  assert.equal(normalizeStartPhone('12345'), '');
  assert.equal(normalizeStartPhone(''), '');
  // Un fijo de 8 dígitos (no empieza en 6 o 7) no se adivina.
  assert.equal(normalizeStartPhone('44123456'), '');
});

// Base falsa: una conversación existente opcional y registro de lo que se escribe.
const fakeClient = ({ existing = null } = {}) => {
  const writes = [];
  return {
    writes,
    query: async (sql, params = []) => {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      if (text.startsWith('SELECT c.id, c.assigned_user_id')) return existing ? { rowCount: 1, rows: [existing] } : { rowCount: 0, rows: [] };
      writes.push([text.split(' ').slice(0, 3).join(' '), params]);
      return { rowCount: 1, rows: [] };
    }
  };
};
const deps = ({ owner = null, assigned = null } = {}) => ({
  findOwner: async () => owner,
  ensureConversation: async () => ({ conversationId: 9, assignedUserId: assigned })
});
const seller = { id: 5, scope: 'assigned' };
const admin = { id: 1, scope: 'all' };

test('chat nuevo: un número nuevo queda con el vendedor que lo abre', async () => {
  const client = fakeClient();
  const out = await resolveStartChat(client, { phone: '70000041', name: ' Marco ', user: seller }, deps());
  assert.deepEqual(out, { conversation_id: 9, created: true, assigned_user_id: 5, phone: '59170000041' });
  assert.equal(client.writes[0][0], 'UPDATE whatsapp_conversations SET');
  assert.deepEqual(client.writes[1][1], [9, 5, 'chat_started_by_seller', 5]);
});

test('chat nuevo: Admin lo abre sin asignar, salvo que el número sea de la cartera de un vendedor', async () => {
  const free = fakeClient();
  assert.equal((await resolveStartChat(free, { phone: '70000041', user: admin }, deps())).assigned_user_id, null);
  assert.equal(free.writes.length, 0);
  const owned = fakeClient();
  const out = await resolveStartChat(owned, { phone: '70000041', user: admin }, deps({ owner: { owner_user_id: 7, owner_active: true, owner_name: 'Carmen' } }));
  assert.equal(out.assigned_user_id, 7);
  assert.deepEqual(owned.writes[1][1], [9, 7, 'chat_started_cartera_owner', 1]);
});

test('chat nuevo: un vendedor no abre el chat de un cliente ajeno', async () => {
  await assert.rejects(
    resolveStartChat(fakeClient(), { phone: '70000041', user: seller }, deps({ owner: { owner_user_id: 7, owner_active: true, owner_name: 'Carmen' } })),
    /lo atiende Carmen/
  );
  await assert.rejects(resolveStartChat(fakeClient({ existing: { id: 9, assigned_user_id: 7 } }), { phone: '70000041', user: seller }, deps({ assigned: 7 })), /ya lo atiende otra persona/);
  // Chat existente sin asignar: lo reparte Admin, el vendedor no se lo queda.
  const waiting = fakeClient({ existing: { id: 9, assigned_user_id: null } });
  await assert.rejects(resolveStartChat(waiting, { phone: '70000041', user: seller }, deps()), /sin asignar. Admin lo reparte/);
  assert.equal(waiting.writes.length, 0);
  // ...salvo que el número sea de su propia cartera.
  const mine = await resolveStartChat(fakeClient({ existing: { id: 9, assigned_user_id: null } }), { phone: '70000041', user: seller }, deps({ owner: { owner_user_id: 5, owner_active: true } }));
  assert.equal(mine.assigned_user_id, 5);
  // Dueño inactivo en la cartera: no bloquea.
  const out = await resolveStartChat(fakeClient(), { phone: '70000041', user: seller }, deps({ owner: { owner_user_id: 7, owner_active: false } }));
  assert.equal(out.assigned_user_id, 5);
});

test('chat nuevo: el chat propio ya existente se reabre sin cambios; celular inválido se rechaza', async () => {
  const client = fakeClient({ existing: { id: 9, assigned_user_id: 5 } });
  const out = await resolveStartChat(client, { phone: '70000041', user: seller }, deps({ assigned: 5 }));
  assert.deepEqual([out.created, out.assigned_user_id, client.writes.length], [false, 5, 0]);
  await assert.rejects(resolveStartChat(fakeClient(), { phone: '123', user: seller }, deps()), /celular válido/);
});
