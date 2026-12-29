// API de la caja de herramientas de marketing (promo_tools).
//  - /api/promos/active: lo que Cotizar muestra y aplica (cualquier usuario).
//  - CRUD + registro de códigos + sorteo: Marketing Líder y Admin.
const express = require('express');
const crypto = require('crypto');
const { pool } = require('../db');
const { authenticateToken, requireRole } = require('../lib/authMiddleware');
const { normalizeRole } = require('../lib/rbac');
const { PROMO_TOOL_TYPES, giftRemaining, loadGiftUsage } = require('../lib/promos');
const { quoteCampaignsPayload } = require('../lib/quoteCampaign');
const { NOT_WITH_DISCOUNT, TODAY_BO, syncCampaignPromos } = require('../lib/campaignPlan');
const { loadSiteCampaigns } = require('../lib/siteCampaign');

const router = express.Router();

// Marketing puede ver el estado del toolchest; activar, editar y sortear
// queda en manos del líder (misma línea que la creación de cupones).
const VIEW_ROLES = ['Marketing', 'Marketing Lider', 'Admin'];
const MANAGE_ROLES = ['Marketing Lider', 'Admin'];

// Una promo de campaña que todavía se prepara la arma cualquiera de Marketing:
// no sale a nadie hasta que se programe. Las demás, solo el líder y Admin.
const requirePromoEditor = async (req, res, next) => {
  try {
    const role = normalizeRole(req.user?.role || '');
    if (MANAGE_ROLES.some((allowed) => normalizeRole(allowed) === role)) return next();
    if (role !== normalizeRole('Marketing')) return res.status(403).json({ error: 'No autorizado' });
    const id = Number.parseInt(req.params.id, 10);
    const target = Number.parseInt(req.body?.campaign_id, 10);
    const draft = await pool.query(
      Number.isInteger(id)
        ? "SELECT 1 FROM promo_tools t JOIN marketing_campaigns c ON c.id = t.campaign_id WHERE t.id = $1 AND t.follows_campaign AND c.status = 'borrador' AND c.kind = 'campana'"
        : "SELECT 1 FROM marketing_campaigns WHERE id = $1 AND status = 'borrador' AND kind = 'campana'",
      [Number.isInteger(id) ? id : target || 0]
    );
    if (draft.rowCount === 0 || (!Number.isInteger(id) && req.body?.follows_campaign !== true)) {
      return res.status(403).json({ error: 'Esta promo la cambia el líder de Marketing o Admin' });
    }
    return next();
  } catch (err) {
    console.error('Error revisando permisos de promo:', err);
    return res.status(500).json({ error: 'No se pudo revisar el permiso' });
  }
};

// Con un descuento en todo ya programado para el equipo, estas no se suman.
const clashWithDiscount = async (campaignId, tool) => {
  if (!campaignId || !NOT_WITH_DISCOUNT.includes(tool)) return null;
  const res = await pool.query(
    "SELECT name FROM marketing_campaigns WHERE id = $1 AND status = 'anunciada' AND discount_percent IS NOT NULL AND discount_scope <> 'sitio'", [campaignId]
  );
  return res.rowCount > 0 ? `«${res.rows[0].name}» ya da un descuento en todos los productos y esta promo no se suma.` : null;
};

const isValidDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));

