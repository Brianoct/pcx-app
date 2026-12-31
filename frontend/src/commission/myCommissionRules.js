const num = (value) => Number(value).toLocaleString('es-BO');

export const money = (value) => `${Number(value || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs`;

// Cada parte en palabras: «5% de tus ventas» y la cuenta que la respalda.
export const partView = (part) => {
  if (part.percent === null || part.percent === undefined) return { title: part.source || 'Sin comisión', sum: '' };
  const label = String(part.base_label || '').replace(/^sus /, 'tus ').replace(/^envíos de /, 'los envíos de ');
  return { title: `${num(part.percent)}% de ${label}`, sum: `${money(part.base)} × ${num(part.percent)}%` };
};

// Para el filtro y las etiquetas de la lista.
export const partName = (part) => (part?.orders === 'envio' ? 'Envíos' : 'Ventas');

export const statusText = (data, isCurrent) => {
  if (data.closed) return `Mes cerrado${data.closed_at ? ` el ${new Date(data.closed_at).toLocaleDateString('es-BO', { timeZone: 'America/La_Paz' })}` : ''}. Este monto ya no cambia.`;
  return isCurrent ? 'Hasta hoy. Cambia con cada venta.' : 'Mes todavía abierto: puede cambiar hasta que Admin lo cierre.';
};

// Cuándo cuenta cada pedido, solo lo que le toca a esta persona.
export const whenText = (parts) => {
  const kinds = new Set((parts || []).map((part) => part.orders).filter(Boolean));
  return [
    kinds.has('venta') && 'Una venta cuenta el día que se cobra.',
    kinds.has('envio') && 'Un envío cuenta el día que el pedido sale del almacén.',
    kinds.size === 0 && (parts || []).some((part) => part.percent !== null && part.base_label) && 'Las ventas cuentan el día que se cobran.',
    (parts || []).some((part) => part.percent !== null) && 'Si algo se anula o se corrige, se resta. Si el mes ya está cerrado, pasa al siguiente.'
  ].filter(Boolean);
};

export const dayText = (date) => { const [, month, day] = String(date || '').split('-').map(Number); return month ? `${day}/${month}` : ''; };
