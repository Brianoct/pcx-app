const test = require('node:test');
const assert = require('node:assert/strict');
const { cachedSiteStats, statsCache, STATS_TTL_MS } = require('../routes/siteStats');

// La tarjeta «Visitantes del sitio» no debe relanzar el cálculo entero con
// cada pedido: comparte el que está en curso y guarda el resultado unos minutos.
const deferred = () => { let resolve; let reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('dos pedidos iguales a la vez comparten un solo cálculo', async () => {
  statsCache.clear();
  let runs = 0;
  const gate = deferred();
  const compute = () => { runs += 1; return gate.promise; };
  const first = cachedSiteStats(14, { compute });
  const second = cachedSiteStats(14, { compute });
  gate.resolve({ visitors: 5 });
  assert.deepEqual(await first, { visitors: 5 });
  assert.deepEqual(await second, { visitors: 5 });
  assert.equal(runs, 1);
});

test('el resultado se reutiliza hasta que vence y cada periodo va aparte', async () => {
  statsCache.clear();
  let runs = 0;
  const compute = async (span) => { runs += 1; return { days: span }; };
  const t0 = Date.now();
  assert.deepEqual(await cachedSiteStats(7, { compute, now: t0 }), { days: 7 });
  assert.deepEqual(await cachedSiteStats(7, { compute, now: t0 + STATS_TTL_MS - 2000 }), { days: 7 });
  assert.equal(runs, 1);
  assert.deepEqual(await cachedSiteStats(30, { compute, now: t0 }), { days: 30 });
  assert.equal(runs, 2);
  await cachedSiteStats(7, { compute, now: Date.now() + STATS_TTL_MS + 1000 });
  assert.equal(runs, 3);
});

test('un cálculo que falla no queda guardado', async () => {
  statsCache.clear();
  let runs = 0;
  const compute = async () => { runs += 1; if (runs === 1) throw new Error('tardó demasiado'); return { visitors: 1 }; };
  await assert.rejects(cachedSiteStats(14, { compute }), /tardó demasiado/);
  assert.deepEqual(await cachedSiteStats(14, { compute }), { visitors: 1 });
  assert.equal(runs, 2);
});

test('un periodo desconocido usa 14 días', async () => {
  statsCache.clear();
  assert.deepEqual(await cachedSiteStats('abc', { compute: async (span) => ({ days: span }) }), { days: 14 });
});

test('la vista de Bolivia y la de todos los países se guardan por separado', async () => {
  statsCache.clear();
  const seen = [];
  const compute = async (span, scope) => { seen.push(scope); return { scope }; };
  assert.deepEqual(await cachedSiteStats(14, { compute }), { scope: 'bolivia' });
  assert.deepEqual(await cachedSiteStats(14, { compute, scope: 'all' }), { scope: 'all' });
  assert.deepEqual(await cachedSiteStats(14, { compute, scope: 'cualquier cosa' }), { scope: 'bolivia' });
  assert.deepEqual(seen, ['bolivia', 'all']);
});
