const test = require('node:test');
const assert = require('node:assert/strict');
const { callLogText, cleanSdp, finalStatus, handleCallWebhook, iceServers, parseCallEvents, postCallAction } = require('../lib/whatsappCalls');

const SDP = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n';
const connectIn = { contacts: [{ profile: { name: 'Marco' }, wa_id: '59170000041' }], calls: [{ id: 'wacid.A', from: '59170000041', to: '59177000000', event: 'connect', timestamp: '1798500000', direction: 'USER_INITIATED', session: { sdp_type: 'offer', sdp: SDP } }] };

test('llamadas: lee los avisos de Meta (inicio, fin y estados)', () => {
  const [incoming] = parseCallEvents(connectIn);
  assert.deepEqual([incoming.type, incoming.direction, incoming.customerPhone, incoming.customerName, incoming.sdpType], ['connect', 'inbound', '59170000041', 'Marco', 'offer']);
  const [answer] = parseCallEvents({ calls: [{ id: 'wacid.B', from: '59177000000', to: '59170000041', event: 'connect', direction: 'BUSINESS_INITIATED', session: { sdp_type: 'answer', sdp: SDP } }] });
  assert.deepEqual([answer.direction, answer.customerPhone, answer.sdpType], ['outbound', '59170000041', 'answer']);
  const [end] = parseCallEvents({ calls: [{ id: 'wacid.A', event: 'terminate', direction: 'USER_INITIATED', status: 'COMPLETED', duration: 151 }] });
  assert.deepEqual([end.type, end.status, end.durationSeconds], ['terminate', 'COMPLETED', 151]);
  const statuses = parseCallEvents({ statuses: [{ id: 'wacid.B', type: 'call', status: 'RINGING' }, { id: 'wamid.X', status: 'delivered' }, { id: 'wacid.B', type: 'call', status: 'OTRO' }] });
  assert.deepEqual(statuses.map((item) => [item.type, item.status]), [['status', 'RINGING']]);
  assert.deepEqual(parseCallEvents({ calls: [{ event: 'connect' }, { id: 'x', event: 'raro' }] }), []);
  assert.deepEqual(parseCallEvents(null), []);
});

test('llamadas: estado final y texto que queda en el chat', () => {
  assert.equal(finalStatus('active', { status: 'COMPLETED', durationSeconds: 30 }), 'ended');
  assert.equal(finalStatus('ringing', { status: 'COMPLETED', durationSeconds: null }), 'missed');
  assert.equal(finalStatus('rejected', { status: 'COMPLETED' }), 'rejected');
  assert.equal(finalStatus('answering', { status: 'FAILED' }), 'failed');
  assert.equal(callLogText({ direction: 'inbound', status: 'ended', durationSeconds: 151 }), 'Llamada recibida · 2:31');
  assert.equal(callLogText({ direction: 'outbound', status: 'ended', durationSeconds: 9 }), 'Llamada realizada · 0:09');
  assert.equal(callLogText({ direction: 'inbound', status: 'missed' }), 'Llamada perdida');
  assert.equal(callLogText({ direction: 'outbound', status: 'missed' }), 'Llamada sin contestar');
  assert.equal(callLogText({ direction: 'outbound', status: 'rejected' }), 'El cliente rechazó la llamada');
});

test('llamadas: datos de conexión válidos y servidores de apoyo', () => {
  assert.equal(cleanSdp(SDP), SDP);
  assert.throws(() => cleanSdp('hola'), /no son válidos/);
  assert.throws(() => cleanSdp(`${SDP}${'a'.repeat(20001)}`), /no son válidos/);
  assert.throws(() => cleanSdp('v=0\r\nm=video 9\r\n'), /no son válidos/);
  assert.deepEqual(iceServers({ WHATSAPP_CALL_ICE_SERVERS: '[{"urls":"stun:stun.example.org"},{"x":1}]' }), [{ urls: 'stun:stun.example.org' }]);
  assert.deepEqual(iceServers({ WHATSAPP_CALL_ICE_SERVERS: 'no es json' }), []);
  assert.deepEqual(iceServers({}), []);
});

test('llamadas: pedido a Meta y aviso claro cuando falta el permiso del cliente', async () => {
  const env = { WHATSAPP_ACCESS_TOKEN: 'secreto', WHATSAPP_PHONE_NUMBER_ID: '999', WHATSAPP_API_BASE: 'https://graph.example', WHATSAPP_GRAPH_VERSION: 'v20.0' };
  const seen = [];
  const ok = async (url, options) => { seen.push([url, options.headers.Authorization, JSON.parse(options.body)]); return { ok: true, json: async () => ({ calls: [{ id: 'wacid.B' }] }) }; };
  const out = await postCallAction({ to: '59170000041', action: 'connect', session: { sdp_type: 'offer', sdp: SDP } }, { fetchImpl: ok, env });
  assert.equal(out.calls[0].id, 'wacid.B');
  assert.deepEqual(seen[0].slice(0, 2), ['https://graph.example/v20.0/999/calls', 'Bearer secreto']);
  assert.deepEqual([seen[0][2].messaging_product, seen[0][2].action, seen[0][2].to], ['whatsapp', 'connect', '59170000041']);
  const noPermission = async () => ({ ok: false, status: 400, json: async () => ({ error: { code: 138006, message: 'No permission' } }) });
  await assert.rejects(postCallAction({ action: 'connect' }, { fetchImpl: noPermission, env }), (err) => err.code === 'call_permission_required' && err.statusCode === 409 && /permiso/.test(err.message));
  await assert.rejects(postCallAction({ action: 'connect' }, { fetchImpl: ok, env: {} }), /incompleta/);
});

