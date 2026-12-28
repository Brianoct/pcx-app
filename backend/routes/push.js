const express = require('express');
const { authenticateToken } = require('../lib/authMiddleware');
const { loadKeys, removeSubscription, saveSubscription, sendPushToUsers } = require('../lib/push');

const router = express.Router();

// Llave pública con la que el navegador se registra para recibir avisos.
router.get('/api/push/config', authenticateToken, async (req, res) => {
  try {
    const keys = await loadKeys();
    res.json({ enabled: true, public_key: keys.publicKey });
  } catch (err) {
    console.error('Push config error:', err.message);
    res.json({ enabled: false });
  }
});

// Este navegador o teléfono quiere recibir avisos del usuario que inició sesión.
router.post('/api/push/subscribe', authenticateToken, async (req, res) => {
  try {
    await saveSubscription(Number(req.user.id), req.body?.subscription, req.headers['user-agent']);
    res.status(201).json({ ok: true });
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'No se pudieron activar los avisos' });
  }
});

router.post('/api/push/unsubscribe', authenticateToken, async (req, res) => {
  try {
    await removeSubscription(Number(req.user.id), req.body?.endpoint);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudieron desactivar los avisos' });
  }
});

// Aviso de prueba a los equipos del propio usuario.
router.post('/api/push/test', authenticateToken, async (req, res) => {
  const sent = await sendPushToUsers([Number(req.user.id)], { title: 'PCX', body: 'Los avisos están activos en este equipo.', url: '/#/whatsapp', tag: 'pcx-prueba' });
  res.json({ sent });
});

module.exports = router;
