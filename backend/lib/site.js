const { pool } = require('../db');

// Contenido inicial de la página de inicio. Es lo que ve el visitante hasta
// que Marketing publique su primera versión desde el editor del sitio.
// Las imágenes apuntan a fotos que ya viven en /public; al subir fotos desde
// el editor quedan como /api/site-assets/<clave>/<token>.
const DEFAULT_HOME = {
  version: 1,
  whatsapp: {
    number: '59169618264',
    message: 'Hola PCX, quiero cotizar un tablero organizador.'
  },
  nav: [
    { label: 'Inicio', target: 'top' },
    { label: 'Productos', target: 'cotizar' },
    { label: 'Combos', target: 'combos' },
    { label: 'Talleres reales', target: 'galeria' },
    { label: 'Testimonios', target: 'testimonios' },
    { label: 'Ubicaciones', target: 'tiendas' },
    { label: 'Contacto', to: '/contacto' }
  ],
  sections: [
    {
      type: 'hero',
      enabled: true,
      eyebrow: 'Tableros organizadores PCX',
      title: 'Orden, eficiencia y espacio para',
      highlight: 'lo que importa.',
      body: 'Organiza tus herramientas, optimiza tu espacio y trabaja con más comodidad. PCX Acero y PCX Armonía, la solución perfecta para tu hogar, taller u oficina.',
      bullets: [
        { icon: '▦', text: 'Más orden' },
        { icon: '◔', text: 'Mayor productividad' },
        { icon: '⤢', text: 'Espacios aprovechados' }
      ],
      lines: [
        { name: 'ACERO', tagline: 'Para talleres, garajes e industria.', image: '/catalogos/acero-cover.jpg' },
        { name: 'ARMONÍA', tagline: 'Para el hogar, oficinas y espacios creativos.', image: '/catalogos/armonia-cover.jpg' }
      ]
    },
    {
      type: 'facts',
      enabled: true,
      prices: {
        title: 'Precios',
        subtitle: 'Desde Bs 400 hasta Bs 2.000',
        cards: [
          { name: 'PCX Armonía', range: 'Bs 400 – 1.500', image: '/catalogos/armonia-cover.jpg' },
          { name: 'PCX Acero', range: 'Bs 600 – 2.000', image: '/catalogos/acero-cover.jpg' }
        ],
        note: '*Los precios pueden variar según el combo y los accesorios seleccionados.'
      },
      materials: {
        title: 'Materiales',
        items: [
          'Tablero de acero al carbono de 1 mm de espesor.',
          'Accesorios metálicos de alta resistencia.',
          'Acabado con pintura electrostática de larga duración.',
          'Marca PCX en la parte superior.'
        ],
        images: ['/menu-images/RR15N.jpg', '/menu-images/A15N.jpg']
      },
      stores: {
        title: 'Tiendas físicas',
        subtitle: 'Visítanos en nuestras tiendas:',
        items: [
          { city: 'Cochabamba', kind: 'Fábrica + Showroom', address: 'Av. Elías Meneses y Llaunquenquiri, Zona El Paso', maps: 'https://www.google.com/maps/search/?api=1&query=-17.36172910302026,-66.25685966278849', image: '' },
          { city: 'Santa Cruz', kind: 'Tienda', address: 'Calle Río Apere, Local N° 8, al lado de Western Union', maps: 'https://www.google.com/maps/search/?api=1&query=-17.75471968219731,-63.16571521955436', image: '' }
        ],
        note_title: 'Envíos a nivel nacional',
        note: 'No tenemos tienda en La Paz, estamos en Cochabamba y Santa Cruz.'
      }
    },
    {
      type: 'combos',
      enabled: true,
      title: 'Combos o compra personalizable',
      subtitle: 'Tú eliges cómo armar tu espacio.',
      items: [
        { name: 'Combo PCX Acero', price: 'Bs 569', desc: 'Tablero 61×95 cm + accesorios', image: '/menu-images/T6195N.jpg' },
        { name: 'Combo PCX Armonía', price: 'Bs 400', desc: 'Tablero 64×64 cm + accesorios', image: '/catalogos/armonia-cover.jpg' }
      ],
      custom: {
        title: 'Compra personalizable',
        body: 'Elige el tablero, el color y los accesorios que necesitas. Crea tu propio combo.',
        cta_label: 'Armar mi pedido',
        cta_to: 'cotizar'
      },
      image: '/menu-images/T9495R.jpg'
    },
    {
      type: 'quote',
      enabled: true,
      title: 'Arma tu pedido',
      subtitle: 'Elige tus productos y envíanos el pedido por WhatsApp. Te confirmamos precio final, envío y forma de pago.',
      show_combos: true,
      cta_label: 'Enviar pedido',
      message_intro: 'Hola PCX, quiero hacer este pedido:',
      note: 'Precios referenciales sin factura. El envío se cotiza según la ciudad.'
    },
    {
      type: 'video',
      enabled: false,
      title: 'Conoce todo sobre PCX',
      badge: 'Video educativo',
      intro: 'En este video te explicamos de forma sencilla:',
      bullets: ['Para qué sirve', 'Qué incluye', 'Cómo se instala', 'Tips de uso y organización'],
      url: '',
      caption: 'Tu taller, más organizado y eficiente'
    },
    {
      type: 'gallery',
      enabled: false,
      title: 'Talleres reales, resultados reales',
      subtitle: 'Así transformamos espacios junto a nuestros clientes.',
      items: []
    },
    {
      type: 'testimonials',
      enabled: true,
      title: 'Lo que dicen nuestros clientes',
      items: []
    },
    {
      type: 'closing',
      enabled: true,
      tagline: 'Organiza tu espacio, potencia tu trabajo.',
      perks: [
        { icon: '◈', text: 'Productos de alta calidad' },
        { icon: '⛟', text: 'Envíos a todo el país' },
        { icon: '☎', text: 'Atención personalizada' }
      ],
      cta_title: '¿Listo para transformar tu espacio?',
      cta_label: 'Cotizar por WhatsApp'
    }
  ],
  footer: { text: 'PCX · Hecho en Bolivia · Cochabamba · Santa Cruz' },
  // Guía «Cómo elegir», preguntas de envíos y pagos, y horario de Contacto.
  guide: {
    acero: 'Para herramientas: talleres mecánicos, garajes, carpinterías y fábricas.',
    armonia: 'Para la casa y la oficina: escritorio y home office, cocina, entrada con llaves y bolsos, manualidades y costura, cuarto de los niños, baño y lavandería.',
    sizes: [
      { place: 'Garaje de casa', pick: '1 tablero grande (94x95 cm) o 2 medianos (61x95 cm)' },
      { place: 'Taller pequeño', pick: '2 tableros grandes (94x95 cm)' },
      { place: 'Escobas, trapeadores, trapos o mochilas', pick: 'El tablero angosto (10x99 cm)' }
    ],
    facts: [
      { title: 'Se montan uno al lado del otro', text: 'Puedes cubrir toda una pared y ampliar más adelante.' },
      { title: 'Cada tablero soporta de 30 a 40 kg', text: 'Acero al carbono con pintura electrostática.' },
      { title: 'No incluye tornillos ni tarugos', text: 'Dependen del tipo de pared. Los consigues en cualquier ferretería.' }
    ]
  },
  info: [
    { q: '¿Hacen envíos?', a: 'A toda Bolivia. La mayoría llega al día siguiente. El envío lo paga el cliente y suele costar entre 40 y 60 Bs.' },
    { q: '¿Puedo recoger o pedir entrega en mi ciudad?', a: 'En Cochabamba y Santa Cruz puedes recoger tu pedido o pedir entrega dentro de la ciudad, que cuesta entre 30 y 65 Bs.' },
    { q: '¿Cómo pago?', a: 'Con QR o en efectivo. El pago se hace antes del envío.' },
    { q: '¿Dan factura?', a: 'Sí. Al armar tu pedido eliges primero si la necesitas y ves el precio que corresponde, con o sin factura.' },
    { q: '¿Y si algo llega dañado?', a: 'Te enviamos la pieza nueva.' }
  ],
  shipping: { national: '40 a 60', local: '30 a 65' },
  hours: [
    { days: 'Lunes a jueves', hours: '8:00 – 12:00 y 13:00 – 17:00' },
    { days: 'Viernes', hours: '8:00 – 16:00' }
  ],
  // Navidad y Año Nuevo 2026: una promo por semana (ver frontend/src/holidays.js
  // para las fechas). Marketing escribe cada promo y sube las dos fotos.
  holidays: {
    weeks: [{ title: '', detail: '' }, { title: '', detail: '' }, { title: '', detail: '' }, { title: '', detail: '' }],
    christmas_deadline: '',
    acero_image: '',
    armonia_image: ''
  }
};

