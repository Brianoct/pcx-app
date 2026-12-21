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
  }
];

// Campaña vigente en ese instante, o null.
const activeSiteCampaign = (now = Date.now()) => SITE_CAMPAIGNS.find((c) => now >= c.startsAt && now < c.endsAt) || null;

// Total con el descuento, redondeado a centavos.
const discountedTotal = (subtotal, percent) => Math.round(Number(subtotal || 0) * (100 - percent)) / 100;

module.exports = { SITE_CAMPAIGNS, activeSiteCampaign, discountedTotal };
