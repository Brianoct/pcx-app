// Lógica del aviso de cotizaciones del sitio (sin React, para probarla).
// «Vistas» = las que el vendedor ya conoce: cerró el aviso o abrió Historial.

const KEY = (userId) => `site_quote_alert_seen_${userId || 'x'}`;

export const loadSeen = (userId, storage = globalThis.localStorage) => {
  try {
    const list = JSON.parse(storage.getItem(KEY(userId)) || '[]');
    return Array.isArray(list) ? list.map(Number).filter(Number.isFinite) : [];
  } catch { return []; }
};

// Solo se guardan las últimas 200: las viejas ya no vuelven en la consulta.
export const saveSeen = (userId, ids, storage = globalThis.localStorage) => {
  try { storage.setItem(KEY(userId), JSON.stringify([...new Set(ids.map(Number))].slice(-200))); } catch { /* modo privado */ }
};

export const unseenQuotes = (pending, seen) => {
  const known = new Set((seen || []).map(Number));
  return (Array.isArray(pending) ? pending : []).filter((quote) => !known.has(Number(quote.id)));
};

// Las que llegaron desde la consulta anterior: esas suenan.
export const freshQuotes = (pending, previousIds) => {
  const before = new Set((previousIds || []).map(Number));
  return (Array.isArray(pending) ? pending : []).filter((quote) => !before.has(Number(quote.id)));
};

export const alertText = (quotes) => {
  if (!quotes.length) return '';
  if (quotes.length === 1) return `${quotes[0].customer_name || 'Un cliente'} hizo una cotización en el sitio y te fue asignada.`;
  return `${quotes.length} cotizaciones del sitio te fueron asignadas y esperan respuesta.`;
};
