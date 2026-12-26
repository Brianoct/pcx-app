const test = require('node:test');
const assert = require('node:assert/strict');
const { CAMPAIGN_TOOL, REPLACED_PROMO_TOOLS, campaignApplied, couponBeatsCampaign, quoteCampaignsPayload, resolveQuoteCampaign, syncCampaignStampOnEdit } = require('../lib/quoteCampaign');
const { SITE_CAMPAIGNS, activeSiteCampaign } = require('../lib/siteCampaign');
const { applyPromosToNewQuote } = require('../lib/promos');
const { beginQuoteSave, getQuoteSaveIdempotencyCacheKey, quoteSaveIdempotencyCache, QUOTE_SAVE_IDEMPOTENCY_TTL_MS } = require('../lib/quotes');

// Hora de Bolivia (UTC−4). La oferta: del 20 al 23 de diciembre inclusive.
const bo = (text) => Date.parse(`${text}-04:00`);
const ANTES = bo('2026-12-19T23:59:59');
const INICIO = bo('2026-12-20T00:00:00');
const EN_FECHA = bo('2026-12-21T15:00:00');
const ULTIMO_SEGUNDO = bo('2026-12-23T23:59:59');
const FIN = bo('2026-12-24T00:00:00');

const code = (fn) => { try { fn(); } catch (err) { return { status: err.statusCode, code: err.code, message: err.message }; } return null; };

test('usa la misma campaña del sitio: mismas fechas y porcentaje', () => {
  const payload = quoteCampaignsPayload(EN_FECHA);
  assert.equal(payload.server_now, EN_FECHA);
  assert.deepEqual(payload.quote_campaigns, SITE_CAMPAIGNS.filter((c) => !c.selfServeOnly).map((c) => ({
    key: c.key, name: c.name, percent: c.percent, starts_at: c.startsAt, ends_at: c.endsAt, dates_label: c.datesLabel, replaced_tools: REPLACED_PROMO_TOOLS
  })));
  assert.equal(payload.quote_campaigns[0].percent, 15);
});

test('fuera de fecha no actúa: cualquier total pasa igual que siempre', () => {
  for (const now of [ANTES, FIN, bo('2026-12-10T12:00:00'), bo('2026-12-25T12:00:00'), bo('2027-01-05T12:00:00')]) {
    assert.equal(activeSiteCampaign(now), null);
    assert.equal(resolveQuoteCampaign({ now, subtotal: 1000, total: 1000 }), null);
    assert.equal(resolveQuoteCampaign({ now, subtotal: 1000, total: 700 }), null);
  }
});

test('bordes: vale desde las 00:00 del 20 hasta las 23:59:59 del 23', () => {
  assert.equal(resolveQuoteCampaign({ now: ANTES, subtotal: 1000, total: 1000 }), null);
  assert.equal(resolveQuoteCampaign({ now: INICIO, subtotal: 1000, total: 850 }).campaign.key, 'nav');
  assert.equal(resolveQuoteCampaign({ now: ULTIMO_SEGUNDO, subtotal: 1000, total: 850 }).campaign.key, 'nav');
  assert.equal(resolveQuoteCampaign({ now: FIN, subtotal: 1000, total: 1000 }), null);
});

test('en fecha: con el 15% pasa y devuelve el sello para la proforma', () => {
  const result = resolveQuoteCampaign({ now: EN_FECHA, subtotal: 1000, total: 850, declaredKey: 'nav' });
  assert.deepEqual(result.stamp, { tool: CAMPAIGN_TOOL, key: 'nav', name: 'Navidad', discount_percent: 15, dates_label: 'del 20 al 23 de diciembre', leads: true });
  assert.equal(result.leads, true);
  assert.equal(result.discountPercent, 15);
});

test('en fecha: sin el descuento (pantalla sin recargar) se rechaza con un texto claro', () => {
  const err = code(() => resolveQuoteCampaign({ now: EN_FECHA, subtotal: 1000, total: 1000 }));
  assert.equal(err.status, 409);
  assert.equal(err.code, 'campaign_required');
  assert.match(err.message, /Navidad: 15%.*recarga la página/);
  // Un descuento menor tampoco alcanza.
  assert.equal(code(() => resolveQuoteCampaign({ now: EN_FECHA, subtotal: 1000, total: 900 })).code, 'campaign_required');
});

