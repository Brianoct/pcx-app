const express = require('express');
const crypto = require('crypto');
const { pool } = require('../db');
const { authenticateToken } = require('../lib/authMiddleware');
const { decodeImageDataUrl } = require('../lib/imageAssets');
const { sanitizePanelAccess } = require('../lib/rbac');
const { loadUserContext } = require('../lib/users');
const { DEFAULT_HOME, loadHomeContent, ensureSections, sanitizeHomeContent, collectAssetKeys } = require('../lib/site');
const { comboHasRetired, isRetiredSku, loadProductCatalogRows, useNewDesigns } = require('../lib/products');
const { normalizeCatalogImageUrl } = require('../lib/customerMenu');
const { getActivePromoTools, giftRemaining, loadGiftUsage } = require('../lib/promos');
const { COMPLETED_STATUSES } = require('../lib/reporting');
const { comboOnSale } = require('../lib/campaignPlan');
const { activeSiteCampaign, loadSiteCampaigns, publicCampaign } = require('../lib/siteCampaign');
const { buildCatalogFeed } = require('../lib/siteCatalogFeed');
const { loadDeliverySettings } = require('./delivery');

const router = express.Router();

// ─── Público ────────────────────────────────────────────────────────────────

// Página de inicio pública: contenido publicado (o el inicial). Sin login.
router.get('/api/site/home', async (_req, res) => {
  try {
    const { content, published_at: publishedAt, is_default: isDefault } = await loadHomeContent();
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ content, published_at: publishedAt, is_default: isDefault });
  } catch (err) {
    console.error('Error loading site home:', err);
    res.status(500).json({ error: 'No se pudo cargar la página' });
  }
});

// Fotos del sitio (subidas desde el editor): URL con token, cache larga. El
// token cambia en cada subida, así la foto nueva nunca queda cacheada vieja.
router.get('/api/site-assets/:key/:token', async (req, res) => {
  try {
    const key = String(req.params.key || '').trim().toLowerCase();
    const token = String(req.params.token || '');
    if (!/^[a-z0-9_-]{1,80}$/.test(key) || !/^[a-f0-9]{32}$/.test(token)) return res.status(404).end();
    const result = await pool.query('SELECT mime, data, access_token FROM site_assets WHERE key = $1', [key]);
    const row = result.rows[0];
    if (!row || !crypto.timingSafeEqual(Buffer.from(String(row.access_token)), Buffer.from(token))) {
      return res.status(404).end();
    }
    res.set('Content-Type', row.mime);
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    // Los PDF se abren en el navegador (no se descargan) con un nombre legible.
    if (row.mime === 'application/pdf') res.set('Content-Disposition', `inline; filename="${String(req.query.name || 'catalogo-pcx').replace(/[^a-z0-9_-]/gi, '')}.pdf"`);
    res.send(row.data);
  } catch (err) {
    console.error('Error serving site asset:', err);
    res.status(404).end();
  }
});

// Productos para el cotizador público: los mismos productos, fotos y precios
// (sin factura) que usa Ventas en Cotizar, más los combos. Sin login.
const normalizeLine = (value) => {
  const v = String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  return v === 'acero' || v === 'armonia' ? v : null;
};
const normalizeType = (value) => {
  const v = String(value || '').toLowerCase().trim();
  return v === 'tablero' || v === 'accesorio' || v === 'combo' ? v : null;
};

// Descuento programado en Campañas que vale ahora para el pedido en línea, o
// null. El sitio lo anuncia con esto; al guardar lo vuelve a decidir el servidor.
router.get('/api/site/campaign', async (_req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=30');
    res.json({ campaign: publicCampaign(Date.now(), await loadSiteCampaigns()) });
  } catch (err) {
    console.error('Error cargando la campaña del sitio:', err);
    res.status(500).json({ error: 'No se pudo cargar la campaña' });
  }
});

