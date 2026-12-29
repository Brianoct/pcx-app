// Celular de los pedidos del sitio: lo escribe el cliente. Etiqueta para
// Historial y revisión suave del número en el formulario del sitio.
export const sitePhoneTag = (quote, isSite = true) => {
  if (!isSite) return null;
  if (quote?.phone_status === 'equivocado') return { kind: 'wrong', text: 'Número equivocado', title: 'La persona de ese número dijo que no hizo el pedido' };
  if (quote?.phone_status === 'confirmado') return { kind: 'ok', text: 'WhatsApp confirmado', title: 'Ese número escribió por WhatsApp' };
  if (quote?.phone_status === 'sin_confirmar' && quote?.status === 'Cotizado') return { kind: 'unsure', text: 'WhatsApp sin confirmar', title: 'El cliente escribió este número en el sitio. Todavía no escribió desde él.' };
  return null;
};

// Número como lo lee una persona: 7000 0000 (Bolivia) o tal cual si es otro.
export const readablePhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  const local = digits.length === 11 && digits.startsWith('591') ? digits.slice(3) : digits;
  if (local.length === 8) return `${local.slice(0, 4)} ${local.slice(4)}`;
  return String(phone || '').trim();
};

// Aviso suave, nunca bloquea: un celular de Bolivia tiene 8 dígitos y empieza
// con 6 o 7. Otros números (extranjeros) pasan con una pregunta.
export const phoneCheck = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return null;
  const local = digits.length === 11 && digits.startsWith('591') ? digits.slice(3) : digits;
  const bolivian = local.length === 8 && /^[67]/.test(local);
  return bolivian
    ? { ok: true, text: `Te escribiremos al ${readablePhone(phone)}. Revisa que sea tu WhatsApp.` }
    : { ok: false, text: `¿Seguro que ${readablePhone(phone)} es tu WhatsApp? Los celulares de Bolivia tienen 8 dígitos y empiezan con 6 o 7.` };
};
