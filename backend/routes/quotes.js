const express = require('express');
const { pool } = require('../db');
const { authenticateToken } = require('../lib/authMiddleware');
const { getPedidosAccessScope } = require('../lib/inventory');
const { FINALIZED_QUOTE_STATUSES, QUOTE_PAYMENT_ALLOWED_STATUSES, QUOTE_PAYMENT_METHODS, QUOTE_SAVE_IDEMPOTENCY_TTL_MS, QUOTE_STATUSES, beginQuoteSave, deductStockForQuote, effectiveGiftItems, getQuoteSaveIdempotencyCacheKey, giftItemsFingerprint, lineItemsFingerprint, normalizeDeliveryFields, normalizeGiftItems, normalizeQuotePaymentMethod, parseAndNormalizeQuoteRows, quoteSaveIdempotencyCache, resolveComboComponents, resolveGiftItemsForQuote, resolveGiftSelectionForQuote } = require('../lib/quotes');
const { ROLE_KEYS, canAccessPanel, normalizeRole, normalizeText, sanitizePanelAccess } = require('../lib/rbac');
const { findCustomerOwnerByPhone, markCustomerWonByPhone, upsertCustomerFromQuote } = require('../lib/customers');
const { applySegmentationFromQuote, parseQuoteSegmentation } = require('../lib/segmentacion');
const { syncCommissionLedger } = require('../lib/commissionLedger');
const { applyPromosToNewQuote, refreshAccessoryDiscountSnapshot, refreshCodeAggregate, syncPromoTicketsForQuote, validateCouponForRedemption } = require('../lib/promos');
const { resolveGeoDestination } = require('../lib/geo');
const { loadUserContext, resolveUserDisplayName } = require('../lib/users');
const { createHttpError, getUserDisplayName } = require('../lib/util');
const { SITE_VENDOR, canClaimSiteQuote, claimSiteQuote } = require('../lib/siteQuote');
const { flagWrongNumber, returnTurnForQuote, unflagWrongNumber } = require('../lib/sitePhoneCheck');
const { setReviewFlag } = require('../lib/quoteReview');
const { REPLACED_PROMO_TOOLS, couponBeatsCampaign, resolveQuoteCampaign, syncCampaignStampOnEdit } = require('../lib/quoteCampaign');

const router = express.Router();

const assertQuoteMutationPermission = async (client, quoteId, reqUserId, userContext, access) => {
  const canManageAnyQuote = Boolean(access?.pedidos_global || access?.historial_global);
  const isPedidosIndividualScoped = Boolean(access?.pedidos_individual) && !canManageAnyQuote;
  let pedidosScope = null;
  if (isPedidosIndividualScoped) {
    pedidosScope = getPedidosAccessScope(userContext, access);
    if (pedidosScope.error) {
      throw createHttpError(403, pedidosScope.error);
    }
  }

  const quoteRes = await client.query(
    `SELECT id, user_id, customer_name, customer_phone, department, provincia, ciudad, dest_geo_id, shipping_notes, uso, uso_detalle, origen, origen_detalle, campaign_id,
            alternative_name, alternative_phone, store_location, vendor, venta_type, discount_percent,
            coupon_code, coupon_discount_percent, gift_name, gift_sku, gift_qty, gift_items, payment_method, payment_cash_bs,
            line_items, subtotal, total, status, delivery_fee_bs, delivery_label, delivery_gps, promos
     FROM quotes
     WHERE id = $1
     FOR UPDATE`,
    [quoteId]
  );

  if (quoteRes.rowCount === 0) {
    throw createHttpError(404, 'Cotización no encontrada');
  }

  const quote = quoteRes.rows[0];
  if (isPedidosIndividualScoped && pedidosScope && !pedidosScope.isGlobal) {
    if (quote.store_location !== pedidosScope.city) {
      throw createHttpError(403, 'No autorizado para modificar pedidos de otra ciudad');
    }
  } else if (!canManageAnyQuote && quote.user_id !== reqUserId) {
    throw createHttpError(403, 'No autorizado para modificar este pedido');
  }

  return quote;
};

const resolveAssignableVendorName = async (sellerUserId, fallbackName = '') => {
  const parsedId = Number.parseInt(sellerUserId, 10);
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    throw createHttpError(400, 'Vendedor asignado inválido');
  }
  const sellerRes = await pool.query(
    `SELECT id, email, display_name, role
     FROM users
     WHERE id = $1
       AND is_active = TRUE`,
    [parsedId]
  );
  if (sellerRes.rowCount === 0) {
    throw createHttpError(404, 'Vendedor asignado no encontrado o desactivado');
  }
  const seller = sellerRes.rows[0];
  const sellerRole = normalizeRole(seller.role || '');
  const isAssignableSeller = sellerRole === ROLE_KEYS.ventas
    || sellerRole === ROLE_KEYS.ventasLider
    || sellerRole === 'sales'
    || sellerRole === 'vendedor';
  if (!isAssignableSeller) {
    throw createHttpError(400, 'El usuario asignado no pertenece al equipo de ventas');
  }
  const displayName = resolveUserDisplayName(seller, fallbackName || 'Vendedor');
  return displayName;
};

