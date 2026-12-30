const test = require('node:test');
const assert = require('node:assert/strict');
const { useNewDesigns } = require('../lib/products');

const old = { sku: 'T1099N', name: 'Tablero 10x99 Negro', sf: 105 };
const red = { sku: 'T1099R', name: 'Tablero 10x99 Rojo', sf: 105 };
const big = { sku: 'T9495N', name: 'Tablero 94x95 Negro', sf: 450 };
const skus = (rows) => rows.map((row) => row.sku);

test('la web muestra el diseño nuevo del T1099N y no el anterior', () => {
  const next = { sku: 'T1099N-27', name: 'Tablero 10x99 Negro 27', sf: 105 };
  const rows = useNewDesigns([old, red, next, big]);
  assert.deepEqual(skus(rows), ['T1099R', 'T1099N-27', 'T9495N']);
  assert.equal(rows[1].replaces, 'T1099N');
  // Con otro código también: misma medida y color.
  assert.deepEqual(skus(useNewDesigns([old, red, { ...next, sku: 'T1099-27' }])), ['T1099R', 'T1099-27']);
});

test('el nuevo se reconoce aunque el código o el nombre estén escritos de otra forma', () => {
  for (const next of [
    { sku: 'T1099N27', name: 'Tablero nuevo', sf: 105 }, { sku: 'T1099_27', name: 'Riel 10 x 99 negro', sf: 105 }, { sku: 'NUEVO1', name: '10x99 Tablero Negro (2027)', sf: 105 }
  ]) assert.deepEqual(useNewDesigns([old, red, next]).map((row) => [row.sku, row.replaces]), [['T1099R', undefined], [next.sku, 'T1099N']]);
});

test('el anterior no se muestra aunque el nuevo no esté a la venta', () => {
  assert.deepEqual(skus(useNewDesigns([old, red, big])), ['T1099R', 'T9495N']);
  assert.deepEqual(skus(useNewDesigns([old, { sku: 'T1099N-27', name: 'Tablero 10x99 Negro 27', sf: 0 }])), ['T1099N-27']);
  assert.deepEqual(skus(useNewDesigns([big])), ['T9495N']);
});
