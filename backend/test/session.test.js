const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'solo-para-pruebas';
const { cleanEmail, isSessionCurrent, loginAttemptKey, maskEmail, passwordChangeMark, signSession, waitMinutes } = require('../lib/session');

test('cambiar la contraseña cierra lo anterior y deja vivo el token nuevo', () => {
  const now = Date.parse('2027-01-08T15:00:00.700Z');
  const mark = passwordChangeMark(now);
  const second = Math.floor(now / 1000);
  assert.equal(isSessionCurrent({ iat: second }, mark), true, 'el token firmado en ese mismo segundo sirve');
  assert.equal(isSessionCurrent({ iat: second - 1 }, mark), false);
  assert.equal(isSessionCurrent({ iat: 1 }, null), true, 'quien nunca la cambió sigue adentro');
  assert.equal(isSessionCurrent({}, mark), false);
});

test('el token lleva a la persona y no su contraseña', () => {
  const { token, user } = signSession({ id: 9, email: 'ana@x.com', role: 'Ventas', password_hash: 'secreto', panel_access: {} });
  const data = jwt.verify(token, process.env.JWT_SECRET);
  assert.equal(data.id, 9);
  assert.equal(isSessionCurrent(data, passwordChangeMark()), true);
  assert.doesNotMatch(JSON.stringify([data, user]), /secreto|password/);
});

test('los intentos se cuentan por persona aunque compartan la oficina', () => {
  const key = (ip, email) => loginAttemptKey({ ip, body: { email } });
  assert.notEqual(key('10.0.0.1', 'ana@x.com'), key('10.0.0.1', 'beto@x.com'));
  assert.equal(key('10.0.0.1', ' ANA@x.com '), key('10.0.0.1', 'ana@x.com'));
  assert.equal(cleanEmail({ $ne: 1 }), '');
  assert.ok(key(undefined, undefined));
});

test('la espera se dice en minutos enteros', () => {
  assert.deepEqual([waitMinutes(601000, 1000), waitMinutes(1500, 1000), waitMinutes(0, 1000), waitMinutes(undefined)], [10, 1, 1, 1]);
});

test('el correo de quien no es del equipo queda oculto', () => {
  assert.deepEqual([maskEmail(' Cliente@Correo.com '), maskEmail('ana@x.com'), maskEmail('a@x.com'), maskEmail('70000001'), maskEmail(null)],
    ['cl•••@correo.com', 'a•••@x.com', 'a•••@x.com', '7•••', '•••']);
});
