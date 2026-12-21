// La campaña del sitio (lib/siteCampaign.js) aplicada a las cotizaciones que
// hace el equipo en la app (POST /api/quotes: Cotizar y el asistente de
// WhatsApp). Mismas fechas, mismo porcentaje y mismos productos (todos) que el
// sitio: hay una sola lista de campañas.
//
// Reglas:
//  - Mientras dura, toda cotización NUEVA lleva al menos el descuento de la
//    campaña. La pantalla lo pone sola; aquí se comprueba con la hora del
//    servidor y se deja estampado en quotes.promos para la proforma.
//  - No se suma con nada: un descuento negociado o un cupón mayor lo
//    reemplaza (vale el mayor), y no viaja con la promo de regalo ni con el
//    descuento en accesorios.
//  - Solo se decide al crear. Editar una cotización no la mete ni la saca de
//    la campaña; fuera de fecha nada de esto actúa.
const { SITE_CAMPAIGNS, activeSiteCampaign, discountedTotal } = require('./siteCampaign');
const { createHttpError } = require('./util');

const CAMPAIGN_TOOL = 'campana';
// Promos del toolchest que la campaña reemplaza en la misma venta.
const REPLACED_PROMO_TOOLS = ['regalo', 'descuento_accesorios'];
// Los totales llegan del navegador sin redondear: margen de un centavo.
const CENT_TOLERANCE = 0.011;

const money = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

// Lo que recibe la pantalla de Cotizar: las campañas y la hora del servidor,
// para que el corte de medianoche no dependa del reloj del teléfono.
const quoteCampaignsPayload = (now = Date.now()) => ({
  server_now: now,
  quote_campaigns: SITE_CAMPAIGNS.map((campaign) => ({
    key: campaign.key,
    name: campaign.name,
    percent: campaign.percent,
    starts_at: campaign.startsAt,
    ends_at: campaign.endsAt,
    dates_label: campaign.datesLabel,
    replaced_tools: REPLACED_PROMO_TOOLS
  }))
});

const campaignStamp = (campaign) => ({
  tool: CAMPAIGN_TOOL,
  key: campaign.key,
  name: campaign.name,
  discount_percent: campaign.percent,
  dates_label: campaign.datesLabel
});

// Al CREAR una cotización. Devuelve { campaign, stamp } si hay campaña, o null.
// `declaredKey` es la campaña que la pantalla dice haber aplicado.
const resolveQuoteCampaign = ({ now = Date.now(), subtotal, total, deliveryFee = 0, declaredKey = null }) => {
  const campaign = activeSiteCampaign(now);
  const declared = String(declaredKey || '').trim();
  if (!campaign) {
    // La pantalla aplicó una oferta que para el servidor no está vigente
    // (terminó a medianoche o el reloj del equipo está corrido).
    if (declared) {
      const err = createHttpError(409, 'La oferta ya no está vigente: el total se recalculó sin el descuento. Revisa la cotización y guarda de nuevo.');
      err.code = 'campaign_ended';
      throw err;
    }
    return null;
  }
  const productsTotal = money(total) - money(deliveryFee);
  const ceiling = discountedTotal(subtotal, campaign.percent);
  if (productsTotal - ceiling > CENT_TOLERANCE) {
    const err = createHttpError(409, `${campaign.name}: ${campaign.percent}% de descuento en todos los productos (${campaign.datesLabel}). Esta cotización no lo trae: recarga la página para que se aplique solo y guarda de nuevo.`);
    err.code = 'campaign_required';
    throw err;
  }
  return { campaign, stamp: campaignStamp(campaign) };
};

// Un cupón personal que no supera a la campaña no se canjea: el cliente lo
// conserva para otra compra.
const couponBeatsCampaign = (couponPercent, campaign) => !campaign || money(couponPercent) > money(campaign.percent);

// Al EDITAR: la cotización conserva su sello mientras siga llevando al menos
// ese descuento. Si la edición lo bajó, el sello se quita para que la proforma
// no prometa algo que el total ya no trae. Nunca agrega un sello.
// Devuelve la lista nueva, o null si no hay nada que cambiar.
const dropCampaignStampIfBelow = (promos, { subtotal, total, deliveryFee = 0 }) => {
  if (!Array.isArray(promos)) return null;
  const stamp = promos.find((promo) => promo?.tool === CAMPAIGN_TOOL);
  if (!stamp) return null;
  const productsTotal = money(total) - money(deliveryFee);
  const ceiling = discountedTotal(subtotal, money(stamp.discount_percent));
  if (productsTotal - ceiling <= CENT_TOLERANCE) return null;
  return promos.filter((promo) => promo?.tool !== CAMPAIGN_TOOL);
};

module.exports = {
  CAMPAIGN_TOOL,
  REPLACED_PROMO_TOOLS,
  campaignStamp,
  couponBeatsCampaign,
  dropCampaignStampIfBelow,
  quoteCampaignsPayload,
  resolveQuoteCampaign
};
