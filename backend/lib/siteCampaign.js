// Campañas de descuento que el servidor APLICA al guardar la cotización del
// cliente (POST /api/site/quotes). Las que se programan en Campañas salen de la
// base (lib/campaignPlan.js); estas dos son las últimas escritas en el código y
// sus fechas son las mismas de frontend/src/cyberMonday.js.
//
// Navidad 2026: 15 % en todos los productos, del domingo 20 al miércoles 23
// de diciembre inclusive, hora de Bolivia (UTC−4). Mientras dura reemplaza a
// la promo de regalo en el sitio: no se suman.
// campaignPlan usa la base: se carga al leer las programadas. Así las fechas
// de aquí se comparan con las del sitio en una prueba que no la necesita.
const planned = () => require('./campaignPlan');

const SITE_CAMPAIGNS = [
  {
    key: 'nav',
    name: 'Navidad',
    percent: 15,
    startsAt: Date.parse('2026-12-20T04:00:00Z'),
    endsAt: Date.parse('2026-12-24T04:00:00Z'),
    datesLabel: 'del 20 al 23 de diciembre',
    replacesGift: true
  },
  // Año Nuevo 2026: 20 % en todos los productos, del sábado 26 al miércoles
  // 30 de diciembre inclusive, SOLO para el pedido que el cliente arma y
  // envía en línea (sitio y enlace de compra). `selfServeOnly`: no se aplica
  // a las cotizaciones que hace el equipo en Cotizar.
  {
    key: 'anio',
    name: 'Año Nuevo',
    percent: 20,
    startsAt: Date.parse('2026-12-26T04:00:00Z'),
    endsAt: Date.parse('2026-12-31T04:00:00Z'),
    datesLabel: 'del 26 al 30 de diciembre',
    replacesGift: true,
    selfServeOnly: true
  }
];

// Todas: las del código y las programadas en la app. Se leen en cada pedido,
// así un cambio vale al instante y el modo práctica usa las suyas.
const loadSiteCampaigns = async (db) => [...SITE_CAMPAIGNS, ...(await planned().loadPlannedDiscounts(db))];

// Las del código que todavía no terminaron, para no programar otra encima.
const builtInPlans = (now = Date.now()) => SITE_CAMPAIGNS.filter((c) => now < c.endsAt).map(planned().asPlan);

// Campaña vigente en ese instante para el pedido que arma el cliente, o null.
// `teamOnly`: descuento solo para cotizaciones del equipo.
const activeSiteCampaign = (now = Date.now(), campaigns = SITE_CAMPAIGNS) => campaigns.find((c) => !c.teamOnly && now >= c.startsAt && now < c.endsAt) || null;

// Total con el descuento, redondeado a centavos.
const discountedTotal = (subtotal, percent) => Math.round(Number(subtotal || 0) * (100 - percent)) / 100;

// Precio de un pedido que el servidor guarda con la campaña vigente (sitio
// público y enlace de compra del vendedor): mismo cálculo en los dos.
const campaignPricing = (subtotal, now = Date.now(), campaigns = SITE_CAMPAIGNS) => {
  const campaign = activeSiteCampaign(now, campaigns);
  const discountPercent = campaign ? campaign.percent : 0;
  const total = campaign ? discountedTotal(subtotal, discountPercent) : Number(subtotal || 0);
  return { campaign, discountPercent, total };
};

// Lo que una página pública necesita para mostrar la campaña vigente, o null.
const publicCampaign = (now = Date.now(), campaigns = SITE_CAMPAIGNS) => {
  const campaign = activeSiteCampaign(now, campaigns);
  return campaign ? {
    key: campaign.key, name: campaign.name, percent: campaign.percent, dates_label: campaign.datesLabel,
    self_serve_only: Boolean(campaign.selfServeOnly), ends_at: campaign.endsAt
  } : null;
};

module.exports = { SITE_CAMPAIGNS, activeSiteCampaign, builtInPlans, campaignPricing, discountedTotal, loadSiteCampaigns, publicCampaign };
