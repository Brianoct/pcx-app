const express = require('express');
const bcrypt = require('bcrypt');
const rateLimit = require('express-rate-limit');
const { pool } = require('../db');
const { authenticateToken, requireRole } = require('../lib/authMiddleware');
const { canAccessPanel } = require('../lib/rbac');
const { cleanEmail, loginAttemptKey, maskEmail, signSession, waitMinutes } = require('../lib/session');
const { loadUserContext, normalizeDisplayName, resolveUserDisplayName } = require('../lib/users');
const { deviceLabelFromUserAgent } = require('../lib/deviceInfo');

const router = express.Router();

// Los celulares ponen mayúscula inicial o un espacio al final: igual es la misma persona.
const findByEmail = async (email) => (await pool.query('SELECT * FROM users WHERE LOWER(TRIM(email)) = $1 ORDER BY is_active DESC, id LIMIT 1', [email])).rows[0];


// Auditoría de accesos: nunca bloquea el login — si el INSERT falla solo se
// registra en el log del servidor.
// De quien no es del equipo (un cliente que se confundió) no se guarda el correo.
const recordLoginAttempt = (req, { userId, email, success }) => {
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 500);
  const deviceId = String(req.headers['x-pcx-device'] || '').slice(0, 64) || null;
  pool.query(
    `INSERT INTO login_history (user_id, email, success, ip, device_id, device_label, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [userId || null, String((userId ? email : maskEmail(email)) || '').slice(0, 255), success, req.ip || null,
     deviceId, deviceLabelFromUserAgent(userAgent), userAgent]
  ).catch((err) => console.error('login_history insert failed:', err.message));
};

// Solo cuentan los intentos fallidos. Diez por persona y, por si alguien prueba
// muchos correos, sesenta por conexión.
const tooMany = (req, res) => {
  const minutes = waitMinutes(req.rateLimit?.resetTime);
  res.status(429).json({ error: `Demasiados intentos. Espera ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} o pide una contraseña nueva.` });
};
const attempts = (options) => rateLimit({ windowMs: 15 * 60 * 1000, standardHeaders: true, legacyHeaders: false, handler: tooMany, ...options });
const loginLimiters = [
  attempts({ limit: 60, skipSuccessfulRequests: true }),
  attempts({ limit: 10, skipSuccessfulRequests: true, keyGenerator: loginAttemptKey })
];
const helpLimiter = attempts({ limit: 5, windowMs: 60 * 60 * 1000, handler: (_req, res) => res.status(429).json({ error: 'Ya enviaste varios pedidos. Habla directo con tu administrador.' }) });

// ─── REGISTER new user (admin only) ────────────────────────────────────────
router.post('/api/register', authenticateToken, requireRole(['admin']), async (req, res) => {
  const { email, password, role, city, phone, display_name } = req.body;
  if (!email || !password || !role) {
    return res.status(400).json({ error: 'Faltan campos requeridos' });
  }

  // Validate phone (optional, but if provided must be 8 digits)
  if (phone && !/^\d{8}$/.test(phone)) {
    return res.status(400).json({ error: 'Teléfono debe tener exactamente 8 dígitos numéricos' });
  }

  try {
    const safeDisplayName = normalizeDisplayName(display_name, { required: false });
    const hashedPass = await bcrypt.hash(password, 10);
    await pool.query(
      'INSERT INTO users (email, password_hash, role, city, phone, display_name, must_change_password) VALUES ($1, $2, $3, $4, $5, $6, TRUE)',
      [cleanEmail(email), hashedPass, role, city || null, phone || null, safeDisplayName]
    );
    res.status(201).json({ message: 'User created' });
  } catch (err) {
    console.error(err);
    if (err.code === '23505') return res.status(409).json({ error: 'El correo ya existe' });
    res.status(500).json({ error: 'Registro fallido' });
  }
});

// ─── LOGIN ──────────────────────────────────────────────────────────────────
router.post('/api/login', loginLimiters, async (req, res) => {
  const email = cleanEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) return res.status(400).json({ error: 'Faltan correo o contraseña' });

  try {
    const user = await findByEmail(email);
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      recordLoginAttempt(req, { userId: user ? user.id : null, email, success: false });
      return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
    }
    if (user.is_active === false) {
      recordLoginAttempt(req, { userId: user.id, email, success: false });
      return res.status(403).json({ error: 'Tu cuenta está desactivada. Habla con tu administrador.' });
    }
    recordLoginAttempt(req, { userId: user.id, email, success: true });
    // Entró: ya no necesita ayuda.
    if (user.password_help_at) await pool.query('UPDATE users SET password_help_at = NULL WHERE id = $1', [user.id]);
    res.json({ ...signSession(user), must_change_password: user.must_change_password === true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo iniciar sesión. Intenta de nuevo.' });
  }
});

// «Olvidé mi contraseña»: avisa a los administradores en la campana. Responde
// siempre lo mismo para no revelar qué correos tienen cuenta.
router.post('/api/login/help', helpLimiter, async (req, res) => {
  const email = cleanEmail(req.body?.email);
  if (!email) return res.status(400).json({ error: 'Escribe tu correo' });
  try {
    const user = await findByEmail(email);
    if (user && user.is_active !== false) await pool.query('UPDATE users SET password_help_at = NOW() WHERE id = $1', [user.id]);
    res.json({ message: 'Aviso enviado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo enviar el aviso. Intenta de nuevo.' });
  }
});

// ─── LIST assignable sellers for delegated quote assignment ──────────────────
router.get('/api/sellers/assignable', authenticateToken, async (req, res) => {
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  if (!canAccessPanel(userContext.panel_access, userContext.role, 'cotizar')) {
    return res.status(403).json({ error: 'No tienes permiso para cotizar' });
  }

  try {
    const result = await pool.query(
      `SELECT id, email, display_name, role
       FROM users
       WHERE is_active = TRUE
         AND (role ILIKE '%ventas%' OR role ILIKE '%sales%' OR role ILIKE '%vendedor%')
       ORDER BY email ASC`
    );
    res.json(
      result.rows.map((row) => ({
        id: row.id,
        email: row.email,
        role: row.role,
        display_name: resolveUserDisplayName(row, 'Vendedor')
      }))
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo cargar la lista de vendedores' });
  }
});

// Backward compatible alias for legacy frontend calls.
router.get('/api/users/sales', authenticateToken, async (req, res) => {
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  if (!canAccessPanel(userContext.panel_access, userContext.role, 'cotizar')) {
    return res.status(403).json({ error: 'No tienes permiso para cotizar' });
  }
  try {
    const result = await pool.query(
      `SELECT id, email, display_name, role
       FROM users
       WHERE is_active = TRUE
         AND (role ILIKE '%ventas%' OR role ILIKE '%sales%' OR role ILIKE '%vendedor%')
       ORDER BY email ASC`
    );
    res.json(result.rows.map((row) => ({
      id: row.id,
      email: row.email,
      role: row.role,
      display_name: resolveUserDisplayName(row, 'Vendedor')
    })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo cargar la lista de vendedores' });
  }
});

module.exports = router;
