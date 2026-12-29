// Estados que se pueden elegir. «Confirmado» se retiró: solo aparece en una
// cotización antigua que todavía lo tenga, para poder verla y avanzarla.
export const QUOTE_STATUS_OPTIONS = ['Cotizado', 'Pagado', 'Embalado', 'Enviado'];

export const statusOptionsFor = (current, options = QUOTE_STATUS_OPTIONS) => (
  !current || options.includes(current) ? options : [current, ...options]
);

// Para el filtro: los de siempre, más un estado retirado si alguna lo tiene.
export const statusFilterOptions = (quotes = [], options = QUOTE_STATUS_OPTIONS) => (
  quotes.some((q) => q?.status === 'Confirmado') ? [...options, 'Confirmado'] : options
);

// Embalar y enviar pasan por la lista de Pedidos: en Historial solo se ofrecen
// a quien puede saltarla, o si el pedido ya está embalado.
export const historyStatusOptions = (current, canSkip) => {
  const options = statusOptionsFor(current);
  return canSkip || ['Embalado', 'Enviado'].includes(current) ? options : options.filter((s) => s !== 'Embalado' && s !== 'Enviado');
};
