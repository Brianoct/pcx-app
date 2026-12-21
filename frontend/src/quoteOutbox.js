// Cotización hecha sin conexión que el servidor rechazó al enviarse porque la
// campaña de descuento empezó o terminó entre que se cotizó y que se envió
// (409 con code `campaign_ended` o `campaign_required`).
//
// Esa cotización NO se guarda con otro precio por su cuenta ni se pierde:
// queda en la cola tal como se cotizó, con una explicación, y se abre en
// Cotizar para que el vendedor la revise y la guarde él. Aquí está lo que no
// depende de la pantalla.

export const CAMPAIGN_CONFLICT_CODES = ['campaign_ended', 'campaign_required'];
const REVIEW_STORAGE_KEY = 'pcx.quoteReview';
export const QUOTE_REVIEW_EVENT = 'pcx-quote-review';

const money = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const bs = (value) => `${money(value).toFixed(2)} Bs`;

// Código de rechazo por campaña en un error de apiRequest, o null.
export const campaignConflictCode = (err) => {
  const code = err?.payload?.code;
  return Number(err?.status) === 409 && CAMPAIGN_CONFLICT_CODES.includes(code) ? code : null;
};

// Lo que se cotizó, leído del cuerpo que quedó en la cola (no se modifica).
export const frozenQuoteSummary = (body) => {
  const rows = Array.isArray(body?.rows) ? body.rows : [];
  const deliveryFee = money(body?.delivery_fee_bs);
  const total = money(body?.total);
  const subtotal = money(body?.subtotal);
  const productsTotal = total - deliveryFee;
  return {
    customerName: String(body?.customer_name || '').trim(),
    customerPhone: String(body?.customer_phone || '').trim(),
    lines: rows.length,
    units: rows.reduce((sum, row) => sum + (Number(row?.qty) || 0), 0),
    subtotal,
    total,
    deliveryFee,
    productsTotal,
    discountPercent: subtotal > 0 ? ((subtotal - productsTotal) / subtotal) * 100 : 0,
    campaignKey: body?.campaign_key ? String(body.campaign_key) : null,
    couponCode: body?.coupon_code ? String(body.coupon_code) : null
  };
};

// Texto para la cola de sincronización: qué pasó y qué hacer.
export const campaignConflictMessage = (code, body) => {
  const frozen = frozenQuoteSummary(body);
  const who = frozen.customerName ? ` de ${frozen.customerName}` : '';
  const what = code === 'campaign_ended'
    ? `La cotización${who} se hizo sin conexión con la oferta aplicada (${bs(frozen.total)}) y, cuando se envió, la oferta ya había terminado.`
    : `La cotización${who} se hizo sin conexión a ${bs(frozen.total)} y, cuando se envió, ya estaba vigente una oferta con descuento.`;
  return {
    userMessage: `${what} No se guardó y no se le cambió el precio: sigue aquí tal como se cotizó.`,
    recommendedAction: 'Ábrela en Cotizar para revisarla y guardarla; ahí decides el precio. Reintentar tal cual no sirve.'
  };
};

// ¿Este elemento de la cola es una cotización detenida por la campaña?
export const isFrozenQuoteItem = (item) => Boolean(
  item
  && item.status === 'error'
  && item.last_error_type === 'campaign'
  && String(item?.request?.method || 'POST').toUpperCase() === 'POST'
  && String(item?.request?.path || '') === '/api/quotes'
);

// Datos para volver a armar la cotización en Cotizar. El descuento NO se
// traslada: sale de la fecha de hoy, a la vista, y el vendedor decide si
// respeta el total que dio.
export const reviewPrefill = (item) => {
  const body = item?.request?.body || {};
  const fee = money(body.delivery_fee_bs);
  return {
    outboxId: item?.id || null,
    code: item?.last_error_code || null,
    frozen: frozenQuoteSummary(body),
    customerName: String(body.customer_name || ''),
    customerPhone: String(body.customer_phone || ''),
    ventaType: body.venta_type === 'cf' ? 'cf' : 'sf',
    rows: Array.isArray(body.rows) ? body.rows : [],
    shippingNotes: String(body.shipping_notes || ''),
    storeLocation: String(body.store_location || ''),
    destination: body.dest_geo_id
      ? { id: body.dest_geo_id, departamento: body.department || '', provincia: body.provincia || '', municipio: body.ciudad || '' }
      : null,
    department: String(body.department || ''),
    ciudad: String(body.ciudad || ''),
    alternativeName: String(body.alternative_name || ''),
    alternativePhone: String(body.alternative_phone || ''),
    sellerUserId: body.seller_user_id ? String(body.seller_user_id) : '',
    origen: body.origen ? String(body.origen) : '',
    selectedPromoIds: Array.isArray(body.selected_promo_ids) ? body.selected_promo_ids.map(Number).filter(Number.isInteger) : [],
    delivery: fee > 0 ? { in_range: true, price_bs: fee, label: body.delivery_label || 'Envío local', gps: body.delivery_gps || null } : null
  };
};

// Qué decirle al vendedor en Cotizar al comparar lo cotizado con el total de hoy.
//   canHonor: se puede guardar por el total que se le dio al cliente (poniendo
//   ese total como descuento negociado). No se puede si hoy el precio mínimo
//   es menor (oferta vigente): ahí el cliente paga menos.
export const reviewComparison = (frozen, { currentTotal, listSubtotal, deliveryFee = 0, campaignFloorTotal = null }) => {
  const same = Math.abs(money(currentTotal) - money(frozen?.total)) <= 0.011;
  const target = money(frozen?.productsTotal);
  const underList = target <= money(listSubtotal) + 0.011;
  const overFloor = campaignFloorTotal === null || target <= money(campaignFloorTotal) + 0.011;
  return { same, canHonor: !same && underList && overFloor, honorTarget: target, difference: money(currentTotal) - (target + money(deliveryFee)) };
};

// Paso de la cola a Cotizar: se deja en sessionStorage y se avisa por evento
// (Cotizar puede estar ya abierto).
export const stashQuoteReview = (item, storage = typeof window !== 'undefined' ? window.sessionStorage : null) => {
  if (!storage) return false;
  try {
    storage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(reviewPrefill(item)));
  } catch {
    return false;
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try { window.dispatchEvent(new CustomEvent(QUOTE_REVIEW_EVENT)); } catch { /* sin eventos: se lee al abrir Cotizar */ }
  }
  return true;
};

export const takeQuoteReview = (storage = typeof window !== 'undefined' ? window.sessionStorage : null) => {
  if (!storage) return null;
  try {
    const raw = storage.getItem(REVIEW_STORAGE_KEY);
    if (!raw) return null;
    storage.removeItem(REVIEW_STORAGE_KEY);
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && Array.isArray(parsed.rows) ? parsed : null;
  } catch {
    return null;
  }
};
