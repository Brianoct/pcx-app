// Sesiones y contraseñas: firma, vigencia y límite de intentos.
const jwt = require('jsonwebtoken');
const { ipKeyGenerator } = require('express-rate-limit');
const { buildUserPayload } = require('./users');

const SESSION_ENDED = 'Tu contraseña cambió. Ingresa de nuevo.';

// 7 días: con 24 h la sesión vencía a media jornada y el vendedor no podía
// guardar hasta volver a ingresar. Desactivar a alguien o cambiar su
// contraseña corta el acceso al instante igual.
const signSession = (userRow) => {
  const user = buildUserPayload(userRow);
  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role, city: user.city, phone: user.phone, panel_access: user.panel_access },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
  return { token, user };
};

// El token guarda el segundo en que se firmó: la marca va igual de redonda y
// con el mismo reloj, para que el token nuevo de ese instante siga sirviendo.
const passwordChangeMark = (now = Date.now()) => new Date(Math.floor(now / 1000) * 1000);
const isSessionCurrent = (decoded, changedAt) => !changedAt || Number(decoded?.iat || 0) * 1000 >= new Date(changedAt).getTime();

const cleanEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase().slice(0, 255) : '');
// ju•••@gmail.com: se ve que alguien probó, no quién.
const maskEmail = (value) => {
  const email = cleanEmail(value);
  const at = email.indexOf('@');
  return `${email.slice(0, at > 3 ? 2 : 1)}•••${at >= 0 ? email.slice(at) : ''}`;
};
// Los intentos se cuentan por persona, no por oficina: todos salen a internet
// con la misma dirección y uno que olvidó su clave dejaba a todos afuera.
const loginAttemptKey = (req) => `${ipKeyGenerator(req.ip || '')}|${cleanEmail(req.body?.email)}`;
const waitMinutes = (resetTime, now = Date.now()) => Math.max(1, Math.ceil((new Date(resetTime).getTime() - now) / 60000) || 1);

module.exports = { SESSION_ENDED, cleanEmail, isSessionCurrent, loginAttemptKey, maskEmail, passwordChangeMark, signSession, waitMinutes };