// Solo claves conocidas y numéricas; lo demás se descarta silenciosamente.
const sanitizeConfig = (tool, rawConfig = {}) => {
  const config = {};
  const num = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  };
  const minTotal = num(rawConfig.min_total);
  if (minTotal !== null) config.min_total = minTotal;
  // Grupo de exclusión (cualquier herramienta): dos promos del mismo grupo no
  // se combinan en una venta; sin grupo, la promo combina libremente.
  const group = String(rawConfig.exclusion_group || '').trim().slice(0, 40);
  if (group) config.exclusion_group = group;
  if (tool === 'sorteo') {
    const perTicket = num(rawConfig.bs_per_ticket);
    if (perTicket !== null) config.bs_per_ticket = perTicket;
    const cap = Number.parseInt(rawConfig.max_tickets, 10);
    if (Number.isInteger(cap) && cap >= 1 && cap <= 100) config.max_tickets = cap;
  }
  if (tool === 'cupon') {
    const discount = Number.parseInt(rawConfig.discount_percent, 10);
    if (Number.isInteger(discount) && discount >= 1 && discount <= 100) config.discount_percent = discount;
    const validity = Number.parseInt(rawConfig.validity_days, 10);
    if (Number.isInteger(validity) && validity >= 1 && validity <= 365) config.validity_days = validity;
  }
  if (tool === 'descuento_accesorios') {
    const discount = Number.parseInt(rawConfig.discount_percent, 10);
    if (Number.isInteger(discount) && discount >= 1 && discount <= 100) config.discount_percent = discount;
  }
  if (tool === 'regalo') {
    // Modo del regalo: 'paquete' (cada venta se lleva TODO, comportamiento
    // histórico) o 'eleccion' (el vendedor elige UN producto de la lista).
    if (rawConfig.gift_mode === 'eleccion') config.gift_mode = 'eleccion';
    // Tope opcional: unidades disponibles de CADA regalo (p. ej. 20). Al
    // agotarse uno, deja de ofrecerse.
    const giftLimit = Number.parseInt(rawConfig.gift_limit, 10);
    if (Number.isInteger(giftLimit) && giftLimit >= 1 && giftLimit <= 100000) config.gift_limit = giftLimit;
    // Paquete de regalo: lista de {sku, qty}. Acepta el formato viejo
    // gift_skus (solo skus) como qty 1.
    const rawItems = Array.isArray(rawConfig.gift_items)
      ? rawConfig.gift_items
      : (Array.isArray(rawConfig.gift_skus) ? rawConfig.gift_skus.map((sku) => ({ sku, qty: 1 })) : []);
    const merged = new Map();
    for (const item of rawItems) {
      const sku = String(item?.sku || '').trim().toUpperCase();
      const qty = Number.parseInt(item?.qty, 10);
      if (!sku || !Number.isInteger(qty) || qty < 1 || qty > 100) continue;
      merged.set(sku, { sku, qty: (merged.get(sku)?.qty || 0) + qty });
    }
    const items = [...merged.values()].slice(0, 10);
    if (items.length > 0) config.gift_items = items;
  }
  return config;
};

// Regalo: los SKUs elegidos deben ser productos reales y activos del catálogo.
// Devuelve un mensaje de error o null si todo está bien.
// Además de validar, adjunta el nombre de cada producto al config: así la
// promo estampa y la proforma imprime el paquete sin más consultas.
const validateRegaloConfig = async (config = {}) => {
  const items = Array.isArray(config.gift_items) ? config.gift_items : [];
  if (items.length === 0) return 'Elige al menos un producto de regalo';
  const res = await pool.query(
    `SELECT UPPER(sku) AS sku, name FROM products WHERE UPPER(sku) = ANY($1::text[]) AND is_active = TRUE`,
    [items.map((item) => item.sku)]
  );
  const bySku = new Map(res.rows.map((row) => [row.sku, row.name]));
  const missing = items.filter((item) => !bySku.has(item.sku)).map((item) => item.sku);
  if (missing.length > 0) return `Productos de regalo no válidos o inactivos: ${missing.join(', ')}`;
  config.gift_items = items.map((item) => ({ ...item, name: bySku.get(item.sku) || item.sku }));
  return null;
};

