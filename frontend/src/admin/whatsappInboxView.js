// Presentación de la bandeja de WhatsApp: horas, separadores de día, palomitas
// y etiquetas. Funciones puras, sin React, para poder probarlas.
const TZ = 'America/La_Paz';
const dayKey = (value) => {
  if (value === null || value === undefined || value === '') return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
};
const daysBetween = (fromKey, toKey) => Math.round((Date.parse(`${toKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / 86400000);

export const timeLabel = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-BO', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
};

// Separador de día dentro del chat: Hoy, Ayer, el día de la semana o la fecha.
export const dayLabel = (value, now = Date.now()) => {
  const key = dayKey(value);
  if (!key) return '';
  const diff = daysBetween(key, dayKey(now));
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  const date = new Date(value);
  if (diff > 1 && diff < 7) {
    const name = new Intl.DateTimeFormat('es-BO', { timeZone: TZ, weekday: 'long' }).format(date);
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
  return new Intl.DateTimeFormat('es-BO', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(date);
};

// Hora corta de la lista de chats: hora si es hoy, «Ayer», o la fecha.
export const listTimeLabel = (value, now = Date.now()) => {
  const key = dayKey(value);
  if (!key) return '';
  const diff = daysBetween(key, dayKey(now));
  if (diff === 0) return timeLabel(value);
  if (diff === 1) return 'Ayer';
  return new Intl.DateTimeFormat('es-BO', { timeZone: TZ, day: '2-digit', month: '2-digit', year: '2-digit' }).format(new Date(value));
};

// Mensajes con un separador antes del primero de cada día.
export const withDayDividers = (messages = [], now = Date.now()) => {
  const out = [];
  let last = '';
  messages.forEach((message) => {
    const key = dayKey(message.created_at);
    if (key && key !== last) { out.push({ divider: true, key: `d-${key}`, label: dayLabel(message.created_at, now) }); last = key; }
    out.push({ divider: false, key: `m-${message.id}`, message });
  });
  return out;
};

export const initialsOf = (name = '', phone = '') => {
  const words = String(name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return String(phone || '').replace(/\D/g, '').slice(-2) || '?';
  return (words[0][0] + (words[1] ? words[1][0] : '')).toUpperCase();
};

// Color estable del avatar según el teléfono o el nombre.
const AVATAR_COLORS = ['#0e7490', '#b45309', '#6d28d9', '#be123c', '#15803d', '#1d4ed8', '#a21caf', '#475569'];
export const avatarColor = (seed = '') => {
  const text = String(seed || '');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) % 9973;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
};

// Palomitas de un mensaje enviado, según el estado que informa WhatsApp.
export const tickFor = (message = {}) => {
  if (message.direction === 'inbound') return null;
  const status = String(message.status || '').trim().toLowerCase();
  if (status === 'read') return { kind: 'read', label: 'Leído' };
  if (status === 'delivered') return { kind: 'delivered', label: 'Entregado' };
  if (status === 'failed') return { kind: 'failed', label: 'No se envió' };
  return { kind: 'sent', label: 'Enviado' };
};

// De dónde salió un mensaje nuestro: quién lo envió desde el panel, o el teléfono.
export const senderLabel = (message = {}) => {
  if (message.direction === 'inbound') return '';
  const source = String(message.source || '').trim();
  if (source === 'phone') return 'Desde el teléfono';
  if (source === 'history') return '';
  return message.sent_by_name ? String(message.sent_by_name) : '';
};

const TYPE_LABELS = {
  image: 'Foto', video: 'Video', audio: 'Audio', document: 'Documento', sticker: 'Sticker', location: 'Ubicación',
  contacts: 'Contacto', reaction: 'Reacción', interactive: 'Respuesta con botón', button: 'Respuesta con botón',
  template: 'Mensaje de plantilla', unsupported: 'Mensaje no compatible con esta bandeja'
};
const MEDIA = ['image', 'video', 'audio', 'document'];
// Texto de la burbuja. Un adjunto que ya se muestra no repite «[Imagen]».
export const bubbleText = (message = {}) => {
  const type = String(message.message_type || 'text').trim().toLowerCase();
  const text = String(message.text_body || '').trim();
  const placeholder = /^\[[^\]]*\]$/.test(text);
  if (MEDIA.includes(type) || type === 'location') return placeholder ? '' : text;
  if (text && !placeholder) return text;
  return TYPE_LABELS[type] || 'Mensaje';
};

// Tipo de mensaje de WhatsApp para un archivo que se adjunta.
export const mediaTypeForFile = (file = {}) => {
  const mime = String(file.type || '').toLowerCase();
  if (/^image\/(jpeg|png)$/.test(mime)) return 'image';
  if (/^video\/(mp4|3gpp)$/.test(mime)) return 'video';
  if (/^audio\//.test(mime)) return 'audio';
  return 'document';
};

export const FILTERS = [
  { key: 'all', label: 'Todos' },
  { key: 'unread', label: 'Sin leer' },
  { key: 'waiting', label: 'Por responder' },
  { key: 'unassigned', label: 'Sin asignar', adminOnly: true }
];
// El último mensaje es del cliente: alguien tiene que contestar.
export const isWaiting = (c = {}) => Boolean(c.last_inbound_at) && (!c.last_outbound_at || new Date(c.last_inbound_at) > new Date(c.last_outbound_at));
export const filterConversations = (conversations = [], filter = 'all') => {
  if (filter === 'unread') return conversations.filter((c) => Number(c.unread_count) > 0);
  if (filter === 'waiting') return conversations.filter(isWaiting);
  if (filter === 'unassigned') return conversations.filter((c) => !c.assigned_user_id);
  return conversations;
};
export const unreadTotal = (conversations = []) => conversations.reduce((sum, c) => sum + (Number(c.unread_count) > 0 ? 1 : 0), 0);

// ── Respuestas rápidas ──────────────────────────────────────────────────────
// «{nombre}» se cambia por el primer nombre del cliente; sin nombre, se quita.
export const fillQuickReply = (text = '', name = '') => {
  const first = String(name || '').replace(/[^\p{L}\p{N}\s.'-]/gu, ' ').trim().split(/\s+/)[0] || '';
  const useful = /\p{L}/u.test(first) ? first : '';
  return String(text || '').replace(/[ \t]*\{nombre\}/gi, (match) => (useful ? match.replace(/\{nombre\}/i, () => useful) : '')).trim();
};
const plain = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const activeReplies = (rows = []) => rows.filter((r) => r.is_active && r.reply_type === 'text' && r.body_text);
export const matchReplies = (list = [], query = '') => {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const hits = list.filter((r) => words.every((w) => plain(`${r.title} ${r.body_text}`).includes(w)));
  // Primero las que coinciden en el título.
  return words.length ? hits.sort((a, b) => Number(words.every((w) => plain(b.title).includes(w))) - Number(words.every((w) => plain(a.title).includes(w)))) : hits;
};
// «/pago» en el cuadro de texto busca «pago»; cualquier otra cosa no.
export const slashQuery = (text = '') => (/^\/[^\n/]*$/.test(text) ? text.slice(1) : null);

// ── Plantillas aprobadas ────────────────────────────────────────────────────
// Texto de la plantilla con los datos escritos; lo que falta se ve como «___».
const TEMPLATE_VARIABLE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
export const fillTemplate = (text = '', values = {}) => String(text || '')
  .replace(TEMPLATE_VARIABLE, (_all, key) => String(values?.[key] ?? '').trim() || '___');
export const templatePreview = (template = {}, values = {}) => [
  fillTemplate(template.header, values.header), fillTemplate(template.body, values.body), template.footer
].filter(Boolean).join('\n\n');
// ¿Están escritos todos los datos que pide la plantilla?
export const templateReady = (template = null, values = {}) => Boolean(template && template.supported)
  && ['header', 'body'].every((group) => (template.variables?.[group] || []).every((key) => String(values?.[group]?.[key] ?? '').trim()));
export const TEMPLATE_CATEGORY_LABELS = { UTILITY: 'Servicio', MARKETING: 'Promoción', AUTHENTICATION: 'Código' };
