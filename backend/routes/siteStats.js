// Visitantes del sitio público. El sitio manda hechos anónimos a
// POST /api/site/track y Estadísticas los lee en /api/admin/site-stats:
// visitantes por día y origen, el embudo del pedido, Acero frente a Armonía
// y los productos más agregados.
const express = require('express');
const rateLimit = require('express-rate-limit');
const geoip = require('fast-geoip');
const { pool } = require('../db');
const { authenticateToken, requireRole } = require('../lib/authMiddleware');
const { REPORTING_TIMEZONE } = require('../lib/reporting');
const { isSandboxRequest } = require('../lib/requestContext');

const router = express.Router();

// Etapas del pedido, en orden. `invoice` cuenta como haber elegido línea: en
// el inicio de fiestas la línea ya viene elegida desde arriba.
const EVENTS = ['visit', 'order_start', 'line', 'invoice', 'add', 'send', 'assist'];
const STAGE = { visit: 0, order_start: 1, line: 2, invoice: 2, add: 3, send: 4 };
const SOURCES = ['tiktok', 'facebook', 'instagram', 'google', 'whatsapp', 'otro', 'directo'];
const DEVICES = ['celular', 'computadora'];
const LINES = ['acero', 'armonia'];
const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|monitor/i;

// Departamentos de Bolivia por su código ISO 3166-2, como los entrega la base
// de ubicaciones.
const BOLIVIA_DEPARTMENTS = { B: 'Beni', C: 'Cochabamba', H: 'Chuquisaca', L: 'La Paz', N: 'Pando', O: 'Oruro', P: 'Potosí', S: 'Santa Cruz', T: 'Tarija' };

