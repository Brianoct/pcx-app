// Segundo puesto: quien trabaja en otra área y además vende. Recibe clientes
// por turno, es dueño de lo que cotiza y gana un % de sus propias ventas desde
// una fecha, encima de la comisión de su puesto. Nunca es «mejor en ventas».
const { ROLE_KEYS, normalizeRole } = require('./rbac');
const { KIND_SALE } = require('./commissionLedger');
const { buildDateFilter, buildReportingCreatedAtExpr } = require('./reporting');
const { createHttpError } = require('./util');

const SECOND_ROLE = 'Ventas';
const DEFAULT_PERCENT = 5;
const SELLER_ROLES = [ROLE_KEYS.ventas, ROLE_KEYS.ventasLider, 'sales', 'vendedor'];

const isSellerRole = (role) => SELLER_ROLES.includes(normalizeRole(role || ''));
const canHaveSecondRole = (role) => Boolean(normalizeRole(role || '')) && !isSellerRole(role) && normalizeRole(role) !== ROLE_KEYS.admin;
const alsoSells = (user) => normalizeRole(user?.second_role || '') === ROLE_KEYS.ventas && canHaveSecondRole(user?.role);
const isSeller = (user) => isSellerRole(user?.role) || alsoSells(user);
const secondPercent = (user) => Number(user?.second_role_percent ?? DEFAULT_PERCENT) || 0;

// Lo mismo que isSeller, para consultas sobre users.
const sellerSql = (alias = '') => {
  const col = (name) => (alias ? `${alias}.${name}` : name);
  return `(${col('role')} ILIKE '%ventas%' OR ${col('role')} ILIKE '%sales%' OR ${col('role')} ILIKE '%vendedor%'
    OR (LOWER(${col('second_role')}) = 'ventas' AND LOWER(${col('role')}) <> 'admin'))`;
};

const realDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

// Lo que llega del formulario de Usuarios. Sin segundo puesto, todo en null.
const parseSecondRole = (body = {}, role = '', today = '') => {
  const wanted = String(body.second_role || '').trim();
  if (!wanted) return { role: null, percent: null, since: null };
  if (normalizeRole(wanted) !== ROLE_KEYS.ventas) throw createHttpError(400, 'El segundo puesto solo puede ser Ventas');
  if (!canHaveSecondRole(role)) throw createHttpError(400, 'Este puesto no puede tener Ventas como segundo puesto');
  const raw = body.second_role_percent;
  const percent = raw === undefined || raw === null || String(raw).trim() === '' ? DEFAULT_PERCENT : Number(raw);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw createHttpError(400, 'El porcentaje de sus ventas va de 0 a 100');
  const since = String(body.second_role_since || today).trim();
  if (!realDate(since)) throw createHttpError(400, 'Revisa la fecha desde la que cuentan sus ventas');
  return { role: SECOND_ROLE, percent: Math.round(percent * 100) / 100, since };
};

// Permisos: los de su puesto más los de Ventas. Al quitar el segundo puesto se
// van solo los que venían de Ventas y no son de su puesto.
const onlyTrue = (access) => Object.fromEntries(Object.entries(access || {}).filter(([, value]) => value === true));
const addAccess = (access, sales) => ({ ...access, ...onlyTrue(sales) });
const removeAccess = (access, sales, main) => Object.fromEntries(
  Object.entries(access || {}).map(([key, value]) => [key, sales?.[key] && !main?.[key] ? false : value])
);

// Sus ventas cobradas en el periodo, desde la fecha en que empezó a vender.
const loadSecondSales = async (db, user, month, year) => {
  const filter = buildDateFilter(month, year, 'q', 4);
  if (filter.error) throw createHttpError(400, filter.error);
  const result = await db.query(
    `SELECT COALESCE(SUM(q.total), 0) AS total FROM commission_entries q
     WHERE q.user_id = $1 AND q.kind = ANY($2::text[])
       AND (${buildReportingCreatedAtExpr('q')})::date >= COALESCE($3::date, '2000-01-01'::date)${filter.sql}`,
    [Number(user.id), [KIND_SALE], user.second_role_since || null, ...filter.params]
  );
  return Number(result.rows[0]?.total || 0);
};

// La parte de Ventas de su comisión; null si no tiene segundo puesto.
const secondCommission = async (db, user, month, year) => {
  if (!alsoSells(user)) return null;
  const base = await loadSecondSales(db, user, month, year);
  const percent = secondPercent(user);
  return { base: Math.round(base * 100) / 100, percent, base_label: 'sus ventas', commission: Math.round(base * percent) / 100, since: user.second_role_since || null };
};

module.exports = {
  DEFAULT_PERCENT, SECOND_ROLE, addAccess, alsoSells, canHaveSecondRole, isSeller, isSellerRole,
  onlyTrue, parseSecondRole, removeAccess, secondCommission, secondPercent, sellerSql
};
