// Caja de herramientas de marketing: promociones activables (envío gratis,
// sorteo, ...) que Cotizar consulta al guardar. Reglas clave:
//  - Lo impreso en la proforma se estampa en quotes.promos (snapshot): apagar
//    una herramienta después no cambia promesas ya impresas.
//  - Los códigos de sorteo se generan en el servidor, un código por cliente
//    (único por teléfono normalizado); compras posteriores acumulan tickets.
//  - Los tickets solo valen cuando la cotización está cobrada (Pagado o
//    posterior): se recalculan en cada cambio de estado o edición.
const crypto = require('crypto');
const { pool } = require('../db');

const PROMO_TOOL_TYPES = ['envio_gratis', 'sorteo', 'cupon', 'regalo', 'descuento_accesorios'];
const PAID_QUOTE_STATUSES = ['Pagado', 'Embalado', 'Enviado'];
const QUOTE_VALIDITY_DAYS = 7; // "Cotización válida por 7 días" en la proforma

const normalizePromoPhone = (value = '') => String(value || '').replace(/\D/g, '');

// Herramientas activas hoy (hora Bolivia). Límite ausente = ventana abierta.
const getActivePromoTools = async (client = pool) => {
  const res = await client.query(
    `SELECT id, tool, name, campaign_id, starts_on::text AS starts_on, ends_on::text AS ends_on, config
     FROM promo_tools
     WHERE active = TRUE
       AND (starts_on IS NULL OR starts_on <= (NOW() AT TIME ZONE 'America/La_Paz')::date)
       AND (ends_on IS NULL OR ends_on >= (NOW() AT TIME ZONE 'America/La_Paz')::date)
     ORDER BY id`
  );
  return res.rows;
};

// Tickets que aporta una compra: alcanzado el mínimo, 1 ticket por cada
// bs_per_ticket (con tope). Sin bs_per_ticket configurado: 1 ticket fijo.
const ticketsForTotal = (config = {}, total = 0) => {
  const amount = Number(total || 0);
  const minTotal = Number(config?.min_total || 0);
  if (amount <= 0 || amount < minTotal) return 0;
  const perTicket = Number(config?.bs_per_ticket || 0);
  if (!perTicket || perTicket <= 0) return 1;
  const cap = Math.max(1, Number(config?.max_tickets || 5));
  return Math.max(1, Math.min(cap, Math.floor(amount / perTicket)));
};

// La promesa impresa nunca contradice el pie "cotización válida 7 días":
// el corte para el cliente es el menor entre el fin de la promo y hoy+7.
const promoValidUntil = (endsOn) => {
  const validity = new Date();
  validity.setDate(validity.getDate() + QUOTE_VALIDITY_DAYS);
  const validityStr = validity.toISOString().slice(0, 10);
  if (!endsOn) return validityStr;
  return String(endsOn) < validityStr ? String(endsOn) : validityStr;
};

const generatePromoCode = (prefix) => {
  // Sin caracteres ambiguos (0/O, 1/I/L) para dictarlo por teléfono sin errores.
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 5; i += 1) {
    suffix += alphabet[crypto.randomInt(alphabet.length)];
  }
  return `${prefix}-${suffix}`;
};

// Un código por cliente y herramienta, resuelto atómicamente: dos vendedores
// cotizando al mismo cliente a la vez reciben el MISMO código.
const getOrCreatePromoCode = async (client, toolId, customerPhone, customerName, prefix, meta = null) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generatePromoCode(prefix);
    try {
      const res = await client.query(
        `INSERT INTO promo_codes (tool_id, code, customer_phone, customer_name, meta)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tool_id, customer_phone)
         DO UPDATE SET customer_name = COALESCE(EXCLUDED.customer_name, promo_codes.customer_name), updated_at = NOW()
         RETURNING id, code, status, meta`,
        [toolId, code, customerPhone, customerName || null, JSON.stringify(meta || {})]
      );
      return res.rows[0];
    } catch (err) {
      // Colisión del código aleatorio con otro cliente: generar otro y reintentar.
      if (err.code === '23505' && String(err.constraint || '').includes('code')) continue;
      throw err;
    }
  }
  throw new Error('No se pudo generar un código único');
};

