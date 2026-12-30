// Menú del sitio: el mismo en el inicio, Contacto y Trabaja con nosotros. Los
// `target` son partes del inicio; desde otra página, el menú lleva allá.
export const SITE_NAV = [
  { label: 'Tableros', target: 'cotizar' },
  { label: 'Accesorios', target: 'accesorios' },
  { label: 'Cuál me conviene', target: 'elegir' },
  { label: 'Envíos y pagos', target: 'info' },
  { label: 'Opiniones', target: 'testimonios' },
  { label: 'Contacto', to: '/contacto' },
  { label: 'Trabaja con nosotros', to: '/carreras' }
];
// Opiniones solo existe en el inicio cuando hay alguna cargada.
export const PAGE_NAV = SITE_NAV.filter((link) => link.target !== 'testimonios');

export const phoneText = (number) => (/^591\d{8}$/.test(number) ? `+591 ${number.slice(3, 6)} ${number.slice(6)}` : `+${number}`);
export const mapUrl = (store) => store.maps || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${store.address}, ${store.city}, Bolivia`)}`;
export const requirementLines = (text) => String(text || '').split('\n').map((line) => line.trim().replace(/^[-•]\s*/, '')).filter(Boolean);
// Lo que se pregunta siempre al postular ya va escrito: la persona solo llena.
export const applyMessage = (posting = null) => [
  posting ? `Hola PCX, quiero postular al puesto de ${posting.title}${posting.location ? ` (${posting.location})` : ''}.` : 'Hola PCX, quiero dejar mis datos para futuras convocatorias.',
  '', 'Nombre: ', 'Ciudad: ', 'Experiencia: '
].join('\n');