// Limpieza del contenido que manda el editor: solo texto, números, booleanos,
// listas y objetos; textos acotados; sin claves raras. El diseño no confía
// en nada más que eso (React escapa el texto al renderizar).
const MAX_CONTENT_BYTES = 400 * 1024;
const MAX_TEXT = 4000;
const MAX_DEPTH = 8;

const cleanValue = (value, depth = 0) => {
  if (depth > MAX_DEPTH) return null;
  if (typeof value === 'string') return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, MAX_TEXT);
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 200).map((item) => cleanValue(item, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (!/^[a-z0-9_]{1,40}$/i.test(key)) continue;
      const cleaned = cleanValue(item, depth + 1);
      if (cleaned !== undefined) out[key] = cleaned;
    }
    return out;
  }
  return undefined;
};

const sanitizeHomeContent = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    const err = new Error('Contenido inválido');
    err.statusCode = 400;
    throw err;
  }
  if (Buffer.byteLength(JSON.stringify(raw)) > MAX_CONTENT_BYTES) {
    const err = new Error('El contenido es demasiado grande. Las fotos deben subirse como archivo, no pegarse como texto.');
    err.statusCode = 400;
    throw err;
  }
  const content = cleanValue(raw);
  if (!Array.isArray(content.sections)) {
    const err = new Error('El contenido necesita una lista de secciones');
    err.statusCode = 400;
    throw err;
  }
  content.version = 1;
  return content;
};