// Total del código = suma de tickets de sus cotizaciones COBRADAS. No pisa el
// estado 'ganadora' de un sorteo ya realizado.
const refreshCodeAggregate = async (client, codeId) => {
  await client.query(
    `UPDATE promo_codes pc SET
       tickets = agg.paid_tickets,
       status = CASE
         WHEN pc.status = 'ganadora' THEN pc.status
         WHEN agg.paid_tickets > 0 THEN 'valida'
         ELSE 'pendiente'
       END,
       updated_at = NOW()
     FROM (
       SELECT COALESCE(SUM(tickets) FILTER (WHERE paid), 0)::int AS paid_tickets
       FROM promo_code_quotes WHERE code_id = $1
     ) agg
     WHERE pc.id = $1`,
    [codeId]
  );
};

// Cupón: se ACTIVA cuando la compra que lo generó se cobra. En ese momento se
// fija la fecha de vencimiento (pago + validity_days). Nunca pisa 'canjeada'.
const refreshCouponAggregate = async (client, codeId) => {
  const res = await client.query(
    `SELECT pc.id, pc.status, pc.meta,
            EXISTS (SELECT 1 FROM promo_code_quotes q WHERE q.code_id = pc.id AND q.paid) AS any_paid
     FROM promo_codes pc WHERE pc.id = $1`,
    [codeId]
  );
  if (res.rowCount === 0) return;
  const row = res.rows[0];
  if (row.status === 'canjeada') return;
  const meta = row.meta || {};
  if (row.any_paid) {
    if (!meta.expires_on) {
      const validityDays = Math.max(1, Number(meta.validity_days || 30));
      const todayRes = await client.query(
        `SELECT ((NOW() AT TIME ZONE 'America/La_Paz')::date + $1::int)::text AS expires_on`,
        [validityDays]
      );
      meta.expires_on = todayRes.rows[0].expires_on;
    }
    await client.query(
      "UPDATE promo_codes SET status = 'valida', meta = $1, updated_at = NOW() WHERE id = $2",
      [JSON.stringify(meta), codeId]
    );
  } else {
    await client.query(
      "UPDATE promo_codes SET status = 'pendiente', updated_at = NOW() WHERE id = $1",
      [codeId]
    );
  }
};

// ¿Puede este cliente canjear este cupón en esta compra? Devuelve el motivo
// exacto cuando no — el vendedor se lo explica al cliente en el momento.
const validateCouponForRedemption = async (client, code, customerPhone) => {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) return { ok: false, error: 'Cupón vacío' };
  const res = await client.query(
    `SELECT pc.id, pc.code, pc.customer_phone, pc.status, pc.meta, pc.redeemed_quote_id
     FROM promo_codes pc
     JOIN promo_tools pt ON pt.id = pc.tool_id
     WHERE pt.tool = 'cupon' AND UPPER(pc.code) = $1`,
    [normalizedCode]
  );
  if (res.rowCount === 0) return { ok: false, error: 'El cupón no existe' };
  const coupon = res.rows[0];
  const phone = normalizePromoPhone(customerPhone);
  if (!phone || coupon.customer_phone !== phone) {
    return { ok: false, error: 'El cupón pertenece a otro cliente' };
  }
  if (coupon.status === 'canjeada') return { ok: false, error: 'El cupón ya fue usado' };
  if (coupon.status !== 'valida') {
    return { ok: false, error: 'El cupón aún no está activo: falta pagar la compra que lo generó' };
  }
  const meta = coupon.meta || {};
  if (meta.expires_on) {
    const todayRes = await client.query("SELECT (NOW() AT TIME ZONE 'America/La_Paz')::date::text AS today");
    if (String(meta.expires_on) < todayRes.rows[0].today) {
      return { ok: false, error: `El cupón venció el ${meta.expires_on}` };
    }
  }
  return {
    ok: true,
    id: coupon.id,
    code: coupon.code,
    discount_percent: Number(meta.discount_percent || 0),
    expires_on: meta.expires_on || null
  };
};