// Promo de regalo vigente para el sitio: regalo a elección con compra mínima
// (Promos → Regalo por compra). Muestra cuántos quedan de cada uno; solo las
// ventas pagadas descuentan. Sin promo de regalo activa devuelve promo: null.
router.get('/api/site/gift-promo', async (req, res) => {
  try {
    // Una campaña de descuento que reemplaza al regalo: el sitio no lo ofrece
    // mientras dura. La promo de regalo y su historial no se tocan.
    if (activeSiteCampaign(Date.now(), await loadSiteCampaigns())?.replacesGift) {
      res.set('Cache-Control', 'public, max-age=30');
      return res.json({ promo: null });
    }
    const tools = (await getActivePromoTools()).filter((tool) => tool.tool === 'regalo'
      && Array.isArray(tool.config?.gift_items) && tool.config.gift_items.length > 0);
    // Si hay varias, manda la de elección; si no, la primera.
    const tool = tools.find((t) => t.config.gift_mode === 'eleccion') || tools[0];
    res.set('Cache-Control', 'public, max-age=30');
    if (!tool) return res.json({ promo: null });
    const usage = await loadGiftUsage([tool]);
    const skus = tool.config.gift_items.map((item) => String(item.sku || '').toUpperCase());
    const prodRes = await pool.query(
      'SELECT UPPER(sku) AS sku, name, image_url FROM products WHERE UPPER(sku) = ANY($1::text[]) AND is_active = TRUE',
      [skus]
    );
    const bySku = new Map(prodRes.rows.map((row) => [row.sku, row]));
    const limit = Number(tool.config.gift_limit || 0) || null;
    const gifts = tool.config.gift_items
      .map((item) => ({ sku: String(item.sku || '').toUpperCase(), qty: Math.max(1, Number.parseInt(item.qty, 10) || 1) }))
      .filter((item) => bySku.has(item.sku))
      .map((item) => ({
        ...item,
        name: bySku.get(item.sku).name,
        image_url: normalizeCatalogImageUrl(req, bySku.get(item.sku).image_url || '', item.sku),
        limit,
        remaining: giftRemaining(tool, usage, item.sku)
      }));
    return res.json({
      promo: {
        id: tool.id,
        name: tool.name,
        mode: tool.config.gift_mode === 'eleccion' ? 'eleccion' : 'paquete',
        min_total: Number(tool.config.min_total || 0),
        ends_on: tool.ends_on || null,
        gifts
      }
    });
  } catch (err) {
    console.error('Error cargando la promo de regalo del sitio:', err);
    return res.json({ promo: null });
  }
});

// Los más vendidos del sitio: los 5 productos de cada línea que aparecen en
// más ventas cerradas de los últimos 90 días. Marca cada uno con su puesto
// (best_seller_rank 1 a 5). Se mide por línea porque el cliente ve una línea a
// la vez, y por número de ventas para que una docena de ganchos no pese más
// que un tablero. Hace falta estar en al menos 2 ventas.
const BEST_SELLER_DAYS = 90;
const BEST_SELLER_TOP = 5;
const markBestSellers = async (items) => {
  try {
    const res = await pool.query(
      `SELECT UPPER(TRIM(li->>'sku')) AS sku,
              COUNT(DISTINCT q.id)::int AS orders,
              COALESCE(SUM(COALESCE((li->>'qty')::numeric, 0)), 0)::numeric AS units
       FROM quotes q, LATERAL jsonb_array_elements(q.line_items) li
       WHERE q.status = ANY($1::text[]) AND q.line_items IS NOT NULL
         AND q.created_at > NOW() - ($2 || ' days')::interval
       GROUP BY 1`,
      [COMPLETED_STATUSES, String(BEST_SELLER_DAYS)]
    );
    const sold = new Map(res.rows.map((row) => [row.sku, { orders: row.orders, units: Number(row.units) }]));
    const byLine = new Map();
    for (const item of items) {
      const stats = sold.get(String(item.sku || '').toUpperCase());
      if (!stats || stats.orders < 2) continue;
      const line = item.product_line || 'sin_linea';
      if (!byLine.has(line)) byLine.set(line, []);
      byLine.get(line).push({ item, ...stats });
    }
    for (const list of byLine.values()) {
      list.sort((a, b) => b.orders - a.orders || b.units - a.units || String(a.item.name).localeCompare(String(b.item.name)));
      list.slice(0, BEST_SELLER_TOP).forEach((entry, index) => { entry.item.best_seller_rank = index + 1; });
    }
  } catch (err) {
    // Sin ranking el catálogo se muestra igual.
    console.error('Error calculando los más vendidos:', err.message);
  }
};

