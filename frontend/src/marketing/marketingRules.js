// Reglas de Marketing: fechas clave, agenda por semanas y textos de la oferta.
// Las fechas son texto AAAA-MM-DD (día de Bolivia) y se comparan como texto.
const DAY = 86400000;
const ms = (date) => Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`);
const iso = (value) => new Date(value).toISOString().slice(0, 10);
export const addDays = (date, n) => iso(ms(date) + n * DAY);
export const daysBetween = (from, to) => Math.round((ms(to) - ms(from)) / DAY);
export const mondayOf = (date) => addDays(date, -((new Date(ms(date)).getUTCDay() + 6) % 7));

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const parts = (date) => { const d = new Date(ms(date)); return { d: d.getUTCDate(), m: d.getUTCMonth(), y: d.getUTCFullYear(), w: d.getUTCDay() }; };
export const shortDate = (date) => { const p = parts(date); return `${p.d} ${MONTHS[p.m]}`; };
export const longDate = (date) => { const p = parts(date); return `${WEEKDAYS[p.w]} ${p.d} de ${MONTHS_LONG[p.m]}`; };
export const rangeText = (start, end) => {
  if (!end || start === end) return shortDate(start);
  const a = parts(start);
  const b = parts(end);
  return a.m === b.m && a.y === b.y ? `${a.d} al ${b.d} ${MONTHS[b.m]}` : `${shortDate(start)} al ${shortDate(end)}`;
};

// ── Fechas que mueven ventas en Bolivia ────────────────────────────────────
const easter = (y) => {
  const a = y % 19; const b = Math.floor(y / 100); const c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return `${y}-${String(month).padStart(2, '0')}-${String(((h + l - 7 * m + 114) % 31) + 1).padStart(2, '0')}`;
};
const blackFriday = (y) => {
  const first = new Date(Date.UTC(y, 10, 1)).getUTCDay();
  return `${y}-11-${String(1 + ((4 - first + 7) % 7) + 21 + 1).padStart(2, '0')}`;
};
export const keyDates = (from, to) => {
  const rows = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y += 1) {
    rows.push(
      [`${y}-01-02`, 'Vuelta al trabajo y orden de inicio de año'],
      [addDays(easter(y), -48), 'Carnaval'],
      [`${y}-02-14`, 'San Valentín'],
      [`${y}-03-19`, 'Día del Padre'],
      [`${y}-04-12`, 'Día del Niño'],
      [`${y}-05-01`, 'Día del Trabajo'],
      [`${y}-05-27`, 'Día de la Madre'],
      [`${y}-08-06`, 'Fiestas Patrias'],
      [`${y}-09-14`, 'Aniversario de Cochabamba'],
      [`${y}-09-21`, 'Día del Amor y la Primavera'],
      [`${y}-09-24`, 'Aniversario de Santa Cruz'],
      [blackFriday(y), 'Black Friday'],
      [addDays(blackFriday(y), 3), 'Cyber Monday'],
      [`${y}-12-25`, 'Navidad']
    );
  }
  return rows.map(([date, name]) => ({ date, name })).filter((row) => row.date >= from && row.date <= to).sort((a, b) => a.date.localeCompare(b.date));
};

// ── Campañas ───────────────────────────────────────────────────────────────
export const PHASES = { preparacion: 'En preparación', programada: 'Programada', en_curso: 'En curso', terminada: 'Terminada' };
const dayCount = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;
export const countdown = (campaign, today) => {
  const toStart = daysBetween(today, campaign.start_date);
  const toEnd = daysBetween(today, campaign.end_date);
  if (campaign.phase === 'terminada') return `Terminó el ${shortDate(campaign.end_date)}`;
  if (toStart > 0) return toStart === 1 ? 'Empieza mañana' : `Empieza en ${dayCount(toStart)}`;
  if (campaign.phase === 'preparacion') return toStart === 0 ? 'Debía empezar hoy' : `Debía empezar el ${shortDate(campaign.start_date)}`;
  return toEnd === 0 ? 'Último día' : toEnd === 1 ? 'Termina mañana' : `Quedan ${dayCount(toEnd)}`;
};
export const SCOPES = {
  todos: { label: 'Sitio y equipo', detail: 'Vale en el sitio y se aplica solo en Cotizar.' },
  sitio: { label: 'Solo el sitio', detail: 'Solo para pedidos que el cliente arma y envía en línea. En Cotizar no se aplica.' },
  equipo: { label: 'Solo el equipo', detail: 'Se aplica solo en Cotizar. El sitio no lo muestra.' }
};
export const taskProgress = (tasks = [], today) => {
  const done = tasks.filter((task) => task.done).length;
  return { total: tasks.length, done, late: tasks.filter((task) => !task.done && task.due_date && task.due_date < today).length };
};
export const dueText = (task, today) => {
  if (task.done) return task.done_by ? `Listo · ${task.done_by}` : 'Listo';
  if (!task.due_date) return 'Sin fecha';
  const n = daysBetween(today, task.due_date);
  return n < 0 ? `Atrasada ${dayCount(-n)}` : n === 0 ? 'Vence hoy' : n === 1 ? 'Vence mañana' : `Vence el ${shortDate(task.due_date)}`;
};

// Lo que ofrece, en pocas palabras, para listas y tarjetas.
export const PROMO_TOOLS = {
  envio_gratis: { label: 'Envío gratis', icon: 'truck', hint: 'El envío corre por cuenta de PCX desde cierto monto.' },
  regalo: { label: 'Regalo', icon: 'gift', hint: 'La compra se lleva uno o varios productos de regalo.' },
  descuento_accesorios: { label: 'Descuento en accesorios', icon: 'percent', hint: 'Baja el precio de los accesorios. Tableros y combos quedan igual.' },
  cupon: { label: 'Cupón para la próxima', icon: 'tag', hint: 'Quien compra gana un descuento para su siguiente compra.' },
  sorteo: { label: 'Sorteo', icon: 'ticket', hint: 'Cada compra pagada suma tickets con código propio.' }
};
export const offerChips = (campaign) => [
  campaign.discount_percent ? { key: 'dcto', icon: 'percent', text: `${campaign.discount_percent}% en todo${campaign.discount_scope === 'sitio' ? ' (sitio)' : campaign.discount_scope === 'equipo' ? ' (equipo)' : ''}` } : null,
  ...(campaign.promos || []).map((promo) => ({ key: `p${promo.id}`, icon: PROMO_TOOLS[promo.tool]?.icon || 'tag', text: PROMO_TOOLS[promo.tool]?.label || promo.name })),
  campaign.combos?.length > 0 ? { key: 'combos', icon: 'package', text: `${campaign.combos.length} ${campaign.combos.length === 1 ? 'combo' : 'combos'}` } : null
].filter(Boolean);

const money = (value) => `${Math.round(Number(value || 0)).toLocaleString('es-BO')} Bs`;
const giftItems = (config = {}) => (Array.isArray(config.gift_items) ? config.gift_items : (config.gift_skus || []).map((sku) => ({ sku, qty: 1 })));
export const promoDetail = (promo) => {
  const config = promo.config || {};
  const min = Number(config.min_total) > 0 ? `desde ${money(config.min_total)}` : 'sin compra mínima';
  if (promo.tool === 'envio_gratis') return min[0].toUpperCase() + min.slice(1);
  if (promo.tool === 'sorteo') return `${Number(config.bs_per_ticket) > 0 ? `1 ticket por cada ${money(config.bs_per_ticket)}, hasta ${config.max_tickets || 5}` : '1 ticket por cliente'}, ${min}`;
  if (promo.tool === 'cupon') return `${Number(config.discount_percent || 0)}% para la siguiente compra, vale ${Number(config.validity_days || 30)} días, ${min}`;
  if (promo.tool === 'descuento_accesorios') return `${Number(config.discount_percent || 0)}% en accesorios, ${min}`;
  const names = giftItems(config).map((item) => `${Number(item.qty) > 1 ? `${item.qty} × ` : ''}${item.name || item.sku}`);
  return `${config.gift_mode === 'eleccion' && names.length > 1 ? `Uno a elegir: ${names.join(', ')}` : names.join(' + ')}, ${min}${Number(config.gift_limit) > 0 ? `. Hay ${config.gift_limit} de cada uno` : ''}`;
};

// ── Formulario de una promo ────────────────────────────────────────────────
export const promoForm = (promo = null) => {
  const config = promo?.config || {};
  const text = (value, fallback = '') => (value === undefined || value === null ? fallback : String(value));
  return {
    tool: promo?.tool || '', name: promo?.name || '',
    starts_on: text(promo?.starts_on).slice(0, 10), ends_on: text(promo?.ends_on).slice(0, 10),
    min_total: text(config.min_total), exclusion_group: text(config.exclusion_group),
    bs_per_ticket: text(config.bs_per_ticket), max_tickets: text(config.max_tickets, '5'),
    discount_percent: text(config.discount_percent, '10'), validity_days: text(config.validity_days, '30'),
    gift_mode: promo ? (config.gift_mode === 'eleccion' ? 'eleccion' : 'paquete') : 'eleccion', gift_limit: text(config.gift_limit),
    gift_items: giftItems(config).map((item) => ({ sku: String(item.sku || '').toUpperCase(), qty: Math.max(1, Number.parseInt(item.qty, 10) || 1) }))
  };
};
export const promoConfig = (form) => {
  const config = {};
  if (form.min_total !== '') config.min_total = Number(form.min_total);
  if (form.exclusion_group.trim()) config.exclusion_group = form.exclusion_group.trim();
  if (form.tool === 'sorteo') {
    if (form.bs_per_ticket !== '') config.bs_per_ticket = Number(form.bs_per_ticket);
    if (form.max_tickets !== '') config.max_tickets = Number(form.max_tickets);
  }
  if (form.tool === 'cupon' || form.tool === 'descuento_accesorios') config.discount_percent = Number(form.discount_percent || 10);
  if (form.tool === 'cupon') config.validity_days = Number(form.validity_days || 30);
  if (form.tool === 'regalo') {
    config.gift_mode = form.gift_mode;
    // A elección siempre es 1 unidad por venta: el total va en gift_limit.
    config.gift_items = form.gift_mode === 'eleccion' ? form.gift_items.map((item) => ({ ...item, qty: 1 })) : form.gift_items;
    if (Number(form.gift_limit) > 0) config.gift_limit = Number(form.gift_limit);
  }
  return config;
};

// Suma de los productos de un combo a precio normal.
export const comboTotals = (items, products) => items.reduce((sum, item) => {
  const product = products.find((p) => p.sku === item.sku);
  return { sf: sum.sf + (Number(product?.sf) || 0) * item.quantity, cf: sum.cf + (Number(product?.cf) || 0) * item.quantity };
}, { sf: 0, cf: 0 });

// ── Guion y mensaje ────────────────────────────────────────────────────────
const offerLines = (campaign) => [
  campaign.discount_percent ? `${campaign.discount_percent}% de descuento en todos los productos${campaign.discount_scope === 'sitio' ? ' armando el pedido en pcxind.com' : ''}` : null,
  ...(campaign.promos || []).map((promo) => `${promo.name}: ${promoDetail(promo)}`),
  ...(campaign.combos || []).map((combo) => `Combo ${combo.name} a ${money(combo.sf_price)}`)
].filter(Boolean);
export const draftScript = (campaign) => {
  const lines = offerLines(campaign);
  return [
    `Hasta el ${longDate(campaign.end_date)} tenemos ${campaign.name}.`,
    ...lines.map((line) => `• ${line}.`),
    campaign.discount_percent && campaign.discount_scope !== 'sitio' ? 'El descuento ya sale aplicado en la cotización y no se suma con otros.' : null,
    'Pregunta para qué espacio lo necesita y cotiza en el momento.'
  ].filter(Boolean).join('\n');
};
export const draftMessage = (campaign) => {
  const lines = offerLines(campaign);
  return [`¡Hola! Llegó ${campaign.name} a PCX.`, ...lines.map((line) => `✔ ${line}`), `Vale ${campaign.start_date === campaign.end_date ? `solo el ${longDate(campaign.end_date)}` : `del ${shortDate(campaign.start_date)} al ${longDate(campaign.end_date)}`}.`, '¿Te preparo una cotización?'].join('\n');
};

// ── Agenda ─────────────────────────────────────────────────────────────────
// Una fila por semana desde la actual. Una campaña va en la semana en que
// empieza (o en la actual si ya empezó). Las semanas vacías seguidas se juntan.
export const buildAgenda = ({ campaigns = [], events = [], today, weeks = 12 }) => {
  const first = mondayOf(today);
  const last = addDays(first, weeks * 7 - 1);
  const planned = campaigns.filter((c) => c.phase !== 'terminada' && c.start_date <= last);
  const covered = (date) => planned.some((c) => c.kind !== 'live' && addDays(c.start_date, -10) <= date && c.end_date >= date);
  const items = [
    ...planned.filter((c) => c.phase !== 'en_curso').map((c) => ({ type: c.kind === 'live' ? 'live' : 'campana', date: c.start_date < today ? today : c.start_date, time: c.live_time || '', campaign: c })),
    ...events.filter((e) => e.event_date >= today && e.event_date <= last).map((e) => ({ type: 'evento', date: e.event_date, time: e.event_time || '', event: e })),
    ...keyDates(today, last).map((k) => ({ type: 'fecha', date: k.date, time: '', name: k.name, covered: covered(k.date) }))
  ].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const rows = [];
  for (let i = 0; i < weeks; i += 1) {
    const start = addDays(first, i * 7);
    const end = addDays(start, 6);
    const own = items.filter((item) => item.date >= start && item.date <= end);
    const running = planned.find((c) => c.kind !== 'live' && c.start_date <= end && c.end_date >= start)?.name || '';
    const before = rows[rows.length - 1];
    if (own.length === 0 && before?.empty && before.running === running) { before.end = end; before.weeks += 1; } else rows.push({ start, end, weeks: 1, empty: own.length === 0, running, items: own });
  }
  return rows;
};

// Tareas de un área que tocan ahora: atrasadas y las de los próximos días.
export const dueTasks = (campaigns, { area = null, today, days = 7 }) => campaigns
  .filter((c) => c.phase !== 'terminada')
  .flatMap((c) => c.tasks.filter((t) => !t.done && (!area || t.area === area) && t.due_date && t.due_date <= addDays(today, days)).map((t) => ({ ...t, campaign: c })))
  .sort((a, b) => a.due_date.localeCompare(b.due_date));

export { money };
