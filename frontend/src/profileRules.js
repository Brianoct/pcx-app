export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const birthParts = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  return match ? { d: String(Number(match[3])), m: String(Number(match[2])), y: match[1] } : { d: '', m: '', y: '' };
};
export const daysIn = ({ m, y }) => (m ? new Date(Number(y || 2000), Number(m), 0).getDate() : 31);
// AAAA-MM-DD, null si está vacía, o undefined si falta una de las tres partes.
export const birthValue = ({ d, m, y }) => {
  if (!d && !m && !y) return null;
  if (!d || !m || !y) return undefined;
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(Number(d), daysIn({ m, y }))).padStart(2, '0')}`;
};
export const birthText = (value) => {
  const { d, m, y } = birthParts(value);
  return d ? `${d} de ${MONTHS[Number(m) - 1]} de ${y}` : '';
};

export const initials = (name, email) => {
  const words = (String(name || '').trim() || String(email || '').split('@')[0]).split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words.at(-1)[0]).toUpperCase();
};

// Lo que falta para que Administración pueda pagar y ubicar a la persona.
export const missingData = (user) => [
  !user?.payment_qr_url && 'tu QR de pago',
  !user?.phone && 'tu celular',
  !user?.national_id && 'tu carnet',
  !(user?.emergency_contact_name && user?.emergency_contact_phone) && 'un contacto de emergencia'
].filter(Boolean);
export const listText = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} y ${items.at(-1)}`);
