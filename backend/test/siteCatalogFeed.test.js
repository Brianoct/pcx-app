const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCatalogFeed, sizeLabel } = require('../lib/siteCatalogFeed');

const products = [
  { sku: 'T6195N', name: 'Tablero 61x95 Negro', sf: 330, cf: 380, product_type: 'tablero', product_line: 'acero', material: null, description: null, attributes: {}, in_stock: true, image_url: 'https://x/y.jpg' },
  { sku: 'G05C', name: 'Gancho 5 cm', sf: 5, cf: 0, product_type: '', attributes: { largo_cm: 5 }, in_stock: false },
  { sku: 'OCULTO', name: 'Sin precio', sf: 0, cf: 0 }
];
const combos = [{ id: 3, name: 'Kit taller', sf_price: 500, cf_price: 0, product_line: 'acero', items: [{ sku: 't6195n', quantity: 1 }, { sku: 'G05C', quantity: 10 }] }];

test('catálogo para máquinas: productos con precio, medida y disponibilidad, sin datos internos', () => {
  const feed = buildCatalogFeed({ products, combos, delivery: [], campaign: null, now: new Date('2027-01-05T12:00:00Z') });
  assert.equal(feed.products.length, 2);
  const board = feed.products[0];
  assert.deepEqual(board.price_bs, { sin_factura: 330, con_factura: 380 });
  assert.deepEqual([board.size, board.type, board.in_stock], ['61x95', 'tablero', true]);
  // Sin precio propio con factura vale el de sin factura.
  assert.deepEqual(feed.products[1].price_bs, { sin_factura: 5, con_factura: 5 });
  assert.deepEqual([feed.products[1].type, feed.products[1].in_stock], ['accesorio', false]);
  assert.deepEqual(feed.products[1].attributes, { largo_cm: 5 });
  assert.deepEqual(feed.combos[0].includes, [{ sku: 'T6195N', quantity: 1 }, { sku: 'G05C', quantity: 10 }]);
  assert.equal(feed.pricing.quote_valid_days, 7);
  assert.equal(feed.pricing.promotion, null);
  assert.equal(feed.generated_at, '2027-01-05T12:00:00.000Z');
  // Nada de cantidades de stock ni costos.
  assert.doesNotMatch(JSON.stringify(feed), /stock_|unit_cost|"cost/i);
});

test('catálogo para máquinas: campaña vigente y rango de entrega local', () => {
  const feed = buildCatalogFeed({
    products, combos,
    campaign: { name: 'Año Nuevo', percent: 20, datesLabel: 'del 26 al 30 de diciembre' },
    delivery: [
      { city: 'Cochabamba', active: true, rings: [{ max_km: 3, price_bs: 15 }, { max_km: 12, price_bs: 40 }] },
      { city: 'Santa Cruz', active: false, rings: [{ max_km: 5, price_bs: 20 }] },
      { city: 'Otra', active: true, rings: [] }
    ]
  });
  assert.deepEqual(feed.products[0].price_bs.con_descuento, { sin_factura: 264, con_factura: 304 });
  assert.equal(feed.pricing.promotion.percent, 20);
  assert.deepEqual(feed.delivery.local.cities, [{ city: 'Cochabamba', price_bs_min: 15, price_bs_max: 40, max_km: 12 }]);
});

test('medida del tablero a partir del nombre', () => {
  assert.equal(sizeLabel('Tablero 94×95 Negro'), '94x95');
  assert.equal(sizeLabel('Repisa Grande'), null);
});

test('la dirección de Santa Cruz es la misma en el sitio, el catálogo público y los datos para buscadores', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const address = 'Calle Río Apere, Local N° 8, al lado de Western Union';
  for (const file of ['backend/lib/site.js', 'backend/lib/siteCatalogFeed.js', 'frontend/index.html', 'frontend/public/contacto/index.html']) {
    const text = fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
    assert.ok(text.includes(address), file);
    // site.js nombra la anterior solo para corregir el contenido ya guardado.
    if (file !== 'backend/lib/site.js') assert.ok(!text.includes('Prefecto Rivas'), file);
  }
});
