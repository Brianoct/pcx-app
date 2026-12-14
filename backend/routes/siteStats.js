// Visitantes del sitio público. El sitio manda hechos anónimos a
// POST /api/site/track y Estadísticas los lee en /api/admin/site-stats:
// visitantes por día y origen, el embudo del pedido, Acero frente a Armonía
// y los productos más agregados.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { pool } = require('../db');
const { authenticateToken, requireRole } = require('../lib/authMiddleware');
const { REPORTING_TIMEZONE } = require('../lib/reporting');

const router = express.Router();

// Etapas del pedido, en orden. `invoice` cuenta como haber elegido línea: en
// el inicio de fiestas la línea ya viene elegida desde arriba.
const EVENTS = ['visit', 'order_start', 'line', 'invoice', 'add', 'send', 'assist'];
const STAGE = { visit: 0, order_start: 1, line: 2, invoice: 2, add: 3, send: 4 };
const SOURCES = ['tiktok', 'facebook', 'instagram', 'google', 'whatsapp', 'otro', 'directo'];
const DEVICES = ['celular', 'computadora'];
const LINES = ['acero', 'armonia'];
const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|monitor/i;

const cleanText = (value, max) => String(value || '').replace(/[^\w\-.: áéíóúñÁÉÍÓÚÑ]/g, '').trim().slice(0, max);

const trackLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes' }
});