// Subtotal de las líneas de accesorios de una lista de ítems: el tipo lo
// decide el catálogo (products.product_type = 'accesorio'); combos y tableros
// quedan fuera.
const computeAccessoriesSubtotal = async (client, lineItems) => {
  const items = Array.isArray(lineItems) ? lineItems : [];
  const skus = [...new Set(
    items.map((item) => String(item?.sku || '').trim().toUpperCase()).filter(Boolean)
  )];
  if (skus.length === 0) return 0;
  const res = await client.query(
    `SELECT UPPER(sku) AS sku FROM products
     WHERE UPPER(sku) = ANY($1::text[]) AND product_type = 'accesorio'`,
    [skus]
  );
  const accessorySkus = new Set(res.rows.map((row) => row.sku));
  return items.reduce((sum, item) => {
    const sku = String(item?.sku || '').trim().toUpperCase();
    if (!accessorySkus.has(sku)) return sum;
    const line = Number(item?.lineTotal ?? item?.line_total ?? 0);
    return sum + (Number.isFinite(line) && line > 0 ? line : 0);
  }, 0);
};

// Al EDITAR una cotización: si el snapshot estampado incluye un descuento en
// accesorios, su monto se recalcula con las líneas nuevas para que la promesa
// impresa siga cuadrando con los ítems. Devuelve el snapshot actualizado, o
// null si no hay promo de accesorios que refrescar.
const refreshAccessoryDiscountSnapshot = async (client, promos, lineItems) => {
  if (!Array.isArray(promos) || !promos.some((p) => p?.tool === 'descuento_accesorios')) return null;
  const accessoriesSubtotal = await computeAccessoriesSubtotal(client, lineItems);
  return promos.map((p) => (
    p?.tool === 'descuento_accesorios'
      ? {
          ...p,
          accessories_subtotal: Math.round(accessoriesSubtotal * 100) / 100,
          discount_bs: Math.round(accessoriesSubtotal * Number(p.discount_percent || 0)) / 100
        }
      : p
  ));
};

