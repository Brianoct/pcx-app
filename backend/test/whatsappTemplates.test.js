const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTemplateSend, clearTemplateCache, describeTemplate, findTemplate, loadApprovedTemplates } = require('../lib/whatsappTemplates');

const seguimiento = {
  name: 'seguimiento_cotizacion', language: 'es', category: 'UTILITY', status: 'APPROVED',
  components: [
    { type: 'HEADER', format: 'TEXT', text: 'Cotización {{1}}' },
    { type: 'BODY', text: 'Hola {{1}}, tu cotización de PCX sigue vigente hasta el {{2}}. ¿Te ayudamos a cerrarla?' },
    { type: 'FOOTER', text: 'PCX' },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Sí, quiero' }] }
  ]
};
const saludo = { name: 'saludo', language: 'es', category: 'UTILITY', components: [{ type: 'BODY', text: 'Hola, te escribimos de PCX por tu pedido.' }] };
const conFoto = { name: 'promo', language: 'es', category: 'MARKETING', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Oferta' }] };
const conNombre = { name: 'gracias', language: 'es_MX', components: [{ type: 'BODY', text: 'Gracias {{nombre}} por tu compra.' }] };

test('plantilla: texto, datos que pide y si se puede enviar desde la bandeja', () => {
  const info = describeTemplate(seguimiento);
  assert.equal(info.key, 'seguimiento_cotizacion:es');
  assert.deepEqual(info.variables, { header: ['1'], body: ['1', '2'] });
  assert.deepEqual(info.buttons, ['Sí, quiero']);
  assert.equal(info.supported, true);
  assert.equal(describeTemplate(conFoto).supported, false);
  assert.match(describeTemplate(conFoto).unsupported_reason, /foto o un archivo/);
  const urlVariable = { name: 'x', language: 'es', components: [{ type: 'BODY', text: 'Hola' }, { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Ver', url: 'https://x/{{1}}' }] }] };
  assert.equal(describeTemplate(urlVariable).supported, false);
});

test('plantilla: arma el envío y el texto que leerá el cliente', () => {
  const sent = buildTemplateSend(seguimiento, { header: { 1: '1745' }, body: { 1: ' Marco  Rojas ', 2: '5 de enero' } });
  assert.deepEqual(sent.template, {
    name: 'seguimiento_cotizacion', language: { code: 'es' },
    components: [
      { type: 'header', parameters: [{ type: 'text', text: '1745' }] },
      { type: 'body', parameters: [{ type: 'text', text: 'Marco Rojas' }, { type: 'text', text: '5 de enero' }] }
    ]
  });
  assert.equal(sent.text, 'Cotización 1745\n\nHola Marco Rojas, tu cotización de PCX sigue vigente hasta el 5 de enero. ¿Te ayudamos a cerrarla?\n\nPCX');
  // Sin datos variables no lleva componentes.
  assert.deepEqual(buildTemplateSend(saludo, {}).template, { name: 'saludo', language: { code: 'es' } });
  // Variables con nombre.
  assert.deepEqual(buildTemplateSend(conNombre, { body: { nombre: 'Ana' } }).template.components[0].parameters, [{ type: 'text', parameter_name: 'nombre', text: 'Ana' }]);
});

test('plantilla: rechaza datos faltantes, muy largos o una plantilla no admitida', () => {
  assert.throws(() => buildTemplateSend(seguimiento, { header: { 1: '1' }, body: { 1: 'Ana' } }), /Completa todos los datos/);
  assert.throws(() => buildTemplateSend(seguimiento, { header: { 1: '1' }, body: { 1: 'Ana', 2: 'x'.repeat(301) } }), /hasta 300/);
  assert.throws(() => buildTemplateSend(conFoto, {}), /no se puede enviar desde aquí/);
});

test('plantillas aprobadas: sin cuenta configurada no consulta; con cuenta, pagina y guarda en memoria', async () => {
  clearTemplateCache();
  let calls = 0;
  const none = await loadApprovedTemplates({ env: {}, fetchImpl: async () => { calls += 1; } });
  assert.deepEqual(none, { configured: false, templates: [] });
  assert.equal(calls, 0);

  const env = { WHATSAPP_BUSINESS_ACCOUNT_ID: '123', WHATSAPP_ACCESS_TOKEN: 'secreto' };
  const pages = [
    { data: [seguimiento, { ...saludo, status: 'REJECTED' }], paging: { next: 'https://graph.example/next' } },
    { data: [{ ...saludo, status: 'APPROVED' }] }
  ];
  const seen = [];
  const fetchImpl = async (url, options) => { seen.push([url, options.headers.Authorization]); return { ok: true, json: async () => pages[seen.length - 1] }; };
  const first = await loadApprovedTemplates({ env, fetchImpl, now: 1000 });
  assert.equal(first.configured, true);
  assert.deepEqual(first.templates.map((t) => t.name), ['seguimiento_cotizacion', 'saludo']);
  assert.match(seen[0][0], /\/123\/message_templates\?status=APPROVED/);
  assert.equal(seen[0][1], 'Bearer secreto');
  await loadApprovedTemplates({ env, fetchImpl, now: 2000 });
  assert.equal(seen.length, 2, 'la segunda consulta sale de la memoria');
  assert.equal(findTemplate(first.templates, 'saludo:es').name, 'saludo');
  assert.equal(findTemplate(first.templates, 'saludo:en'), null);

  clearTemplateCache();
  await assert.rejects(loadApprovedTemplates({ env, fetchImpl: async () => ({ ok: false, json: async () => ({ error: { message: 'Token vencido' } }) }) }), /Token vencido/);
  clearTemplateCache();
});
