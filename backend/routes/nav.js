const express = require('express');
const { pool } = require('../db');
const { authenticateToken } = require('../lib/authMiddleware');
const { loadUserContext } = require('../lib/users');
const { resolveCrmScope } = require('../lib/customers');
const { buildNavSummary, searchEverything } = require('../lib/navSummary');
const { resolveWhatsAppInboxAccess } = require('../lib/whatsapp');

const router = express.Router();

// Cuentas del menú, la campana y el Inicio. Liviano: se consulta cada minuto.
router.get('/api/nav/summary', authenticateToken, async (req, res) => {
  try {
    const user = await loadUserContext(req.user.id);
    if (!user) return res.status(401).json({ error: 'Usuario no encontrado' });
    const inboxAccess = await resolveWhatsAppInboxAccess(user);
    return res.json(await buildNavSummary(pool, user, { inboxAccess, canEditCustomers: resolveCrmScope(user) === 'full' }));
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'No se pudo cargar el resumen' });
  }
});

// Búsqueda de la barra superior: clientes, celulares y N.º de pedido.
router.get('/api/nav/search', authenticateToken, async (req, res) => {
  try {
    const user = await loadUserContext(req.user.id);
    if (!user) return res.status(401).json({ error: 'Usuario no encontrado' });
    return res.json(await searchEverything(pool, user, req.query.q, { canSeeCustomers: Boolean(resolveCrmScope(user)) }));
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'No se pudo buscar' });
  }
});

module.exports = router;
