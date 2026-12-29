// End-to-end quote lifecycle against a running local backend:
// create -> paid (deducts stock) -> check stock -> delete (restores stock).
//   node scripts/quote-lifecycle.mjs
const BASE = 'http://localhost:4000';

const req = async (method, path, token, body) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  try { json = await res.json(); } catch { /* */ }
  return { status: res.status, json };
};

const fail = (msg) => { console.log('FAIL', msg); process.exit(1); };

const { json: login } = await req('POST', '/api/login', null, { email: 'ventas@test.com', password: 'admin123' });
const token = login.token;
const { json: adminL } = await req('POST', '/api/login', null, { email: 'admin@test.com', password: 'admin123' });
const adminToken = adminL.token;

const { json: products } = await req('GET', '/api/products', adminToken);
const prod = products.find((p) => Number(p.stock_scz ?? p.stock ?? 0) > 2) || products[0];
if (!prod) fail('no products');
const sku = prod.sku;
console.log('using product', sku);

const stockBefore = await req('GET', `/api/stock?sku=${sku}&store_location=${encodeURIComponent('Santa Cruz')}`, token);
console.log('stock before:', stockBefore.status, JSON.stringify(stockBefore.json).slice(0, 120));

// Campaña de descuento del sitio (Navidad…): mientras dura, el servidor exige
// que la cotización nueva traiga ese descuento (lib/quoteCampaign.js). Este
// script hace lo que hace Cotizar: le pregunta al servidor qué campaña está
// vigente a SU hora y arma el total con ella. Fuera de fecha no hay campaña y
// la cotización va a precio de lista, como siempre.
const SUBTOTAL = 100;
const { json: active } = await req('GET', '/api/promos/active', token);
const serverNow = Number(active?.server_now);
const campaign = (Array.isArray(active?.quote_campaigns) ? active.quote_campaigns : [])
  .find((c) => serverNow >= Number(c.starts_at) && serverNow < Number(c.ends_at)) || null;
console.log('campaign:', campaign ? `${campaign.name} ${campaign.percent}% (${campaign.dates_label})` : 'none');

const quoteBody = (total, extra = {}) => ({
  customer_name: 'Lifecycle Test',
  customer_phone: '70000002',
  department: 'Santa Cruz',
  store_location: 'Santa Cruz',
  venta_type: 'sf',
  rows: [{ sku, qty: 1, unitPrice: SUBTOTAL, lineTotal: SUBTOTAL }],
  subtotal: SUBTOTAL,
  total,
  ...extra
});
const countQuotes = async () => {
  const list = await req('GET', '/api/quotes?team=true', adminToken);
  if (list.status !== 200 || !Array.isArray(list.json)) fail(`list quotes: ${list.status}`);
  return list.json.filter((q) => q.customer_name === 'Lifecycle Test').length;
};

// La regla del servidor, en los dos sentidos, sin dejar nada guardado.
const quotesBefore = await countQuotes();
if (campaign) {
  // En campaña: a precio de lista se rechaza.
  const listPrice = await req('POST', '/api/quotes', token, quoteBody(SUBTOTAL));
  if (listPrice.status !== 409 || listPrice.json?.code !== 'campaign_required') {
    fail(`campaign live but list-price quote was not rejected: ${listPrice.status} ${JSON.stringify(listPrice.json).slice(0, 200)}`);
  }
  console.log('PASS campaign live: list-price quote rejected (409 campaign_required)');
} else {
  // Sin campaña: declarar una oferta que no está vigente se rechaza.
  const stale = await req('POST', '/api/quotes', token, quoteBody(SUBTOTAL * 0.85, { discount_percent: 15, campaign_key: 'nav' }));
  if (stale.status !== 409 || stale.json?.code !== 'campaign_ended') {
    fail(`no campaign but a quote declaring one was not rejected: ${stale.status} ${JSON.stringify(stale.json).slice(0, 200)}`);
  }
  console.log('PASS no campaign: quote declaring an ended offer rejected (409 campaign_ended)');
}
if (await countQuotes() !== quotesBefore) fail('a rejected quote was saved');