// ─── SAVE new quote ─────────────────────────────────────────────────────────
router.post('/api/quotes', authenticateToken, async (req, res) => {
  const {
    customer_name,
    customer_phone,
    department,
    provincia,
    ciudad,
    dest_geo_id,
    shipping_notes,
    alternative_name,
    alternative_phone,
    store_location,
    vendor,
    seller_user_id,
    venta_type,
    discount_percent,
    coupon_code,
    coupon_discount_percent,
    gift_name,
    gift_sku,
    gift_qty,
    gift_items,
    selected_promo_id,
    campaign_key,
    delivery_fee_bs,
    delivery_label,
    delivery_gps,
    rows,
    subtotal,
    total,
    status = 'Cotizado'
  } = req.body || {};
  const deliveryFields = normalizeDeliveryFields({ delivery_fee_bs, delivery_label, delivery_gps });
  if (deliveryFields.error) return res.status(400).json({ error: deliveryFields.error });
  // Elección de promo del vendedor: null = sin promo; ausente = legacy (todas).
  const hasSelectedPromoField = Object.prototype.hasOwnProperty.call(req.body || {}, 'selected_promo_id');
  const selectedPromoIdValue = !hasSelectedPromoField
    ? undefined
    : (selected_promo_id === null || selected_promo_id === '' ? null : Number.parseInt(selected_promo_id, 10));
  if (selectedPromoIdValue !== undefined && selectedPromoIdValue !== null && !Number.isInteger(selectedPromoIdValue)) {
    return res.status(400).json({ error: 'Promoción seleccionada inválida' });
  }
  // Formato nuevo (combinables): lista de ids. Tiene prioridad sobre el campo
  // singular; [] o null = sin promo. La exclusividad por grupo la valida el
  // motor de promos al estampar.
  const hasSelectedPromosField = Object.prototype.hasOwnProperty.call(req.body || {}, 'selected_promo_ids');
  let selectedPromoIdsValue;
  if (hasSelectedPromosField) {
    const rawIds = req.body.selected_promo_ids;
    if (rawIds === null) {
      selectedPromoIdsValue = [];
    } else if (!Array.isArray(rawIds)) {
      return res.status(400).json({ error: 'Promociones seleccionadas inválidas' });
    } else {
      selectedPromoIdsValue = rawIds.map((value) => Number.parseInt(value, 10));
      if (selectedPromoIdsValue.some((value) => !Number.isInteger(value))) {
        return res.status(400).json({ error: 'Promociones seleccionadas inválidas' });
      }
    }
  }

  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  if (!canAccessPanel(userContext.panel_access, userContext.role, 'cotizar')) {
    return res.status(403).json({ error: 'No tienes permiso para cotizar' });
  }

  const normalizedStatus = String(status || 'Cotizado').trim();
  if (!QUOTE_STATUSES.includes(normalizedStatus)) {
    return res.status(400).json({ error: `Estado inválido. Usa: ${QUOTE_STATUSES.join(', ')}` });
  }

  // Dónde se usará el tablero y cómo nos conoció (segmentación).
  let segmentation;
  try {
    segmentation = parseQuoteSegmentation(req.body || {});
  } catch (err) {
    return res.status(err.statusCode || 400).json({ error: err.message });
  }

  if (!customer_name || !customer_phone || !store_location || !venta_type) {
    return res.status(400).json({ error: 'Faltan campos obligatorios para guardar la cotización' });
  }

  let lineItemsWithDisplay;
  let subtotalValue;
  let totalValue;
  let discountPercentValue;
  try {
    lineItemsWithDisplay = parseAndNormalizeQuoteRows(rows);
    subtotalValue = Number(subtotal);
    totalValue = Number(total);
    discountPercentValue = Number(discount_percent ?? 0);
    if (!Number.isFinite(subtotalValue) || subtotalValue < 0) {
      throw createHttpError(400, 'Subtotal inválido');
    }
    if (!Number.isFinite(totalValue) || totalValue < 0) {
      throw createHttpError(400, 'Total inválido');
    }
    if (!Number.isFinite(discountPercentValue) || discountPercentValue < 0 || discountPercentValue > 100) {
      throw createHttpError(400, 'Descuento inválido');
    }
    // La columna guarda NUMERIC(7,4): normalizar a 4 decimales.
    discountPercentValue = Math.round(discountPercentValue * 10000) / 10000;
    // El envío local se suma al total DESPUÉS del descuento: el tope es
    // subtotal + cargo de envío.
    if (totalValue - subtotalValue - (deliveryFields.fee || 0) > 0.01) {
      throw createHttpError(400, 'El total no puede ser mayor al subtotal');
    }
  } catch (err) {
    const statusCode = err?.statusCode || 400;
    return res.status(statusCode).json({ error: err.message || 'Datos inválidos en la cotización' });
  }

  // Idempotencia ANTES que la campaña: un reintento de una cotización que ya
  // se guardó (misma llave, mismo usuario) recibe esa misma respuesta aunque
  // la oferta haya empezado o terminado entre el guardado y el reintento.
  const idempotencyCacheKey = getQuoteSaveIdempotencyCacheKey(req.user.id, req.headers['x-idempotency-key']);
  // Campaña de descuento del sitio vigente AHORA (hora del servidor), o null.
  let quoteCampaign;
  try {
    const started = beginQuoteSave(idempotencyCacheKey, () => resolveQuoteCampaign({
      // Navidad y demás campañas del sitio: la cotización nueva debe traer al
      // menos ese descuento. Fuera de fecha devuelve null y nada cambia.
      subtotal: subtotalValue,
      total: totalValue,
      deliveryFee: deliveryFields.fee || 0,
      declaredKey: campaign_key
    }));
    if (started.busy) {
      return res.status(409).json({ error: 'La cotización ya se está guardando. Espera un momento.' });
    }
    if (started.duplicate) {
      return res.status(started.duplicate.statusCode).json(started.duplicate.body);
    }
    quoteCampaign = started.value;
  } catch (err) {
    return res.status(err?.statusCode || 400).json({ error: err.message || 'Datos inválidos en la cotización', ...(err?.code ? { code: err.code } : {}) });
  }
  // En campaña el % guardado sale de los montos: el de la campaña si manda
  // ella, o el real del descuento mayor (Cotizar manda el % redondeado a
  // entero, y un 15.3 % negociado no debe quedar guardado como 15).
  if (quoteCampaign && subtotalValue > 0) discountPercentValue = quoteCampaign.discountPercent;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const creatorRole = normalizeRole(userContext.role || '');
    const isSalesOwnerRole = creatorRole === ROLE_KEYS.ventas
      || creatorRole === ROLE_KEYS.ventasLider
      || creatorRole === 'sales'
      || creatorRole === 'vendedor';
    const requiresAssignedSeller = !isSalesOwnerRole;
    let quoteOwnerId = req.user.id;
    let vendorDisplayName = String(vendor || '').trim() || getUserDisplayName(userContext, 'Usuario');

    if (requiresAssignedSeller) {
      const selectedSellerId = Number.parseInt(seller_user_id, 10);
      if (!Number.isInteger(selectedSellerId)) {
        throw createHttpError(400, 'Selecciona un vendedor válido para asignar la cotización');
      }
      const sellerRes = await client.query(
        'SELECT id, email, display_name, role FROM users WHERE id = $1 AND is_active = TRUE',
        [selectedSellerId]
      );
      if (sellerRes.rowCount === 0) {
        throw createHttpError(400, 'El vendedor seleccionado no existe o está desactivado');
      }
      const seller = sellerRes.rows[0];
      const sellerRole = normalizeRole(seller.role || '');
      const isAssignableSeller = sellerRole === ROLE_KEYS.ventas || sellerRole === ROLE_KEYS.ventasLider || sellerRole === 'sales' || sellerRole === 'vendedor';
      if (!isAssignableSeller) {
        throw createHttpError(400, 'Solo puedes asignar la cotización a un usuario de ventas');
      }
      quoteOwnerId = seller.id;
      vendorDisplayName = resolveUserDisplayName(seller, vendorDisplayName);
    }

    // Cartera: if this customer already belongs to a rep, the sale is credited
    // to that rep (unless a seller was explicitly assigned above).
    let carteraOwnerName = null;
    if (!requiresAssignedSeller) {
      const cartera = await findCustomerOwnerByPhone(customer_phone, client);
      if (cartera?.owner_user_id && cartera.owner_active && cartera.owner_user_id !== quoteOwnerId) {
        quoteOwnerId = cartera.owner_user_id;
        vendorDisplayName = cartera.owner_name || vendorDisplayName;
        carteraOwnerName = cartera.owner_name;
      }
    }

    // Regalo: paquete multi-producto (promo «Regalo por compra») o, si no
    // viene la lista, el regalo único legacy de la ruleta.
    const giftSelection = (await resolveGiftItemsForQuote(client, gift_items))
      || (await resolveGiftSelectionForQuote(
        client,
        { sku: gift_sku, qty: gift_qty, name: gift_name },
        gift_name
      ));

    // Cupón personal (motor de promos): validar servidor-side que existe, es
    // de ESTE cliente, está activo y no venció. El % sale del cupón, no del
    // cliente HTTP — nadie inventa descuentos desde el navegador.
    let couponDiscountForStorage = 0;
    let couponCodeForStorage = coupon_code ? String(coupon_code).trim().toUpperCase() : null;
    if (coupon_code) {
      const couponCheck = await validateCouponForRedemption(client, coupon_code, customer_phone);
      if (!couponCheck.ok) {
        throw createHttpError(400, couponCheck.error || 'Cupón inválido');
      }
      couponDiscountForStorage = couponCheck.discount_percent;
      // En campaña no se suman: un cupón que no la supera no se canjea y el
      // cliente lo conserva para otra compra.
      if (!couponBeatsCampaign(couponCheck.discount_percent, quoteCampaign?.campaign)) {
        couponCodeForStorage = null;
        couponDiscountForStorage = 0;
      }
    }

    // Destino canónico: si viene dest_geo_id, el catálogo manda — los campos
    // departamento/provincia/ciudad salen de ahí, no del navegador. Sin id
    // (ruta de escape o cliente legacy) se respetan los campos sueltos.
    let destino = {
      department: department || null,
      provincia: provincia || null,
      ciudad: String(ciudad || '').trim().slice(0, 80) || null,
      dest_geo_id: null
    };
    if (dest_geo_id) {
      const geo = await resolveGeoDestination(dest_geo_id);
      if (!geo) throw createHttpError(400, 'Destino de envío inválido');
      destino = { department: geo.departamento, provincia: geo.provincia, ciudad: geo.municipio, dest_geo_id: geo.id };
    }

    const quoteResult = await client.query(
      `INSERT INTO quotes (
        user_id, customer_name, customer_phone, department, provincia, ciudad, dest_geo_id, shipping_notes,
        alternative_name, alternative_phone, store_location, vendor, venta_type, discount_percent,
        coupon_code, coupon_discount_percent, gift_name, gift_sku, gift_qty, gift_items, line_items, subtotal, total, status,
        delivery_fee_bs, delivery_label, delivery_gps, created_by_user_id, created_at,
        uso, uso_detalle, origen, origen_detalle, campaign_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, NOW(),
        $29, $30, $31, $32, $33)
      RETURNING id`,
      [
        quoteOwnerId,
        customer_name,
        customer_phone,
        destino.department,
        destino.provincia,
        destino.ciudad,
        destino.dest_geo_id,
        shipping_notes || null,
        alternative_name || null,
        alternative_phone || null,
        store_location,
        vendorDisplayName,
        venta_type,
        discountPercentValue,
        couponCodeForStorage,
        couponDiscountForStorage,
        giftSelection.gift_name,
        giftSelection.gift_sku,
        giftSelection.gift_qty,
        giftSelection.gift_items ? JSON.stringify(giftSelection.gift_items) : null,
        JSON.stringify(lineItemsWithDisplay),
        subtotalValue,
        totalValue,
        normalizedStatus,
        deliveryFields.fee,
        deliveryFields.label,
        deliveryFields.gps,
        // Auditoría: quién estaba logueado (aunque la venta se asigne a otro).
        req.user.id,
        segmentation.uso,
        segmentation.uso_detalle,
        segmentation.origen,
        segmentation.origen_detalle,
        segmentation.campaign_id
      ]
    );

    const quoteId = quoteResult.rows[0].id;

    // Promos activas del toolchest: snapshot para la proforma + código de
    // sorteo si la compra califica. Dentro de la transacción: si el guardado
    // falla, no queda ningún código huérfano.
    const promoSnapshot = await applyPromosToNewQuote(client, {
      quoteId,
      total: totalValue,
      status: normalizedStatus,
      customerPhone: customer_phone,
      customerName: customer_name,
      hasGift: effectiveGiftItems(giftSelection).length > 0,
      selectedPromoId: selectedPromoIdValue,
      selectedPromoIds: selectedPromoIdsValue,
      lineItems: lineItemsWithDisplay,
      giftItems: effectiveGiftItems(giftSelection),
      replacedBy: quoteCampaign ? { name: quoteCampaign.campaign.name, tools: REPLACED_PROMO_TOOLS } : null
    });
    // El sello de la campaña va primero: es lo que la proforma muestra como
    // motivo del descuento, también al reimprimirla después.
    if (quoteCampaign) promoSnapshot.unshift(quoteCampaign.stamp);
    if (promoSnapshot.length > 0) {
      await client.query('UPDATE quotes SET promos = $1 WHERE id = $2', [JSON.stringify(promoSnapshot), quoteId]);
    }

    // Only deduct stock if initial status is finalized.
    if (FINALIZED_QUOTE_STATUSES.includes(normalizedStatus)) {
      await deductStockForQuote(client, quoteId, store_location, lineItemsWithDisplay, giftSelection);
    }

    // Comisión: si nace cobrada, entra al libro en el mes abierto.
    await syncCommissionLedger(client, quoteId);

    await client.query('COMMIT');

    // CRM: keep the customer book current (non-blocking; failures logged only).
    await upsertCustomerFromQuote({
      name: customer_name,
      phone: customer_phone,
      department: destino.department,
      provincia: destino.provincia,
      ciudad: destino.ciudad,
      vendor: vendorDisplayName,
      userId: req.user.id
    });
    await applySegmentationFromQuote({
      phoneNormalized: String(customer_phone || '').replace(/\D/g, ''),
      origen: segmentation.origen,
      origenDetalle: segmentation.origen_detalle
    });

    // Si la cotización nace ya cobrada (o trae cupón), dejar el canje y los
    // tickets al día de inmediato (no bloqueante).
    if (couponCodeForStorage || FINALIZED_QUOTE_STATUSES.includes(normalizedStatus)) {
      await syncPromoTicketsForQuote(quoteId);
    }

    const responseBody = {
      id: quoteId,
      message: carteraOwnerName
        ? `Cotización guardada y asignada a ${carteraOwnerName} (cliente de su cartera)`
        : 'Cotización guardada',
      assigned_to: carteraOwnerName,
      promos: promoSnapshot,
      campaign: quoteCampaign ? quoteCampaign.stamp : null,
      discount_percent: discountPercentValue,
      coupon_code: couponCodeForStorage
    };
    if (idempotencyCacheKey) {
      quoteSaveIdempotencyCache.set(idempotencyCacheKey, {
        inFlight: false,
        statusCode: 201,
        response: responseBody,
        expiresAt: Date.now() + QUOTE_SAVE_IDEMPOTENCY_TTL_MS
      });
    }
    res.status(201).json(responseBody);
  } catch (err) {
    await client.query('ROLLBACK');
    if (idempotencyCacheKey) {
      quoteSaveIdempotencyCache.delete(idempotencyCacheKey);
    }
    console.error(err);
    const statusCode = err?.statusCode || 500;
    res.status(statusCode).json({ error: err.message || 'Error al guardar cotización', ...(err?.code ? { code: err.code } : {}) });
  } finally {
    client.release();
  }
});

