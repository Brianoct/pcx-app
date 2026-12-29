const test = require('node:test');
const assert = require('node:assert/strict');
const { campaignPricing, discountedTotal, publicCampaign } = require('../lib/siteCampaign');

// Enlace de compra del vendedor (/#/catalogo/:código): se guarda con la misma
// campaña del sitio público. Hora de Bolivia (UTC−4), del 20 al 23 inclusive.
const bo = (text) => Date.parse(`${text}-04:00`);
const ANTES = bo('2026-12-19T23:59:59');
const INICIO = bo('2026-12-20T00:00:00');
const ULTIMO_SEGUNDO = bo('2026-12-23T23:59:59');
const FIN = bo('2026-12-24T00:00:00');

test('en fecha: 15% sobre el subtotal, sin factura y con factura', () => {
  for (const now of [INICIO, bo('2026-12-21T15:00:00'), ULTIMO_SEGUNDO]) {
    // 2 unidades a 105 (sf) y a 122 (cf): el descuento va después de la lista.
    for (const [subtotal, total] of [[210, 178.5], [244, 207.4]]) {
      const pricing = campaignPricing(subtotal, now);
      assert.equal(pricing.campaign.key, 'nav');
      assert.equal(pricing.discountPercent, 15);
      assert.equal(pricing.total, total);
      assert.equal(pricing.total, discountedTotal(subtotal, 15));
    }
  }
});

test('fuera de fecha: precio de lista, sin campaña', () => {
  for (const now of [ANTES, FIN, bo('2027-01-05T12:00:00')]) {
    assert.deepEqual(campaignPricing(210, now), { campaign: null, discountPercent: 0, total: 210 });
    assert.equal(publicCampaign(now), null);
  }
});

test('el total se redondea a centavos', () => {
  assert.equal(campaignPricing(99.99, INICIO).total, 84.99);
});

test('la página recibe la campaña vigente con sus fechas', () => {
  assert.deepEqual(publicCampaign(INICIO), { key: 'nav', name: 'Navidad', percent: 15, dates_label: 'del 20 al 23 de diciembre', self_serve_only: false, ends_at: Date.parse('2026-12-24T04:00:00Z') });
});

test('Año Nuevo: 20 % del 26 al 30 de diciembre, hora de Bolivia', () => {
  const at = (iso) => Date.parse(iso);
  assert.equal(campaignPricing(1000, at('2026-12-25T23:59:59-04:00')).campaign, null);
  assert.equal(campaignPricing(1000, at('2026-12-26T00:00:00-04:00')).total, 800);
  assert.equal(campaignPricing(1000, at('2026-12-30T23:59:59-04:00')).total, 800);
  assert.equal(campaignPricing(1000, at('2026-12-31T00:00:00-04:00')).total, 1000);
  assert.deepEqual(publicCampaign(at('2026-12-28T12:00:00-04:00')), { key: 'anio', name: 'Año Nuevo', percent: 20, dates_label: 'del 26 al 30 de diciembre', self_serve_only: true, ends_at: Date.parse('2026-12-31T04:00:00Z') });
});
