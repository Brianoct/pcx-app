// Reparto automático de las cotizaciones que el cliente hace en el sitio:
// cada una nace con vendedor, en vez de esperar a que alguien la tome.
// Mismo criterio y MISMO turno que la bandeja de WhatsApp (lib/whatsapp.js),
// para que el reparto entre vendedores sea parejo sumando los dos canales:
//   1. Si el cliente cambió una cotización suya, va a quien ya la atendía.
//   2. Cartera: el vendedor que ya atiende ese número.
//   3. El siguiente vendedor por turno: quien menos clientes lleva en la
//      semana (lib/salesTurns.js).
// Devuelve { userId, vendorName, reason } o null si queda sin asignar
// (interruptor apagado o nadie elegible). Corre dentro de la transacción que
// guarda la cotización.
const { loadEligibleWhatsAppSalesUsers } = require('./whatsapp');
const { findCustomerOwnerByPhone } = require('./customers');
const { takeTurn } = require('./salesTurns');
const { resolveUserDisplayName } = require('./users');

const SITE_QUOTE_AUTO_ASSIGN_FLAG = 'site_quote_auto_assign';
const REASON_TEXT = { reemplazo: 'ya atendía este pedido', cartera: 'ya atiende a este cliente', turno: 'por turno' };

const isSiteQuoteAutoAssignEnabled = async (client) => {
  const res = await client.query('SELECT enabled FROM feature_flags WHERE key = $1', [SITE_QUOTE_AUTO_ASSIGN_FLAG]);
  return res.rowCount > 0 && Boolean(res.rows[0].enabled);
};

const assignSiteQuoteOwner = async (client, { phone, replaces = null } = {}) => {
  if (!(await isSiteQuoteAutoAssignEnabled(client))) return null;
  const eligible = await loadEligibleWhatsAppSalesUsers(client);
  if (eligible.length === 0) return null;
  const pick = (userId, reason) => {
    const user = eligible.find((row) => Number(row.id) === Number(userId));
    return user ? { userId: Number(user.id), vendorName: resolveUserDisplayName(user, 'Usuario').slice(0, 50), reason } : null;
  };

  // 1. La cotización que reemplaza, solo si es del sitio y del mismo celular:
  //    el número lo manda el navegador y no debe servir para elegir vendedor.
  const digits = String(phone || '').replace(/\D/g, '');
  if (replaces && digits.length >= 7) {
    const previous = await client.query(
      `SELECT user_id FROM quotes
       WHERE id = $1 AND user_id IS NOT NULL AND origen_detalle LIKE 'sitio web · %'
         AND RIGHT(REGEXP_REPLACE(COALESCE(customer_phone, ''), '[^0-9]', '', 'g'), 8) = RIGHT($2, 8)`,
      [replaces, digits]
    );
    const same = previous.rowCount > 0 ? pick(previous.rows[0].user_id, 'reemplazo') : null;
    if (same) return same;
  }

  // 2. Cartera. Gasta un turno igual: la cotización suma a su cuenta de la semana.
  const cartera = await findCustomerOwnerByPhone(phone, client);
  const owner = cartera?.owner_user_id ? pick(cartera.owner_user_id, 'cartera') : null;
  if (owner) return owner;

  // 3. Turno compartido con WhatsApp.
  const next = await takeTurn(client, eligible);
  return pick(next.id, 'turno');
};

module.exports = { REASON_TEXT, SITE_QUOTE_AUTO_ASSIGN_FLAG, assignSiteQuoteOwner };