test('no se suma: un descuento mayor reemplaza al de la campaña y pasa', () => {
  assert.ok(resolveQuoteCampaign({ now: EN_FECHA, subtotal: 1000, total: 800 }));
  assert.ok(resolveQuoteCampaign({ now: EN_FECHA, subtotal: 1000, total: 0 }));
});

test('el envío local no cuenta como producto', () => {
  // 1000 − 15% = 850, más 25 de envío.
  assert.ok(resolveQuoteCampaign({ now: EN_FECHA, subtotal: 1000, total: 875, deliveryFee: 25 }));
  // Sin descuento, el envío no lo disimula.
  assert.equal(code(() => resolveQuoteCampaign({ now: EN_FECHA, subtotal: 1000, total: 1025, deliveryFee: 25 })).code, 'campaign_required');
  // Y tampoco deja pasar un descuento a medias.
  assert.equal(code(() => resolveQuoteCampaign({ now: EN_FECHA, subtotal: 1000, total: 875 })).code, 'campaign_required');
});

test('centavos: tolera el redondeo del navegador, no un centavo de más', () => {
  // 82.33 × 0.85 = 69.9805 → 69.98
  assert.ok(resolveQuoteCampaign({ now: EN_FECHA, subtotal: 82.33, total: 69.9805 }));
  assert.ok(resolveQuoteCampaign({ now: EN_FECHA, subtotal: 82.33, total: 69.98 }));
  assert.ok(resolveQuoteCampaign({ now: EN_FECHA, subtotal: 82.33, total: 69.99 }));
  assert.equal(code(() => resolveQuoteCampaign({ now: EN_FECHA, subtotal: 82.33, total: 70.05 })).code, 'campaign_required');
});

test('la pantalla aplicó la oferta pero ya terminó: se rechaza, no se guarda como si nada', () => {
  const err = code(() => resolveQuoteCampaign({ now: FIN, subtotal: 1000, total: 850, declaredKey: 'nav' }));
  assert.equal(err.status, 409);
  assert.equal(err.code, 'campaign_ended');
  // Sin declarar campaña, un 15% negociado a mano fuera de fecha sigue siendo válido.
  assert.equal(resolveQuoteCampaign({ now: FIN, subtotal: 1000, total: 850 }), null);
});

test('cupón personal: solo se canjea si supera a la campaña', () => {
  const campaign = activeSiteCampaign(EN_FECHA);
  assert.equal(couponBeatsCampaign(10, campaign), false);
  assert.equal(couponBeatsCampaign(15, campaign), false);
  assert.equal(couponBeatsCampaign(20, campaign), true);
  // Fuera de fecha, cualquier cupón se canjea como siempre.
  assert.equal(couponBeatsCampaign(5, null), true);
});

test('quién manda: un descuento negociado apenas mayor (15.01–15.49%) no se guarda ni se rotula como Navidad', () => {
  // Cotizar redondea el % a entero antes de mandarlo: llega 15 con un total de 15.3%.
  for (const pct of [15.01, 15.3, 15.49, 20]) {
    const total = 982.33 * (1 - pct / 100);
    const r = resolveQuoteCampaign({ now: EN_FECHA, subtotal: 982.33, total, declaredKey: 'nav' });
    assert.equal(r.leads, false, `${pct}%`);
    assert.equal(r.stamp.leads, false);
    // El % guardado es el real, con 4 decimales; total y subtotal no se tocan.
    assert.ok(Math.abs(r.discountPercent - pct) < 0.0001, `${pct}% → ${r.discountPercent}`);
  }
  // El 15% de la campaña, redondeado o sin redondear por el navegador: manda ella y se guarda 15.
  for (const total of [834.9805, 834.98, 834.99]) {
    const r = resolveQuoteCampaign({ now: EN_FECHA, subtotal: 982.33, total });
    assert.equal(r.leads, true); assert.equal(r.discountPercent, 15);
  }
  // Con envío local la cuenta es sobre los productos.
  const withFee = resolveQuoteCampaign({ now: EN_FECHA, subtotal: 1000, total: 847 + 25, deliveryFee: 25 });
  assert.equal(withFee.leads, false); assert.equal(withFee.discountPercent, 15.3);
});