// Al guardar una cotización: construye el snapshot para la proforma y registra
// el código de sorteo si corresponde. Corre dentro de la transacción del guardado.
// Combinación de promos: el vendedor marca las que se lleva el cliente
// (selectedPromoIds). Dos promos con el mismo config.exclusion_group NO se
// combinan (el servidor lo rechaza); sin grupo, combinan libremente. Se
// mantienen los contratos viejos: selectedPromoId (una sola) y undefined
// (clientes/scripts legacy = aplicar todas las que califican).
// `replacedBy` = { name, tools }: campaña de descuento vigente y los tipos de
// promo que reemplaza en esta venta.
const applyPromosToNewQuote = async (client, { quoteId, total, status, customerPhone, customerName, hasGift = false, selectedPromoId, selectedPromoIds, lineItems = [], giftItems = [], replacedBy = null }) => {
  let requestedIds;
  if (Array.isArray(selectedPromoIds)) {
    requestedIds = [...new Set(selectedPromoIds.map((value) => Number.parseInt(value, 10)))];
    if (requestedIds.length === 0) return [];
  } else if (selectedPromoId === null) {
    return [];
  } else if (selectedPromoId !== undefined) {
    requestedIds = [Number.parseInt(selectedPromoId, 10)];
  }

  let tools = await getActivePromoTools(client);
  if (requestedIds !== undefined) {
    tools = tools.filter((tool) => requestedIds.includes(Number(tool.id)));
    if (tools.length !== requestedIds.length) {
      // Alguna promo elegida expiró o se desactivó entre cargar la página y
      // guardar: mejor frenar que imprimir una promesa que ya no existe.
      const err = new Error('Una promoción seleccionada ya no está activa. Recarga la página y vuelve a intentar.');
      err.statusCode = 400;
      throw err;
    }
    // Campaña de descuento vigente (lib/quoteCampaign.js): no viaja con las
    // promos que reemplaza. Si la pantalla marcó una, se frena antes de
    // imprimir dos beneficios que no se suman.
    const replaced = replacedBy ? tools.find((tool) => replacedBy.tools.includes(tool.tool)) : null;
    if (replaced) {
      const err = new Error(`«${replaced.name}» no se suma con ${replacedBy.name}. Recarga la página y vuelve a guardar.`);
      err.statusCode = 409;
      throw err;
    }
    // Exclusividad por grupo: dos promos del mismo grupo no viajan juntas.
    const groupOwner = new Map();
    for (const tool of tools) {
      const group = String(tool.config?.exclusion_group || '').trim().toLowerCase();
      if (!group) continue;
      if (groupOwner.has(group)) {
        const err = new Error(`«${groupOwner.get(group)}» y «${tool.name}» no se combinan (grupo «${group}»). Elige una de las dos.`);
        err.statusCode = 400;
        throw err;
      }
      groupOwner.set(group, tool.name);
    }
  } else if (replacedBy) {
    // Cliente legacy (aplica todas las que califican): las reemplazadas no entran.
    tools = tools.filter((tool) => !replacedBy.tools.includes(tool.tool));
  }
  if (tools.length === 0) return [];
  const snapshot = [];
  const amount = Number(total || 0);

  for (const tool of tools) {
    const config = tool.config || {};
    if (tool.tool === 'envio_gratis') {
      const minTotal = Number(config.min_total || 0);
      if (amount >= minTotal && amount > 0) {
        snapshot.push({
          tool: 'envio_gratis',
          name: tool.name,
          min_total: minTotal,
          valid_until: promoValidUntil(tool.ends_on)
        });
      }
    } else if (tool.tool === 'sorteo') {
      const phone = normalizePromoPhone(customerPhone);
      const quoteTickets = ticketsForTotal(config, amount);
      if (!phone || quoteTickets <= 0) continue;
      const codeRow = await getOrCreatePromoCode(client, tool.id, phone, customerName, 'PCX');
      await client.query(
        `INSERT INTO promo_code_quotes (code_id, quote_id, quote_total, tickets, paid)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (code_id, quote_id)
         DO UPDATE SET quote_total = EXCLUDED.quote_total, tickets = EXCLUDED.tickets, paid = EXCLUDED.paid`,
        [codeRow.id, quoteId, amount, quoteTickets, PAID_QUOTE_STATUSES.includes(status)]
      );
      await refreshCodeAggregate(client, codeRow.id);
      snapshot.push({
        tool: 'sorteo',
        name: tool.name,
        code: codeRow.code,
        tickets: quoteTickets,
        min_total: Number(config.min_total || 0),
        ends_on: tool.ends_on || null
      });
    } else if (tool.tool === 'cupon') {
      // Esta compra GANA un cupón para la siguiente. Un cupón por cliente:
      // si ya tiene uno sin canjear, la nueva compra lo respalda (misma promesa).
      const phone = normalizePromoPhone(customerPhone);
      const minTotal = Number(config.min_total || 0);
      if (!phone || amount <= 0 || amount < minTotal) continue;
      const discountPercent = Number(config.discount_percent || 0);
      if (discountPercent <= 0) continue;
      const validityDays = Math.max(1, Number(config.validity_days || 30));
      const codeRow = await getOrCreatePromoCode(client, tool.id, phone, customerName, 'CUP', {
        discount_percent: discountPercent,
        validity_days: validityDays
      });
      if (codeRow.status === 'canjeada') continue; // ya usó el suyo
      await client.query(
        `INSERT INTO promo_code_quotes (code_id, quote_id, quote_total, tickets, paid)
         VALUES ($1, $2, $3, 0, $4)
         ON CONFLICT (code_id, quote_id)
         DO UPDATE SET quote_total = EXCLUDED.quote_total, paid = EXCLUDED.paid`,
        [codeRow.id, quoteId, amount, PAID_QUOTE_STATUSES.includes(status)]
      );
      await refreshCouponAggregate(client, codeRow.id);
      const storedMeta = codeRow.meta || {};
      snapshot.push({
        tool: 'cupon',
        name: tool.name,
        code: codeRow.code,
        discount_percent: Number(storedMeta.discount_percent || discountPercent),
        validity_days: Number(storedMeta.validity_days || validityDays),
        min_total: minTotal
      });
    } else if (tool.tool === 'descuento_accesorios') {
      // % de descuento SOLO sobre las líneas de accesorios de esta compra
      // (el tipo viene del catálogo: products.product_type = 'accesorio').
      // El monto se calcula aquí con las líneas reales y queda estampado:
      // la proforma imprime exactamente lo que se descontó.
      const minTotal = Number(config.min_total || 0);
      const discountPercent = Number(config.discount_percent || 0);
      if (discountPercent <= 0 || amount <= 0 || amount < minTotal) continue;
      const accessoriesSubtotal = await computeAccessoriesSubtotal(client, lineItems);
      if (accessoriesSubtotal <= 0) continue;
      snapshot.push({
        tool: 'descuento_accesorios',
        name: tool.name,
        discount_percent: discountPercent,
        accessories_subtotal: Math.round(accessoriesSubtotal * 100) / 100,
        discount_bs: Math.round(accessoriesSubtotal * discountPercent) / 100,
        min_total: minTotal,
        valid_until: promoValidUntil(tool.ends_on)
      });
    } else if (tool.tool === 'regalo') {
      // La promesa impresa: esta compra incluye el paquete de regalo. Solo se
      // estampa si la cotización realmente lleva el regalo (el vendedor pudo
      // quitarlo); los ítems concretos viajan en quotes.gift_items y son los
      // que descuentan stock y aparecen en el checklist de pedidos.
      const minTotal = Number(config.min_total || 0);
      if (hasGift && amount >= minTotal && amount > 0) {
        // La promesa impresa muestra lo que ESTA venta se lleva de verdad:
        // en modo «elección» es el producto que eligió el vendedor, no toda
        // la lista de candidatos del config.
        const actualGifts = Array.isArray(giftItems) ? giftItems.filter((item) => item && item.sku) : [];
        snapshot.push({
          tool: 'regalo',
          // Identifica la promo: con esto se cuenta cuántos regalos quedan.
          tool_id: tool.id,
          name: tool.name,
          min_total: minTotal,
          gift_items: actualGifts.length > 0
            ? actualGifts
            : (Array.isArray(config.gift_items) ? config.gift_items : []),
          valid_until: promoValidUntil(tool.ends_on)
        });
      }
    }
  }
  // Deja dicho de qué campaña salió: con esto se miden sus resultados.
  for (const row of snapshot) {
    const owner = tools.find((tool) => tool.tool === row.tool && tool.name === row.name);
    if (owner?.campaign_id) row.campaign_id = Number(owner.campaign_id);
  }
  return snapshot;
};

