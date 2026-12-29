const test = require('node:test');
const assert = require('node:assert/strict');
const { assertChecklistDone, buildPackingItems, canSkipChecklist } = require('../lib/packing');

const db = { query: async () => ({ rows: [], rowCount: 0 }) };
const quote = (patch = {}) => ({
  id: 1, status: 'Pagado',
  line_items: [{ sku: 'l40n', qty: 2, displayName: 'Llave' }, { sku: 'L40N', qty: 2, displayName: 'Llave' }, { sku: 'A15N', qty: 1 }],
  gift_name: 'Bandeja', gift_sku: 'B1', gift_qty: 1, ...patch
});

test('cada línea tiene clave propia, también las repetidas y el regalo', async () => {
  const items = await buildPackingItems(db, quote());
  assert.deepEqual(items.map((i) => i.key), ['P|L40N|2|1', 'P|L40N|2|2', 'P|A15N|1|1', 'R|B1|1|1']);
});

test('sin la lista completa no se embala ni se envía', async () => {
  const keys = (await buildPackingItems(db, quote())).map((i) => i.key);
  for (const nextStatus of ['Embalado', 'Enviado']) {
    await assert.rejects(assertChecklistDone(db, { quote: quote({ prep_checked: keys.slice(1) }), nextStatus, role: 'Almacen' }), (err) => err.statusCode === 409 && /1 sin marcar/.test(err.message));
    await assertChecklistDone(db, { quote: quote({ prep_checked: keys.slice(1) }), nextStatus, role: 'Almacen', checkedKeys: [keys[0]] });
  }
});

test('Admin y líder de almacén la pueden saltar; embalado a enviado no la pide', async () => {
  assert.deepEqual(['Admin', 'Almacen Lider', 'Almacen', 'Ventas', 'Ventas Lider', ''].map(canSkipChecklist), [true, true, false, false, false, false]);
  await assertChecklistDone(db, { quote: quote(), nextStatus: 'Enviado', role: 'Admin' });
  await assertChecklistDone(db, { quote: quote({ status: 'Embalado' }), nextStatus: 'Enviado', role: 'Almacen' });
  await assertChecklistDone(db, { quote: quote(), nextStatus: 'Cotizado', role: 'Ventas' });
});

test('si el pedido se edita, la línea cambiada queda sin marcar', async () => {
  const done = (await buildPackingItems(db, quote())).map((i) => i.key);
  const edited = quote({ prep_checked: done, line_items: [{ sku: 'L40N', qty: 3 }] });
  await assert.rejects(assertChecklistDone(db, { quote: edited, nextStatus: 'Embalado', role: 'Almacen' }), /1 sin marcar/);
});
