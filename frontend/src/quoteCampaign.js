import { NAVIDAD } from './cyberMonday';

// La campaña de descuento del sitio aplicada a las cotizaciones que hace el
// equipo en la app (Cotizar y el asistente de WhatsApp). El servidor manda
// (backend/lib/quoteCampaign.js): entrega las campañas y su hora, y al guardar
// comprueba el descuento. Aquí solo se calcula lo que se muestra.
//
// Reglas (las mismas del servidor):
//  - En fecha, toda cotización nueva lleva sola el descuento de la campaña.
//  - No se suma con nada. Un descuento negociado o un cupón MAYOR lo
//    reemplaza (vale el mayor); la promo de regalo y el descuento en
//    accesorios no viajan con la campaña.
//  - El descuento no se guarda en el borrador: sale de la fecha cada vez, así
//    un borrador viejo no arrastra la oferta fuera de fecha ni la pierde.

export const CAMPAIGN_TOOL = 'campana';
const REPLACED_TOOLS = ['regalo', 'descuento_accesorios'];

// Respaldo si no se pudo consultar al servidor (sin conexión): las mismas
// fechas del sitio, con el reloj del equipo.
export const LOCAL_QUOTE_CAMPAIGNS = [
  {
    key: 'nav',
    name: 'Navidad',
    percent: NAVIDAD.percent,
    startsAt: NAVIDAD.startsAt,
    endsAt: NAVIDAD.endsAt,
    datesLabel: NAVIDAD.datesLabel,
    replacedTools: REPLACED_TOOLS
  }
  // Año Nuevo (20 %) no va aquí: es solo para el pedido que el cliente arma
  // en línea, no para las cotizaciones del equipo.
];

const cents = (value) => Math.round(Number(value || 0) * 100) / 100;
const CENT_TOLERANCE = 0.011;

// Respuesta de GET /api/promos/active → { campaigns, offset }. `offset` es lo
// que hay que sumarle al reloj del equipo para tener la hora del servidor.
// Sin datos de campaña (servidor anterior o sin conexión) devuelve null.
export const readServerCampaigns = (data, localNow = Date.now()) => {
  if (!data || !Array.isArray(data.quote_campaigns)) return null;
  const serverNow = Number(data.server_now);
  const campaigns = data.quote_campaigns
    .map((raw) => ({
      key: String(raw?.key || ''),
      name: String(raw?.name || 'Promoción'),
      percent: Number(raw?.percent),
      startsAt: Number(raw?.starts_at),
      endsAt: Number(raw?.ends_at),
      datesLabel: String(raw?.dates_label || ''),
      replacedTools: Array.isArray(raw?.replaced_tools) ? raw.replaced_tools.map(String) : REPLACED_TOOLS
    }))
    .filter((c) => c.key && c.percent > 0 && c.percent < 100 && Number.isFinite(c.startsAt) && Number.isFinite(c.endsAt));
  return { campaigns, offset: Number.isFinite(serverNow) ? serverNow - localNow : 0 };
};

// Lo último que mandó el servidor queda en el equipo: sin conexión, una
// campaña programada en la app se sigue aplicando en sus fechas.
const CACHE_KEY = 'pcx:quote-campaigns';
export const saveCachedCampaigns = (data, storage = globalThis.localStorage) => {
  if (!Array.isArray(data?.quote_campaigns)) return;
  try { storage.setItem(CACHE_KEY, JSON.stringify(data.quote_campaigns)); } catch { /* almacenamiento lleno o bloqueado */ }
};
export const readCachedCampaigns = (storage = globalThis.localStorage) => {
  try { return readServerCampaigns({ quote_campaigns: JSON.parse(storage.getItem(CACHE_KEY)) })?.campaigns || null; } catch { return null; }
};

// Campaña vigente en ese instante, o null. El inicio cuenta; el fin no.
export const activeQuoteCampaign = (now = Date.now(), campaigns = LOCAL_QUOTE_CAMPAIGNS) => (
  (Array.isArray(campaigns) ? campaigns : []).find((c) => now >= c.startsAt && now < c.endsAt) || null
);

