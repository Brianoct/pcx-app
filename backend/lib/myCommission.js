// «Mi comisión»: cuánto le toca a una persona en un mes, con qué cuenta y qué
// pedidos la forman. El monto sale del mismo cálculo con el que Admin paga
// (commissionTeam), también la foto de un mes cerrado: aquí no se recalcula.
const { pool } = require('../db');
const { loadCommissionSettings } = require('./commission');
const { KIND_SALE, KIND_SHIPMENT } = require('./commissionLedger');
const { computeTeamCommissions } = require('./commissionTeam');
const { resolveInventoryScopeByCity } = require('./inventory');
const { ROLE_KEYS, normalizeRole } = require('./rbac');
const { buildDateFilter, buildReportingCreatedAtExpr } = require('./reporting');
const { alsoSells } = require('./secondRole');
const { createHttpError } = require('./util');

const SALES = [ROLE_KEYS.ventas, 'sales', 'vendedor'];
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

// Las partes de su comisión. Los meses cerrados antes solo guardaban un texto:
// esos llevan el monto y `source`, sin la cuenta.
const partsOf = (row) => {
  if (!row) return [];
  const role = normalizeRole(row.role || '');
  const orders = SALES.includes(role) ? KIND_SALE : role === ROLE_KEYS.almacen ? KIND_SHIPMENT : null;
  const known = Boolean(row.base_label);
  const parts = [{
    key: 'puesto', orders, percent: known ? Number(row.percent) : null, base: known ? Number(row.base) : null,
    base_label: row.base_label || '', source: row.source || '', commission: round2(Number(row.commission || 0) - Number(row.second?.commission || 0))
  }];
  if (row.second) parts.push({ key: 'ventas', orders: KIND_SALE, source: '', ...row.second });
  return parts;
};

// Los movimientos del libro detrás de una parte. Solo se listan sus propias
// ventas o los envíos de su almacén; quien gana de todas las ventas no recibe
// la lista de clientes del negocio.
const loadOrders = async (db, { user, row, part, month, year }) => {
  const local = `(${buildReportingCreatedAtExpr('q')})`;
  const own = part.orders === KIND_SALE;
  const city = resolveInventoryScopeByCity(row.city || '')?.canonical || row.city || '';
  const filter = buildDateFilter(month, year, 'q', own ? 4 : 3);
  const where = own
    ? `q.user_id = $2 AND ${local}::date >= COALESCE($3::date, '2000-01-01'::date)`
    : `LOWER(REGEXP_REPLACE(COALESCE(q.store_location, ''), '[^a-z0-9]+', '', 'g'))
         LIKE '%' || LOWER(REGEXP_REPLACE($2::text, '[^a-z0-9]+', '', 'g')) || '%'`;
  const params = own ? [part.orders, Number(user.id), part.key === 'ventas' ? part.since || null : null] : [part.orders, city];
  const { rows } = await db.query(
    `SELECT q.id, q.quote_id, q.total, q.reason, to_char(${local}, 'YYYY-MM-DD') AS date, qq.customer_name,
            (qq.id IS NULL) AS deleted, (qq.user_id IS DISTINCT FROM q.user_id) AS moved
     FROM commission_entries q LEFT JOIN quotes qq ON qq.id = q.quote_id
     WHERE q.kind = $1 AND ${where}${filter.sql}
     ORDER BY q.created_at DESC, q.id DESC`,
    [...params, ...filter.params]
  );
  return rows.map((entry) => ({
    id: Number(entry.id), part: part.key, quote_id: entry.quote_id === null ? null : Number(entry.quote_id), customer: entry.customer_name || null,
    date: entry.date, total: Number(entry.total), pays: part.percent === null ? null : round2(Number(entry.total) * part.percent / 100),
    note: noteOf(entry, part.orders)
  }));
};

// Por qué un movimiento no es un cobro o envío común.
const noteOf = ({ reason, total, deleted, moved }, kind) => {
  if (deleted) return 'Cotización eliminada';
  if (reason === 'reverso') return kind === KIND_SHIPMENT ? 'Se anuló el envío' : 'Se anuló el cobro';
  if (reason !== 'ajuste') return '';
  if (kind === KIND_SALE && moved && Number(total) < 0) return 'Pasó a otro vendedor';
  return 'Corrección o cambio de vendedor';
};

const loadMyCommission = async (user, monthRaw, yearRaw, { db = pool, compute = computeTeamCommissions, loadSettings = loadCommissionSettings } = {}) => {
  const month = Number.parseInt(monthRaw, 10);
  const year = Number.parseInt(yearRaw, 10);
  if (!Number.isInteger(month) || !Number.isInteger(year)) throw createHttpError(400, 'Indica el mes y el año');
  const team = await compute(month, year);
  if (team.error) throw createHttpError(400, team.error);
  const row = (team.users || []).find((item) => Number(item.user_id) === Number(user.id)) || null;
  const parts = partsOf(row);
  const lists = await Promise.all(parts.filter((part) => part.orders).map((part) => loadOrders(db, { user, row, part, month, year })));
  const settings = team.closed ? null : await loadSettings();
  const isSeller = Boolean(row) && SALES.includes(normalizeRole(row.role || ''));
  return {
    month, year, closed: Boolean(team.closed), closed_at: team.closed_at || null,
    commission: round2(row?.commission), is_top_seller: Boolean(row?.is_top_seller), also_sells: alsoSells(user),
    parts, orders: lists.flat().sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id || a.part.localeCompare(b.part)),
    // La regla del mejor en ventas solo le sirve a quien compite por ella.
    top_rule: isSeller && settings ? { top: Number(settings.ventas_top_percent || 0), regular: Number(settings.ventas_regular_percent || 0) } : null
  };
};

module.exports = { loadMyCommission, noteOf, partsOf };
