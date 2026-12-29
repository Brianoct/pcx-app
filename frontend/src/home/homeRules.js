// Textos y cuentas de Inicio, sin pantalla.
export const bs = (value) => `${Math.round(Number(value || 0)).toLocaleString('es-BO')} Bs`;
export const percent = (value, total) => (Number(total) > 0 ? Math.round((Number(value || 0) / Number(total)) * 100) : 0);

// Contra el mes anterior. Sin ventas ese mes no hay con qué comparar.
export const changeText = (current, before, label) => {
  if (!(Number(before) > 0)) return '';
  const change = Math.round(((Number(current || 0) - Number(before)) / Number(before)) * 100);
  return change === 0 ? `igual que ${label}` : `${Math.abs(change)}% ${change > 0 ? 'más' : 'menos'} que ${label}`;
};

const some = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Tarjetas de «Para hoy»: solo lo que el servidor manda para esta persona.
// `urgent` pinta la tarjeta: algo atrasado o que alguien espera ahora.
export const todayCards = ({ summary, sales, production }) => {
  const { orders, web, stock, followups, whatsapp, reception } = summary || {};
  // El líder ve las cotizaciones de todos; un vendedor, las suyas.
  const quotes = sales && (sales.scope === 'team' ? sales.team : sales.sales);
  return [
    whatsapp && {
      key: 'chats', icon: 'chat', label: 'WhatsApp', value: whatsapp.unread, to: '/whatsapp', urgent: whatsapp.unread > 0,
      detail: whatsapp.unread > 0 ? (whatsapp.unread === 1 ? 'chat sin leer' : 'chats sin leer') : 'al día'
    },
    orders && {
      key: 'prep', icon: 'package', label: 'Por preparar', value: orders.prep, to: '/pedidos?etapa=prep', urgent: orders.late > 0,
      detail: orders.late > 0 ? `${orders.late} con más de 24\u00a0h` : orders.prep > 0 ? 'todos de las últimas 24 h' : 'al día'
    },
    orders && {
      key: 'ship', icon: 'truck', label: 'Por enviar', value: orders.ship, to: '/pedidos?etapa=ship',
      detail: orders.packages > 0 ? some(orders.packages, 'bulto', 'bultos') : orders.ship > 0 ? 'ya embalados' : 'al día'
    },
    followups && {
      key: 'followups', icon: 'clock', label: 'Seguimientos', value: followups.count, to: '/crm?ver=hoy', urgent: followups.late > 0,
      detail: followups.late > 0 ? some(followups.late, 'atrasado', 'atrasados') : followups.count > 0 ? 'para hoy' : 'al día'
    },
    quotes && {
      key: 'open', icon: 'quote', label: 'Por cerrar', value: quotes.pending_count, to: '/history?ver=porcerrar', urgent: false,
      detail: quotes.pending_stale > 0 ? `${quotes.pending_stale} con 3 días o más` : bs(quotes.pending_bs)
    },
    web && {
      key: 'web', icon: 'globe', label: 'Pedidos web', value: web.count, to: '/history?ver=web', urgent: web.count > 0,
      detail: web.count > 0 ? 'sin cerrar · 48 h' : 'al día'
    },
    stock && {
      key: 'stock', icon: 'alert', label: 'Stock bajo', value: stock.count, to: '/inventory?ver=bajo',
      detail: stock.count === 1 ? 'producto' : 'productos'
    },
    production && {
      key: 'lots', icon: 'factory', label: 'En producción', value: production.active, to: '/produccion-linea', urgent: production.stuck > 0,
      detail: production.stuck > 0 ? `${some(production.stuck, 'lote', 'lotes')} sin moverse en 48 h` : 'lotes'
    },
    // Quien recibe va a Recepción cuando hay algo; la planta mira cuánto falta.
    (reception?.count > 0 || production) && {
      key: 'receive', icon: 'package', label: 'Por recibir', value: reception ? reception.count : production.receive,
      to: reception ? '/recepcion' : '/produccion-linea',
      detail: (reception ? reception.count : production.receive) > 0 ? 'de la planta' : 'al día'
    }
  ].filter(Boolean);
};

const STAGES = {
  impresion_3d: 'Impresión 3D', corte_laser: 'Corte láser', punzonado: 'Punzonado', plegado: 'Plegado', soldado: 'Soldado',
  lavado: 'Lavado', pintado: 'Pintado', embalado: 'Embalado', recepcion: 'Recepción'
};
export const productionOf = (overview) => {
  if (!overview?.production) return null;
  const rows = overview.production_stages || [];
  return {
    active: overview.production.active_cards,
    receive: overview.production.por_recibir,
    stuck: rows.reduce((sum, row) => sum + row.stuck, 0),
    stages: Object.keys(STAGES).map((key) => ({ key, label: STAGES[key], ...(rows.find((r) => r.stage === key) || { count: 0, stuck: 0 }) })).filter((row) => row.count > 0)
  };
};

// Un live de hoy manda sobre una campaña en curso; después, lo más próximo.
export const nextCampaign = (campaigns, today) => campaigns
  .filter((c) => c.status === 'anunciada' && String(c.end_date) >= today)
  .sort((a, b) => Number(!(a.kind === 'live' && a.start_date === today)) - Number(!(b.kind === 'live' && b.start_date === today))
    || String(a.start_date).localeCompare(String(b.start_date)))[0] || null;