router.post('/api/site/track', trackLimiter, async (req, res) => {
  // Nunca le falla al visitante: si algo no cuadra, se descarta en silencio.
  try {
    const body = req.body || {};
    const event = String(body.event || '');
    const visitor = String(body.visitor || '');
    if (!EVENTS.includes(event) || !/^[a-z0-9-]{8,64}$/i.test(visitor)) return res.status(204).end();
    if (BOT_RE.test(String(req.get('user-agent') || ''))) return res.status(204).end();
    const source = SOURCES.includes(body.source) ? body.source : 'directo';
    const device = DEVICES.includes(body.device) ? body.device : null;
    const line = LINES.includes(body.line) ? body.line : null;
    const units = Number.isInteger(body.units) && body.units > 0 && body.units < 100000 ? body.units : null;
    const total = Number.isFinite(Number(body.total)) && Number(body.total) > 0 && Number(body.total) < 10000000 ? Number(body.total) : null;
    await pool.query(
      `INSERT INTO site_events (visitor_id, event, source, campaign, device, line, sku, units, total)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [visitor, event, source, cleanText(body.campaign, 80) || null, device, line, cleanText(body.sku, 40).toUpperCase() || null, units, total]
    );
  } catch (err) {
    console.error('Error registrando visita del sitio:', err.message);
  }
  return res.status(204).end();
});

const computeSiteStats = async ({ days = 14 } = {}, db = pool) => {
  const span = [7, 14, 30, 90].includes(Number(days)) ? Number(days) : 14;
  const day = `(e.created_at AT TIME ZONE '${REPORTING_TIMEZONE}')::date`;
  const today = `(NOW() AT TIME ZONE '${REPORTING_TIMEZONE}')::date`;
  const inRange = `${day} > ${today} - $1::int AND ${day} <= ${today}`;

  const [dailyRes, stageRes, deviceRes, lineRes, productRes, sendRes, assistRes] = await Promise.all([
    // Cada visitante cuenta una vez por día, con el origen de su primera visita.
    db.query(
      `SELECT to_char(d, 'YYYY-MM-DD') AS day, source, COUNT(*)::int AS visitors FROM (
         SELECT DISTINCT ON (${day}, e.visitor_id) ${day} AS d, e.source
         FROM site_events e WHERE ${inRange} ORDER BY ${day}, e.visitor_id, e.created_at
       ) t GROUP BY 1, 2`,
      [span]
    ),
    db.query(
      `SELECT stage, COUNT(*)::int AS visitors FROM (
         SELECT e.visitor_id, MAX(CASE e.event ${Object.entries(STAGE).map(([k, v]) => `WHEN '${k}' THEN ${v}`).join(' ')} ELSE 0 END) AS stage
         FROM site_events e WHERE ${inRange} GROUP BY 1
       ) t GROUP BY 1`,
      [span]
    ),
    db.query(
      `SELECT COALESCE(device, 'sin dato') AS device, COUNT(DISTINCT e.visitor_id)::int AS visitors
       FROM site_events e WHERE ${inRange} AND e.event = 'visit' GROUP BY 1`,
      [span]
    ),
    db.query(
      `SELECT e.line, e.event, COUNT(DISTINCT e.visitor_id)::int AS visitors
       FROM site_events e WHERE ${inRange} AND e.line IS NOT NULL AND e.event IN ('line', 'add', 'send') GROUP BY 1, 2`,
      [span]
    ),
    db.query(
      `SELECT e.sku, COALESCE(p.name, c.name || ' (Combo)', e.sku) AS name, COUNT(*)::int AS adds, COUNT(DISTINCT e.visitor_id)::int AS visitors
       FROM site_events e
       LEFT JOIN products p ON UPPER(p.sku) = e.sku
       LEFT JOIN combos c ON e.sku = 'COMBO_' || c.id
       WHERE ${inRange} AND e.event = 'add' AND e.sku IS NOT NULL
       GROUP BY 1, 2 ORDER BY adds DESC, name ASC LIMIT 10`,
      [span]
    ),
    db.query(
      `SELECT COUNT(*)::int AS orders, COALESCE(SUM(e.total), 0)::numeric AS total, COALESCE(SUM(e.units), 0)::int AS units
       FROM site_events e WHERE ${inRange} AND e.event = 'send'`,
      [span]
    ),
    db.query(
      `SELECT COUNT(DISTINCT e.visitor_id)::int AS visitors FROM site_events e WHERE ${inRange} AND e.event = 'assist'`,
      [span]
    )
  ]);

  const todayRes = await db.query(`SELECT to_char(${today}, 'YYYY-MM-DD') AS today`);
  const end = Date.parse(`${todayRes.rows[0].today}T00:00:00Z`);
  const daily = [];
  for (let i = span - 1; i >= 0; i -= 1) {
    const iso = new Date(end - i * 86400000).toISOString().slice(0, 10);
    const bySource = {};
    dailyRes.rows.filter((r) => r.day === iso).forEach((r) => { bySource[r.source] = r.visitors; });
    daily.push({ day: iso, visitors: Object.values(bySource).reduce((a, b) => a + b, 0), by_source: bySource });
  }
  const sources = SOURCES
    .map((source) => ({ source, visitors: daily.reduce((sum, d) => sum + (d.by_source[source] || 0), 0) }))
    .filter((s) => s.visitors > 0)
    .sort((a, b) => b.visitors - a.visitors);

  // Embudo acumulado: quien envió el pedido también cuenta en las etapas previas.
  const atLeast = (stage) => stageRes.rows.filter((r) => Number(r.stage) >= stage).reduce((sum, r) => sum + r.visitors, 0);
  const funnel = [
    { key: 'visit', label: 'Visitaron el sitio', visitors: atLeast(0) },
    { key: 'order_start', label: 'Llegaron a "Arma tu pedido"', visitors: atLeast(1) },
    { key: 'line', label: 'Eligieron dónde lo van a usar', visitors: atLeast(2) },
    { key: 'add', label: 'Agregaron productos', visitors: atLeast(3) },
    { key: 'send', label: 'Enviaron el pedido', visitors: atLeast(4) }
  ];
  const lineCount = (line, event) => lineRes.rows.find((r) => r.line === line && r.event === event)?.visitors || 0;

  return {
    days: span,
    visitors: funnel[0].visitors,
    orders: sendRes.rows[0].orders,
    orders_total: Number(Number(sendRes.rows[0].total).toFixed(2)),
    orders_units: sendRes.rows[0].units,
    assisted: assistRes.rows[0].visitors,
    daily,
    sources,
    funnel,
    devices: deviceRes.rows.sort((a, b) => b.visitors - a.visitors),
    lines: LINES.map((line) => ({ line, chose: lineCount(line, 'line'), added: lineCount(line, 'add'), sent: lineCount(line, 'send') })),
    products: productRes.rows
  };
};

router.get('/api/admin/site-stats', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    res.json(await computeSiteStats({ days: req.query.days }));
  } catch (err) {
    console.error('Error en estadísticas del sitio:', err);
    res.status(500).json({ error: 'No se pudo calcular las visitas del sitio' });
  }
});

module.exports = router;
module.exports.computeSiteStats = computeSiteStats;