router.get('/api/site/products', async (req, res) => {
  try {
    const rows = await loadProductCatalogRows({ includeInactive: false });
    const products = useNewDesigns(rows)
      .filter((row) => Number(row.sf || 0) > 0 && !isRetiredSku(row.sku))
      .map((row) => ({
        sku: row.sku,
        name: row.name,
        price: Number(row.sf || 0),
        // Con factura: si no hay precio propio, vale el de sin factura.
        price_cf: Number(row.cf || 0) > 0 ? Number(row.cf) : Number(row.sf || 0),
        image_url: normalizeCatalogImageUrl(req, row.image_url || '', row.sku),
        product_type: normalizeType(row.product_type) || (row.sku.startsWith('T') ? 'tablero' : 'accesorio'),
        product_line: normalizeLine(row.product_line),
        // Código anterior: los enlaces y pedidos guardados con él pasan a este.
        replaces: row.replaces
      }));
    const combosRes = await pool.query(
      `SELECT c.id, c.name, c.sf_price, c.cf_price, c.image_url, c.product_line,
              COALESCE(json_agg(json_build_object('sku', ci.sku, 'quantity', ci.quantity)) FILTER (WHERE ci.sku IS NOT NULL), '[]') AS items
       FROM combos c
       LEFT JOIN combo_items ci ON ci.combo_id = c.id
       WHERE ${comboOnSale('c')}
       GROUP BY c.id
       ORDER BY c.created_at DESC`
    );
    const combos = combosRes.rows
      .filter((combo) => Number(combo.sf_price || 0) > 0 && !comboHasRetired(combo))
      .map((combo) => ({
        sku: `COMBO_${combo.id}`,
        name: `${combo.name} (Combo)`,
        price: Number(combo.sf_price || 0),
        price_cf: Number(combo.cf_price || 0) > 0 ? Number(combo.cf_price) : Number(combo.sf_price || 0),
        image_url: combo.image_url || null,
        product_type: 'combo',
        product_line: normalizeLine(combo.product_line),
        is_combo: true,
        items: Array.isArray(combo.items) ? combo.items : []
      }));
    await markBestSellers([...products, ...combos]);
    res.set('Cache-Control', 'public, max-age=120');
    res.json({ products, combos });
  } catch (err) {
    console.error('Error loading site products:', err);
    res.status(500).json({ error: 'No se pudieron cargar los productos' });
  }
});

// Catálogo para máquinas: buscadores, comparadores y agentes de compra. Es
// la misma información pública del sitio (productos, precios, entrega y cómo
// pedir) en un solo JSON estable, sin tener que leer la página.
router.get('/api/site/catalog.json', async (req, res) => {
  try {
    const rows = await loadProductCatalogRows({ includeInactive: false });
    const [stockRes, combosRes, delivery] = await Promise.all([
      pool.query('SELECT UPPER(sku) AS sku, (COALESCE(stock_cochabamba, 0) + COALESCE(stock_santacruz, 0)) > 0 AS in_stock FROM products WHERE is_active = TRUE'),
      pool.query(
        `SELECT c.id, c.name, c.sf_price, c.cf_price, c.image_url, c.product_line,
                COALESCE(json_agg(json_build_object('sku', ci.sku, 'quantity', ci.quantity)) FILTER (WHERE ci.sku IS NOT NULL), '[]') AS items
         FROM combos c LEFT JOIN combo_items ci ON ci.combo_id = c.id
         WHERE ${comboOnSale('c')}
         GROUP BY c.id ORDER BY c.created_at DESC`
      ),
      loadDeliverySettings().catch(() => [])
    ]);
    const inStock = new Map(stockRes.rows.map((row) => [row.sku, Boolean(row.in_stock)]));
    const feed = buildCatalogFeed({
      products: useNewDesigns(rows).filter((row) => !isRetiredSku(row.sku)).map((row) => ({ ...row, image_url: normalizeCatalogImageUrl(req, row.image_url || '', row.sku), in_stock: inStock.get(row.sku) })),
      combos: combosRes.rows.filter((combo) => !comboHasRetired(combo)),
      delivery,
      campaign: activeSiteCampaign(Date.now(), await loadSiteCampaigns()),
      now: new Date()
    });
    res.set('Cache-Control', 'public, max-age=300');
    res.set('Access-Control-Allow-Origin', '*');
    res.json(feed);
  } catch (err) {
    console.error('Error armando el catálogo para máquinas:', err);
    res.status(500).json({ error: 'No se pudo cargar el catálogo' });
  }
});