// Claves de fotos (/api/site-assets/<clave>/<token>) referenciadas en un JSON.
const collectAssetKeys = (content) => {
  const keys = new Set();
  const text = JSON.stringify(content || {});
  const re = /\/api\/site-assets\/([a-z0-9_-]{1,80})\//g;
  let match;
  while ((match = re.exec(text)) !== null) keys.add(match[1]);
  return keys;
};

// Cuando el código suma una sección nueva (p. ej. el cotizador), el
// contenido ya guardado no la tiene: se agrega con su valor inicial, después
// de la última sección que la precede en el orden de fábrica.
// La tienda de Santa Cruz se mudó (diciembre 2026). El contenido ya guardado
// por el editor todavía trae la dirección anterior: se corrige al leerlo.
const OLD_SCZ_ADDRESS = 'Av. Prefecto Rivas y Lagunillas, Zona Alto San Pedro';
const NEW_SCZ_STORE = {
  address: 'Calle Río Apere, Local N° 8, al lado de Western Union',
  maps: 'https://www.google.com/maps/search/?api=1&query=-17.75471968219731,-63.16571521955436'
};
// Cochabamba: el enlace pasa al punto exacto de la fábrica. Se corrige si el
// contenido guardado no trae enlace o trae el enlace corto anterior.
const CBBA_MAPS = 'https://www.google.com/maps/search/?api=1&query=-17.36172910302026,-66.25685966278849';
const OLD_CBBA_MAPS = 'https://maps.app.goo.gl/HRVW4sFXYWUmFQea8';
const fixStore = (store) => {
  if (store?.address === OLD_SCZ_ADDRESS) return { ...store, ...NEW_SCZ_STORE };
  const maps = String(store?.maps || '').trim();
  if (store?.city === 'Cochabamba' && (!maps || maps === OLD_CBBA_MAPS)) return { ...store, maps: CBBA_MAPS };
  return store;
};
const fixMovedStores = (content) => {
  const sections = content.sections.map((section) => {
    const items = section?.stores?.items;
    if (!Array.isArray(items)) return section;
    const fixed = items.map(fixStore);
    if (fixed.every((store, i) => store === items[i])) return section;
    return { ...section, stores: { ...section.stores, items: fixed } };
  });
  return { ...content, sections };
};

// Opiniones de muestra que traía el contenido inicial: no son de clientes
// reales. El contenido ya guardado las puede tener todavía: se quitan al leerlo.
const SAMPLE_OPINIONS = new Set([
  'El tablero me ayudó a tener todo más a la mano, no pierdo tiempo buscando herramientas. La calidad es excelente.',
  'En casa me cambió la vida, ahora tengo todo organizado y se ve increíble. Los accesorios son muy prácticos.',
  'Muy buena calidad y resistencia. Lo uso a diario en el taller y sigue como nuevo. Totalmente recomendado.'
]);
const dropSampleOpinions = (content) => ({
  ...content,
  sections: content.sections.map((section) => (section?.type === 'testimonials' && Array.isArray(section.items)
    ? { ...section, items: section.items.filter((item) => !SAMPLE_OPINIONS.has(String(item?.quote || '').trim())) }
    : section))
});

const ensureSections = (content) => {
  if (!content || !Array.isArray(content.sections)) return content;
  content = dropSampleOpinions(fixMovedStores(content));
  // Partes que se agregaron después: el contenido ya guardado no las trae.
  for (const key of ['holidays', 'guide', 'info', 'shipping', 'hours']) {
    if (!content[key] || typeof content[key] !== 'object') content = { ...content, [key]: JSON.parse(JSON.stringify(DEFAULT_HOME[key])) };
  }
  // La página de catálogos PDF se retiró: el contenido guardado ya no los lleva.
  if ('catalogs' in content) { const { catalogs: _retired, ...rest } = content; content = rest; }
  const present = new Set(content.sections.map((s) => s?.type));
  const sections = [...content.sections];
  DEFAULT_HOME.sections.forEach((def, defIndex) => {
    if (present.has(def.type)) return;
    const previousTypes = DEFAULT_HOME.sections.slice(0, defIndex).map((s) => s.type);
    let insertAt = 0;
    sections.forEach((s, i) => { if (previousTypes.includes(s?.type)) insertAt = i + 1; });
    sections.splice(insertAt, 0, JSON.parse(JSON.stringify(def)));
  });
  return { ...content, sections };
};

const loadHomeContent = async ({ draft = false } = {}) => {
  const res = await pool.query('SELECT draft, published, published_at, updated_at FROM site_pages WHERE key = $1', ['home']);
  const row = res.rows[0];
  const content = ensureSections((draft ? (row?.draft || row?.published) : row?.published) || DEFAULT_HOME);
  return { content, published_at: row?.published_at || null, updated_at: row?.updated_at || null, is_default: !(draft ? (row?.draft || row?.published) : row?.published) };
};

module.exports = { DEFAULT_HOME, loadHomeContent, ensureSections, sanitizeHomeContent, collectAssetKeys };
