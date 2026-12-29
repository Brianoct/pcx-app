const test = require('node:test');
const assert = require('node:assert/strict');
const { asPlan, boliviaDate, campaignChecks, canPublish, datesLabel, discountsCollide, phaseOf, suggestedTasks, toDiscountCampaign } = require('../lib/campaignPlan');
const { SITE_CAMPAIGNS, activeSiteCampaign, campaignPricing } = require('../lib/siteCampaign');
const { quoteCampaignsPayload, resolveQuoteCampaign } = require('../lib/quoteCampaign');

const today = '2027-01-10';
const campaign = (extra = {}) => ({
  id: 7, name: 'Vuelta al taller', kind: 'campana', status: 'borrador', start_date: '2027-02-01', end_date: '2027-02-07',
  discount_percent: 15, discount_scope: 'todos', seller_note: 'Guion', ...extra
});
const at = (text) => Date.parse(`${text}-04:00`);
const levels = (checks, level) => checks.filter((c) => c.level === level).map((c) => c.key);

test('el rótulo de fechas se lee natural', () => {
  assert.equal(datesLabel('2027-02-01', '2027-02-07'), 'del 1 al 7 de febrero');
  assert.equal(datesLabel('2027-01-28', '2027-02-03'), 'del 28 de enero al 3 de febrero');
  assert.equal(datesLabel('2027-02-14', '2027-02-14'), 'el 14 de febrero');
});

test('la campaña pasa sola de programada a en curso y a terminada', () => {
  const on = campaign({ status: 'anunciada' });
  assert.equal(phaseOf(campaign(), today), 'preparacion');
  assert.equal(phaseOf(on, '2027-01-31'), 'programada');
  assert.equal(phaseOf(on, '2027-02-01'), 'en_curso');
  assert.equal(phaseOf(on, '2027-02-07'), 'en_curso');
  assert.equal(phaseOf(on, '2027-02-08'), 'terminada');
  assert.equal(phaseOf(campaign({ status: 'finalizada' }), '2027-02-02'), 'terminada');
});

test('un descuento programado empieza y termina a medianoche de Bolivia', () => {
  const list = [...SITE_CAMPAIGNS, toDiscountCampaign(campaign())];
  assert.equal(activeSiteCampaign(at('2027-01-31T23:59:59'), list), null);
  assert.equal(activeSiteCampaign(at('2027-02-01T00:00:00'), list).key, 'c7');
  assert.equal(activeSiteCampaign(at('2027-02-07T23:59:59'), list).percent, 15);
  assert.equal(activeSiteCampaign(at('2027-02-08T00:00:00'), list), null);
  assert.equal(campaignPricing(200, at('2027-02-03T10:00:00'), list).total, 170);
});

test('el alcance decide quién lo recibe: sitio, equipo o los dos', () => {
  const now = at('2027-02-03T10:00:00');
  const site = [toDiscountCampaign(campaign({ discount_scope: 'sitio' }))];
  const team = [toDiscountCampaign(campaign({ discount_scope: 'equipo' }))];
  assert.equal(campaignPricing(100, now, site).total, 85);
  assert.equal(resolveQuoteCampaign({ now, subtotal: 100, total: 100, campaigns: site }), null);
  assert.deepEqual(quoteCampaignsPayload(now, site).quote_campaigns, []);
  assert.equal(campaignPricing(100, now, team).total, 100);
  assert.equal(resolveQuoteCampaign({ now, subtotal: 100, total: 85, campaigns: team }).stamp.key, 'c7');
  assert.throws(() => resolveQuoteCampaign({ now, subtotal: 100, total: 100, campaigns: team }), (err) => err.code === 'campaign_required');
});