test('editar: conserva el sello si sigue el descuento, lo quita si se bajó, nunca lo agrega', () => {
  const stamp = { tool: CAMPAIGN_TOOL, key: 'nav', name: 'Navidad', discount_percent: 15, leads: true };
  const sorteo = { tool: 'sorteo', code: 'PCX-ABCDE' };
  // Mismo descuento con más productos: nada que cambiar.
  assert.equal(syncCampaignStampOnEdit([stamp, sorteo], { subtotal: 2000, total: 1700 }), null);
  // Con envío local.
  assert.equal(syncCampaignStampOnEdit([stamp], { subtotal: 1000, total: 875, deliveryFee: 25 }), null);
  // Lo subieron a 20%: sigue sellada, pero ya no manda la campaña.
  assert.deepEqual(syncCampaignStampOnEdit([stamp, sorteo], { subtotal: 1000, total: 800 }), [{ ...stamp, leads: false }, sorteo]);
  // Nació con 20% negociado (la oferta no fue la aplicada) y después la editan
  // justo a 15% — durante o pasada la oferta, la edición no mira el reloj—:
  // NO pasa a ser venta de la campaña.
  const elegible = { ...stamp, leads: false };
  assert.equal(syncCampaignStampOnEdit([elegible, sorteo], { subtotal: 1000, total: 850 }), null);
  assert.equal(campaignApplied([elegible, sorteo]), false);
  assert.equal(campaignApplied([stamp]), true);
  assert.equal(campaignApplied([sorteo]), false);
  assert.equal(campaignApplied(null), false);
  // Tampoco vuelve una que sí fue de campaña, la subieron a 20% y la bajaron otra vez.
  const subida = syncCampaignStampOnEdit([stamp], { subtotal: 1000, total: 800 });
  assert.equal(syncCampaignStampOnEdit(subida, { subtotal: 1000, total: 850 }), null);
  assert.equal(campaignApplied(subida), false);
  // Elegible bajada a 10%: el sello se va.
  assert.deepEqual(syncCampaignStampOnEdit([elegible, sorteo], { subtotal: 1000, total: 900 }), [sorteo]);
  // Sello sin `leads` (no se sabe si se aplicó): no se le inventa.
  const { leads: _sinLeads, ...sinLeads } = stamp;
  assert.equal(syncCampaignStampOnEdit([sinLeads], { subtotal: 1000, total: 850 }), null);
  assert.equal(campaignApplied([sinLeads]), false);
  // Lo bajaron a 10%: el sello se va y lo demás queda.
  assert.deepEqual(syncCampaignStampOnEdit([stamp, sorteo], { subtotal: 1000, total: 900 }), [sorteo]);
  // Cotización sin sello (anterior a la oferta): no se toca, tenga el descuento que tenga.
  assert.equal(syncCampaignStampOnEdit([sorteo], { subtotal: 1000, total: 850 }), null);
  assert.equal(syncCampaignStampOnEdit(null, { subtotal: 1000, total: 850 }), null);
  assert.equal(syncCampaignStampOnEdit([], { subtotal: 1000, total: 1000 }), null);
});

// ── Idempotencia: se mira ANTES que la campaña ──
// Simula la ruta: `save` arranca el guardado y, si es nuevo, lo da por guardado.
const saveOnce = ({ userId = 7, key, now, subtotal = 1000, total, declaredKey = null }) => {
  const cacheKey = getQuoteSaveIdempotencyCacheKey(userId, key);
  const started = beginQuoteSave(cacheKey, () => resolveQuoteCampaign({ now, subtotal, total, declaredKey }));
  if (started.busy || started.duplicate) return started;
  const body = { id: 900 + quoteSaveIdempotencyCache.size, campaign: started.value ? started.value.stamp : null };
  if (cacheKey) quoteSaveIdempotencyCache.set(cacheKey, { inFlight: false, statusCode: 201, response: body, expiresAt: Date.now() + QUOTE_SAVE_IDEMPOTENCY_TTL_MS });
  return { saved: body };
};

