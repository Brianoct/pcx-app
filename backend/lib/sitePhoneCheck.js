// Celular de los pedidos del sitio. El cliente lo escribe y puede equivocarse
// o poner el de otra persona. Dos resguardos, sin pedirle nada extra:
//   1. Si ese número escribe por WhatsApp a la bandeja, queda confirmado.
//   2. Si la persona dice que no pidió nada, el vendedor marca «Número
//      equivocado»: el pedido deja de esperar respuesta, el vendedor recupera
//      su turno y el número sale de su cartera.
// No se bloquea a nadie.
const { createHttpError } = require('./util');
const { loadEligibleWhatsAppSalesUsers } = require('./whatsapp');

const PHONE_PENDING = 'sin_confirmar';
const PHONE_CONFIRMED = 'confirmado';
const PHONE_WRONG = 'equivocado';
const CONFIRM_WINDOW_DAYS = 30;
const SITE_ORIGIN_LIKE = 'sitio web · %';
const last8 = (column) => `RIGHT(REGEXP_REPLACE(COALESCE(${column}, ''), '[^0-9]', '', 'g'), 8)`;
const digitsOf = (value) => String(value || '').replace(/\D/g, '');

// Números de cotización que el mensaje nombra («cotización N.º 123», «#123»).
const quoteIdsInText = (text) => {
  const ids = new Set();
  const re = /(?:n\.?\s?[º°o]\.?|#|cotizaci[oó]n|pedido)\s*:?\s*(\d{1,9})/gi;
  let match = re.exec(String(text || ''));
  while (match) { ids.add(Number(match[1])); match = re.exec(String(text || '')); }
  return [...ids];
};

// Llega un mensaje de WhatsApp de `fromPhone`. Confirma sus pedidos del sitio
// que esperan confirmación cuando el mensaje es del cliente por iniciativa
// propia: nombra el número del pedido, o nadie de PCX le había escrito después
// de que se guardó. Una respuesta a un mensaje nuestro no confirma nada: puede
// ser la persona diciendo que no pidió.
const confirmSitePhoneFromWhatsApp = async (client, { fromPhone, text = '', conversationId = null } = {}) => {
  const digits = digitsOf(fromPhone);
  if (digits.length < 7) return [];
  const named = quoteIdsInText(text);
  const result = await client.query(
    `UPDATE quotes q
        SET phone_status = $2, phone_checked_at = NOW()
      WHERE q.origen_detalle LIKE $3
        AND q.created_at > NOW() - INTERVAL '${CONFIRM_WINDOW_DAYS} days'
        AND ${last8('q.customer_phone')} = RIGHT($1, 8)
        AND (
          (q.id = ANY($4::int[]) AND q.phone_status IN ($5, $6))
          OR (q.phone_status = $5 AND NOT EXISTS (
            SELECT 1 FROM whatsapp_messages m
            WHERE m.conversation_id = $7 AND m.direction = 'outbound' AND m.created_at > q.created_at
          ))
        )
      RETURNING q.id`,
    [digits, PHONE_CONFIRMED, SITE_ORIGIN_LIKE, named, PHONE_PENDING, PHONE_WRONG, conversationId]
  );
  return result.rows.map((row) => Number(row.id));
};

// El que va antes en la lista: dejarlo como «último asignado» hace que el
// siguiente turno sea de `userId`.
const previousInRotation = (users, userId) => {
  const index = users.findIndex((row) => Number(row.id) === Number(userId));
  if (index < 0 || users.length < 2) return null;
  return users[(index - 1 + users.length) % users.length];
};

// Devuelve el turno a quien lo gastó en este pedido del sitio. Solo si el
// pedido llegó por turno (no por cartera), sigue en Cotizado y el turno no se
// devolvió ya al marcarlo como número equivocado. Corre dentro de la
// transacción de quien llama.
const returnTurnForQuote = async (client, quote, { loadEligible = loadEligibleWhatsAppSalesUsers } = {}) => {
  if (!quote?.user_id) return false;
  if (!String(quote.origen_detalle || '').startsWith('sitio web · ')) return false;
  if (!String(quote.shipping_notes || '').includes('(por turno)')) return false;
  if (String(quote.status || 'Cotizado') !== 'Cotizado' || quote.phone_status === PHONE_WRONG) return false;
  const before = previousInRotation(await loadEligible(client), quote.user_id);
  if (!before) return false;
  await client.query(
    `INSERT INTO whatsapp_round_robin_state (singleton_id, last_assigned_user_id, updated_at)
     VALUES (1, $1, NOW())
     ON CONFLICT (singleton_id) DO UPDATE SET last_assigned_user_id = EXCLUDED.last_assigned_user_id, updated_at = NOW()`,
    [before.id]
  );
  return true;
};

const flagWrongNumber = async (client, { quoteId, userId, isAdmin = false } = {}, { loadEligible = loadEligibleWhatsAppSalesUsers } = {}) => {
  const id = Number(quoteId);
  if (!Number.isInteger(id) || id <= 0) throw createHttpError(400, 'Cotización inválida');
  await client.query('BEGIN');
  try {
    const found = await client.query(
      `SELECT id, user_id, status, customer_phone, origen_detalle, shipping_notes, phone_status FROM quotes WHERE id = $1 FOR UPDATE`,
      [id]
    );
    const quote = found.rows[0];
    if (!quote) throw createHttpError(404, 'Cotización no encontrada');
    if (!String(quote.origen_detalle || '').startsWith('sitio web · ')) throw createHttpError(400, 'Solo aplica a pedidos hechos en el sitio web');
    if (!isAdmin && Number(quote.user_id) !== Number(userId)) throw createHttpError(403, 'Solo quien atiende este pedido puede marcarlo');
    if (quote.status !== 'Cotizado') throw createHttpError(409, 'Este pedido ya avanzó: no se puede marcar como número equivocado');
    if (quote.phone_status === PHONE_CONFIRMED) throw createHttpError(409, 'Este número ya escribió por WhatsApp: está confirmado');
    if (quote.phone_status === PHONE_WRONG) throw createHttpError(409, 'Este pedido ya está marcado como número equivocado');

    await client.query(
      `UPDATE quotes SET phone_status = $2, phone_checked_at = NOW(), phone_flagged_by = $3 WHERE id = $1`,
      [id, PHONE_WRONG, userId]
    );

    // El turno vuelve a quien lo gastó en este pedido.
    const turnReturned = await returnTurnForQuote(client, quote, { loadEligible });

    // El número sale de la cartera del vendedor si este pedido era lo único
    // que lo unía a él: así, si su dueño real escribe un día, entra por turno.
    let carteraCleared = false;
    const digits = digitsOf(quote.customer_phone);
    if (quote.user_id && digits.length >= 7) {
      const cleared = await client.query(
        `UPDATE customers c SET assigned_user_id = NULL, assigned_vendor = NULL, updated_at = NOW()
          WHERE c.assigned_user_id = $1 AND RIGHT(COALESCE(c.phone_normalized, ''), 8) = RIGHT($2, 8)
            AND NOT EXISTS (
              SELECT 1 FROM quotes o WHERE o.id <> $3 AND ${last8('o.customer_phone')} = RIGHT($2, 8)
                AND COALESCE(o.phone_status, '') <> $4
            )`,
        [quote.user_id, digits, id, PHONE_WRONG]
      );
      carteraCleared = cleared.rowCount > 0;
    }
    await client.query('COMMIT');
    return { id, phone_status: PHONE_WRONG, turn_returned: turnReturned, cartera_cleared: carteraCleared };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* conexión cerrada */ }
    throw err;
  }
};

// Solo Admin: deshacer una marca puesta por error. No mueve el turno.
const unflagWrongNumber = async (db, { quoteId }) => {
  const result = await db.query(
    `UPDATE quotes SET phone_status = $2, phone_checked_at = NULL, phone_flagged_by = NULL WHERE id = $1 AND phone_status = $3 RETURNING id`,
    [Number(quoteId), PHONE_PENDING, PHONE_WRONG]
  );
  if (result.rowCount === 0) throw createHttpError(409, 'Este pedido no está marcado como número equivocado');
  return { id: Number(quoteId), phone_status: PHONE_PENDING };
};

module.exports = { PHONE_PENDING, PHONE_CONFIRMED, PHONE_WRONG, confirmSitePhoneFromWhatsApp, flagWrongNumber, previousInRotation, quoteIdsInText, returnTurnForQuote, unflagWrongNumber };