// ─── GET quotes (personal or team) ──────────────────────────────────────────
// Cotizaciones del sitio asignadas a este usuario que todavía esperan
// respuesta (siguen en Cotizado, últimas 48 h). Alimenta el aviso que la app
// muestra en cualquier pantalla; liviano porque se consulta seguido.
router.get('/api/quotes/site-pending', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, customer_name, total, created_at
       FROM quotes
       WHERE user_id = $1 AND status = 'Cotizado'
         AND origen_detalle LIKE 'sitio web · %'
         AND COALESCE(phone_status, '') <> 'equivocado'
         AND created_at > NOW() - INTERVAL '48 hours'
       ORDER BY created_at DESC
       LIMIT 20`,
      [req.user.id]
    );
    res.json(result.rows.map((row) => ({ ...row, total: Number(row.total || 0) })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudieron cargar las cotizaciones del sitio' });
  }
});

router.get('/api/quotes', authenticateToken, async (req, res) => {
  const { team } = req.query;
  const isTeamView = team === 'true';
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
  const hasAnyPedidosAccess = Boolean(access.pedidos_individual || access.pedidos_global);
  const pedidosScope = hasAnyPedidosAccess ? getPedidosAccessScope(userContext, access) : null;
  if (hasAnyPedidosAccess && pedidosScope?.error) return res.status(403).json({ error: pedidosScope.error });

  if (isTeamView) {
    const canSeeGlobalHistory = access.historial_global || access.pedidos_global;
    if (!canSeeGlobalHistory) {
      return res.status(403).json({ error: 'No tienes permiso para historial/pedidos global' });
    }
  } else {
    const canSeeOwnHistory = access.historial_individual || access.pedidos_individual;
    if (!canSeeOwnHistory) {
      return res.status(403).json({ error: 'No tienes permiso para historial/pedidos individual' });
    }
  }

  try {
    let query = '';
    let params = [];

    // Auditoría (solo Admin): quién creó la cotización estando logueado y
    // quién la editó por última vez. Los demás roles no reciben estas columnas.
    const isAdmin = normalizeRole(userContext.role || '') === ROLE_KEYS.admin;
    const auditSelect = isAdmin
      ? `, q.created_by_user_id, q.updated_by_user_id, q.updated_by_at,
         COALESCE(NULLIF(TRIM(cb.display_name), ''), split_part(cb.email, '@', 1)) AS created_by_name,
         COALESCE(NULLIF(TRIM(ub.display_name), ''), split_part(ub.email, '@', 1)) AS updated_by_name,
         -- La hizo el cliente en el sitio: sin autor logueado y con la marca
         -- que deja lib/siteQuote.js (sigue ahí aunque un vendedor la tome).
         (q.created_by_user_id IS NULL AND (q.origen_detalle LIKE 'sitio web · %'
           OR q.shipping_notes LIKE 'Cotización hecha por el cliente en el sitio web%')) AS created_on_site`
      : '';
    const auditJoin = isAdmin
      ? ` LEFT JOIN users cb ON cb.id = q.created_by_user_id
          LEFT JOIN users ub ON ub.id = q.updated_by_user_id`
      : '';

    if (isTeamView) {
      query = `SELECT q.id, q.user_id, q.customer_name, q.customer_phone, q.department, q.provincia, q.shipping_notes, q.uso, q.uso_detalle, q.origen, q.origen_detalle, q.phone_status, q.campaign_id,
                      q.review_flag_at, q.review_flag_note, q.review_flag_by, (SELECT COALESCE(NULLIF(rf.display_name, ''), rf.email) FROM users rf WHERE rf.id = q.review_flag_by) AS review_flag_by_name,
                      q.alternative_name, q.alternative_phone,
                      q.store_location, q.vendor, q.venta_type, q.discount_percent, q.line_items, q.subtotal,
                      q.total, q.status, q.payment_method, q.payment_cash_bs,
                      q.gift_name, q.gift_sku, q.gift_qty, q.gift_items, q.promos, q.ciudad, q.dest_geo_id,
                      q.delivery_fee_bs, q.delivery_label, q.delivery_gps,
                      q.created_at, u.phone AS vendor_phone, u.phone AS seller_phone${auditSelect}
               FROM quotes q
               LEFT JOIN users u ON u.id = q.user_id${auditJoin}
               ORDER BY q.created_at DESC`;
      params = [];
    } else if (access.pedidos_individual && !access.historial_individual && !pedidosScope.isGlobal) {
      // Pedidos individual: scope by assigned city/store.
      query = `SELECT q.id, q.user_id, q.customer_name, q.customer_phone, q.department, q.provincia, q.shipping_notes, q.uso, q.uso_detalle, q.origen, q.origen_detalle, q.phone_status, q.campaign_id,
                      q.review_flag_at, q.review_flag_note, q.review_flag_by, (SELECT COALESCE(NULLIF(rf.display_name, ''), rf.email) FROM users rf WHERE rf.id = q.review_flag_by) AS review_flag_by_name,
                      q.alternative_name, q.alternative_phone,
                      q.store_location, q.vendor, q.venta_type, q.discount_percent, q.line_items, q.subtotal,
                      q.total, q.status, q.payment_method, q.payment_cash_bs,
                      q.gift_name, q.gift_sku, q.gift_qty, q.gift_items, q.promos, q.ciudad, q.dest_geo_id,
                      q.delivery_fee_bs, q.delivery_label, q.delivery_gps,
                      q.created_at, u.phone AS vendor_phone, u.phone AS seller_phone
               FROM quotes q
               LEFT JOIN users u ON u.id = q.user_id
               WHERE q.store_location = $1
                 AND (q.user_id IS NOT NULL OR q.vendor IS DISTINCT FROM $2 OR q.status IS DISTINCT FROM 'Cotizado')
               ORDER BY q.created_at DESC`;
      // Las del sitio que nadie tomó todavía no son pedidos de la tienda: no se listan aquí.
      params = [pedidosScope.city, SITE_VENDOR];
    } else {
      // Historial individual: las propias, más las que un cliente guardó en el
      // sitio web y aún no tienen vendedor (solo en estado Cotizado), para que
      // ventas las encuentre cuando el cliente avisa. No abre el historial global.
      query = `SELECT q.id, q.user_id, q.customer_name, q.customer_phone, q.department, q.provincia, q.shipping_notes, q.uso, q.uso_detalle, q.origen, q.origen_detalle, q.phone_status, q.campaign_id,
                      q.review_flag_at, q.review_flag_note, q.review_flag_by, (SELECT COALESCE(NULLIF(rf.display_name, ''), rf.email) FROM users rf WHERE rf.id = q.review_flag_by) AS review_flag_by_name,
                      q.alternative_name, q.alternative_phone,
                      q.store_location, q.vendor, q.venta_type, q.discount_percent, q.line_items, q.subtotal,
                      q.total, q.status, q.payment_method, q.payment_cash_bs,
                      q.gift_name, q.gift_sku, q.gift_qty, q.gift_items, q.promos, q.ciudad, q.dest_geo_id,
                      q.delivery_fee_bs, q.delivery_label, q.delivery_gps,
                      q.created_at, u.phone AS vendor_phone, u.phone AS seller_phone
               FROM quotes q
               LEFT JOIN users u ON u.id = q.user_id
               WHERE q.user_id = $1
                  OR ($3::boolean AND q.user_id IS NULL AND q.vendor = $2 AND q.status = 'Cotizado')
               ORDER BY q.created_at DESC`;
      // Solo quien puede tomarlas (cotiza y lleva su propio historial) las ve listadas.
      params = [req.user.id, SITE_VENDOR, canClaimSiteQuote(access)];
    }

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener historial' });
  }
});

// ─── Tomar una cotización del sitio web que aún no tiene vendedor ───────────
// No da permisos de edición sobre cotizaciones ajenas: solo asigna al usuario
// una cotización del sitio sin dueño; desde ahí rigen las reglas de siempre.
router.post('/api/quotes/:id/claim', authenticateToken, async (req, res) => {
  try {
    const userContext = await loadUserContext(req.user.id);
    if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
    const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
    if (!canClaimSiteQuote(access)) return res.status(403).json({ error: 'No tienes permiso para tomar cotizaciones del sitio' });
    const claimed = await claimSiteQuote(pool, { quoteId: req.params.id, userId: req.user.id, vendorName: getUserDisplayName(userContext, 'Usuario') });
    return res.json(claimed);
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Error tomando cotización del sitio:', err.message);
    return res.status(500).json({ error: 'No se pudo tomar la cotización' });
  }
});

// Marca «Para revisar»: cualquiera la pone en una cotización que ve, para
// que Admin decida. La quita Admin o quien la puso.
router.post('/api/quotes/:id/review-flag', authenticateToken, async (req, res) => {
  try {
    const userContext = await loadUserContext(req.user.id);
    if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
    const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
    const isAdmin = normalizeRole(userContext.role || '') === ROLE_KEYS.admin;
    const out = await setReviewFlag(pool, {
      quoteId: req.params.id, userId: req.user.id, isAdmin,
      canSeeAll: Boolean(access.historial_global || access.pedidos_global),
      note: req.body?.note, clear: Boolean(req.body?.clear)
    });
    return res.json({ ...out, review_flag_by_name: out.review_flag_at ? getUserDisplayName(userContext, 'Usuario') : null });
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Error marcando cotización para revisar:', err.message);
    return res.status(500).json({ error: 'No se pudo marcar la cotización' });
  }
});

// Pedido del sitio con un celular que no es del cliente: la persona dice que
// no pidió nada. Lo marca quien lo atiende (o Admin). Solo Admin lo deshace.
router.post('/api/quotes/:id/wrong-number', authenticateToken, async (req, res) => {
  let client = null;
  try {
    const userContext = await loadUserContext(req.user.id);
    if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
    const isAdmin = normalizeRole(userContext.role || '') === ROLE_KEYS.admin;
    if (req.body?.undo) {
      if (!isAdmin) return res.status(403).json({ error: 'Solo Admin puede deshacer esta marca' });
      return res.json(await unflagWrongNumber(pool, { quoteId: req.params.id }));
    }
    client = await pool.connect();
    return res.json(await flagWrongNumber(client, { quoteId: req.params.id, userId: req.user.id, isAdmin }));
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Error marcando número equivocado:', err.message);
    return res.status(500).json({ error: 'No se pudo marcar el pedido' });
  } finally {
    if (client) client.release();
  }
});

// ─── GET seller contact by quote id (team roles) ───────────────────────────
router.get('/api/quotes/:id/seller-contact', authenticateToken, async (req, res) => {
  const userRoleNormalized = normalizeRole(req.user.role || '');
  const canAccessAllQuotes = ['ventas lider', 'admin', 'almacen lider', 'almacen'].includes(userRoleNormalized);

  try {
    const result = await pool.query(
      `SELECT q.user_id, u.email AS seller_email, u.phone AS seller_phone
       FROM quotes q
       LEFT JOIN users u ON u.id = q.user_id
       WHERE q.id = $1`,
      [req.params.id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Cotización no encontrada' });
    }

    const row = result.rows[0];
    if (!canAccessAllQuotes && row.user_id !== req.user.id) {
      return res.status(403).json({ error: 'No autorizado para ver este contacto' });
    }

    res.json({
      seller_email: row.seller_email,
      seller_phone: row.seller_phone
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener contacto del vendedor' });
  }
});

// ─── GET single quote for checklist with displayName ────────────────────────
router.get('/api/quotes/:id/checklist', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
  const canAccessAllQuotes = access.pedidos_global || access.historial_global;
  const pedidosScope = getPedidosAccessScope(userContext, access);
  if (pedidosScope.error) return res.status(403).json({ error: pedidosScope.error });

  try {
    const result = await pool.query(
      `SELECT id, user_id, customer_name, customer_phone, department, provincia, ciudad, store_location,
              vendor, status, line_items, created_at, alternative_name, alternative_phone,
              coupon_code, coupon_discount_percent, gift_name, gift_sku, gift_qty, gift_items,
              delivery_fee_bs, delivery_label, delivery_gps
       FROM quotes WHERE id = $1`,
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Pedido no encontrado' });
    }

    const quote = result.rows[0];
    const isPedidosIndividualScoped = Boolean(access?.pedidos_individual)
      && !canAccessAllQuotes
      && !Boolean(access?.historial_individual)
      && !pedidosScope.isGlobal;
    if (isPedidosIndividualScoped) {
      if (quote.store_location !== pedidosScope.city) {
        return res.status(403).json({ error: 'No autorizado para ver pedidos de otra ciudad' });
      }
    } else if (!canAccessAllQuotes && quote.user_id !== req.user.id) {
      return res.status(403).json({ error: 'No autorizado para ver este pedido' });
    }

    const rawLineItems = Array.isArray(quote.line_items) ? quote.line_items : [];
    const formatRowLabel = (row) => {
      const rawLabel = String(row?.displayName || row?.skuDisplay || row?.sku || 'Producto desconocido').trim() || 'Producto desconocido';
      const comboMatch = String(row?.sku || '').trim().toUpperCase().match(/^COMBO_(\d+)$/);
      if (!comboMatch) return rawLabel;
      const cleaned = rawLabel.replace(/^COMBO_\d+\s*-\s*/i, '').trim();
      return cleaned || rawLabel;
    };
    const normalizeSkuName = (skuValue = '', nameValue = '') => {
      const normalizedSku = String(skuValue || '').trim().toUpperCase();
      const rawName = String(nameValue || '').trim();
      if (!normalizedSku) return rawName || 'Producto desconocido';
      if (!rawName) return 'Producto desconocido';
      const duplicatePrefixPattern = new RegExp(`^${normalizedSku}\\s*-\\s*`, 'i');
      const withoutDuplicatePrefix = rawName.replace(duplicatePrefixPattern, '').trim();
      if (!withoutDuplicatePrefix) return 'Producto desconocido';
      const normalizedName = withoutDuplicatePrefix.toUpperCase() === normalizedSku
        ? 'Producto desconocido'
        : withoutDuplicatePrefix;
      return normalizedName || 'Producto desconocido';
    };

    const resolveComboItems = async (row) => {
      const components = await resolveComboComponents(pool, row);
      if (components.length === 0) return [];
      const namesRes = await pool.query(
        'SELECT sku, name FROM products WHERE UPPER(sku) = ANY($1::text[])',
        [components.map((component) => component.sku)]
      );
      const namesBySku = new Map(
        (namesRes.rows || []).map((productRow) => [
          String(productRow?.sku || '').trim().toUpperCase(),
          String(productRow?.name || '').trim()
        ])
      );
      return components.map((component) => ({
        ...component,
        name: namesBySku.get(component.sku) || component.sku
      }));
    };

    const items = [];
    for (const row of rawLineItems) {
      const rowQty = Number.parseInt(row?.qty, 10);
      if (!Number.isInteger(rowQty) || rowQty <= 0) continue;

      const rowLabel = formatRowLabel(row);
      const comboItems = await resolveComboItems(row);
      if (comboItems.length > 0) {
        items.push({
          displayName: rowLabel,
          qty: rowQty,
          isComboHeader: true,
          isIndented: false,
          isCheckable: false
        });
        for (const comboItem of comboItems) {
          const componentQty = comboItem.quantity * rowQty;
          items.push({
            displayName: normalizeSkuName(comboItem.sku, comboItem.name),
            sku: comboItem.sku,
            qty: componentQty,
            isComboHeader: false,
            isIndented: true,
            isCheckable: true
          });
        }
        continue;
      }

      items.push({
        displayName: rowLabel,
        sku: String(row?.sku || '').trim().toUpperCase() || null,
        qty: rowQty,
        isComboHeader: false,
        isIndented: false,
        isCheckable: true
      });
    }

    // The regalo must be PACKED, so it is a checkable line in the list — not
    // just an informative chip that's easy to miss. Un paquete de regalo
    // (promo «Regalo por compra») genera una línea por producto.
    const giftItemsList = normalizeGiftItems(quote.gift_items);
    if (giftItemsList) {
      for (const giftItem of giftItemsList) {
        items.push({
          displayName: `REGALO — ${giftItem.name || giftItem.sku}`,
          sku: giftItem.sku,
          qty: giftItem.qty,
          isComboHeader: false,
          isIndented: false,
          isCheckable: true,
          isGift: true
        });
      }
    } else if (quote.gift_name || quote.gift_sku) {
      items.push({
        displayName: `REGALO — ${String(quote.gift_name || quote.gift_sku).trim()}`,
        sku: String(quote.gift_sku || '').trim().toUpperCase() || null,
        qty: Math.max(1, Number.parseInt(quote.gift_qty, 10) || 1),
        isComboHeader: false,
        isIndented: false,
        isCheckable: true,
        isGift: true
      });
    }

    const promoSections = [];
    if (quote.coupon_code) {
      const couponPercent = Number(quote.coupon_discount_percent || 0);
      promoSections.push({
        type: 'coupon',
        title: 'Cupón',
        code: String(quote.coupon_code).trim().toUpperCase(),
        discount_percent: Number.isFinite(couponPercent) ? couponPercent : 0,
        label: Number.isFinite(couponPercent) && couponPercent > 0
          ? `Cupón ${String(quote.coupon_code).trim().toUpperCase()} (${couponPercent}%)`
          : `Cupón ${String(quote.coupon_code).trim().toUpperCase()}`
      });
    }
    if (giftItemsList) {
      promoSections.push({
        type: 'gift',
        title: 'Regalo',
        name: String(quote.gift_name || '').trim() || null,
        sku: null,
        qty: giftItemsList.reduce((sum, item) => sum + item.qty, 0),
        items: giftItemsList,
        label: `Regalo: ${giftItemsList.map((item) => `${item.qty}× ${item.name || item.sku}`).join(' + ')}`
      });
    } else if (quote.gift_name || quote.gift_sku) {
      promoSections.push({
        type: 'gift',
        title: 'Regalo',
        name: String(quote.gift_name || '').trim() || null,
        sku: String(quote.gift_sku || '').trim().toUpperCase() || null,
        qty: Math.max(1, Number.parseInt(quote.gift_qty, 10) || 1),
        label: String(quote.gift_name || '').trim()
          ? `Regalo: ${String(quote.gift_name).trim()}`
          : 'Regalo'
      });
    }

    res.json({
      id: quote.id,
      customer_name: quote.customer_name,
      customer_phone: quote.customer_phone,
      alternative_name: quote.alternative_name,
      alternative_phone: quote.alternative_phone,
      department: quote.department,
      provincia: quote.provincia,
      ciudad: quote.ciudad,
      store_location: quote.store_location,
      vendor: quote.vendor,
      status: quote.status,
      created_at: quote.created_at,
      coupon_code: quote.coupon_code,
      coupon_discount_percent: quote.coupon_discount_percent,
      gift_name: quote.gift_name,
      gift_sku: quote.gift_sku || null,
      gift_qty: Math.max(1, Number.parseInt(quote.gift_qty, 10) || 1),
      gift_items: giftItemsList,
      promo_sections: promoSections,
      // Envío local: Almacén ve el cargo y abre el punto exacto en el mapa.
      delivery: quote.delivery_fee_bs !== null && quote.delivery_fee_bs !== undefined
        ? {
          fee_bs: Number(quote.delivery_fee_bs),
          label: quote.delivery_label || 'Envío local',
          gps: quote.delivery_gps || null,
          maps_url: quote.delivery_gps
            ? `https://www.google.com/maps?q=${encodeURIComponent(quote.delivery_gps)}`
            : null
        }
        : null,
      items
    });
  } catch (err) {
    console.error('Error fetching checklist:', err);
    res.status(500).json({ error: 'Error al obtener checklist' });
  }
});