// ─── Editor (Marketing / Admin) ─────────────────────────────────────────────

const ensureSiteAccess = async (req, res) => {
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) {
    res.status(401).json({ error: 'Usuario no encontrado' });
    return null;
  }
  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
  if (!access.sitio_web && !access.admin) {
    res.status(403).json({ error: 'No tienes acceso al editor del sitio' });
    return null;
  }
  return userContext;
};

const EDITOR_SELECT = `
  SELECT p.draft, p.published, p.published_at, p.updated_at,
         COALESCE(NULLIF(TRIM(u.display_name), ''), split_part(u.email, '@', 1)) AS updated_by_name
  FROM site_pages p
  LEFT JOIN users u ON u.id = p.updated_by
  WHERE p.key = 'home'`;

const editorPayload = (row) => ({
  draft: ensureSections(row?.draft || row?.published || DEFAULT_HOME),
  published: row?.published ? ensureSections(row.published) : null,
  published_at: row?.published_at || null,
  updated_at: row?.updated_at || null,
  updated_by_name: row?.updated_by_name || null,
  has_unpublished: Boolean(row?.draft) && JSON.stringify(row.draft) !== JSON.stringify(row.published || null)
});

const loadEditorRow = async () => {
  await pool.query("INSERT INTO site_pages (key) VALUES ('home') ON CONFLICT (key) DO NOTHING");
  const result = await pool.query(EDITOR_SELECT);
  return result.rows[0] || null;
};

// Borra las fotos que ya no aparecen ni en el borrador ni en lo publicado:
// así la base no crece con fotos reemplazadas.
const pruneOrphanAssets = async () => {
  const row = await loadEditorRow();
  const keep = new Set([...collectAssetKeys(row?.draft), ...collectAssetKeys(row?.published)]);
  const assets = await pool.query('SELECT key FROM site_assets');
  const orphans = assets.rows.map((a) => a.key).filter((key) => !keep.has(key));
  if (orphans.length > 0) await pool.query('DELETE FROM site_assets WHERE key = ANY($1::text[])', [orphans]);
  return orphans.length;
};

router.get('/api/site/home/editor', authenticateToken, async (req, res) => {
  if (!(await ensureSiteAccess(req, res))) return;
  try {
    const row = await loadEditorRow();
    res.json({ ...editorPayload(row), defaults: DEFAULT_HOME });
  } catch (err) {
    console.error('Error loading site editor:', err);
    res.status(500).json({ error: 'No se pudo cargar el editor' });
  }
});

// Guardar borrador (autoguardado desde el editor). No toca lo publicado.
router.put('/api/site/home/draft', authenticateToken, async (req, res) => {
  const user = await ensureSiteAccess(req, res);
  if (!user) return;
  try {
    const content = sanitizeHomeContent(req.body?.content);
    await pool.query(
      'UPDATE site_pages SET draft = $1, updated_by = $2, updated_at = NOW() WHERE key = $3',
      [JSON.stringify(content), user.id, 'home']
    );
    const row = await loadEditorRow();
    res.json(editorPayload(row));
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Error saving site draft:', err);
    res.status(500).json({ error: 'No se pudo guardar el borrador' });
  }
});

