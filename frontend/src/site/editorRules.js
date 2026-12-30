import { HOLIDAYS_END } from '../holidays';
import { videoEmbedUrl } from '../siteMedia';

// Lo que se edita en Sitio web, en el orden en que aparece en pcxind.com. Solo
// está lo que el sitio muestra hoy. `at`: dónde queda en la página.
export const PARTS = [
  { key: 'whatsapp', label: 'WhatsApp y pie de página', at: 'top' },
  { key: 'holidays', label: 'Navidad y Año Nuevo', at: 'top', until: HOLIDAYS_END },
  { key: 'quote', label: 'Pedido en línea', at: 'cotizar' },
  { key: 'gallery', label: 'Talleres reales', at: 'galeria', canHide: true },
  { key: 'testimonials', label: 'Opiniones de clientes', at: 'testimonios', canHide: true },
  { key: 'guide', label: 'Cómo elegir', at: 'elegir' },
  { key: 'video', label: 'Video', at: 'video', canHide: true },
  { key: 'info', label: 'Envíos, pagos y entregas', at: 'info' },
  { key: 'stores', label: 'Tiendas y horario', at: 'tiendas' }
];
export const visibleParts = (now = Date.now()) => PARTS.filter((part) => !part.until || now < part.until);

export const SHOWN_OPINIONS = 3;

export const setPath = (obj, path, value) => {
  const next = Array.isArray(obj) ? [...obj] : { ...obj };
  const [head, ...rest] = path;
  next[head] = rest.length === 0 ? value : setPath(next[head] ?? (typeof rest[0] === 'number' ? [] : {}), rest, value);
  return next;
};

const sectionIndex = (content, type) => (content?.sections || []).findIndex((section) => section?.type === type);
export const sectionOf = (content, type) => content?.sections?.[sectionIndex(content, type)] || {};
// Cambia una parte de una sección (`video`, `gallery`…) sin tocar las demás.
export const setSection = (content, type, path, value) => {
  const index = sectionIndex(content, type);
  return index < 0 ? content : setPath(content, ['sections', index, ...path], value);
};

export const videoOk = (section) => Boolean(videoEmbedUrl(section?.url));
const photos = (section) => (section?.items || []).filter((item) => item?.before || item?.after || item?.image).length;
const opinions = (section) => (section?.items || []).length;

// Lo que ve el cliente de cada parte. Sirve para saber qué cambió: lo guardado
// de secciones que el sitio ya no muestra no cuenta.
const partValue = (content, key) => {
  switch (key) {
    case 'whatsapp': return [content?.whatsapp, content?.footer];
    case 'stores': return [sectionOf(content, 'facts').stores, content?.hours];
    case 'info': return [content?.info, content?.shipping];
    // Las fotos de las dos líneas se guardaron con las fiestas, pero se ven siempre.
    case 'holidays': return content?.holidays?.weeks;
    case 'quote': return [sectionOf(content, key), content?.holidays?.acero_image, content?.holidays?.armonia_image];
    case 'guide': return content?.guide;
    default: return sectionOf(content, key);
  }
};
// La base devuelve las claves en otro orden: se comparan ordenadas.
const stable = (value) => JSON.stringify(value ?? null, (_key, item) => (
  item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item
));
export const changedParts = (draft, live, now = Date.now()) => (
  visibleParts(now).filter((part) => stable(partValue(draft, part.key)) !== stable(partValue(live, part.key)))
);

const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
// Una línea bajo el nombre de cada parte. `off`: el cliente no la ve.
export const partStatus = (content, key) => {
  const section = sectionOf(content, key);
  if (section.enabled === false && ['video', 'gallery', 'testimonials'].includes(key)) return { text: 'Oculta', off: true };
  switch (key) {
    case 'whatsapp': return { text: `+${String(content?.whatsapp?.number || '')}` };
    case 'holidays': return { text: 'Promo de cada semana, hasta el 10 de enero' };
    case 'quote': return { text: section.show_combos === false ? 'Sin combos' : 'Con combos' };
    case 'guide': return { text: `${many((content?.guide?.sizes || []).length, 'tamaño', 'tamaños')} · ${many((content?.guide?.facts || []).length, 'dato', 'datos')}` };
    case 'video': return videoOk(section) ? { text: section.title || 'Con video' } : { text: 'No se ve: falta el enlace', off: true };
    case 'gallery': return photos(section) ? { text: many(photos(section), 'taller', 'talleres') } : { text: 'No se ve: faltan fotos', off: true };
    case 'info': return { text: many((content?.info || []).length, 'pregunta', 'preguntas') };
    case 'stores': return { text: (sectionOf(content, 'facts').stores?.items || []).map((store) => store.city).filter(Boolean).join(' y ') || 'Sin tiendas' };
    case 'testimonials': return opinions(section) ? { text: many(Math.min(SHOWN_OPINIONS, opinions(section)), 'opinión a la vista', 'opiniones a la vista') } : { text: 'No se ve: no hay opiniones', off: true };
    default: return { text: '' };
  }
};

// Lo que dejaría mal el sitio si se publica así, o null.
export const publishProblem = (content) => {
  const number = String(content?.whatsapp?.number || '').replace(/\D/g, '');
  if (!/^591[67]\d{7}$/.test(number)) return { key: 'whatsapp', text: 'El WhatsApp del sitio debe ser 591 y 8 dígitos. Con otro número los clientes no pueden escribir.' };
  const video = sectionOf(content, 'video');
  if (video.enabled && String(video.url || '').trim() && !videoOk(video)) return { key: 'video', text: 'El enlace del video no es de YouTube ni de TikTok.' };
  const store = (sectionOf(content, 'facts').stores?.items || []).find((item) => item?.city && !String(item.address || '').trim());
  if (store) return { key: 'stores', text: `Falta la dirección de ${store.city}.` };
  return null;
};
