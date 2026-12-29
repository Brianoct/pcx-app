// La campaña del sitio (lib/siteCampaign.js) aplicada a las cotizaciones que
// hace el equipo en la app (POST /api/quotes: Cotizar y el asistente de
// WhatsApp). Mismas fechas, mismo porcentaje y mismos productos (todos) que el
// sitio: hay una sola lista de campañas.
//
// Reglas:
//  - Las campañas solo para pedidos en línea (selfServeOnly) no actúan aquí.
//  - Mientras dura, toda cotización NUEVA lleva al menos el descuento de la
//    campaña. La pantalla lo pone sola; aquí se comprueba con la hora del
//    servidor y se deja estampado en quotes.promos para la proforma.
//  - No se suma con nada: un descuento negociado o un cupón mayor lo
//    reemplaza (vale el mayor), y no viaja con la promo de regalo ni con el
//    descuento en accesorios.
//  - Solo se decide al crear. Editar una cotización no la mete ni la saca de
//    la campaña; fuera de fecha nada de esto actúa.
const { SITE_CAMPAIGNS, discountedTotal } = require('./siteCampaign');
const { createHttpError } = require('./util');

// Campañas que también valen para las cotizaciones del equipo. Las que son
// solo para el pedido armado en línea (`selfServeOnly`) quedan fuera: en
// Cotizar no se aplican solas ni se exigen.
const activeTeamCampaign = (now = Date.now(), campaigns = SITE_CAMPAIGNS) => (
  campaigns.find((c) => !c.selfServeOnly && now >= c.startsAt && now < c.endsAt) || null
);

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
const quoteCampaignsPayload = (now = Date.now(), campaigns = SITE_CAMPAIGNS) => ({
  server_now: now,
  quote_campaigns: campaigns.filter((campaign) => !campaign.selfServeOnly).map((campaign) => ({
    key: campaign.key,
    name: campaign.name,
    percent: campaign.percent,
    starts_at: campaign.startsAt,
    ends_at: campaign.endsAt,
    dates_label: campaign.datesLabel,
    replaced_tools: REPLACED_PROMO_TOOLS
  }))
});

// `leads`: ¿el descuento que lleva la cotización ES el de la campaña? Si el
// vendedor dio uno mayor (aunque sea 15.3 %), la campaña quedó reemplazada: la
// proforma dice «Descuento», no el nombre de la campaña.
const campaignStamp = (campaign, leads = true) => ({
  tool: CAMPAIGN_TOOL,
  key: campaign.key,
  name: campaign.name,
  discount_percent: campaign.percent,
  dates_label: campaign.datesLabel,
  leads: Boolean(leads)
});

// Se decide por montos, no por el % que mande la pantalla (Cotizar lo redondea
// a entero): la campaña manda si el total de productos queda a un centavo del
// total con su descuento.
const campaignLeads = ({ subtotal, total, deliveryFee = 0 }, percent) => {
  const productsTotal = money(total) - money(deliveryFee);
  return Math.abs(productsTotal - discountedTotal(subtotal, money(percent))) <= CENT_TOLERANCE;
};

// % de descuento que de verdad lleva la cotización, con los 4 decimales de la
// columna. Solo se usa en campaña, para que la proforma reimpresa cuadre.
const actualDiscountPercent = ({ subtotal, total, deliveryFee = 0 }) => {
  const base = money(subtotal);
  if (!(base > 0)) return 0;
  const percent = ((base - (money(total) - money(deliveryFee))) / base) * 100;
  return Math.round(Math.min(100, Math.max(0, percent)) * 10000) / 10000;
};

// Al CREAR una cotización. Devuelve null si no hay campaña, o
// { campaign, stamp, leads, discountPercent }: `discountPercent` es el % que se
// guarda (el de la campaña si manda ella; si no, el real del descuento mayor).
// `declaredKey` es la campaña que la pantalla dice haber aplicado.
const resolveQuoteCampaign = ({ now = Date.now(), subtotal, total, deliveryFee = 0, declaredKey = null, campaigns = SITE_CAMPAIGNS }) => {
  const campaign = activeTeamCampaign(now, campaigns);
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
  const amounts = { subtotal, total, deliveryFee };
  const leads = campaignLeads(amounts, campaign.percent);
  return {
    campaign,
    leads,
    stamp: campaignStamp(campaign, leads),
    discountPercent: leads ? campaign.percent : actualDiscountPercent(amounts)
  };
};

// Un cupón personal que no supera a la campaña no se canjea: el cliente lo
// conserva para otra compra.
const couponBeatsCampaign = (couponPercent, campaign) => !campaign || money(couponPercent) > money(campaign.percent);

// Al EDITAR: la cotización conserva su sello mientras siga llevando al menos
// ese descuento. Si la edición lo bajó, el sello se quita para que la proforma
// no prometa algo que el total ya no trae; si lo subió o lo dejó justo en el de
// la campaña, `leads` se pone al día. Nunca agrega un sello.
// Devuelve la lista nueva, o null si no hay nada que cambiar.
const syncCampaignStampOnEdit = (promos, { subtotal, total, deliveryFee = 0 }) => {
  if (!Array.isArray(promos)) return null;
  const stamp = promos.find((promo) => promo?.tool === CAMPAIGN_TOOL);
  if (!stamp) return null;
  const amounts = { subtotal, total, deliveryFee };
  const percent = money(stamp.discount_percent);
  const productsTotal = money(total) - money(deliveryFee);
  if (productsTotal - discountedTotal(subtotal, percent) > CENT_TOLERANCE) {
    return promos.filter((promo) => promo?.tool !== CAMPAIGN_TOOL);
  }
  // Solo se puede DEJAR de aplicar. Una cotización que nació con un descuento
  // mayor (leads false: la oferta estaba vigente pero no fue la que se aplicó)
  // no pasa a contarse como venta de la campaña porque después la editen
  // justo a su porcentaje.
  if (stamp.leads !== true || campaignLeads(amounts, percent)) return null;
  return promos.map((promo) => (promo?.tool === CAMPAIGN_TOOL ? { ...promo, leads: false } : promo));
};

// ¿La campaña fue el descuento que de verdad se aplicó? El sello también queda
// (con leads false) cuando la oferta estaba vigente pero ganó un descuento
// mayor: para contar ventas de la campaña o rotular, usar esto y no la mera
// presencia del sello.
const campaignApplied = (promos) => Array.isArray(promos)
  && promos.some((promo) => promo?.tool === CAMPAIGN_TOOL && promo.leads === true);

module.exports = {
  CAMPAIGN_TOOL,
  REPLACED_PROMO_TOOLS,
  campaignApplied,
  campaignStamp,
  couponBeatsCampaign,
  syncCampaignStampOnEdit,
  quoteCampaignsPayload,
  resolveQuoteCampaign
};
