const test = require('node:test');
const assert = require('node:assert/strict');
const { flagWrongNumber, previousInRotation, quoteIdsInText, returnTurnForQuote } = require('../lib/sitePhoneCheck');

test('lee el número de cotización que nombra el mensaje del cliente', () => {
  assert.deepEqual(quoteIdsInText('Hola PCX, guardé la cotización N.º 482 en la web y quiero que la revisen.'), [482]);
  assert.deepEqual(quoteIdsInText('mi pedido #77'), [77]);
  assert.deepEqual(quoteIdsInText('yo no pedí nada, tengo 2 hijos'), []);
});

test('devolver el turno: queda como último asignado quien va antes en la lista', () => {
  const users = [{ id: 3 }, { id: 5 }, { id: 9 }];
  assert.equal(previousInRotation(users, 5).id, 3);
  assert.equal(previousInRotation(users, 3).id, 9);
  assert.equal(previousInRotation(users, 99), null);
  assert.equal(previousInRotation([{ id: 3 }], 3), null);
});

const fakeClient = (quote) => {
  const calls = [];
  return {
    calls,
    query: async (sql, params) => {
      calls.push({ sql: String(sql), params });
      if (/SELECT id, user_id, status/.test(sql)) return { rows: quote ? [quote] : [], rowCount: quote ? 1 : 0 };
      if (/UPDATE customers/.test(sql)) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    }
  };
};
const siteQuote = (extra = {}) => ({ id: 10, user_id: 5, status: 'Cotizado', customer_phone: '70000041', origen_detalle: 'sitio web · tiktok', shipping_notes: 'Cotización hecha por el cliente en el sitio web. Asignada automáticamente a Maria (por turno).', phone_status: 'sin_confirmar', ...extra });
const eligible = async () => [{ id: 3 }, { id: 5 }, { id: 9 }];

test('número equivocado: marca el pedido, devuelve el turno y saca el número de la cartera', async () => {
  const client = fakeClient(siteQuote());
  const out = await flagWrongNumber(client, { quoteId: 10, userId: 5 }, { loadEligible: eligible });
  assert.deepEqual(out, { id: 10, phone_status: 'equivocado', turn_returned: true, cartera_cleared: true });
  const turn = client.calls.find((c) => /whatsapp_round_robin_state/.test(c.sql));
  assert.deepEqual(turn.params, [3]);
  assert.ok(client.calls.some((c) => c.sql === 'COMMIT'));
});

test('número equivocado: si llegó por cartera no se mueve el turno', async () => {
  const client = fakeClient(siteQuote({ shipping_notes: 'Asignada automáticamente a Maria (ya atiende a este cliente).' }));
  const out = await flagWrongNumber(client, { quoteId: 10, userId: 5 }, { loadEligible: eligible });
  assert.equal(out.turn_returned, false);
  assert.ok(!client.calls.some((c) => /whatsapp_round_robin_state/.test(c.sql)));
});

test('número equivocado: solo quien atiende o Admin, solo pedidos del sitio sin avanzar ni confirmar', async () => {
  const run = (quote, who = { userId: 5 }) => flagWrongNumber(fakeClient(quote), { quoteId: 10, ...who }, { loadEligible: eligible });
  await assert.rejects(run(siteQuote(), { userId: 9 }), (e) => e.statusCode === 403);
  assert.equal((await run(siteQuote(), { userId: 1, isAdmin: true })).phone_status, 'equivocado');
  await assert.rejects(run(siteQuote({ origen_detalle: 'tienda' })), (e) => e.statusCode === 400);
  await assert.rejects(run(siteQuote({ status: 'Pagado' })), (e) => e.statusCode === 409);
  await assert.rejects(run(siteQuote({ phone_status: 'confirmado' })), (e) => e.statusCode === 409);
  await assert.rejects(run(siteQuote({ phone_status: 'equivocado' })), (e) => e.statusCode === 409);
  await assert.rejects(run(null), (e) => e.statusCode === 404);
  const failed = fakeClient(siteQuote({ status: 'Pagado' }));
  await assert.rejects(flagWrongNumber(failed, { quoteId: 10, userId: 5 }));
  assert.ok(failed.calls.some((c) => c.sql === 'ROLLBACK'));
});

test('borrar un pedido del sitio devuelve el turno solo si llegó por turno y no se vendió', async () => {
  const run = async (extra) => { const client = fakeClient(null); const out = await returnTurnForQuote(client, siteQuote(extra), { loadEligible: eligible }); return { out, client }; };
  const ok = await run({});
  assert.equal(ok.out, true);
  assert.deepEqual(ok.client.calls[0].params, [3]);
  assert.equal((await run({ shipping_notes: 'Asignada automáticamente a Maria (ya atiende a este cliente).' })).out, false);
  assert.equal((await run({ status: 'Pagado' })).out, false);
  assert.equal((await run({ phone_status: 'equivocado' })).out, false); // ya se devolvió al marcarlo
  assert.equal((await run({ origen_detalle: 'tienda' })).out, false);
  assert.equal((await run({ user_id: null })).out, false);
  assert.equal(await returnTurnForQuote(fakeClient(null), undefined, { loadEligible: eligible }), false);
});
