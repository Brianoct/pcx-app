const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { DEFAULT_HOME, ensureSections, sanitizeHomeContent } = require('../lib/site');

const copy = (value) => JSON.parse(JSON.stringify(value));

test('contenido guardado antes: recibe la guía, las preguntas, el envío y el horario', () => {
  const old = copy(DEFAULT_HOME);
  for (const key of ['guide', 'info', 'shipping', 'hours', 'holidays']) delete old[key];
  assert.deepStrictEqual(ensureSections(old).info, DEFAULT_HOME.info);
  assert.deepStrictEqual(ensureSections(old).guide, DEFAULT_HOME.guide);
  assert.ok(ensureSections(old).shipping && ensureSections(old).hours && ensureSections(old).holidays);
});

test('lo que Marketing escribió no se pisa, ni una lista vaciada a propósito', () => {
  const mine = { ...copy(DEFAULT_HOME), info: [], shipping: { national: '50', local: '20' } };
  const saved = ensureSections(sanitizeHomeContent(mine));
  assert.deepStrictEqual(saved.info, []);
  assert.deepStrictEqual(saved.shipping, { national: '50', local: '20' });
});

test('el contenido inicial del sitio es copia fiel del servidor', () => {
  const file = fs.readFileSync(path.join(__dirname, '../../frontend/src/siteDefaults.js'), 'utf8');
  assert.deepStrictEqual(JSON.parse(file.slice(file.indexOf('= {') + 2, file.lastIndexOf(';'))), copy(DEFAULT_HOME));
});

test('las opiniones de muestra no se publican, ni desde contenido guardado; las reales se quedan', () => {
  const opinions = (content) => ensureSections(content).sections.find((section) => section.type === 'testimonials').items;
  assert.deepStrictEqual(opinions(copy(DEFAULT_HOME)), []);
  const saved = copy(DEFAULT_HOME);
  saved.sections.find((section) => section.type === 'testimonials').items = [
    { name: 'Muestra', quote: 'El tablero me ayudó a tener todo más a la mano, no pierdo tiempo buscando herramientas. La calidad es excelente.', stars: 5 },
    { name: 'Cliente real', quote: 'Llegó al día siguiente.', stars: 4 }
  ];
  assert.deepStrictEqual(opinions(saved).map((item) => item.name), ['Cliente real']);
});