// ─── UPDATE quote status (deduct stock only from Cotizado → other) ──────────
router.patch('/api/quotes/:id/status', authenticateToken, async (req, res) => {
  const { status } = req.body;
  const validStatuses = ['Cotizado', 'Confirmado', 'Pagado', 'Embalado', 'Enviado'];
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
  const canManageAnyQuote = access.pedidos_global || access.historial_global;
  const pedidosScope = getPedidosAccessScope(userContext, access);
  if (pedidosScope.error) return res.status(403).json({ error: pedidosScope.error });

  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: `Estado inválido. Usa: ${validStatuses.join(', ')}` });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const currentRes = await client.query(
      'SELECT user_id, status, store_location, line_items, gift_sku, gift_qty, gift_items, customer_phone, phone_status FROM quotes WHERE id = $1',
      [req.params.id]
    );

    if (currentRes.rowCount === 0) {
      return res.status(404).json({ error: 'Cotización no encontrada' });
    }
    // Un pedido marcado como número equivocado devolvió el turno a su
    // vendedor: no puede avanzar a venta sin que Admin quite la marca.
    if (currentRes.rows[0].phone_status === 'equivocado' && status !== 'Cotizado') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Este pedido está marcado como número equivocado. Pide a Admin que quite la marca para avanzarlo.' });
    }

    const isPedidosIndividualScoped = access.pedidos_individual && !canManageAnyQuote && !pedidosScope.isGlobal;
    if (isPedidosIndividualScoped) {
      if (currentRes.rows[0].store_location !== pedidosScope.city) {
        return res.status(403).json({ error: 'No autorizado para actualizar pedidos de otra ciudad' });
      }
    } else if (!canManageAnyQuote && currentRes.rows[0].user_id !== req.user.id) {
      return res.status(403).json({ error: 'No autorizado para actualizar este pedido' });
    }

    const currentStatus = currentRes.rows[0].status;
    const storeLocation = currentRes.rows[0].store_location;
    const lineItems = currentRes.rows[0].line_items;
    const giftSku = String(currentRes.rows[0].gift_sku || '').trim().toUpperCase() || null;
    const giftQty = Math.max(1, Number.parseInt(currentRes.rows[0].gift_qty, 10) || 1);

    // Deduct stock only if moving FROM Cotizado to something else
    if (currentStatus === 'Cotizado' && status !== 'Cotizado') {
      await deductStockForQuote(client, req.params.id, storeLocation, lineItems, {
        gift_sku: giftSku,
        gift_qty: giftQty,
        gift_items: currentRes.rows[0].gift_items || null
      });
    }

    const updateRes = await client.query(
      'UPDATE quotes SET status = $1, updated_by_user_id = $3, updated_by_at = NOW() WHERE id = $2 RETURNING status',
      [status, req.params.id, req.user.id]
    );

    // Comisión: cobro, envío o reverso según el nuevo estado.
    await syncCommissionLedger(client, req.params.id);

    await client.query('COMMIT');

    // Venta cobrada → el trato pasa a Ganado en el Embudo (no bloqueante).
    if (status === 'Pagado') {
      await markCustomerWonByPhone(currentRes.rows[0].customer_phone);
    }

    // Tickets de sorteo: solo cotizaciones cobradas cuentan (no bloqueante).
    await syncPromoTicketsForQuote(req.params.id);

    res.json({ message: 'Estado actualizado', status: updateRes.rows[0].status });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: err.message || 'Error al actualizar estado' });
  } finally {
    client.release();
  }
});