// Tras un cambio de estado o edición: recalcular tickets/pagado de esa
// cotización y refrescar sus códigos. No bloqueante (los errores solo se loguean).
const syncPromoTicketsForQuote = async (quoteId) => {
  try {
    const quoteRes = await pool.query('SELECT id, total, status, coupon_code FROM quotes WHERE id = $1', [quoteId]);
    if (quoteRes.rowCount === 0) return;
    const quote = quoteRes.rows[0];
    const isPaid = PAID_QUOTE_STATUSES.includes(quote.status);

    const backingRes = await pool.query(
      `SELECT pcq.id, pcq.code_id, pt.tool, pt.config
       FROM promo_code_quotes pcq
       JOIN promo_codes pc ON pc.id = pcq.code_id
       JOIN promo_tools pt ON pt.id = pc.tool_id
       WHERE pcq.quote_id = $1`,
      [quoteId]
    );
    for (const row of backingRes.rows) {
      const quoteTickets = row.tool === 'sorteo' ? ticketsForTotal(row.config || {}, quote.total) : 0;
      await pool.query(
        'UPDATE promo_code_quotes SET quote_total = $1, tickets = $2, paid = $3 WHERE id = $4',
        [Number(quote.total || 0), quoteTickets, isPaid, row.id]
      );
      if (row.tool === 'cupon') {
        await refreshCouponAggregate(pool, row.code_id);
      } else {
        await refreshCodeAggregate(pool, row.code_id);
      }
    }

    // Canje de cupón: se concreta cuando la compra que lo usa se COBRA.
    // Si esa compra retrocede (o se re-edita sin el cupón), el canje se revierte.
    const revertRes = await pool.query(
      `SELECT pc.id, pc.code FROM promo_codes pc
       JOIN promo_tools pt ON pt.id = pc.tool_id
       WHERE pt.tool = 'cupon' AND pc.redeemed_quote_id = $1`,
      [quoteId]
    );
    const currentCouponCode = String(quote.coupon_code || '').trim().toUpperCase();
    for (const redeemed of revertRes.rows) {
      if (!isPaid || redeemed.code.toUpperCase() !== currentCouponCode) {
        await pool.query(
          "UPDATE promo_codes SET redeemed_quote_id = NULL, redeemed_at = NULL, status = 'pendiente', updated_at = NOW() WHERE id = $1",
          [redeemed.id]
        );
        await refreshCouponAggregate(pool, redeemed.id);
      }
    }
    if (isPaid && currentCouponCode) {
      await pool.query(
        `UPDATE promo_codes pc SET
           redeemed_quote_id = $1, redeemed_at = NOW(), status = 'canjeada', updated_at = NOW()
         FROM promo_tools pt
         WHERE pt.id = pc.tool_id AND pt.tool = 'cupon'
           AND UPPER(pc.code) = $2 AND pc.status = 'valida' AND pc.redeemed_quote_id IS NULL`,
        [quoteId, currentCouponCode]
      );
    }
  } catch (err) {
    console.error('No se pudieron sincronizar tickets de promo para la cotización', quoteId, err);
  }
};

