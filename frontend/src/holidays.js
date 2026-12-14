// Navidad y Año Nuevo 2026 en el inicio público: una promoción por semana,
// de lunes a domingo, del 14 de diciembre al 10 de enero (hora de Bolivia,
// UTC−4). El texto de cada promo y las fotos los pone Marketing en el editor
// del sitio (Navidad y Año Nuevo). Fuera de esas fechas el inicio vuelve solo
// a su diseño normal.
export const HOLIDAY_WEEKS = [
  { tag: 'Semana 1', startsAt: Date.parse('2026-12-14T04:00:00Z'), dates: '14 al 20 de diciembre', until: 'domingo 20', reveal: 'lunes 14' },
  { tag: 'Navidad', startsAt: Date.parse('2026-12-21T04:00:00Z'), dates: '21 al 27 de diciembre', until: 'domingo 27', reveal: 'lunes 21' },
  { tag: 'Año Nuevo', startsAt: Date.parse('2026-12-28T04:00:00Z'), dates: '28 de diciembre al 3 de enero', until: 'domingo 3 de enero', reveal: 'lunes 28' },
  { tag: 'Reyes', startsAt: Date.parse('2027-01-04T04:00:00Z'), dates: '4 al 10 de enero', until: 'domingo 10 de enero', reveal: 'lunes 4' }
];
export const HOLIDAYS_END = Date.parse('2027-01-11T04:00:00Z');
// El árbol, el muñeco de nieve y el nacimiento se quedan hasta el 25.
export const CHRISTMAS_END = Date.parse('2026-12-26T04:00:00Z');

// Para revisar antes de la fecha: ?fiestas=1 … ?fiestas=4 (semana) o
// ?fiestas=off (diseño normal) en la dirección.
const readOverride = () => {
  if (typeof window === 'undefined') return '';
  const text = `${window.location.search || ''}&${String(window.location.hash || '').split('?')[1] || ''}`;
  const match = text.match(/(?:^|[?&])fiestas=([1-4]|off)\b/);
  return match ? match[1] : '';
};

// Devuelve la semana activa o null. `force`: muestra la campaña aunque aún no
// empiece o ya haya terminado (vista previa del editor).
export const getHolidays = (now = Date.now(), { override = readOverride(), force = false } = {}) => {
  if (override === 'off') return null;
  let index = -1;
  if (override) index = Number(override) - 1;
  else if (now >= HOLIDAY_WEEKS[0].startsAt && now < HOLIDAYS_END) {
    HOLIDAY_WEEKS.forEach((week, i) => { if (now >= week.startsAt) index = i; });
  } else if (force) index = now >= HOLIDAYS_END ? HOLIDAY_WEEKS.length - 1 : 0;
  if (index < 0) return null;
  return {
    index,
    week: HOLIDAY_WEEKS[index],
    weeks: HOLIDAY_WEEKS,
    christmas: override ? index <= 1 : now < CHRISTMAS_END
  };
};

// Texto de la promo de una semana, tal como lo escribió Marketing.
export const holidayPromo = (content, index) => {
  const entry = content?.holidays?.weeks?.[index] || {};
  return { title: String(entry.title || '').trim(), detail: String(entry.detail || '').trim() };
};

// Foto de cada línea (taller / casa): la que Marketing subió en el editor o,
// si no subió ninguna, la que viene con el sitio.
const LINE_PHOTOS = { acero: '/lineas/acero.jpg', armonia: '/lineas/armonia.jpg' };
export const linePhoto = (content, line) => String(content?.holidays?.[`${line}_image`] || '').trim() || LINE_PHOTOS[line] || '';

// Texto corto de la promo de regalo, para la portada y el mensaje a Ventas.
export const giftPromoTitle = (gift) => (gift ? `Regalo con tu compra desde ${gift.min_total} Bs` : '');