// Publicar: el borrador (o el contenido enviado) pasa a ser lo que ve el visitante.
router.post('/api/site/home/publish', authenticateToken, async (req, res) => {
  const user = await ensureSiteAccess(req, res);
  if (!user) return;
  try {
    let content;
    if (req.body?.content) {
      content = sanitizeHomeContent(req.body.content);
    } else {
      const row = await loadEditorRow();
      content = row?.draft || row?.published || DEFAULT_HOME;
    }
    await pool.query(
      'UPDATE site_pages SET draft = $1, published = $1, published_at = NOW(), updated_by = $2, updated_at = NOW() WHERE key = $3',
      [JSON.stringify(content), user.id, 'home']
    );
    const pruned = await pruneOrphanAssets();
    const row = await loadEditorRow();
    res.json({ ...editorPayload(row), message: 'Publicado', pruned_assets: pruned });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Error publishing site:', err);
    res.status(500).json({ error: 'No se pudo publicar' });
  }
});

// Descartar el borrador: vuelve a lo publicado.
router.post('/api/site/home/discard', authenticateToken, async (req, res) => {
  const user = await ensureSiteAccess(req, res);
  if (!user) return;
  try {
    await pool.query(
      'UPDATE site_pages SET draft = published, updated_by = $1, updated_at = NOW() WHERE key = $2',
      [user.id, 'home']
    );
    await pruneOrphanAssets();
    const row = await loadEditorRow();
    res.json(editorPayload(row));
  } catch (err) {
    console.error('Error discarding site draft:', err);
    res.status(500).json({ error: 'No se pudo descartar el borrador' });
  }
});

// Volver al contenido inicial (como borrador; no publica nada).
router.post('/api/site/home/reset', authenticateToken, async (req, res) => {
  const user = await ensureSiteAccess(req, res);
  if (!user) return;
  try {
    await pool.query(
      'UPDATE site_pages SET draft = $1, updated_by = $2, updated_at = NOW() WHERE key = $3',
      [JSON.stringify(DEFAULT_HOME), user.id, 'home']
    );
    const row = await loadEditorRow();
    res.json(editorPayload(row));
  } catch (err) {
    console.error('Error resetting site draft:', err);
    res.status(500).json({ error: 'No se pudo restaurar el contenido inicial' });
  }
});

// Subir un archivo del sitio: foto (data URL ya reducida en el navegador) o
// catálogo PDF (hasta 12 MB). Devuelve la URL a guardar en el contenido. Lo
// que deje de usarse se borra al publicar.
const PDF_MAX_BYTES = 12 * 1024 * 1024;
const decodePdfDataUrl = (dataUrl) => {
  const match = String(dataUrl || '').match(/^data:application\/pdf;base64,([a-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const buffer = Buffer.from(String(match[1] || '').replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0) { const e = new Error('PDF vacío.'); e.statusCode = 400; throw e; }
  if (buffer.length > PDF_MAX_BYTES) { const e = new Error('El PDF supera 12 MB. Comprímelo (p. ej. «Reducir tamaño» en Acrobat o ilovepdf.com) y vuelve a subirlo.'); e.statusCode = 400; throw e; }
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') { const e = new Error('El archivo no es un PDF válido.'); e.statusCode = 400; throw e; }
  return { mime: 'application/pdf', buffer };
};

router.post('/api/site-assets', authenticateToken, async (req, res) => {
  const user = await ensureSiteAccess(req, res);
  if (!user) return;
  try {
    const pdf = decodePdfDataUrl(req.body?.data_url);
    const { mime, buffer } = pdf || decodeImageDataUrl(req.body?.data_url, { maxBytes: 2 * 1024 * 1024 });
    const key = `${pdf ? 'pdf' : 'img'}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const accessToken = crypto.randomBytes(16).toString('hex');
    await pool.query(
      'INSERT INTO site_assets (key, mime, data, access_token, updated_by, updated_at) VALUES ($1, $2, $3, $4, $5, NOW())',
      [key, mime, buffer, accessToken, user.id]
    );
    res.json({ key, url: `/api/site-assets/${key}/${accessToken}`, bytes: buffer.length });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Error uploading site asset:', err);
    res.status(500).json({ error: 'No se pudo subir el archivo' });
  }
});

module.exports = router;