router.patch('/api/quotes/:id/payment-method', authenticateToken, async (req, res) => {
  const quoteId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(quoteId) || quoteId <= 0) {
    return res.status(400).json({ error: 'ID de cotización inválido' });
  }

  const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body))
    ? req.body
    : {};
  const hasPaymentMethodField = Object.prototype.hasOwnProperty.call(body, 'payment_method');
  const hasCashField = Object.prototype.hasOwnProperty.call(body, 'payment_cash_bs');
  if (!hasPaymentMethodField && !hasCashField) {
    return res.status(400).json({ error: 'Debes enviar payment_method o payment_cash_bs' });
  }

  const rawPaymentMethod = body?.payment_method;
  const normalizedPaymentMethod = normalizeQuotePaymentMethod(rawPaymentMethod);
  if (hasPaymentMethodField && rawPaymentMethod !== undefined && rawPaymentMethod !== null && String(rawPaymentMethod).trim() !== '' && !normalizedPaymentMethod) {
    return res.status(400).json({ error: `Método de pago inválido. Usa: ${QUOTE_PAYMENT_METHODS.join(', ')}` });
  }

  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const currentQuote = await assertQuoteMutationPermission(client, quoteId, req.user.id, userContext, access);
    const currentMethod = normalizeQuotePaymentMethod(currentQuote.payment_method);
    const nextPaymentMethod = hasPaymentMethodField ? normalizedPaymentMethod : currentMethod;
    const currentStatus = String(currentQuote.status || '').trim();
    const canMutatePaymentForStatus = QUOTE_PAYMENT_ALLOWED_STATUSES.includes(currentStatus);
    if (nextPaymentMethod && !canMutatePaymentForStatus) {
      throw createHttpError(400, `Solo puedes registrar pago cuando el estado es ${QUOTE_PAYMENT_ALLOWED_STATUSES.join(', ')}`);
    }
    const totalAmount = Number(currentQuote.total || 0);
    const clampMoney = (value) => Math.round(Number(value || 0) * 100) / 100;
    let nextCashBs = null;

    if (nextPaymentMethod === 'QR') {
      nextCashBs = 0;
    } else if (nextPaymentMethod === 'Efectivo') {
      nextCashBs = clampMoney(totalAmount);
    } else if (nextPaymentMethod === 'Mixto') {
      const baseCashRaw = hasCashField ? body.payment_cash_bs : currentQuote.payment_cash_bs;
      const parsedCash = Number(baseCashRaw);
      if (!Number.isFinite(parsedCash) || parsedCash <= 0) {
        return res.status(400).json({ error: 'Para pago mixto debes indicar monto en efectivo mayor a 0' });
      }
      if (totalAmount > 0 && parsedCash >= totalAmount) {
        return res.status(400).json({ error: 'En pago mixto el efectivo debe ser menor al total' });
      }
      nextCashBs = clampMoney(parsedCash);
    }

    const updateRes = await client.query(
      'UPDATE quotes SET payment_method = $1, payment_cash_bs = $2, updated_by_user_id = $4, updated_by_at = NOW() WHERE id = $3 RETURNING payment_method, payment_cash_bs',
      [nextPaymentMethod, nextCashBs, quoteId, req.user.id]
    );

    await client.query('COMMIT');
    return res.json({
      message: 'Método de pago actualizado',
      payment_method: updateRes.rows[0]?.payment_method || null,
      payment_cash_bs: updateRes.rows[0]?.payment_cash_bs === null || updateRes.rows[0]?.payment_cash_bs === undefined
        ? null
        : Number(updateRes.rows[0].payment_cash_bs)
    });
  } catch (err) {
    await client.query('ROLLBACK');
    const statusCode = err?.statusCode || 500;
    console.error(err);
    return res.status(statusCode).json({ error: err.message || 'Error al actualizar método de pago' });
  } finally {
    client.release();
  }
});