test('dos descuentos no se pisan si tocan a la misma venta', () => {
  const base = { scope: 'todos', start_date: '2027-02-01', end_date: '2027-02-07' };
  assert.equal(discountsCollide(base, { scope: 'sitio', start_date: '2027-02-07', end_date: '2027-02-10' }), true);
  assert.equal(discountsCollide(base, { scope: 'todos', start_date: '2027-02-08', end_date: '2027-02-10' }), false);
  assert.equal(discountsCollide({ ...base, scope: 'equipo' }, { ...base, scope: 'sitio' }), false);
  const others = [asPlan(toDiscountCampaign(campaign({ id: 9, name: 'Otra', start_date: '2027-02-05', end_date: '2027-02-12' })))];
  assert.equal(others[0].end_date, '2027-02-12');
  assert.deepEqual(levels(campaignChecks(campaign(), { others, today }), 'block'), ['cruce']);
  // Las fechas de Año Nuevo escritas en el código también cuentan.
  const builtIn = SITE_CAMPAIGNS.map(asPlan);
  assert.equal(builtIn[1].start_date, '2026-12-26');
  assert.equal(builtIn[1].end_date, '2026-12-30');
});

test('la revisión frena lo que no se suma y avisa lo que falta', () => {
  const gift = { id: 1, tool: 'regalo', name: 'Kit de ganchos', config: { gift_limit: 20, gift_items: [{ sku: 'G05C', name: 'Gancho 5 cm', qty: 2 }] } };
  const both = campaignChecks(campaign({ seller_note: '' }), { promos: [gift], stock: { G05C: 12 }, tasks: [], today });
  assert.deepEqual(levels(both, 'block'), ['no-suma']);
  assert.deepEqual(levels(both, 'warn'), ['regalo-G05C', 'guion', 'tareas']);
  // Solo para el sitio, el equipo sí puede ofrecer el regalo.
  assert.deepEqual(levels(campaignChecks(campaign({ discount_scope: 'sitio' }), { promos: [gift], stock: { G05C: 90 }, tasks: [{ done: true }], today }), 'block'), []);
  assert.deepEqual(levels(campaignChecks(campaign({ start_date: '2027-01-01', end_date: '2027-01-05' }), { tasks: [{ done: true }], today }), 'block'), ['fechas']);
  const empty = campaignChecks(campaign({ discount_percent: null }), { tasks: [{ done: false, due_date: '2027-01-09' }], today });
  assert.deepEqual(levels(empty, 'warn'), ['oferta', 'atrasadas']);
  const combo = campaignChecks(campaign(), { combos: [{ id: 3, name: 'Taller', items: [{ sku: 'A', quantity: 2 }, { sku: 'B', quantity: 1 }] }], stock: { A: 5, B: 40 }, tasks: [{ done: true }], losing: ['Repisa'], today });
  assert.deepEqual(levels(combo, 'warn'), ['perdida', 'combo-3']);
});

test('un descuento en todo lo programa solo Admin', () => {
  assert.equal(canPublish('Admin', campaign()), true);
  assert.equal(canPublish('Marketing Lider', campaign()), false);
  assert.equal(canPublish('Marketing Lider', campaign({ discount_percent: null })), true);
  assert.equal(canPublish('Marketing', campaign({ discount_percent: null })), false);
  assert.equal(canPublish('Ventas', campaign({ discount_percent: null })), false);
});

test('el plan sugerido cuenta hacia atrás y nunca vence en el pasado', () => {
  const plan = suggestedTasks({ campaign: campaign(), today });
  assert.equal(plan[0].due_date, '2027-01-11');
  assert.ok(plan.every((task) => task.due_date >= today));
  assert.equal(plan.find((task) => task.title.startsWith('Ofrecer')).due_date, '2027-02-01');
  assert.equal(plan.at(-1).due_date, '2027-02-10');
  const late = suggestedTasks({ campaign: campaign({ start_date: '2027-01-12' }), today });
  assert.equal(late[0].due_date, today);
  assert.equal(suggestedTasks({ campaign: campaign({ kind: 'live' }), today }).length, 6);
});

test('el día de Bolivia cambia a las 04:00 UTC', () => {
  assert.equal(boliviaDate(Date.parse('2027-01-10T03:59:00Z')), '2027-01-09');
  assert.equal(boliviaDate(Date.parse('2027-01-10T04:00:00Z')), '2027-01-10');
});
