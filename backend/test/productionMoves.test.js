const test = require('node:test');
const assert = require('node:assert/strict');
const { cardsToApprove, lockCards, shareProgress } = require('../lib/productionMoves');

const db = (rows) => {
  const calls = [];
  return { calls, query: async (sql, params) => { calls.push({ sql, params }); return { rows }; } };
};
const card = (id, stage = 'pintado', required_qty = 10) => ({ id, stage, required_qty });

test('mover: bloquea las tarjetas y rechaza una pantalla vieja', async () => {
  const client = db([card(1), card(2)]);
  assert.equal((await lockCards(client, [1, 2], 'pintado')).length, 2);
  assert.match(client.calls[0].sql, /FOR UPDATE/);
  await assert.rejects(lockCards(client, [1, 2], 'soldado'), (err) => err.statusCode === 409);
  // Una tarjeta ya recibida deja de estar activa: no vuelve en la consulta.
  await assert.rejects(lockCards(client, [1, 2, 3]), (err) => err.statusCode === 409);
});

test('calidad: un lote que vuelve a Embalado no se aprueba dos veces', async () => {
  const client = db([{ card_id: 1 }]);
  assert.deepEqual((await cardsToApprove(client, [card(1), card(2)])).map((c) => c.id), [2]);
  assert.match(client.calls[0].sql, /from_stage = 'planificacion'/, 'solo desde que entró a planta en esta vuelta');
  assert.deepEqual(await cardsToApprove(client, []), []);
  assert.equal(client.calls.length, 1);
});

test('avance: reparte las piezas hechas en orden y sin pasarse', () => {
  assert.deepEqual(shareProgress([card(5, 'pintado', 4), card(2, 'pintado', 10)], 12), [{ id: 2, share: 10 }, { id: 5, share: 2 }]);
  assert.deepEqual(shareProgress([card(1)], 0), [{ id: 1, share: 0 }]);
});