// ─── UPDATE quote details (owner/global roles, stock-safe) ───────────────────
router.put('/api/quotes/:id', authenticateToken, async (req, res) => {
  const quoteId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(quoteId) || quoteId <= 0) {
    return res.status(400).json({ error: 'ID de cotización inválido' });
  }

  const requestBody = (req.body && typeof req.body === 'object' && !Array.isArray(req.body))
    ? req.body
    : {};
  const hasBodyField = (field) => Object.prototype.hasOwnProperty.call(requestBody, field);
  let segmentationEdit = null;
  if (hasBodyField('uso') || hasBodyField('origen') || hasBodyField('uso_detalle') || hasBodyField('campaign_id')) {
    try {
      segmentationEdit = parseQuoteSegmentation(requestBody);
    } catch (err) {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }
  }
  const {
    customer_name,
    customer_phone,
    department,
    provincia,
    ciudad,
    dest_geo_id,
    shipping_notes,
    alternative_name,
    alternative_phone,
    store_location,
    vendor,
    seller_user_id,
    venta_type,
    discount_percent,
    coupon_code,
    coupon_discount_percent,
    gift_name,
    gift_sku,
    gift_qty,
    gift_items,
    delivery_fee_bs,
    delivery_label,
    delivery_gps,
    rows,
    subtotal,
    total,
    status
  } = requestBody;
  // Envío local: si la edición no manda los campos, se preserva lo guardado.
  const hasDeliveryFields = hasBodyField('delivery_fee_bs');
  const deliveryFieldsUpdate = hasDeliveryFields
    ? normalizeDeliveryFields({ delivery_fee_bs, delivery_label, delivery_gps })
    : null;
  if (deliveryFieldsUpdate?.error) return res.status(400).json({ error: deliveryFieldsUpdate.error });
  const hasCouponCodeField = hasBodyField('coupon_code');
  const hasCouponDiscountField = hasBodyField('coupon_discount_percent');
  const hasGiftNameField = hasBodyField('gift_name');
  const hasGiftSkuField = hasBodyField('gift_sku');
  const hasGiftQtyField = hasBodyField('gift_qty');

  if (!customer_name || !customer_phone || !store_location || !venta_type) {
    return res.status(400).json({ error: 'Faltan campos obligatorios para actualizar la cotización' });
  }
  const nextVendor = String(vendor || '').trim();
  if (nextVendor && nextVendor.length > 120) {
    return res.status(400).json({ error: 'Vendedor demasiado largo (máx 120)' });
  }

  const normalizedStatus = String(status || 'Cotizado').trim();
  if (!QUOTE_STATUSES.includes(normalizedStatus)) {
    return res.status(400).json({ error: `Estado inválido. Usa: ${QUOTE_STATUSES.join(', ')}` });
  }

  let lineItemsWithDisplay;
  let subtotalValue;
  let totalValue;
  let discountPercentValue;
  try {
    lineItemsWithDisplay = parseAndNormalizeQuoteRows(rows);
    subtotalValue = Number(subtotal);
    totalValue = Number(total);
    discountPercentValue = Number(discount_percent ?? 0);
    if (!Number.isFinite(subtotalValue) || subtotalValue < 0) {
      throw createHttpError(400, 'Subtotal inválido');
    }
    if (!Number.isFinite(totalValue) || totalValue < 0) {
      throw createHttpError(400, 'Total inválido');
    }
    if (!Number.isFinite(discountPercentValue) || discountPercentValue < 0 || discountPercentValue > 100) {
      throw createHttpError(400, 'Descuento inválido');
    }
    // La columna guarda NUMERIC(7,4): normalizar a 4 decimales.
    discountPercentValue = Math.round(discountPercentValue * 10000) / 10000;
    // Con envío local en la edición, el tope del total es subtotal + cargo.
    if (totalValue - subtotalValue - (deliveryFieldsUpdate?.fee || 0) > 0.01) {
      throw createHttpError(400, 'El total no puede ser mayor al subtotal');
    }
  } catch (err) {
    const statusCode = err?.statusCode || 400;
    return res.status(statusCode).json({ error: err.message || 'Datos inválidos en la cotización' });
  }

  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });

  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
  const canManageAnyQuote = Boolean(access?.pedidos_global || access?.historial_global);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const currentQuote = await assertQuoteMutationPermission(
      client,
      quoteId,
      req.user.id,
      userContext,
      access
    );

    const oldStatus = String(currentQuote.status || 'Cotizado');
    const oldStore = currentQuote.store_location;
    const oldLineItems = Array.isArray(currentQuote.line_items) ? currentQuote.line_items : [];
    // Un combo editado sin componentes (p. ej. desde una pantalla antigua)
    // conserva los que ya tenía guardados, incluidos los colores elegidos.
    lineItemsWithDisplay = lineItemsWithDisplay.map((row) => {
      if (!row.isCombo || row.comboItems.length > 0) return row;
      const previous = oldLineItems.find((oldRow) => (
        String(oldRow?.sku || '').trim().toUpperCase() === row.sku
        && Array.isArray(oldRow?.comboItems) && oldRow.comboItems.length > 0
      ));
      return previous ? { ...row, comboItems: previous.comboItems } : row;
    });
    const wasFinalized = FINALIZED_QUOTE_STATUSES.includes(oldStatus);
    const willBeFinalized = FINALIZED_QUOTE_STATUSES.includes(normalizedStatus);
    const oldStoreKey = normalizeText(oldStore);
    const newStoreKey = normalizeText(store_location);
    const storeChanged = oldStoreKey !== newStoreKey;
    const lineItemsChanged = lineItemsFingerprint(oldLineItems) !== lineItemsFingerprint(lineItemsWithDisplay);
    const hasSellerUserId = seller_user_id !== undefined && seller_user_id !== null && String(seller_user_id).trim() !== '';

    let nextQuoteOwnerId = currentQuote.user_id;
    let nextVendorName = nextVendor || currentQuote.vendor || null;
    if (hasSellerUserId) {
      const selectedSellerId = Number.parseInt(seller_user_id, 10);
      if (!Number.isInteger(selectedSellerId) || selectedSellerId <= 0) {
        throw createHttpError(400, 'Vendedor asignado inválido');
      }
      // El modal de edición reenvía siempre el vendedor actual: eso NO es una
      // reasignación. El permiso global solo se exige cuando el dueño cambia
      // de verdad — antes esto devolvía 403 a los vendedores editando SUS
      // propias cotizaciones.
      // Reasignar es solo de Admin: el reparto de ventas (cartera y turno) no
      // se mueve desde el equipo, ni siquiera el líder.
      if (selectedSellerId !== Number(currentQuote.user_id)) {
        if (normalizeRole(userContext.role || '') !== ROLE_KEYS.admin) {
          throw createHttpError(403, 'Solo Admin puede reasignar el vendedor de una cotización');
        }
        nextVendorName = await resolveAssignableVendorName(selectedSellerId, nextVendorName || '');
        nextQuoteOwnerId = selectedSellerId;
      }
    }

    const hasGiftItemsField = hasBodyField('gift_items');
    const hasAnyGiftField = hasGiftNameField || hasGiftSkuField || hasGiftQtyField || hasGiftItemsField;
    let resolvedGift;
    if (hasGiftItemsField) {
      // Paquete nuevo (o [] / null para quitar el regalo).
      resolvedGift = (await resolveGiftItemsForQuote(client, gift_items))
        || { gift_name: null, gift_sku: null, gift_qty: 1, gift_items: null };
    } else if (hasAnyGiftField) {
      resolvedGift = await resolveGiftSelectionForQuote(
        client,
        { sku: gift_sku, qty: gift_qty, name: gift_name },
        gift_name
      );
    } else {
      // Sin campos de regalo en el body: el regalo actual se preserva intacto.
      resolvedGift = {
        gift_name: String(currentQuote.gift_name || '').trim() || null,
        gift_sku: String(currentQuote.gift_sku || '').trim().toUpperCase() || null,
        gift_qty: Math.max(1, Number.parseInt(currentQuote.gift_qty, 10) || 1),
        gift_items: normalizeGiftItems(currentQuote.gift_items)
      };
    }
    const currentCouponCode = String(currentQuote.coupon_code || '').trim().toUpperCase() || null;
    const currentCouponDiscount = Number(currentQuote.coupon_discount_percent);
    let nextCouponCode = currentCouponCode;
    if (hasCouponCodeField) {
      const normalizedCouponCode = String(coupon_code || '').trim().toUpperCase();
      nextCouponCode = normalizedCouponCode || null;
    }
    let nextCouponDiscount = Number.isFinite(currentCouponDiscount) ? currentCouponDiscount : 0;
    if (hasCouponDiscountField) {
      const requestedCouponDiscount = Number(coupon_discount_percent);
      nextCouponDiscount = Number.isFinite(requestedCouponDiscount) ? requestedCouponDiscount : 0;
    }
    // Destino en edición. Reglas:
    //  - dest_geo_id presente → el catálogo manda (igual que al crear).
    //  - clientes legacy (ej. Historial) que solo mandan department/provincia:
    //    si NO los cambiaron, se PRESERVA el destino canónico guardado; si los
    //    cambiaron a mano, se respeta el cambio y se limpia el canónico.
    const sentDepartment = hasBodyField('department') ? (department || null) : currentQuote.department;
    const sentProvincia = hasBodyField('provincia') ? (provincia || null) : currentQuote.provincia;
    const legacyDestChanged = sentDepartment !== currentQuote.department || sentProvincia !== currentQuote.provincia;
    let destinoEdit = {
      department: sentDepartment,
      provincia: sentProvincia,
      ciudad: hasBodyField('ciudad')
        ? (String(ciudad || '').trim().slice(0, 80) || null)
        : (legacyDestChanged ? null : (currentQuote.ciudad || null)),
      dest_geo_id: legacyDestChanged || hasBodyField('ciudad') || hasBodyField('dest_geo_id')
        ? null
        : (currentQuote.dest_geo_id || null)
    };
    if (dest_geo_id) {
      const geoEdit = await resolveGeoDestination(dest_geo_id);
      if (!geoEdit) throw createHttpError(400, 'Destino de envío inválido');
      destinoEdit = { department: geoEdit.departamento, provincia: geoEdit.provincia, ciudad: geoEdit.municipio, dest_geo_id: geoEdit.id };
    }

    // Cupón NUEVO en la edición: misma validación servidor-side que al crear
    // (los códigos legacy que ya estaban en la cotización no se tocan).
    if (nextCouponCode && nextCouponCode !== currentCouponCode) {
      const couponCheck = await validateCouponForRedemption(client, nextCouponCode, customer_phone);
      if (!couponCheck.ok) {
        throw createHttpError(400, couponCheck.error || 'Cupón inválido');
      }
      nextCouponDiscount = couponCheck.discount_percent;
    }
    if (!nextCouponCode) {
      nextCouponDiscount = 0;
    }
    const previousGiftSelection = {
      gift_sku: String(currentQuote.gift_sku || '').trim().toUpperCase() || null,
      gift_qty: Number.parseInt(currentQuote.gift_qty, 10) || 1,
      gift_items: normalizeGiftItems(currentQuote.gift_items)
    };
    const nextGiftSelection = {
      gift_sku: resolvedGift.gift_sku,
      gift_qty: resolvedGift.gift_qty,
      gift_items: resolvedGift.gift_items || null
    };
    // La huella cubre paquete y regalo único por igual (sku:qty ordenados).
    const giftChanged = giftItemsFingerprint(previousGiftSelection) !== giftItemsFingerprint(nextGiftSelection);

    if (wasFinalized && (!willBeFinalized || storeChanged || lineItemsChanged || giftChanged)) {
      await restockStockForQuote(client, oldStore, oldLineItems, previousGiftSelection);
    }
    if (willBeFinalized && (!wasFinalized || storeChanged || lineItemsChanged || giftChanged)) {
      await deductStockForQuote(client, quoteId, store_location, lineItemsWithDisplay, nextGiftSelection);
    }

    await client.query(
      `UPDATE quotes
       SET customer_name = $1,
           customer_phone = $2,
           department = $3,
           provincia = $4,
           shipping_notes = $5,
           alternative_name = $6,
           alternative_phone = $7,
           store_location = $8,
           user_id = $9,
           vendor = $10,
           venta_type = $11,
           discount_percent = $12,
           coupon_code = $13,
           coupon_discount_percent = $14,
           gift_name = $15,
           gift_sku = $16,
           gift_qty = $17,
           gift_items = $25,
           line_items = $18,
           subtotal = $19,
           total = $20,
           status = $21,
           ciudad = $23,
           dest_geo_id = $24,
           delivery_fee_bs = $26,
           delivery_label = $27,
           delivery_gps = $28,
           updated_by_user_id = $29,
           updated_by_at = NOW(),
           uso = COALESCE($30, uso),
           uso_detalle = CASE WHEN $30 IS NULL THEN uso_detalle ELSE $31 END,
           origen = COALESCE($32, origen),
           origen_detalle = CASE WHEN $32 IS NULL THEN origen_detalle ELSE $33 END,
           campaign_id = COALESCE($34, campaign_id)
      WHERE id = $22`,
      [
        customer_name,
        customer_phone,
        destinoEdit.department,
        destinoEdit.provincia,
        shipping_notes || null,
        alternative_name || null,
        alternative_phone || null,
        store_location,
        nextQuoteOwnerId,
        nextVendorName,
        venta_type,
        discountPercentValue,
        nextCouponCode,
        nextCouponDiscount,
        resolvedGift.gift_name,
        resolvedGift.gift_sku,
        resolvedGift.gift_qty,
        JSON.stringify(lineItemsWithDisplay),
        subtotalValue,
        totalValue,
        normalizedStatus,
        quoteId,
        destinoEdit.ciudad,
        destinoEdit.dest_geo_id,
        resolvedGift.gift_items ? JSON.stringify(resolvedGift.gift_items) : null,
        deliveryFieldsUpdate ? deliveryFieldsUpdate.fee : (currentQuote.delivery_fee_bs ?? null),
        deliveryFieldsUpdate ? deliveryFieldsUpdate.label : (currentQuote.delivery_label || null),
        deliveryFieldsUpdate ? deliveryFieldsUpdate.gps : (currentQuote.delivery_gps || null),
        req.user.id,
        segmentationEdit?.uso ?? null,
        segmentationEdit?.uso_detalle ?? null,
        segmentationEdit?.origen ?? null,
        segmentationEdit?.origen_detalle ?? null,
        segmentationEdit?.campaign_id ?? null
      ]
    );

    // La promo de accesorios estampada se recalcula con las líneas nuevas:
    // el monto impreso en la proforma siempre cuadra con los ítems editados.
    // Sello de campaña (Navidad…): se conserva mientras la cotización siga
    // llevando ese descuento; si la edición lo bajó, se quita. Editar nunca
    // agrega la campaña a una cotización que no la tenía.
    const promosWithoutCampaign = syncCampaignStampOnEdit(currentQuote.promos, {
      subtotal: subtotalValue,
      total: totalValue,
      deliveryFee: deliveryFieldsUpdate ? (deliveryFieldsUpdate.fee || 0) : Number(currentQuote.delivery_fee_bs || 0)
    });
    const promosBeforeRefresh = promosWithoutCampaign || currentQuote.promos;
    const refreshedPromos = (await refreshAccessoryDiscountSnapshot(client, promosBeforeRefresh, lineItemsWithDisplay))
      || promosWithoutCampaign;
    if (refreshedPromos) {
      await client.query('UPDATE quotes SET promos = $1 WHERE id = $2', [JSON.stringify(refreshedPromos), quoteId]);
    }

    // Regalo corregido al editar: la promo estampada debe decir lo que la
    // venta se lleva de verdad. De ahí salen el texto de la proforma y el
    // contador de regalos que quedan en el sitio.
    if (giftChanged) {
      const stamped = refreshedPromos || currentQuote.promos;
      if (Array.isArray(stamped) && stamped.some((promo) => promo?.tool === 'regalo')) {
        const gifts = effectiveGiftItems(nextGiftSelection);
        const synced = stamped
          .filter((promo) => !(promo?.tool === 'regalo' && gifts.length === 0))
          .map((promo) => (promo?.tool === 'regalo' ? { ...promo, gift_items: gifts } : promo));
        await client.query('UPDATE quotes SET promos = $1 WHERE id = $2', [JSON.stringify(synced), quoteId]);
      }
    }

    // Comisión: si cambió el total, el vendedor o el estado, el libro se ajusta.
    await syncCommissionLedger(client, quoteId);

    await client.query('COMMIT');

    // CRM: corrected name/phone on edit also refreshes the customer book.
    await upsertCustomerFromQuote({
      name: customer_name,
      phone: customer_phone,
      department: destinoEdit.department,
      provincia: destinoEdit.provincia,
      ciudad: destinoEdit.ciudad,
      vendor: nextVendorName,
      userId: req.user.id
    });
    await applySegmentationFromQuote({
      phoneNormalized: String(customer_phone || '').replace(/\D/g, ''),
      origen: segmentationEdit?.origen || null,
      origenDetalle: segmentationEdit?.origen_detalle || null
    });

    // El total pudo cambiar: recalcular tickets de sorteo (no bloqueante).
    await syncPromoTicketsForQuote(quoteId);

    return res.json({ message: 'Cotización actualizada', id: quoteId });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    const statusCode = err?.statusCode || 500;
    return res.status(statusCode).json({ error: err.message || 'Error al actualizar cotización' });
  } finally {
    client.release();
  }
});