// Base falsa mínima para el recorrido de una llamada entrante.
const fakeDb = ({ assigned = null, admins = [1] } = {}) => {
  const calls = [];
  const messages = [];
  return {
    calls, messages,
    query: async (sql, params = []) => {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      if (text.startsWith('INSERT INTO whatsapp_calls')) {
        if (calls.some((row) => row.wa_call_id === params[0])) return { rowCount: 0, rows: [] };
        const row = { id: calls.length + 1, wa_call_id: params[0], conversation_id: params[1], direction: 'inbound', status: 'ringing', offer_sdp: params[2], user_id: null, answer_sdp: null, ended_at: null };
        calls.push(row); return { rowCount: 1, rows: [{ id: row.id }] };
      }
      if (text.startsWith('SELECT * FROM whatsapp_calls')) return { rows: calls.filter((row) => row.wa_call_id === params[0]) };
      if (text.startsWith('SELECT assigned_user_id')) return { rows: [{ assigned_user_id: assigned }] };
      if (text.startsWith('SELECT COALESCE(NULLIF(ct.profile_name')) return { rows: [{ name: 'Marco' }] };
      if (text.startsWith('SELECT id FROM users')) return { rows: admins.map((id) => ({ id })) };
      if (text.startsWith('UPDATE whatsapp_calls SET status = $2')) { Object.assign(calls.find((row) => row.id === params[0]), { status: params[1], duration_seconds: params[2], ended_at: new Date(), offer_sdp: null }); return { rowCount: 1 }; }
      if (text.startsWith('INSERT INTO whatsapp_messages')) { messages.push(params[3]); return { rowCount: 1 }; }
      return { rowCount: 1, rows: [] };
    }
  };
};
const harness = (db) => {
  const sent = [];
  return {
    sent,
    deps: {
      db,
      notifyUsers: (ids, event, payload) => sent.push([ids, event, payload]),
      notifyInbox: () => {},
      ensureConversation: async () => ({ conversationId: 9, assignedUserId: db.assigned ?? null }),
      autoAssign: async () => null,
      ring: async ({ callId, recipients, name }) => { sent.push([recipients, 'ring', `${callId}:${name}`]); },
      stopRing: async ({ recipients, outcome, name }) => { sent.push([recipients, 'stop_ring', `${outcome}:${name}`]); }
    }
  };
};

test('llamada entrante: suena a quien atiende el chat, una sola vez, y sin exponer los datos de conexión', async () => {
  const db = fakeDb({ assigned: 5 });
  const { sent, deps } = harness(db);
  await handleCallWebhook(connectIn, deps);
  await handleCallWebhook(connectIn, deps); // reintento de Meta
  assert.equal(db.calls.length, 1);
  assert.deepEqual(sent.map(([ids, event]) => [ids, event]), [[[5], 'incoming'], [[5], 'ring']]);
  assert.deepEqual(sent[0][2], { call_id: 1, conversation_id: 9, name: 'Marco', phone: '59170000041' });
  assert.equal(JSON.stringify(sent).includes('m=audio'), false);
});

test('llamada entrante sin dueño: suena a los Admin; si nadie contesta queda como perdida en el chat', async () => {
  const db = fakeDb({ admins: [1, 2] });
  const { sent, deps } = harness(db);
  await handleCallWebhook(connectIn, deps);
  assert.deepEqual(sent[0][0], [1, 2]);
  const end = { calls: [{ id: 'wacid.A', event: 'terminate', direction: 'USER_INITIATED', status: 'COMPLETED' }] };
  await handleCallWebhook(end, deps);
  await handleCallWebhook(end, deps);
  assert.deepEqual([db.calls[0].status, db.calls[0].offer_sdp], ['missed', null]);
  assert.deepEqual(db.messages, ['Llamada perdida']);
  assert.deepEqual(sent.filter(([, event]) => event === 'ended').map(([ids, , payload]) => [ids, payload.status]), [[[1, 2], 'missed']]);
  // El timbre del teléfono pasa a «llamada perdida», una sola vez.
  assert.deepEqual(sent.filter(([, event]) => event === 'stop_ring'), [[[1, 2], 'stop_ring', 'missed:Marco']]);
});

test('llamada que hicimos: la respuesta de Meta llega solo a quien llama', async () => {
  const db = fakeDb();
  db.calls.push({ id: 1, wa_call_id: 'wacid.B', conversation_id: 9, direction: 'outbound', status: 'ringing', user_id: 5, answer_sdp: null, ended_at: null });
  const { sent, deps } = harness(db);
  await handleCallWebhook({ calls: [{ id: 'wacid.B', to: '59170000041', event: 'connect', direction: 'BUSINESS_INITIATED', session: { sdp_type: 'answer', sdp: SDP } }] }, deps);
  await handleCallWebhook({ statuses: [{ id: 'wacid.B', type: 'call', status: 'ACCEPTED' }] }, deps);
  assert.deepEqual(sent.map(([ids, event]) => [ids, event]), [[[5], 'answer'], [[5], 'status']]);
  assert.equal(sent[0][2].sdp, SDP);
  // Un aviso de una llamada desconocida no hace nada.
  await handleCallWebhook({ calls: [{ id: 'wacid.Z', event: 'terminate' }] }, deps);
  assert.equal(sent.length, 2);
});
