// Sitio público: el cliente guarda su cotización terminada.
// POST /api/site/quotes no pide sesión; por eso valida todo, recalcula los
// precios y limita los envíos por conexión (ver lib/siteQuote.js).
const express = require('express');
const rateLimit = require('express-rate-limit');
const { pool } = require('../db');
const { createSiteQuote } = require('../lib/siteQuote');
const { REASON_TEXT, assignSiteQuoteOwner } = require('../lib/siteQuoteAssign');
const { upsertCustomerFromQuote } = require('../lib/customers');

const assignOwner = async (client, input) => {
  const owner = await assignSiteQuoteOwner(client, input);
  return owner ? { ...owner, reasonText: REASON_TEXT[owner.reason] || '' } : null;
};

const router = express.Router();

const siteQuoteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas cotizaciones seguidas. Intenta de nuevo en unos minutos.' }
});
const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|monitor/i;

router.post('/api/site/quotes', siteQuoteLimiter, async (req, res) => {
  if (BOT_RE.test(String(req.get('user-agent') || ''))) return res.status(403).json({ error: 'No se pudo guardar la cotización' });
  let client = null;
  try {
    client = await pool.connect();
    const saved = await createSiteQuote(client, req.body || {}, Date.now(), { assignOwner });
    // El cliente queda en la cartera del vendedor asignado: cuando escriba por
    // WhatsApp, la conversación irá a la misma persona. Nunca bloquea.
    if (saved.owner) {
      await upsertCustomerFromQuote({
        name: saved.owner.customerName, phone: saved.owner.customerPhone, department: saved.owner.department,
        vendor: saved.owner.vendorName, userId: saved.owner.userId
      });
    }
    return res.status(saved.duplicate ? 200 : 201).json(saved);
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message, unavailable: err.unavailable || undefined });
    console.error('Error guardando cotización del sitio:', err.message);
    return res.status(500).json({ error: 'No se pudo guardar la cotización. Intenta de nuevo.' });
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
