const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTurnBoard, nextByTurn, takeTurn } = require('../lib/salesTurns');

const users = [{ id: 3 }, { id: 5 }, { id: 9 }];
const has = (entries) => new Map(entries);

test('a igual cuenta, sigue el orden y vuelve al primero', () => {
  assert.equal(nextByTurn(users, has([]), null).id, 3);
  assert.equal(nextByTurn(users, has([]), 3).id, 5);
  assert.equal(nextByTurn(users, has([]), 9).id, 3);
  // El último asignado ya no vende: empieza de nuevo.
  assert.equal(nextByTurn(users, has([]), 4).id, 3);
  assert.equal(nextByTurn([], has([]), 3), null);
});

test('quien atendió a cuatro espera a que los demás lo alcancen', () => {
  const count = has([[3, 4], [5, 1], [9, 1]]);
  const given = [];
  let last = 9;
  for (let i = 0; i < 9; i += 1) {
    last = nextByTurn(users, count, last).id;
    count.set(last, (count.get(last) || 0) + 1);
    given.push(last);
  }
  assert.deepEqual(given, [5, 9, 5, 9, 5, 9, 3, 5, 9]);
});

test('entregar un turno bloquea la fila, cuenta y guarda al asignado', async () => {
  const calls = [];
  const client = { query: async (sql, params) => {
    calls.push(sql);
    if (/FOR UPDATE/.test(sql)) return { rows: [{ last_assigned_user_id: 3 }] };
    if (/COUNT\(DISTINCT customer\)/.test(sql)) { assert.deepEqual(params, [[3, 5, 9]]); return { rows: [{ user_id: 5, customers: 2 }, { user_id: 3, customers: 1 }] }; }
    if (/^UPDATE/.test(sql)) assert.deepEqual(params, [9]);
    return { rows: [] };
  } };
  assert.equal((await takeTurn(client, users)).id, 9);
  assert.ok(calls.findIndex((sql) => /FOR UPDATE/.test(sql)) < calls.findIndex((sql) => /COUNT/.test(sql)));
  assert.equal(await takeTurn(client, []), null);
});

test('el tablero de Admin no mueve el turno', async () => {
  const db = { query: async (sql) => { assert.ok(!/UPDATE|INSERT/.test(sql)); return { rows: /COUNT/.test(sql) ? [{ user_id: 3, customers: 4 }] : [{ last_assigned_user_id: 9 }] }; } };
  assert.deepEqual(await loadTurnBoard(db, users), { next_user_id: 5, rows: [{ user_id: 3, customers: 4 }, { user_id: 5, customers: 0 }, { user_id: 9, customers: 0 }] });
});