// ─── Activas (para Cotizar) ─────────────────────────────────────────────────
router.get('/api/promos/active', authenticateToken, async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, tool, name, ends_on::text AS ends_on, config
       FROM promo_tools
       WHERE active = TRUE
         AND (starts_on IS NULL OR starts_on <= (NOW() AT TIME ZONE 'America/La_Paz')::date)
         AND (ends_on IS NULL OR ends_on >= (NOW() AT TIME ZONE 'America/La_Paz')::date)
       ORDER BY id`
    );
    const rows = result.rows;
    // Regalo: Cotizar necesita nombre y sku de cada producto elegible para el
    // dropdown. Solo productos aún activos — si Marketing eligió algo que
    // luego se desactivó, desaparece de la lista sin romper la promo.
    const regaloRows = rows.filter((row) => row.tool === 'regalo');
    const giftSkus = [...new Set(regaloRows.flatMap((row) => {
      const config = row.config || {};
      const items = Array.isArray(config.gift_items)
        ? config.gift_items
        : (Array.isArray(config.gift_skus) ? config.gift_skus.map((sku) => ({ sku, qty: 1 })) : []);
      return items.map((item) => String(item?.sku || '').trim().toUpperCase()).filter(Boolean);
    }))];
    if (giftSkus.length > 0) {
      const prodRes = await pool.query(
        `SELECT UPPER(sku) AS sku, name FROM products WHERE UPPER(sku) = ANY($1::text[]) AND is_active = TRUE`,
        [giftSkus]
      );
      const nameBySku = new Map(prodRes.rows.map((row) => [row.sku, row.name]));
      for (const row of regaloRows) {
        const config = row.config || {};
        const items = Array.isArray(config.gift_items)
          ? config.gift_items
          : (Array.isArray(config.gift_skus) ? config.gift_skus.map((sku) => ({ sku, qty: 1 })) : []);
        row.gift_products = items
          .map((item) => ({
            sku: String(item?.sku || '').trim().toUpperCase(),
            qty: Math.max(1, Number.parseInt(item?.qty, 10) || 1),
            name: null
          }))
          .filter((item) => item.sku && nameBySku.has(item.sku))
          .map((item) => ({ ...item, name: nameBySku.get(item.sku) }));
      }
      // Con tope: cuántos quedan de cada regalo (solo cuentan ventas pagadas).
      const usage = await loadGiftUsage(regaloRows);
      for (const row of regaloRows) {
        row.gift_products = (row.gift_products || []).map((item) => ({ ...item, remaining: giftRemaining(row, usage, item.sku) }));
      }
    }
    // Lo que el vendedor puede decir hoy y lo que viene en los próximos días.
    const guides = await pool.query(
      `SELECT id, name, kind, start_date::text AS start_date, end_date::text AS end_date, live_time::text AS live_time,
              discount_percent, discount_scope, seller_note, customer_message, start_date <= ${TODAY_BO} AS live
       FROM marketing_campaigns
       WHERE status = 'anunciada' AND end_date >= ${TODAY_BO} AND start_date <= ${TODAY_BO} + 7
       ORDER BY start_date, id LIMIT 6`
    );
    // Campaña de descuento que Cotizar aplica sola, con la hora del servidor
    // para decidir el corte.
    res.json({ promos: rows, guides: guides.rows.map((row) => ({ ...row, id: Number(row.id) })), ...quoteCampaignsPayload(Date.now(), await loadSiteCampaigns()) });
  } catch (err) {
    console.error('Error cargando promos activas:', err);
    res.status(500).json({ error: 'No se pudieron cargar promociones activas' });
  }
});

// ─── Cupón vigente de un cliente (para Cotizar) ─────────────────────────────
// El vendedor escribe el teléfono y Cotizar le avisa si ese cliente tiene un
// cupón activo para canjear en esta compra.
router.get('/api/promos/coupon-for-customer', authenticateToken, async (req, res) => {
  const phone = String(req.query.phone || '').replace(/\D/g, '');
  if (!phone || phone.length < 6) return res.json({ coupon: null });
  try {
    const result = await pool.query(
      `SELECT pc.code, pc.meta, pt.name
       FROM promo_codes pc
       JOIN promo_tools pt ON pt.id = pc.tool_id
       WHERE pt.tool = 'cupon' AND pc.customer_phone = $1 AND pc.status = 'valida'
         AND (pc.meta->>'expires_on' IS NULL
              OR pc.meta->>'expires_on' >= (NOW() AT TIME ZONE 'America/La_Paz')::date::text)
       ORDER BY pc.updated_at DESC
       LIMIT 1`,
      [phone]
    );
    if (result.rowCount === 0) return res.json({ coupon: null });
    const row = result.rows[0];
    res.json({
      coupon: {
        code: row.code,
        name: row.name,
        discount_percent: Number(row.meta?.discount_percent || 0),
        expires_on: row.meta?.expires_on || null
      }
    });
  } catch (err) {
    console.error('Error buscando cupón del cliente:', err);
    res.status(500).json({ error: 'No se pudo buscar el cupón del cliente' });
  }
});

// ─── Lista completa (toolchest admin) ───────────────────────────────────────
router.get('/api/promos', authenticateToken, requireRole(VIEW_ROLES), async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.id, t.tool, t.name, t.campaign_id, t.active, t.follows_campaign,
              t.starts_on::text AS starts_on, t.ends_on::text AS ends_on,
              t.config, t.winner_code_id, t.drawn_at, t.created_at,
              c.name AS campaign_name, c.status AS campaign_status,
              w.code AS winner_code, w.customer_name AS winner_name, w.customer_phone AS winner_phone,
              (SELECT COUNT(*)::int FROM promo_codes pc WHERE pc.tool_id = t.id) AS codes_count,
              (SELECT COALESCE(SUM(pc.tickets), 0)::int FROM promo_codes pc WHERE pc.tool_id = t.id) AS valid_tickets,
              (SELECT COUNT(*)::int FROM quotes q
                WHERE q.promos IS NOT NULL
                  AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(q.promos) p
                    WHERE p->>'tool' = t.tool AND p->>'name' = t.name
                  )) AS quotes_count
       FROM promo_tools t
       LEFT JOIN marketing_campaigns c ON c.id = t.campaign_id
       LEFT JOIN promo_codes w ON w.id = t.winner_code_id
       ORDER BY t.active DESC, t.created_at DESC`
    );
    res.json({ tools: result.rows });
  } catch (err) {
    console.error('Error cargando promos:', err);
    res.status(500).json({ error: 'No se pudieron cargar las herramientas' });
  }
});