// Total de productos con la campaña y el descuento negociado (o cupón) que
// puso el vendedor. No se suman: vale el mayor de los dos.
//   source: 'campaign' (manda la campaña) | 'manual' (manda el negociado) | 'none'
export const campaignPricing = ({ subtotal, campaign = null, manualAmount = 0 }) => {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const manual = Math.min(safeSubtotal, Math.max(0, Number(manualAmount) || 0));
  const campaignAmount = campaign ? cents(safeSubtotal - cents(safeSubtotal * (100 - campaign.percent) / 100)) : 0;
  // Un centavo de margen, el mismo del servidor: un cupón del mismo % no
  // «gana» por redondeo.
  const manualWins = manual > campaignAmount + CENT_TOLERANCE;
  const discountAmount = manualWins ? manual : campaignAmount;
  const source = manualWins ? 'manual' : (campaignAmount > 0 ? 'campaign' : 'none');
  return {
    source,
    campaignAmount,
    discountAmount,
    discountPercent: safeSubtotal > 0 ? (discountAmount / safeSubtotal) * 100 : 0,
    total: Math.max(0, safeSubtotal - discountAmount)
  };
};

// Precio de una línea con el descuento que quedó aplicado (para mostrar).
export const discountedLine = (lineTotal, percent) => cents(Number(lineTotal || 0) * (100 - Number(percent || 0)) / 100);

// ¿La campaña reemplaza a esta promo del toolchest en la misma venta?
export const promoReplacedByCampaign = (promo, campaign) => Boolean(
  campaign && promo && (campaign.replacedTools || REPLACED_TOOLS).includes(promo.tool)
);

// Un cupón personal solo se canjea si supera a la campaña; si no, el cliente
// lo conserva para otra compra.
export const couponBeatsCampaign = (couponPercent, campaign) => !campaign || Number(couponPercent || 0) > campaign.percent;

// Sello de campaña guardado en la cotización (quotes.promos), o null.
export const campaignStampOf = (promos) => (
  Array.isArray(promos) ? promos.find((promo) => promo?.tool === CAMPAIGN_TOOL) || null : null
);

// Sello para la proforma cuando el servidor todavía no respondió con el suyo.
// `leads`: ¿el descuento aplicado es el de la campaña (y no uno mayor)?
export const stampFor = (campaign, leads = true) => (campaign ? {
  tool: CAMPAIGN_TOOL, key: campaign.key, name: campaign.name, discount_percent: campaign.percent, dates_label: campaign.datesLabel, leads: Boolean(leads)
} : null);

// ¿La campaña fue el descuento que de verdad se aplicó? El sello también queda
// guardado (leads false) cuando la oferta estaba vigente pero ganó un descuento
// negociado o cupón mayor. Solo `leads === true` cuenta como aplicada: ni el
// porcentaje guardado ni la presencia del sello alcanzan (una de 20% editada
// después a 15% sigue siendo un descuento negociado).
export const campaignApplied = (promos) => campaignStampOf(promos)?.leads === true;

// Rótulo de la línea de descuento en pantalla y en la proforma.
export const discountLabelFor = (promos) => {
  const stamp = campaignStampOf(promos);
  return stamp && stamp.leads === true ? (stamp.name || 'Descuento') : 'Descuento';
};

// Espejo de lo que hace el servidor al EDITAR (syncCampaignStampOnEdit), para
// que la proforma descargada justo después de editar ya salga bien: quita el
// sello si el descuento bajó del de la campaña y, si subió, deja de contarla
// como aplicada. Nunca la vuelve aplicada.
export const syncCampaignStamp = (promos, { subtotal, total, deliveryFee = 0 }) => {
  const stamp = campaignStampOf(promos);
  if (!stamp) return promos;
  const productsTotal = Number(total || 0) - Number(deliveryFee || 0);
  const ceiling = Math.round(Number(subtotal || 0) * (100 - Number(stamp.discount_percent || 0))) / 100;
  if (productsTotal - ceiling > CENT_TOLERANCE) return promos.filter((promo) => promo?.tool !== CAMPAIGN_TOOL);
  if (stamp.leads !== true || Math.abs(productsTotal - ceiling) <= CENT_TOLERANCE) return promos;
  return promos.map((promo) => (promo?.tool === CAMPAIGN_TOOL ? { ...promo, leads: false } : promo));
};