test('idempotencia, fin de la oferta: guardada el 23 y reintentada el 24 con la misma llave devuelve la misma cotización', () => {
  quoteSaveIdempotencyCache.clear();
  const first = saveOnce({ key: 'k-fin', now: ULTIMO_SEGUNDO, total: 850, declaredKey: 'nav' });
  assert.equal(first.saved.campaign.key, 'nav');
  // Se perdió la respuesta; el reintento llega pasada la medianoche.
  const retry = saveOnce({ key: 'k-fin', now: FIN, total: 850, declaredKey: 'nav' });
  assert.deepEqual(retry.duplicate, { statusCode: 201, body: { ...first.saved, duplicate: true } });
  // Sin la llave (o con otra) es una cotización nueva y la regla sí aplica.
  assert.equal(code(() => saveOnce({ key: 'otra', now: FIN, total: 850, declaredKey: 'nav' })).code, 'campaign_ended');
  assert.equal(code(() => saveOnce({ key: '', now: FIN, total: 850, declaredKey: 'nav' })).code, 'campaign_ended');
});

test('idempotencia, inicio de la oferta: guardada el 19 a precio de lista y reintentada el 20 devuelve la misma cotización', () => {
  quoteSaveIdempotencyCache.clear();
  const first = saveOnce({ key: 'k-inicio', now: ANTES, total: 1000 });
  assert.equal(first.saved.campaign, null);
  const retry = saveOnce({ key: 'k-inicio', now: INICIO, total: 1000 });
  assert.deepEqual(retry.duplicate, { statusCode: 201, body: { ...first.saved, duplicate: true } });
  assert.equal(code(() => saveOnce({ key: 'nueva', now: INICIO, total: 1000 })).code, 'campaign_required');
});

test('idempotencia: aislada por usuario; un rechazo no reserva la llave; en curso sigue respondiendo ocupado', () => {
  quoteSaveIdempotencyCache.clear();
  saveOnce({ userId: 7, key: 'compartida', now: ULTIMO_SEGUNDO, total: 850, declaredKey: 'nav' });
  // Otro usuario con la MISMA llave no recibe la cotización del primero: se valida como nueva.
  assert.equal(code(() => saveOnce({ userId: 8, key: 'compartida', now: FIN, total: 850, declaredKey: 'nav' })).code, 'campaign_ended');
  assert.equal(quoteSaveIdempotencyCache.has('8:compartida'), false);
  // Tras el rechazo, la misma llave sirve para guardar ya corregida.
  const fixed = saveOnce({ userId: 8, key: 'compartida', now: FIN, total: 1000 });
  assert.equal(fixed.saved.campaign, null);
  // Mientras una solicitud está en curso, su reintento no pasa (ni valida ni guarda dos veces).
  const key = getQuoteSaveIdempotencyCacheKey(9, 'en-curso');
  assert.deepEqual(beginQuoteSave(key, () => 'x'), { value: 'x' });
  let ran = false;
  assert.deepEqual(beginQuoteSave(key, () => { ran = true; }), { busy: true });
  assert.equal(ran, false);
  quoteSaveIdempotencyCache.clear();
});

test('idempotencia fuera de campaña: igual que siempre', () => {
  quoteSaveIdempotencyCache.clear();
  const now = bo('2026-12-10T12:00:00');
  const first = saveOnce({ key: 'normal', now, total: 1000 });
  assert.deepEqual(saveOnce({ key: 'normal', now, total: 1000 }).duplicate, { statusCode: 201, body: { ...first.saved, duplicate: true } });
  // Sin llave no hay memoria: cada solicitud es nueva.
  assert.ok(saveOnce({ key: '', now, total: 1000 }).saved);
  assert.equal(quoteSaveIdempotencyCache.size, 1);
  quoteSaveIdempotencyCache.clear();
});

