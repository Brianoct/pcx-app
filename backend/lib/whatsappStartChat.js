// Chat nuevo desde la bandeja: abrir la conversación de un número para
// escribirle primero (con una plantilla aprobada).
//
// Reglas de reparto, las mismas del resto del sistema:
//  - Solo Admin reasigna. Un vendedor no puede abrir el chat de un cliente
//    que atiende otra persona, ni por la conversación ni por la cartera.
//  - Si el número es de la cartera de un vendedor, el chat queda con él.
//  - Un número nuevo que abre un vendedor queda con ese vendedor, sin mover
//    el turno del reparto automático.
//  - Un chat que ya existe y está sin asignar lo reparte Admin: un vendedor
//    no se lo puede quedar escribiendo el número.
const { createHttpError } = require('./util');

// Celular a formato internacional, solo dígitos. Un número boliviano de 8
// dígitos recibe el 591; con código de país se respeta tal cual.
const normalizeStartPhone = (value = '') => {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^[67]\d{7}$/.test(digits)) digits = `591${digits}`;
  if (digits.length < 10 || digits.length > 15) return '';
  return digits;
};

const resolveStartChat = async (client, { phone, name = '', user }, deps = {}) => {
  const {
    ensureConversation = require('./whatsapp').ensureConversationForPhone,
    findOwner = require('./customers').findCustomerOwnerByPhone
  } = deps;
  const waPhone = normalizeStartPhone(phone);
  if (!waPhone) throw createHttpError(400, 'Escribe un celular válido, con código de país si no es de Bolivia.');
  const isAdmin = user?.scope === 'all';
  const userId = Number(user?.id);

  // Cartera: ¿este número ya es cliente de alguien?
  const cartera = await findOwner(waPhone, client).catch(() => null);
  const ownerId = cartera?.owner_user_id && cartera.owner_active ? Number(cartera.owner_user_id) : null;
  if (!isAdmin && ownerId && ownerId !== userId) {
    throw createHttpError(409, `Este cliente lo atiende ${cartera.owner_name || 'otra persona'}. Solo Admin puede reasignarlo.`);
  }

  const cleanName = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 120) || null;
  const before = await client.query(
    `SELECT c.id, c.assigned_user_id FROM whatsapp_conversations c
     JOIN whatsapp_contacts ct ON ct.id = c.contact_id WHERE ct.wa_phone = $1`,
    [waPhone]
  );
  const existed = before.rowCount > 0;
  if (!isAdmin && existed) {
    const current = before.rows[0].assigned_user_id ? Number(before.rows[0].assigned_user_id) : null;
    if (current && current !== userId) throw createHttpError(409, 'Este chat ya lo atiende otra persona. Solo Admin puede reasignarlo.');
    if (!current && ownerId !== userId) throw createHttpError(409, 'Este chat ya existe y está sin asignar. Admin lo reparte.');
  }
  const { conversationId, assignedUserId } = await ensureConversation(client, waPhone, cleanName || cartera?.customer_name || null);

  if (!isAdmin && assignedUserId && assignedUserId !== userId) {
    throw createHttpError(409, 'Este chat ya lo atiende otra persona. Solo Admin puede reasignarlo.');
  }
  // Sin dueño todavía: queda con el vendedor de la cartera o con quien lo abre.
  // Admin lo abre sin asignar (lo reparte desde el menú del chat).
  let assignedTo = assignedUserId || null;
  const target = assignedUserId ? null : (ownerId || (isAdmin ? null : userId));
  if (target) {
    await client.query('UPDATE whatsapp_conversations SET assigned_user_id = $2, updated_at = NOW() WHERE id = $1', [conversationId, target]);
    await client.query(
      `INSERT INTO whatsapp_assignment_logs (conversation_id, previous_user_id, assigned_user_id, reason, changed_by)
       VALUES ($1, NULL, $2, $3, $4)`,
      [conversationId, target, ownerId ? 'chat_started_cartera_owner' : 'chat_started_by_seller', userId]
    );
    assignedTo = target;
  }
  return { conversation_id: conversationId, created: !existed, assigned_user_id: assignedTo, phone: waPhone };
};

module.exports = { normalizeStartPhone, resolveStartChat };
