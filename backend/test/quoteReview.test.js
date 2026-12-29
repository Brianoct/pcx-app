const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanNote, setReviewFlag } = require('../lib/quoteReview');

const fakeDb = (quote) => {
  const calls = [];
  return { calls, query: async (sql, params) => {
    calls.push({ sql: String(sql), params });
    if (/^SELECT/.test(sql)) return { rows: quote ? [quote] : [] };
    return { rows: [{ review_flag_at: '2027-01-01T00:00:00Z', review_flag_note: params[2] ?? null }] };
  } };
};

test('la nota se limpia y se recorta', () => {
  assert.equal(cleanNote('  duplicada \n de la 120 '), 'duplicada de la 120');
  assert.equal(cleanNote(''), null);
  assert.equal(cleanNote('x'.repeat(500)).length, 200);
});

test('cualquiera marca su cotización; con historial global, cualquiera', async () => {
  const mine = await setReviewFlag(fakeDb({ id: 7, user_id: 5 }), { quoteId: 7, userId: 5, note: 'duplicada' });
  assert.equal(mine.review_flag_note, 'duplicada');
  assert.equal(mine.review_flag_by, 5);
  await assert.rejects(setReviewFlag(fakeDb({ id: 7, user_id: 5 }), { quoteId: 7, userId: 9 }), (e) => e.statusCode === 403);
  assert.ok((await setReviewFlag(fakeDb({ id: 7, user_id: 5 }), { quoteId: 7, userId: 9, canSeeAll: true })).review_flag_at);
  await assert.rejects(setReviewFlag(fakeDb(null), { quoteId: 7, userId: 5 }), (e) => e.statusCode === 404);
});

test('quitar la marca: Admin o quien la puso', async () => {
  const flagged = { id: 7, user_id: 5, review_flag_at: 'x', review_flag_by: 5 };
  assert.equal((await setReviewFlag(fakeDb(flagged), { quoteId: 7, userId: 5, clear: true })).review_flag_at, null);
  assert.equal((await setReviewFlag(fakeDb(flagged), { quoteId: 7, userId: 1, isAdmin: true, clear: true })).review_flag_at, null);
  await assert.rejects(setReviewFlag(fakeDb(flagged), { quoteId: 7, userId: 9, canSeeAll: true, clear: true }), (e) => e.statusCode === 403);
  await assert.rejects(setReviewFlag(fakeDb({ id: 7, user_id: 5 }), { quoteId: 7, userId: 5, clear: true }), (e) => e.statusCode === 409);
});

test('almacén marca los pedidos de su ciudad, no los de otra', async () => {
  const quote = { id: 5, user_id: 9, store_location: 'Cochabamba', review_flag_at: null };
  await setReviewFlag(fakeDb(quote), { quoteId: 5, userId: 3, storeCity: 'Cochabamba' });
  await assert.rejects(setReviewFlag(fakeDb(quote), { quoteId: 5, userId: 3, storeCity: 'Santa Cruz' }), (err) => err.statusCode === 403);
});
