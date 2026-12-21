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
];

const cents = (value) => Math.round(Number(value || 0) * 100) / 100;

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
  // Medio centavo de margen: un cupón del mismo % no «gana» por redondeo.
  const manualWins = manual > campaignAmount + 0.005;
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
export const stampFor = (campaign) => (campaign ? {
  tool: CAMPAIGN_TOOL, key: campaign.key, name: campaign.name, discount_percent: campaign.percent, dates_label: campaign.datesLabel
} : null);

// Nombre de la línea de descuento: la campaña si es ella la que manda, o
// «Descuento» si el vendedor dio uno mayor.
export const discountLabelFor = (promos, discountPercent) => {
  const stamp = campaignStampOf(promos);
  if (!stamp) return 'Descuento';
  return Math.abs(Number(discountPercent || 0) - Number(stamp.discount_percent || 0)) < 0.05 ? (stamp.name || 'Descuento') : 'Descuento';
};
