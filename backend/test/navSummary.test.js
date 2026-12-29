const test = require('node:test');
const assert = require('node:assert/strict');
const { buildNavSummary, ordersScope, parseSearch, quoteScope, searchEverything } = require('../lib/navSummary');

const fakeDb = () => {
  const calls = [];
  return { calls, query: async (sql, params = []) => {
    calls.push({ sql: String(sql), params });
    return { rows: /COUNT/.test(sql) ? [{ count: 2, prep: 3, late: 1, ship: 2, packages: 4, unread: 5 }] : [] };
  } };
};
const all = (db) => db.calls.map((c) => c.sql).join('\n');

test('cada rol ve las mismas filas que en su lista', () => {
  assert.equal(quoteScope({ id: 1 }, { historial_global: true }).kind, 'all');
  assert.equal(quoteScope({ id: 1 }, { pedidos_global: true }).kind, 'all');
  assert.deepEqual(quoteScope({ id: 3, city: 'Cochabamba' }, { pedidos_individual: true }).params, ['Cochabamba', 'Sitio web']);
  const own = quoteScope({ id: 7, city: 'Cochabamba' }, { historial_individual: true, pedidos_individual: true, cotizar: true });
  assert.deepEqual([own.kind, own.params], ['own', [7, 'Sitio web', true]]);
  assert.equal(quoteScope({ id: 9 }, { cotizar: true }), null);
  assert.equal(quoteScope({ id: 9, city: 'Lugar inventado' }, { pedidos_individual: true }), null);
  // Con historial global pero pedidos de su almacén, Pedidos lista los suyos.
  assert.equal(ordersScope({ id: 9, city: 'Cochabamba' }, { historial_global: true, pedidos_individual: true }).kind, 'own');
  assert.equal(ordersScope({ id: 9 }, { historial_global: true }), null);
});

test('un vendedor no recibe pedidos, stock ni WhatsApp que no puede abrir', async () => {
  const db = fakeDb();
  const out = await buildNavSummary(db, { id: 7, role: 'Ventas', city: 'Cochabamba' });
  assert.equal(out.orders, null);
  assert.equal(out.stock, null);
  assert.equal(out.whatsapp, null);
  assert.equal(out.web.count, 2);
  assert.ok(db.calls.every((c) => c.params[0] === 7), 'todo filtrado por la persona');
  assert.doesNotMatch(all(db), /FROM products|whatsapp_conversations/);
});

test('almacén: pedidos y stock de su ciudad, sin pedidos web', async () => {
  const db = fakeDb();
  const out = await buildNavSummary(db, { id: 4, role: 'Almacen', city: 'Santa Cruz' });
  assert.deepEqual([out.orders.prep, out.orders.late, out.orders.packages], [3, 1, 4]);
  assert.equal(out.web, null);
  const stock = db.calls.find((c) => /FROM products/.test(c.sql)).sql;
  assert.match(stock, /stock_santacruz/);
  assert.doesNotMatch(stock, /stock_cochabamba|stock_lima/);
});

test('WhatsApp: el vendedor cuenta solo sus conversaciones', async () => {
  const db = fakeDb();
  const user = { id: 7, role: 'Ventas', city: 'Cochabamba' };
  assert.equal((await buildNavSummary(db, user, { inboxAccess: { scope: 'assigned' } })).whatsapp.unread, 5);
  const call = db.calls.find((c) => /whatsapp_conversations/.test(c.sql));
  assert.match(call.sql, /assigned_user_id = \$1/);
  assert.deepEqual(call.params, [7]);
});

test('entiende N.º, celular o nombre', () => {
  assert.deepEqual(parseSearch('#1201'), { text: '#1201', id: 1201, digits: '', name: '' });
  assert.deepEqual(parseSearch('1201'), { text: '1201', id: 1201, digits: '1201', name: '' });
  assert.equal(parseSearch('+591 700-00061').digits, '70000061');
  assert.equal(parseSearch('  José ').name, 'jose');
  assert.equal(parseSearch('12345678901').id, null);
  assert.equal(parseSearch('a').name, '');
});

test('buscar respeta permisos y no deja pasar comodines', async () => {
  const seller = fakeDb();
  await searchEverything(seller, { id: 7, role: 'Ventas' }, '50%_x', { canSeeCustomers: true });
  assert.equal(seller.calls[0].params[0], 7);
  assert.ok(seller.calls[0].params.includes('%50\\%\\_x%'));

  // Postgres no acepta ordenar por una constante: sin N.º, solo por fecha.
  assert.match(seller.calls[0].sql, /ORDER BY q\.created_at DESC/);

  const store = fakeDb();
  await searchEverything(store, { id: 4, role: 'Almacen', city: 'Santa Cruz' }, 'ana');
  assert.equal(store.calls.length, 1, 'sin acceso a clientes no se consultan');
  assert.match(store.calls[0].sql, /q\.status IN \('Pagado'/);
  assert.equal(store.calls[0].params[0], 'Santa Cruz');

  const none = fakeDb();
  assert.deepEqual(await searchEverything(none, { id: 5, role: 'Produccion' }, 'ana'), { quotes: [], customers: [] });
  assert.equal(none.calls.length, 0);
  await searchEverything(none, { id: 1, role: 'Admin' }, 'a', { canSeeCustomers: true });
  assert.equal(none.calls.length, 0, 'una letra no busca');
});

test('seguimientos: solo para quien edita clientes; al vendedor, los suyos primero', async () => {
  const none = await buildNavSummary(fakeDb(), { id: 7, role: 'Ventas', city: 'Cochabamba' });
  assert.equal(none.followups, null);
  const db = fakeDb();
  const out = await buildNavSummary(db, { id: 7, role: 'Ventas', city: 'Cochabamba' }, { canEditCustomers: true });
  assert.equal(out.followups.count, 2);
  const list = db.calls.find((c) => /follow_up_note/.test(c.sql));
  assert.deepEqual(list.params, [7, true]);
  const lead = fakeDb();
  await buildNavSummary(lead, { id: 8, role: 'Ventas Lider' }, { canEditCustomers: true });
  assert.deepEqual(lead.calls.find((c) => /follow_up_note/.test(c.sql)).params, [8, false]);
});

test('por recibir: cada almacén cuenta lo suyo y quien no recibe no lo ve', async () => {
  const run = async (user) => {
    const db = fakeDb();
    const out = await buildNavSummary(db, user);
    return [out.reception, db.calls.find((c) => /stage = 'recepcion'/.test(c.sql))?.params];
  };
  assert.deepEqual(await run({ id: 4, role: 'Almacen', city: 'Santa Cruz' }), [{ count: 2 }, ['Santa Cruz']]);
  assert.deepEqual(await run({ id: 7, role: 'Ventas', city: 'Cochabamba' }), [null, undefined]);
});

test('contraseñas pedidas: solo las ve Admin', async () => {
  const db = fakeDb();
  assert.equal((await buildNavSummary(db, { id: 7, role: 'Ventas Lider', city: 'Cochabamba' })).passwords, null);
  assert.doesNotMatch(all(db), /password_help_at/);
  assert.deepEqual((await buildNavSummary(db, { id: 1, role: 'Admin' })).passwords, { count: 0, items: [] });
});