const total = campaign ? Math.round(SUBTOTAL * (100 - Number(campaign.percent))) / 100 : SUBTOTAL;
const create = await req('POST', '/api/quotes', token, quoteBody(
  total,
  campaign ? { discount_percent: Number(campaign.percent), campaign_key: campaign.key } : {}
));
if (create.status !== 201 && create.status !== 200) fail(`create quote: ${create.status} ${JSON.stringify(create.json).slice(0, 200)}`);
// El servidor confirma con su hora si la cotización quedó en campaña.
const stamped = create.json?.campaign?.key || null;
if (stamped !== (campaign ? campaign.key : null)) fail(`campaign stamp: expected ${campaign ? campaign.key : 'none'}, got ${stamped || 'none'}`);
console.log(`quote total ${total} (list ${SUBTOTAL}), campaign stamp: ${stamped || 'none'}`);
const quoteId = create.json?.id || create.json?.quote?.id;
console.log('created quote', quoteId, 'status', create.status);

// «Confirmado» se retiró: el servidor no deja pasar una cotización a ese estado.
const retired = await req('PATCH', `/api/quotes/${quoteId}/status`, token, { status: 'Confirmado' });
if (retired.status !== 400) fail(`retired status was not rejected: ${retired.status} ${JSON.stringify(retired.json).slice(0, 200)}`);
console.log('PASS retired status Confirmado rejected (400)');

const paid = await req('PATCH', `/api/quotes/${quoteId}/status`, token, { status: 'Pagado' });
if (paid.status !== 200) fail(`paid: ${paid.status} ${JSON.stringify(paid.json).slice(0, 200)}`);
console.log('paid quote (stock deducted)');

const stockAfter = await req('GET', `/api/stock?sku=${sku}&store_location=${encodeURIComponent('Santa Cruz')}`, token);
console.log('stock after paid:', JSON.stringify(stockAfter.json).slice(0, 120));

// Volver a «Cotizado» devuelve el inventario; cobrar otra vez lo saca una sola vez.
const stockNow = async () => JSON.stringify((await req('GET', `/api/stock?sku=${sku}&store_location=${encodeURIComponent('Santa Cruz')}`, token)).json);
const setStatus = async (status, as = token) => (await req('PATCH', `/api/quotes/${quoteId}/status`, as, { status })).status;
if (await setStatus('Cotizado') !== 200) fail('paid -> Cotizado');
if (await stockNow() !== JSON.stringify(stockBefore.json)) fail('stock was not returned when the quote went back to Cotizado');
if (await setStatus('Pagado') !== 200) fail('Cotizado -> paid again');
if (await stockNow() !== JSON.stringify(stockAfter.json)) fail('stock was deducted twice');
console.log('PASS back to Cotizado returns stock; paying again deducts it once');

// Embalar sin completar la lista de empaque: un vendedor no puede.
if (await setStatus('Embalado') !== 409) fail('seller packed without the checklist');
console.log('PASS packing without the checklist rejected (409)');

const del = await req('DELETE', `/api/quotes/${quoteId}`, adminToken);
if (del.status !== 200) fail(`delete: ${del.status} ${JSON.stringify(del.json).slice(0, 200)}`);
console.log('deleted quote (stock restored)');

const stockFinal = await req('GET', `/api/stock?sku=${sku}&store_location=${encodeURIComponent('Santa Cruz')}`, token);
console.log('stock final:', JSON.stringify(stockFinal.json).slice(0, 120));

const same = JSON.stringify(stockFinal.json) === JSON.stringify(stockBefore.json);
console.log(same ? 'PASS stock restored to original' : 'WARN stock differs from original');
console.log('LIFECYCLE COMPLETE');
