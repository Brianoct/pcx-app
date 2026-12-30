import { normalizeRole } from './roleAccess';

// Reglas de Pedidos: en qué etapa está, qué va primero, cuándo está atrasado,
// cómo se entrega y qué dice la etiqueta.

export const STAGES = [
  { key: 'prep', label: 'Por preparar', statuses: ['Pagado', 'Confirmado'], empty: 'No hay pedidos por preparar.' },
  { key: 'ship', label: 'Por enviar', statuses: ['Embalado'], empty: 'No hay pedidos por enviar.' },
  { key: 'sent', label: 'Enviados', statuses: ['Enviado'], empty: 'Todavía no hay pedidos enviados.' }
];
export const stageOf = (status) => STAGES.find((stage) => stage.statuses.includes(status))?.key || null;

// Desde cuándo espera: la fecha de cobro. Sin ella, la de la cotización.
export const waitingSince = (quote) => quote?.paid_at || quote?.created_at || null;
const time = (quote) => new Date(waitingSince(quote) ?? NaN).getTime() || 0;

// Lo pendiente, del cobro más antiguo al más nuevo; lo enviado, al revés. Cada
// persona puede invertirlo en cada etapa (`orders`: { prep: 'new' }).
export const stageOrder = (stage, orders = {}) => (['old', 'new'].includes(orders?.[stage]) ? orders[stage] : stage === 'sent' ? 'new' : 'old');
export const sortStage = (quotes, stage, orders) => {
  const way = stageOrder(stage, orders) === 'new' ? -1 : 1;
  return [...quotes].sort((a, b) => way * (time(a) - time(b) || a.id - b.id));
};

const LATE_HOURS = 24;
export const pedidoUrgency = (quote, now = Date.now()) => {
  if (quote?.review_flag_at) return 'review';
  const pending = ['prep', 'ship'].includes(stageOf(quote?.status));
  return pending && now - time(quote) >= LATE_HOURS * 3600000 && time(quote) > 0 ? 'late' : '';
};

// Embalar sin completar la lista: la misma regla que backend/lib/packing.js.
export const canSkipChecklist = (role) => ['admin', 'almacen lider'].includes(normalizeRole(role || ''));

const SITE_START = 'Cotización hecha por el cliente en el sitio web.';
const siteDelivery = (quote) => {
  const notes = String(quote?.shipping_notes || '');
  return notes.startsWith(SITE_START) ? (notes.match(/Entrega: (recojo en tienda|entrega en|envío a)/) || [])[1] : null;
};

// Recojo o envío, solo cuando el pedido lo dice. Si no, null.
export const deliveryInfo = (quote) => {
  const site = siteDelivery(quote);
  if (site === 'recojo en tienda') return { kind: 'pickup', text: 'Recojo en tienda' };
  if (site === 'entrega en' || quote?.delivery_label || Number(quote?.delivery_fee_bs) > 0) return { kind: 'local', text: 'Envío local' };
  const department = String(quote?.department || '').trim().toLowerCase();
  const store = String(quote?.store_location || '').trim().toLowerCase();
  if (site === 'envío a' || (department && store && department !== store)) return { kind: 'ship', text: 'Envío' };
  return null;
};

// Frases que el sitio agrega solo para el equipo (backend/lib/siteQuote.js).
// Se quitan de la etiqueta; lo que escribió el cliente o el vendedor queda.
const INTERNAL = [
  /Cotización hecha por el cliente en el sitio web\./,
  /Asignada automáticamente a .*?\.(?= Entrega: |$)/,
  /Sin vendedor asignado\./,
  /Entrega: (?:recojo en tienda|entrega|envío) (?:en|a) .*?\.(?= |$)/,
  /[^.]*?: \d+(?:[.,]\d+)?% de descuento en todos los productos .*?ya aplicado al total\./,
  /Envío local calculado con la ubicación del cliente: .*?ya incluido en el total\./,
  /El envío no está cotizado ni incluido en el total\./,
  /El cliente la cambió: reemplaza a la cotización N\.º \d+\./,
  /Nota del sitio \(sin verificar\):/
];
export const labelNotes = (quote) => {
  let notes = String(quote?.shipping_notes || '').replace(/\s+/g, ' ').trim();
  if (notes.startsWith(SITE_START)) {
    for (const pattern of INTERNAL) notes = notes.replace(pattern, '').replace(/\s+/g, ' ').trim();
  }
  return notes;
};

// Clave de cada línea de la lista, igual a backend/lib/packing.js. Se usa
// cuando la lista se arma aquí porque el servidor no respondió.
export const withPackKeys = (items) => {
  const seen = new Map();
  return items.map((item) => {
    if (!item.isCheckable || item.key) return item;
    const base = `${item.isGift ? 'R' : 'P'}|${String(item.sku || item.displayName || '').trim().toUpperCase()}|${item.qty}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return { ...item, key: `${base}|${n}` };
  });
};

// Productos por paquete: «1 × Gancho (Docena)» son 12 piezas, no una.
export const packText = (item) => {
  const label = `${item.displayName || ''} ${item.pack_label || ''}`;
  const qty = Number(item.qty) || 1;
  if (/media docena/i.test(label)) return `${qty} ${qty === 1 ? 'media docena' : 'medias docenas'} = ${qty * 6} piezas`;
  if (/\bdocena\b/i.test(label)) return `${qty} ${qty === 1 ? 'docena' : 'docenas'} = ${qty * 12} piezas`;
  return Number(item.pack_pieces) > 1 ? `Son ${qty * Number(item.pack_pieces)} piezas` : '';
};
