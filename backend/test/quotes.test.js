const test = require('node:test');
const assert = require('node:assert/strict');
const { FINALIZED_QUOTE_STATUSES, isAllowedStatus, normalizeQuotePaymentMethod, QUOTE_STATUSES } = require('../lib/quotes');
const { parseBooleanLike } = require('../lib/util');

test('normalizeQuotePaymentMethod accepts known methods case-insensitively', () => {
  assert.equal(normalizeQuotePaymentMethod('qr'), 'QR');
  assert.equal(normalizeQuotePaymentMethod('EFECTIVO'), 'Efectivo');
  assert.equal(normalizeQuotePaymentMethod('mixto'), 'Mixto');
});

test('normalizeQuotePaymentMethod rejects unknown values', () => {
  assert.equal(normalizeQuotePaymentMethod('bitcoin'), null);
});

test('quote status list keeps its workflow order', () => {
  assert.deepEqual(QUOTE_STATUSES, ['Cotizado', 'Pagado', 'Embalado', 'Enviado']);
});

test('Confirmado ya no se elige, pero una cotización antigua lo conserva y repone inventario', () => {
  assert.equal(isAllowedStatus('Confirmado', 'Cotizado'), false);
  assert.equal(isAllowedStatus('Confirmado'), false);
  assert.equal(isAllowedStatus('Confirmado', 'Confirmado'), true);
  assert.equal(isAllowedStatus('Pagado', 'Confirmado'), true);
  assert.equal(isAllowedStatus('Inventado', 'Inventado'), false);
  assert.ok(FINALIZED_QUOTE_STATUSES.includes('Confirmado'));
});

test('parseBooleanLike coerces common representations', () => {
  assert.equal(parseBooleanLike(true), true);
  assert.equal(parseBooleanLike('true'), true);
  assert.equal(parseBooleanLike('0'), false);
  assert.equal(parseBooleanLike(undefined, true), true);
});