// Regalos ya entregados por promo: unidades de cada SKU en ventas PAGADAS que
// llevan esa promo de regalo. Una cotización sin pagar no aparta ninguno.
// Devuelve Map(tool.id → Map(sku → unidades)).
const loadGiftUsage = async (tools = [], client = pool) => {
  const usage = new Map(tools.map((tool) => [tool.id, new Map()]));
  if (tools.length === 0) return usage;
  const res = await client.query(
    `SELECT p->>'tool_id' AS tool_id, p->>'name' AS name, UPPER(TRIM(g->>'sku')) AS sku,
            SUM(GREATEST(1, COALESCE(NULLIF(g->>'qty', '')::numeric, 1)))::int AS used
     FROM quotes q,
          LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(q.promos) = 'array' THEN q.promos ELSE '[]'::jsonb END) p,
          LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p->'gift_items') = 'array' THEN p->'gift_items' ELSE '[]'::jsonb END) g
     WHERE q.status = ANY($1::text[]) AND p->>'tool' = 'regalo'
     GROUP BY 1, 2, 3`,
    [PAID_QUOTE_STATUSES]
  );
  for (const row of res.rows) {
    // Ventas guardadas antes de que la promo viajara con su id: por nombre.
    const tool = row.tool_id
      ? tools.find((t) => String(t.id) === String(row.tool_id))
      : tools.find((t) => t.name === row.name);
    if (!tool || !row.sku) continue;
    const bySku = usage.get(tool.id);
    bySku.set(row.sku, (bySku.get(row.sku) || 0) + row.used);
  }
  return usage;
};

// Cuántas unidades quedan de un regalo. null = la promo no tiene tope.
const giftRemaining = (tool, usage, sku) => {
  const limit = Number(tool?.config?.gift_limit || 0);
  if (!limit) return null;
  return Math.max(0, limit - (usage.get(tool.id)?.get(String(sku).toUpperCase()) || 0));
};

module.exports = {
  PAID_QUOTE_STATUSES,
  giftRemaining,
  loadGiftUsage,
  PROMO_TOOL_TYPES,
  applyPromosToNewQuote,
  refreshAccessoryDiscountSnapshot,
  getActivePromoTools,
  normalizePromoPhone,
  promoValidUntil,
  refreshCodeAggregate,
  refreshCouponAggregate,
  syncPromoTicketsForQuote,
  ticketsForTotal,
  validateCouponForRedemption
};