// ─── Crear herramienta ──────────────────────────────────────────────────────
router.post('/api/promos', authenticateToken, requirePromoEditor, async (req, res) => {
  const tool = String(req.body?.tool || '').trim();
  const name = String(req.body?.name || '').trim();
  const startsOn = req.body?.starts_on || null;
  const endsOn = req.body?.ends_on || null;
  const campaignId = Number.parseInt(req.body?.campaign_id, 10);

  if (!PROMO_TOOL_TYPES.includes(tool)) {
    return res.status(400).json({ error: `Herramienta inválida. Usa: ${PROMO_TOOL_TYPES.join(', ')}` });
  }
  if (!name) return res.status(400).json({ error: 'Nombre requerido' });
  if (startsOn && !isValidDate(startsOn)) return res.status(400).json({ error: 'Fecha de inicio inválida' });
  if (endsOn && !isValidDate(endsOn)) return res.status(400).json({ error: 'Fecha de fin inválida' });
  if (startsOn && endsOn && String(endsOn) < String(startsOn)) {
    return res.status(400).json({ error: 'La fecha de fin no puede ser anterior al inicio' });
  }

  try {
    const config = sanitizeConfig(tool, req.body?.config || {});
    if (tool === 'regalo') {
      const problem = await validateRegaloConfig(config);
      if (problem) return res.status(400).json({ error: problem });
    }
    const ownCampaign = Number.isInteger(campaignId) && campaignId > 0 ? campaignId : null;
    const follows = req.body?.follows_campaign === true && Boolean(ownCampaign);
    if (follows) {
      const owner = await pool.query("SELECT 1 FROM marketing_campaigns WHERE id = $1 AND kind = 'campana'", [ownCampaign]);
      if (owner.rowCount === 0) return res.status(404).json({ error: 'Campaña no encontrada' });
      const clash = await clashWithDiscount(ownCampaign, tool);
      if (clash) return res.status(409).json({ error: clash });
    }
    const result = await pool.query(
      `INSERT INTO promo_tools (tool, name, campaign_id, active, starts_on, ends_on, config, created_by, follows_campaign)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [
        tool,
        name,
        ownCampaign,
        !follows && Boolean(req.body?.active),
        startsOn,
        endsOn,
        JSON.stringify(config),
        req.user.id,
        follows
      ]
    );
    // De campaña: toma sus fechas y se enciende sola si ya está programada.
    if (follows) await syncCampaignPromos(pool, ownCampaign);
    res.status(201).json({ id: result.rows[0].id, message: 'Herramienta creada' });
  } catch (err) {
    console.error('Error creando promo:', err);
    res.status(500).json({ error: 'No se pudo crear la herramienta' });
  }
});

// ─── Editar / activar / desactivar ──────────────────────────────────────────
router.patch('/api/promos/:id', authenticateToken, requirePromoEditor, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido' });

  try {
    const currentRes = await pool.query('SELECT * FROM promo_tools WHERE id = $1', [id]);
    if (currentRes.rowCount === 0) return res.status(404).json({ error: 'Herramienta no encontrada' });
    const current = currentRes.rows[0];

    const has = (field) => Object.prototype.hasOwnProperty.call(req.body || {}, field);
    const name = has('name') ? String(req.body.name || '').trim() : current.name;
    if (!name) return res.status(400).json({ error: 'Nombre requerido' });
    const startsOn = has('starts_on') ? (req.body.starts_on || null) : current.starts_on;
    const endsOn = has('ends_on') ? (req.body.ends_on || null) : current.ends_on;
    if (has('starts_on') && startsOn && !isValidDate(startsOn)) return res.status(400).json({ error: 'Fecha de inicio inválida' });
    if (has('ends_on') && endsOn && !isValidDate(endsOn)) return res.status(400).json({ error: 'Fecha de fin inválida' });

    if (current.follows_campaign && ['active', 'starts_on', 'ends_on', 'campaign_id'].some(has)) {
      return res.status(409).json({ error: 'Esta promo usa las fechas de su campaña: cámbialas ahí.' });
    }
    const campaignId = has('campaign_id')
      ? (Number.parseInt(req.body.campaign_id, 10) > 0 ? Number.parseInt(req.body.campaign_id, 10) : null)
      : current.campaign_id;
    const active = has('active') ? Boolean(req.body.active) : current.active;
    const config = has('config') ? sanitizeConfig(current.tool, req.body.config || {}) : current.config;
    if (has('config') && current.tool === 'regalo') {
      const problem = await validateRegaloConfig(config);
      if (problem) return res.status(400).json({ error: problem });
    }

    await pool.query(
      `UPDATE promo_tools
       SET name = $1, campaign_id = $2, active = $3, starts_on = $4, ends_on = $5, config = $6, updated_at = NOW()
       WHERE id = $7`,
      [name, campaignId, active, startsOn, endsOn, JSON.stringify(config), id]
    );
    res.json({ message: 'Herramienta actualizada' });
  } catch (err) {
    console.error('Error actualizando promo:', err);
    res.status(500).json({ error: 'No se pudo actualizar la herramienta' });
  }
});

router.delete('/api/promos/:id', authenticateToken, requirePromoEditor, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido' });
  try {
    const result = await pool.query('DELETE FROM promo_tools WHERE id = $1', [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Herramienta no encontrada' });
    res.json({ message: 'Herramienta eliminada' });
  } catch (err) {
    console.error('Error eliminando promo:', err);
    res.status(500).json({ error: 'No se pudo eliminar la herramienta' });
  }
});

// ─── Registro de códigos (sorteo) ───────────────────────────────────────────
router.get('/api/promos/:id/codes', authenticateToken, requireRole(VIEW_ROLES), async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido' });
  try {
    const codesRes = await pool.query(
      `SELECT pc.id, pc.code, pc.customer_phone, pc.customer_name, pc.tickets, pc.status, pc.created_at,
              pc.meta, pc.redeemed_quote_id, pc.redeemed_at,
              COALESCE(json_agg(json_build_object(
                'quote_id', pcq.quote_id,
                'quote_total', pcq.quote_total,
                'tickets', pcq.tickets,
                'paid', pcq.paid
              ) ORDER BY pcq.quote_id) FILTER (WHERE pcq.id IS NOT NULL), '[]') AS quotes
       FROM promo_codes pc
       LEFT JOIN promo_code_quotes pcq ON pcq.code_id = pc.id
       WHERE pc.tool_id = $1
       GROUP BY pc.id
       ORDER BY pc.tickets DESC, pc.created_at ASC`,
      [id]
    );
    res.json({ codes: codesRes.rows });
  } catch (err) {
    console.error('Error cargando códigos:', err);
    res.status(500).json({ error: 'No se pudieron cargar los códigos' });
  }
});

// ─── Realizar el sorteo (ponderado por tickets, servidor) ───────────────────
router.post('/api/promos/:id/draw', authenticateToken, requireRole(MANAGE_ROLES), async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const toolRes = await client.query('SELECT id, tool FROM promo_tools WHERE id = $1 FOR UPDATE', [id]);
    if (toolRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Herramienta no encontrada' });
    }
    if (toolRes.rows[0].tool !== 'sorteo') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Esta herramienta no es un sorteo' });
    }

    // Solo códigos con tickets cobrados participan. Cada ticket es una entrada:
    // elegir un entero al azar en [0, total) equivale a sortear un ticket físico.
    const codesRes = await client.query(
      `SELECT id, code, customer_name, customer_phone, tickets
       FROM promo_codes
       WHERE tool_id = $1 AND tickets > 0
       ORDER BY id`,
      [id]
    );
    const totalTickets = codesRes.rows.reduce((sum, row) => sum + Number(row.tickets || 0), 0);
    if (totalTickets === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'No hay tickets válidos (cotizaciones cobradas) para sortear' });
    }

    let pick = crypto.randomInt(totalTickets);
    let winner = codesRes.rows[0];
    for (const row of codesRes.rows) {
      pick -= Number(row.tickets || 0);
      if (pick < 0) { winner = row; break; }
    }

    // Un re-sorteo (si el admin lo repite) limpia la marca anterior.
    await client.query(
      "UPDATE promo_codes SET status = 'valida' WHERE tool_id = $1 AND status = 'ganadora'",
      [id]
    );
    await client.query("UPDATE promo_codes SET status = 'ganadora', updated_at = NOW() WHERE id = $1", [winner.id]);
    await client.query(
      'UPDATE promo_tools SET winner_code_id = $1, drawn_at = NOW(), updated_at = NOW() WHERE id = $2',
      [winner.id, id]
    );
    await client.query('COMMIT');

    res.json({
      message: 'Sorteo realizado',
      winner: {
        code: winner.code,
        customer_name: winner.customer_name,
        customer_phone: winner.customer_phone,
        tickets: Number(winner.tickets || 0),
        total_tickets: totalTickets
      }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error en sorteo:', err);
    res.status(500).json({ error: 'No se pudo realizar el sorteo' });
  } finally {
    client.release();
  }
});

// ─── Registrar ganador manual (sorteo en vivo por TikTok) ───────────────────
// El sorteo físico se hace con los tickets impresos frente a cámara; aquí solo
// se REGISTRA el resultado para que quede en el sistema igual que el sorteo
// automático.
router.patch('/api/promos/:id/winner', authenticateToken, requireRole(MANAGE_ROLES), async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const codeId = Number.parseInt(req.body?.code_id, 10);
  if (!Number.isInteger(id) || !Number.isInteger(codeId)) {
    return res.status(400).json({ error: 'ID inválido' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const toolRes = await client.query('SELECT id, tool FROM promo_tools WHERE id = $1 FOR UPDATE', [id]);
    if (toolRes.rowCount === 0 || toolRes.rows[0].tool !== 'sorteo') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Sorteo no encontrado' });
    }
    const codeRes = await client.query(
      'SELECT id, code, customer_name, customer_phone, tickets FROM promo_codes WHERE id = $1 AND tool_id = $2',
      [codeId, id]
    );
    if (codeRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Código no encontrado en este sorteo' });
    }
    if (Number(codeRes.rows[0].tickets || 0) <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Ese código no tiene tickets pagados: no puede ganar' });
    }
    await client.query("UPDATE promo_codes SET status = 'valida' WHERE tool_id = $1 AND status = 'ganadora'", [id]);
    await client.query("UPDATE promo_codes SET status = 'ganadora', updated_at = NOW() WHERE id = $1", [codeId]);
    await client.query(
      'UPDATE promo_tools SET winner_code_id = $1, drawn_at = NOW(), updated_at = NOW() WHERE id = $2',
      [codeId, id]
    );
    await client.query('COMMIT');
    res.json({ message: 'Ganador registrado', winner: codeRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error registrando ganador:', err);
    res.status(500).json({ error: 'No se pudo registrar el ganador' });
  } finally {
    client.release();
  }
});

module.exports = router;