// ─── DELETE quote (owner/global roles, restores stock if needed) ─────────────
router.delete('/api/quotes/:id', authenticateToken, async (req, res) => {
  const quoteId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(quoteId) || quoteId <= 0) {
    return res.status(400).json({ error: 'ID de cotización inválido' });
  }

  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
  // Eliminar es solo de Admin: borra la cotización sin dejar rastro y puede
  // mover inventario, comisiones y el turno de reparto.
  if (normalizeRole(userContext.role || '') !== ROLE_KEYS.admin) {
    return res.status(403).json({ error: 'Solo Admin puede eliminar cotizaciones' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const currentQuote = await assertQuoteMutationPermission(
      client,
      quoteId,
      req.user.id,
      userContext,
      access
    );

    if (FINALIZED_QUOTE_STATUSES.includes(String(currentQuote.status || 'Cotizado'))) {
      await restockStockForQuote(
        client,
        currentQuote.store_location,
        Array.isArray(currentQuote.line_items) ? currentQuote.line_items : [],
        {
          gift_sku: String(currentQuote.gift_sku || '').trim().toUpperCase() || null,
          gift_qty: Number.parseInt(currentQuote.gift_qty, 10) || 1,
          gift_items: normalizeGiftItems(currentQuote.gift_items)
        }
      );
    }

    // El CASCADE borra los respaldos de sorteo: refrescar los códigos afectados
    // para que sus tickets no queden contando una cotización eliminada.
    const affectedCodesRes = await client.query(
      'SELECT DISTINCT code_id FROM promo_code_quotes WHERE quote_id = $1',
      [quoteId]
    );
    // Comisión: borrar una venta cobrada la revierte en el mes abierto.
    await syncCommissionLedger(client, quoteId, { deleted: true });
    // Pedido del sitio que llegó por turno y se borra sin vender: el turno
    // vuelve a quien lo gastó, para que no lo pierda por un pedido eliminado.
    const turnRow = await client.query(
      'SELECT user_id, status, origen_detalle, shipping_notes, phone_status FROM quotes WHERE id = $1',
      [quoteId]
    );
    const turnReturned = await returnTurnForQuote(client, turnRow.rows[0]);
    await client.query('DELETE FROM quotes WHERE id = $1', [quoteId]);
    for (const row of affectedCodesRes.rows) {
      await refreshCodeAggregate(client, row.code_id);
    }
    await client.query('COMMIT');
    return res.json({ message: 'Cotización eliminada', id: quoteId, turn_returned: turnReturned });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    const statusCode = err?.statusCode || 500;
    return res.status(statusCode).json({ error: err.message || 'Error al eliminar cotización' });
  } finally {
    client.release();
  }
});

// ─── Helper: Restore stock for a quote ───────────────────────────────────────
async function restockStockForQuote(client, storeLocation, lineItems, giftSelection = null) {
  const warehouseField = {
    'Cochabamba': 'stock_cochabamba',
    'Santa Cruz': 'stock_santacruz',
    'Lima': 'stock_lima'
  }[storeLocation];

  if (!warehouseField) throw new Error('Almacén no válido');

  const resolveComboItems = (row) => resolveComboComponents(client, row);

  for (const row of lineItems || []) {
    const rowQty = Number.parseInt(row?.qty, 10);
    if (!Number.isInteger(rowQty) || rowQty <= 0) continue;

    const comboItems = await resolveComboItems(row);
    if (comboItems.length > 0) {
      for (const comboItem of comboItems) {
        const sku = String(comboItem?.sku || '').toUpperCase();
        const qty = Number(comboItem?.quantity || 0) * rowQty;
        if (!sku || qty <= 0) continue;

        await client.query(
          `UPDATE products
           SET ${warehouseField} = ${warehouseField} + $1,
               last_updated = NOW()
           WHERE sku = $2`,
          [qty, sku]
        );
      }
      continue;
    }

    const sku = String(row?.sku || '').toUpperCase();
    const qty = rowQty;
    if (!sku || qty <= 0) continue;

    await client.query(
      `UPDATE products
       SET ${warehouseField} = ${warehouseField} + $1,
           last_updated = NOW()
       WHERE sku = $2`,
      [qty, sku]
    );
  }

  // Regalos: cada ítem del paquete (o el regalo único legacy) repone su stock.
  for (const giftItem of effectiveGiftItems(giftSelection)) {
    await client.query(
      `UPDATE products
       SET ${warehouseField} = ${warehouseField} + $1,
           last_updated = NOW()
       WHERE sku = $2`,
      [giftItem.qty, giftItem.sku]
    );
  }
}

module.exports = router;