// Motor de promos con una base de mentira: solo responde la lista de activas.
const promoClient = (tools) => ({
  query: async (sql) => {
    if (String(sql).includes('FROM promo_tools')) return { rows: tools, rowCount: tools.length };
    if (String(sql).includes('FROM products')) return { rows: [{ sku: 'G05C' }], rowCount: 1 };
    throw new Error(`consulta inesperada: ${String(sql).slice(0, 60)}`);
  }
});
const TOOLS = [
  { id: 1, tool: 'envio_gratis', name: 'Envío gratis', ends_on: null, config: { min_total: 0 } },
  { id: 2, tool: 'regalo', name: 'Regalo de diciembre', ends_on: null, config: { min_total: 0, gift_items: [{ sku: 'G05C', qty: 1 }] } },
  { id: 3, tool: 'descuento_accesorios', name: 'Accesorios 10%', ends_on: null, config: { discount_percent: 10 } }
];
const base = { quoteId: 1, total: 850, status: 'Cotizado', customerPhone: '70000000', customerName: 'Ana', hasGift: true, lineItems: [{ sku: 'G05C', lineTotal: 100 }], giftItems: [{ sku: 'G05C', qty: 1 }] };
const replacedBy = { name: 'Navidad', tools: REPLACED_PROMO_TOOLS };

test('promos: en campaña el regalo y el descuento en accesorios marcados se rechazan', async () => {
  for (const id of [2, 3]) {
    await assert.rejects(
      applyPromosToNewQuote(promoClient(TOOLS), { ...base, selectedPromoIds: [id], replacedBy }),
      (err) => err.statusCode === 409 && /no se suma con Navidad/.test(err.message)
    );
  }
  // Las que no dan descuento ni regalo siguen viajando.
  const ok = await applyPromosToNewQuote(promoClient(TOOLS), { ...base, selectedPromoIds: [1], replacedBy });
  assert.deepEqual(ok.map((p) => p.tool), ['envio_gratis']);
});

test('promos: cliente legacy (todas las que califican) en campaña deja fuera las reemplazadas', async () => {
  const snapshot = await applyPromosToNewQuote(promoClient(TOOLS), { ...base, replacedBy });
  assert.deepEqual(snapshot.map((p) => p.tool), ['envio_gratis']);
});

test('promos: fuera de campaña todo sigue igual', async () => {
  // El motor recorre las promos en el orden de la consulta (ORDER BY id), no
  // por tipo: así sale impreso en la proforma, antes y después de este cambio.
  const all = await applyPromosToNewQuote(promoClient(TOOLS), { ...base });
  assert.deepEqual(all.map((p) => p.tool), ['envio_gratis', 'regalo', 'descuento_accesorios']);
  const picked = await applyPromosToNewQuote(promoClient(TOOLS), { ...base, selectedPromoIds: [3, 2] });
  assert.deepEqual(picked.map((p) => p.tool), ['regalo', 'descuento_accesorios']);
  // Y `replacedBy: null` (lo que manda la ruta fuera de fecha) es lo mismo que no mandarlo.
  assert.deepEqual(await applyPromosToNewQuote(promoClient(TOOLS), { ...base, replacedBy: null }), all);
});

test('Año Nuevo es solo para pedidos en línea: en Cotizar no se aplica ni se exige', () => {
  const now = bo('2026-12-28T12:00:00');
  assert.equal(activeSiteCampaign(now).key, 'anio');
  assert.equal(quoteCampaignsPayload(now).quote_campaigns.some((c) => c.key === 'anio'), false);
  // Una cotización del equipo sin descuento se guarda sin problema.
  assert.equal(resolveQuoteCampaign({ now, subtotal: 1000, total: 1000 }), null);
  // Con descuento negociado tampoco lleva sello de campaña.
  assert.equal(resolveQuoteCampaign({ now, subtotal: 1000, total: 900 }), null);
  // Una pantalla vieja que todavía declara la oferta recibe el aviso para recalcular.
  assert.equal(code(() => resolveQuoteCampaign({ now, subtotal: 1000, total: 800, declaredKey: 'anio' })).code, 'campaign_ended');
});
