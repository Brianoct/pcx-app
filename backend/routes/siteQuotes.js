// Sitio público: el cliente guarda su cotización terminada.
// POST /api/site/quotes no pide sesión; por eso valida todo, recalcula los
// precios y limita los envíos por conexión (ver lib/siteQuote.js).
const express = require('express');
const rateLimit = require('express-rate-limit');
const { pool } = require('../db');
const { createSiteQuote } = require('../lib/siteQuote');
const { REASON_TEXT, assignSiteQuoteOwner } = require('../lib/siteQuoteAssign');
const { upsertCustomerFromQuote } = require('../lib/customers');
const { notifySiteOrder } = require('../lib/push');
const { computeLocalDeliveryQuote } = require('./delivery');

// Costo de la entrega local para el sitio: solo dentro de la ciudad elegida.
const quoteDelivery = async ({ lat, lng, city }) => {
  const result = await computeLocalDeliveryQuote({ lat, lng, city });
  return result.status === 200 ? result.body : null;
};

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
const deliveryQuoteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas consultas seguidas. Intenta de nuevo en unos minutos.' }
});
const SITE_DELIVERY_CITIES = ['Cochabamba', 'Santa Cruz'];

// Costo de la entrega local desde la ubicación del cliente. Público: no
// devuelve nada interno, solo si llega, a cuántos km y cuánto cuesta.
router.post('/api/site/delivery-quote', deliveryQuoteLimiter, async (req, res) => {
  try {
    const city = String(req.body?.city || '').trim();
    if (!SITE_DELIVERY_CITIES.includes(city)) return res.status(400).json({ error: 'La entrega local se calcula solo en Cochabamba y Santa Cruz' });
    const result = await computeLocalDeliveryQuote({ lat: Number(req.body?.lat), lng: Number(req.body?.lng), city });
    if (result.status === 400) return res.status(400).json({ error: 'No se pudo leer tu ubicación' });
    if (result.status !== 200) return res.json({ available: false });
    const quoted = result.body;
    if (!quoted.configured) return res.json({ available: false });
    return res.json({
      available: true,
      in_range: Boolean(quoted.in_range),
      city,
      distance_km: quoted.distance_km,
      price_bs: quoted.in_range ? quoted.price_bs : null
    });
  } catch (err) {
    console.error('Error cotizando entrega local del sitio:', err.message);
    return res.status(500).json({ error: 'No se pudo calcular el envío' });
  }
});

const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|monitor/i;

router.post('/api/site/quotes', siteQuoteLimiter, async (req, res) => {
  if (BOT_RE.test(String(req.get('user-agent') || ''))) return res.status(403).json({ error: 'No se pudo guardar la cotización' });
  let client = null;
  try {
    client = await pool.connect();
    const saved = await createSiteQuote(client, req.body || {}, Date.now(), { assignOwner, quoteDelivery });
    // El cliente queda en la cartera del vendedor asignado: cuando escriba por
    // WhatsApp, la conversación irá a la misma persona. Nunca bloquea.
    if (saved.owner) {
      await upsertCustomerFromQuote({
        name: saved.owner.customerName, phone: saved.owner.customerPhone, department: saved.owner.department,
        vendor: saved.owner.vendorName, userId: saved.owner.userId
      });
    }
    res.status(saved.duplicate ? 200 : 201).json(saved);
    // Un reintento del mismo envío no vuelve a sonar. Sale después de
    // responder: el cliente no espera al servicio de avisos.
    if (!saved.duplicate) {
      notifySiteOrder({ quoteId: saved.quote_id, ownerId: saved.owner?.userId, customerName: saved.customerName, total: saved.total });
    }
    return undefined;
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message, unavailable: err.unavailable || undefined });
    console.error('Error guardando cotización del sitio:', err.message);
    return res.status(500).json({ error: 'No se pudo guardar la cotización. Intenta de nuevo.' });
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
