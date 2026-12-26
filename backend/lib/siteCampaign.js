// Campañas del sitio público que el servidor APLICA al guardar la cotización
// del cliente (POST /api/site/quotes). Las fechas son las mismas de
// frontend/src/cyberMonday.js: si cambian allá, cambian aquí.
//
// Navidad 2026: 15 % en todos los productos, del domingo 20 al miércoles 23
// de diciembre inclusive, hora de Bolivia (UTC−4). Mientras dura reemplaza a
// la promo de regalo en el sitio: no se suman.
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

// Campaña vigente en ese instante, o null.
const activeSiteCampaign = (now = Date.now()) => SITE_CAMPAIGNS.find((c) => now >= c.startsAt && now < c.endsAt) || null;

// Total con el descuento, redondeado a centavos.
const discountedTotal = (subtotal, percent) => Math.round(Number(subtotal || 0) * (100 - percent)) / 100;

// Precio de un pedido que el servidor guarda con la campaña vigente (sitio
// público y enlace de compra del vendedor): mismo cálculo en los dos.
const campaignPricing = (subtotal, now = Date.now()) => {
  const campaign = activeSiteCampaign(now);
  const discountPercent = campaign ? campaign.percent : 0;
  const total = campaign ? discountedTotal(subtotal, discountPercent) : Number(subtotal || 0);
  return { campaign, discountPercent, total };
};

// Lo que una página pública necesita para mostrar la campaña vigente, o null.
const publicCampaign = (now = Date.now()) => {
  const campaign = activeSiteCampaign(now);
  return campaign ? { key: campaign.key, name: campaign.name, percent: campaign.percent, dates_label: campaign.datesLabel } : null;
};

module.exports = { SITE_CAMPAIGNS, activeSiteCampaign, campaignPricing, discountedTotal, publicCampaign };
