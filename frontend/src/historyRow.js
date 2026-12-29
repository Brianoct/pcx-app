// Reglas de una fila de Historial: qué tan urgente es y hace cuánto llegó.

// Hasta este ancho la tabla no entra junto al menú lateral: van tarjetas.
export const CARDS_MAX_WIDTH = 1100;

const HOUR = 3600000;
// La cotización vale 7 días: pasado ese plazo ya no se resalta como atrasada.
const VALID_HOURS = 7 * 24;

// Color del borde de la fila. Solo lo que pide atención lleva color:
//   review: marcada «Para revisar» · new: pedido del sitio de las últimas 24 h
//   late: pedido del sitio con más de 24 h, mientras siga vigente o si nadie
//   lo atiende (sin vendedor).
export const rowUrgency = (quote, { pending = false, unassigned = false, now = Date.now() } = {}) => {
  if (quote?.review_flag_at) return 'review';
  if (!pending) return '';
  const hours = (now - new Date(quote?.created_at).getTime()) / HOUR;
  if (!Number.isFinite(hours)) return '';
  if (hours < 24) return 'new';
  return unassigned || hours < VALID_HOURS ? 'late' : '';
};

// «hace 3 h», «hace 5 días». Vacío si la fecha no sirve o es futura.
export const ageText = (value, now = Date.now(), fresh = 'recién llegó') => {
  const minutes = Math.floor((now - new Date(value ?? NaN).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return '';
  if (minutes < 1) return fresh;
  if (minutes < 60) return `hace ${minutes} min`;
  if (minutes < 60 * 48) return `hace ${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return days < 60 ? `hace ${days} días` : `hace ${Math.floor(days / 30)} meses`;
};

// Enlace de WhatsApp: un número boliviano de 8 dígitos necesita el 591.
export const whatsappLink = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits.length === 8 ? `591${digits}` : digits}`;
};
