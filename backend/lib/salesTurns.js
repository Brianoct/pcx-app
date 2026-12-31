// A quién le toca el próximo cliente del sitio o de WhatsApp. Cada cliente que
// un vendedor cotiza o recibe gasta un turno, venga de donde venga: así quien
// ya atendió a cuatro no recibe otro nuevo hasta que los demás lo alcanzan.
//
// La cuenta no se guarda: sale de las cotizaciones y los chats de la semana.
// Por eso borrar una cotización, marcar un número equivocado o reasignar
// corrige los turnos solo. Empieza de cero cada lunes (hora de Bolivia).
//   · El mismo cliente cuenta una vez, aunque tenga varias cotizaciones y un chat.
//   · A igual cuenta, sigue el orden de la lista después del último asignado.
const { REPORTING_TIMEZONE } = require('./reporting');

const WEEK_START = `(date_trunc('week', timezone('${REPORTING_TIMEZONE}', NOW())) AT TIME ZONE '${REPORTING_TIMEZONE}')`;
const last8 = (column) => `RIGHT(REGEXP_REPLACE(COALESCE(${column}, ''), '[^0-9]', '', 'g'), 8)`;
const customerKey = (column, fallback) => `CASE WHEN LENGTH(${last8(column)}) >= 7 THEN ${last8(column)} ELSE ${fallback} END`;

// Map de id de vendedor a clientes distintos en la semana.
const loadWeekCustomers = async (db, userIds) => {
  const ids = (userIds || []).map(Number);
  if (ids.length === 0) return new Map();
  const result = await db.query(
    `SELECT user_id, COUNT(DISTINCT customer)::int AS customers FROM (
       SELECT q.user_id, ${customerKey('q.customer_phone', "'cotizacion-' || q.id")} AS customer
         FROM quotes q
        WHERE q.user_id = ANY($1::int[]) AND (q.created_at AT TIME ZONE 'UTC') >= ${WEEK_START}
          AND COALESCE(q.phone_status, '') <> 'equivocado'
       UNION ALL
       SELECT c.assigned_user_id, ${customerKey('ct.wa_phone', "'chat-' || c.id")}
         FROM whatsapp_conversations c
         JOIN whatsapp_contacts ct ON ct.id = c.contact_id
        WHERE c.assigned_user_id = ANY($1::int[]) AND EXISTS (
          SELECT 1 FROM whatsapp_assignment_logs l
           WHERE l.conversation_id = c.id AND l.assigned_user_id = c.assigned_user_id
             AND (l.created_at AT TIME ZONE 'UTC') >= ${WEEK_START})
     ) seen GROUP BY user_id`,
    [ids]
  );
  return new Map(result.rows.map((row) => [Number(row.user_id), Number(row.customers)]));
};

// De los que menos clientes llevan, el primero después del último asignado.
const nextByTurn = (users, customers, lastAssignedId) => {
  if (!Array.isArray(users) || users.length === 0) return null;
  const last = users.findIndex((row) => Number(row.id) === Number(lastAssignedId));
  const order = [...users.slice(last + 1), ...users.slice(0, last + 1)];
  const count = (row) => customers?.get(Number(row.id)) || 0;
  return order.reduce((best, row) => (count(row) < count(best) ? row : best));
};

// Entrega un turno. La fila se bloquea hasta que termina la transacción de
// quien llama: dos clientes simultáneos no van al mismo vendedor.
const takeTurn = async (client, users) => {
  if (!Array.isArray(users) || users.length === 0) return null;
  await client.query(
    `INSERT INTO whatsapp_round_robin_state (singleton_id, last_assigned_user_id, updated_at)
     VALUES (1, NULL, NOW()) ON CONFLICT (singleton_id) DO NOTHING`
  );
  const state = await client.query('SELECT last_assigned_user_id FROM whatsapp_round_robin_state WHERE singleton_id = 1 FOR UPDATE');
  const next = nextByTurn(users, await loadWeekCustomers(client, users.map((row) => row.id)), state.rows[0]?.last_assigned_user_id);
  await client.query('UPDATE whatsapp_round_robin_state SET last_assigned_user_id = $1, updated_at = NOW() WHERE singleton_id = 1', [next.id]);
  return next;
};

// Para Admin: cuántos lleva cada uno esta semana y a quién le toca.
const loadTurnBoard = async (db, users) => {
  const customers = await loadWeekCustomers(db, users.map((row) => row.id));
  const state = await db.query('SELECT last_assigned_user_id FROM whatsapp_round_robin_state WHERE singleton_id = 1');
  const next = nextByTurn(users, customers, state.rows[0]?.last_assigned_user_id);
  return { next_user_id: next ? Number(next.id) : null, rows: users.map((row) => ({ user_id: Number(row.id), customers: customers.get(Number(row.id)) || 0 })) };
};

module.exports = { loadTurnBoard, loadWeekCustomers, nextByTurn, takeTurn };
