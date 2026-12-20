// Búsqueda del historial de cotizaciones: por cliente, por celular o por el
// número de la cotización (el que recibe quien cotiza en el sitio web).
export const matchesQuoteSearch = (quote, rawTerm) => {
  const term = String(rawTerm || '').toLowerCase().trim();
  if (!term) return true;
  const phone = String(quote?.customer_phone || '').toLowerCase();
  if (String(quote?.customer_name || '').toLowerCase().includes(term)) return true;
  if (phone.includes(term)) return true;
  const id = String(quote?.id ?? '');
  // "#1234" o "n.º 1234" piden una cotización concreta: solo ese número exacto.
  const reference = term.match(/^(?:#|n\.?\s?[º°o]\.?)\s*(\d+)$/);
  if (reference) return id === reference[1];
  // Solo cifras (con espacios, guiones, paréntesis o +): parte de un celular o
  // el número exacto de la cotización. Un texto con letras no se reduce a sus cifras.
  if (!/^[\d\s()+-]+$/.test(term)) return false;
  const digits = term.replace(/\D/g, '');
  if (!digits) return false;
  return phone.replace(/\D/g, '').includes(digits) || id === digits;
};