// Ubicación aproximada del visitante a partir de su conexión. Se consulta una
// base incluida en el servidor (no sale ningún dato a terceros) y la dirección
// IP se descarta: solo quedan país, departamento y ciudad.
const locateRequest = async (req) => {
  try {
    const forwarded = String(req.get('x-forwarded-for') || '').split(',')[0].trim();
    const ip = String(req.get('cf-connecting-ip') || forwarded || req.ip || '').replace(/^::ffff:/, '');
    if (!ip || /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd])/i.test(ip)) return {};
    const found = await Promise.race([
      geoip.lookup(ip),
      new Promise((resolve) => { setTimeout(() => resolve(null), 400); })
    ]);
    if (!found || !found.country) return {};
    const country = String(found.country).toUpperCase().slice(0, 2);
    const region = country === 'BO'
      ? (BOLIVIA_DEPARTMENTS[String(found.region || '').toUpperCase()] || null)
      : (String(found.region || '').slice(0, 40) || null);
    return { country, region, city: String(found.city || '').slice(0, 80) || null };
  } catch {
    return {};
  }
};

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
    // La ubicación se estima una sola vez, al registrar la visita.
    const place = event === 'visit' ? await locateRequest(req) : {};
    await pool.query(
      `INSERT INTO site_events (visitor_id, event, source, campaign, device, line, sku, units, total, country, region, city)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [visitor, event, source, cleanText(body.campaign, 80) || null, device, line, cleanText(body.sku, 40).toUpperCase() || null, units, total,
        place.country || null, place.region || null, place.city || null]
    );
  } catch (err) {
    console.error('Error registrando visita del sitio:', err.message);
  }
  return res.status(204).end();
});

const SPANS = [7, 14, 30, 90];
const spanOf = (days) => (SPANS.includes(Number(days)) ? Number(days) : 14);

// 'bolivia' (por defecto): deja fuera a los visitantes ubicados en otro país,
// que en su mayoría son programas automáticos y no clientes. Quien no tiene
// ubicación se queda. 'all': todos.
const scopeOf = (scope) => (scope === 'all' ? 'all' : 'bolivia');

const computeSiteStats = async ({ days = 14, scope = 'bolivia' } = {}, db = pool) => {
  const view = scopeOf(scope);
  const span = spanOf(days);
  const day = `(e.created_at AT TIME ZONE '${REPORTING_TIMEZONE}')::date`;
  const today = `(NOW() AT TIME ZONE '${REPORTING_TIMEZONE}')::date`;
  // Los últimos `span` días de Bolivia, hoy incluido. Se compara created_at
  // directo (sin envolverlo en una función) para que sirva el índice por fecha.
  const dayStart = (date) => `((${date})::timestamp AT TIME ZONE '${REPORTING_TIMEZONE}')`;
  const rangeFor = (alias) => `${alias}.created_at >= ${dayStart(`${today} - ($1::int - 1)`)} AND ${alias}.created_at < ${dayStart(`${today} + 1`)}`;
  const inRange = rangeFor('e');
  // Visitantes cuya visita del periodo quedó ubicada fuera de Bolivia.
  const abroadVisit = (alias) => `${alias}.event = 'visit' AND ${alias}.country IS NOT NULL AND ${alias}.country <> 'BO' AND ${rangeFor(alias)}`;
  const scoped = view === 'all' ? inRange : `${inRange} AND e.visitor_id NOT IN (SELECT f.visitor_id FROM site_events f WHERE ${abroadVisit('f')})`;

  // Una consulta a la vez: con las ocho en paralelo la tarjeta ocupaba casi
  // todas las conexiones y frenaba al resto del panel.
  const queries = [
    // Cada visitante cuenta una vez por día, con el origen de su primera visita.
    () => db.query(
      `SELECT to_char(d, 'YYYY-MM-DD') AS day, source, COUNT(*)::int AS visitors FROM (
         SELECT DISTINCT ON (${day}, e.visitor_id) ${day} AS d, e.source
         FROM site_events e WHERE ${scoped} ORDER BY ${day}, e.visitor_id, e.created_at
       ) t GROUP BY 1, 2`,
      [span]
    ),
    () => db.query(
      `SELECT stage, COUNT(*)::int AS visitors FROM (
         SELECT e.visitor_id, MAX(CASE e.event ${Object.entries(STAGE).map(([k, v]) => `WHEN '${k}' THEN ${v}`).join(' ')} ELSE 0 END) AS stage
         FROM site_events e WHERE ${scoped} GROUP BY 1
       ) t GROUP BY 1`,
      [span]
    ),
    () => db.query(
      `SELECT COALESCE(device, 'sin dato') AS device, COUNT(DISTINCT e.visitor_id)::int AS visitors
       FROM site_events e WHERE ${scoped} AND e.event = 'visit' GROUP BY 1`,
      [span]
    ),
    () => db.query(
      `SELECT e.line, e.event, COUNT(DISTINCT e.visitor_id)::int AS visitors
       FROM site_events e WHERE ${scoped} AND e.line IS NOT NULL AND e.event IN ('line', 'add', 'send') GROUP BY 1, 2`,
      [span]
    ),
    () => db.query(
      `SELECT e.sku, COALESCE(p.name, c.name || ' (Combo)', e.sku) AS name, COUNT(*)::int AS adds, COUNT(DISTINCT e.visitor_id)::int AS visitors
       FROM site_events e
       LEFT JOIN products p ON UPPER(p.sku) = e.sku
       LEFT JOIN combos c ON e.sku = 'COMBO_' || c.id
       WHERE ${scoped} AND e.event = 'add' AND e.sku IS NOT NULL
       GROUP BY 1, 2 ORDER BY adds DESC, name ASC LIMIT 10`,
      [span]
    ),
    () => db.query(
      `SELECT COUNT(*)::int AS orders, COALESCE(SUM(e.total), 0)::numeric AS total, COALESCE(SUM(e.units), 0)::int AS units
       FROM site_events e WHERE ${scoped} AND e.event = 'send'`,
      [span]
    ),
    () => db.query(
      `SELECT COUNT(DISTINCT e.visitor_id)::int AS visitors FROM site_events e WHERE ${scoped} AND e.event = 'assist'`,
      [span]
    ),
    // Cada visitante cuenta una vez, en el lugar de su primera visita del periodo.
    () => db.query(
      `SELECT country, region, city, COUNT(*)::int AS visitors FROM (
         SELECT DISTINCT ON (e.visitor_id) e.country, e.region, e.city
         FROM site_events e WHERE ${inRange} AND e.event = 'visit' ORDER BY e.visitor_id, e.created_at
       ) t GROUP BY 1, 2, 3`,
      [span]
    ),
    // Origen del periodo: cada visitante cuenta una sola vez, con el origen de
    // su primera visita. Así los orígenes suman el total de visitantes.
    () => db.query(
      `SELECT source, COUNT(*)::int AS visitors FROM (
         SELECT DISTINCT ON (e.visitor_id) e.source
         FROM site_events e WHERE ${scoped} ORDER BY e.visitor_id, e.created_at
       ) t GROUP BY 1`,
      [span]
    )
  ];
  // Fuera de Bolivia, por país: cuántos llegaron sin origen, desde computadora,
  // y cuántos hicieron algo más que abrir la página. Un país con casi todo
  // «directo», «computadora» y nadie que avance es tráfico automático.
  queries.push(() => db.query(
    `SELECT v.country,
            COUNT(*)::int AS visitors,
            COUNT(*) FILTER (WHERE v.source = 'directo')::int AS direct,
            COUNT(*) FILTER (WHERE v.device = 'computadora')::int AS desktop,
            COUNT(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM site_events s WHERE s.visitor_id = v.visitor_id AND s.event NOT IN ('visit', 'assist') AND ${rangeFor('s')}
            ))::int AS engaged
     FROM (
       SELECT DISTINCT ON (e.visitor_id) e.visitor_id, e.country, e.source, e.device
       FROM site_events e WHERE ${abroadVisit('e')} ORDER BY e.visitor_id, e.created_at
     ) v GROUP BY 1 ORDER BY visitors DESC, v.country ASC LIMIT 12`,
    [span]
  ));
  const results = [];
  for (const run of queries) results.push(await run());
  const [dailyRes, stageRes, deviceRes, lineRes, productRes, sendRes, assistRes, placeRes, sourceRes, abroadRes] = results;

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
    .map((source) => ({ source, visitors: sourceRes.rows.find((r) => r.source === source)?.visitors || 0 }))
    .filter((s) => s.visitors > 0)
    .sort((a, b) => b.visitors - a.visitors);

  // Embudo acumulado: quien envió el pedido también cuenta en las etapas previas.
  const atLeast = (stage) => stageRes.rows.filter((r) => Number(r.stage) >= stage).reduce((sum, r) => sum + r.visitors, 0);
  const funnel = [
    { key: 'visit', label: 'Visitaron el sitio', visitors: atLeast(0) },
    { key: 'order_start', label: 'Empezaron a elegir', visitors: atLeast(1) },
    { key: 'line', label: 'Eligieron tablero o línea', visitors: atLeast(2) },
    { key: 'add', label: 'Agregaron accesorios o abrieron su pedido', visitors: atLeast(3) },
    { key: 'send', label: 'Enviaron el pedido', visitors: atLeast(4) }
  ];
  // Bolivia por departamento y ciudad; el resto del mundo por país.
  const sumBy = (rows, keyOf) => {
    const map = new Map();
    for (const row of rows) { const key = keyOf(row); map.set(key, (map.get(key) || 0) + row.visitors); }
    return [...map.entries()].map(([key, visitors]) => ({ key, visitors })).sort((a, b) => b.visitors - a.visitors);
  };
  const inBolivia = placeRes.rows.filter((row) => row.country === 'BO');
  const abroad = placeRes.rows.filter((row) => row.country && row.country !== 'BO');
  const places = {
    bolivia_visitors: inBolivia.reduce((sum, row) => sum + row.visitors, 0),
    abroad_visitors: abroad.reduce((sum, row) => sum + row.visitors, 0),
    unknown_visitors: placeRes.rows.filter((row) => !row.country).reduce((sum, row) => sum + row.visitors, 0),
    departments: sumBy(inBolivia, (row) => row.region || 'Sin departamento').map((d) => ({ department: d.key, visitors: d.visitors })),
    cities: sumBy(inBolivia.filter((row) => row.city), (row) => `${row.city}|${row.region || ''}`).slice(0, 8)
      .map((c) => ({ city: c.key.split('|')[0], department: c.key.split('|')[1] || null, visitors: c.visitors })),
    countries: abroadRes.rows.map((row) => ({ country: row.country, visitors: row.visitors, direct: row.direct, desktop: row.desktop, engaged: row.engaged }))
  };

  const lineCount = (line, event) => lineRes.rows.find((r) => r.line === line && r.event === event)?.visitors || 0;

  return {
    days: span,
    scope: view,
    visitors: funnel[0].visitors,
    orders: sendRes.rows[0].orders,
    orders_total: Number(Number(sendRes.rows[0].total).toFixed(2)),
    orders_units: sendRes.rows[0].units,
    assisted: assistRes.rows[0].visitors,
    daily,
    sources,
    funnel,
    devices: deviceRes.rows.sort((a, b) => b.visitors - a.visitors),
    places,
    lines: LINES.map((line) => ({ line, chose: lineCount(line, 'line'), added: lineCount(line, 'add'), sent: lineCount(line, 'send') })),
    products: productRes.rows
  };
};

// El cálculo recorre todas las visitas del periodo. Para que abrir el panel
// (o los reintentos del navegador) no lo repitan, el resultado se guarda unos
// minutos y dos pedidos iguales comparten un mismo cálculo. Corre en una sola
// conexión, con un tope de tiempo.
const STATS_TTL_MS = 5 * 60 * 1000;
const STATS_QUERY_TIMEOUT_MS = 50 * 1000;
const statsCache = new Map(); // clave → { at, data } | { promise }

const cachedSiteStats = (days, { now = Date.now(), compute = null, scope = 'bolivia' } = {}) => {
  const span = spanOf(days);
  const view = scopeOf(scope);
  const key = `${isSandboxRequest() ? 'sandbox' : 'real'}:${span}:${view}`;
  const hit = statsCache.get(key);
  if (hit?.promise) return hit.promise;
  if (hit && now - hit.at < STATS_TTL_MS) return Promise.resolve(hit.data);
  const started = Date.now();
  const promise = (compute ? compute(span, view) : computeOnOneConnection(span, view))
    .then((data) => {
      statsCache.set(key, { at: Date.now(), data });
      const took = Date.now() - started;
      if (took > 5000) console.warn(`Estadísticas del sitio (${span} días): el cálculo tardó ${took} ms`);
      return data;
    })
    .catch((err) => { statsCache.delete(key); throw err; });
  statsCache.set(key, { promise });
  return promise;
};

const computeOnOneConnection = async (span, scope) => {
  const client = await pool.connect();
  try {
    await client.query(`SET statement_timeout = ${STATS_QUERY_TIMEOUT_MS}`);
    return await computeSiteStats({ days: span, scope }, client);
  } finally {
    await client.query('RESET statement_timeout').catch(() => {});
    client.release();
  }
};

router.get('/api/admin/site-stats', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    res.json(await cachedSiteStats(req.query.days, { scope: req.query.scope }));
  } catch (err) {
    console.error('Error en estadísticas del sitio:', err);
    res.status(500).json({ error: 'No se pudo calcular las visitas del sitio' });
  }
});

module.exports = router;
module.exports.computeSiteStats = computeSiteStats;
module.exports.cachedSiteStats = cachedSiteStats;
module.exports.statsCache = statsCache;
module.exports.STATS_TTL_MS = STATS_TTL_MS;
