// Resumen para el menú, la campana y el Inicio: cuántos pedidos, avisos y
// productos piden atención, siempre dentro de lo que la persona ya puede ver
// en Pedidos, Historial, Inventario y WhatsApp. No abre nada nuevo.
const { normalizeRole, sanitizePanelAccess } = require('./rbac');
const { ACTIVE_INVENTORY_SCOPES, getInventoryAccessScope, getPedidosAccessScope } = require('./inventory');
const { alsoSells } = require('./secondRole');
const { SITE_VENDOR, canSeeUnassignedSiteQuotes } = require('./siteQuote');

const LATE_HOURS = 24;
const WEB_PENDING_HOURS = 48; // el mismo plazo que el aviso de /api/quotes/site-pending
const LIST_LIMIT = 5;

const PREP = "('Pagado', 'Confirmado')";
const ORDER_STATUSES = "('Pagado', 'Confirmado', 'Embalado', 'Enviado')";
// Desde cuándo espera: la fecha de cobro; sin ella, la de la cotización.
const WAITING = "(COALESCE(q.paid_at, q.created_at) AT TIME ZONE 'UTC')";

const ownScope = (user, access) => ({
  kind: 'own',
  where: "(q.user_id = $1 OR ($3::boolean AND q.user_id IS NULL AND q.vendor = $2 AND q.status = 'Cotizado'))",
  params: [Number(user.id), SITE_VENDOR, canSeeUnassignedSiteQuotes(access)]
});

const storeScope = (user, access) => {
  const scope = getPedidosAccessScope(user, access);
  if (scope.error) return null;
  return {
    kind: 'store',
    where: "q.store_location = $1 AND (q.user_id IS NOT NULL OR q.vendor IS DISTINCT FROM $2 OR q.status IS DISTINCT FROM 'Cotizado')",
    params: [scope.city, SITE_VENDOR]
  };
};

// Las mismas filas que devuelve GET /api/quotes para esta persona.
// null = no ve cotizaciones. `kind` dice cuál de las tres listas es.
const quoteScope = (user, access) => {
  if (access.historial_global || access.pedidos_global) return { kind: 'all', where: 'TRUE', params: [] };
  if (access.pedidos_individual && !access.historial_individual) return storeScope(user, access);
  // Segundo puesto en Ventas: lo suyo más los pedidos de su almacén.
  if (access.pedidos_individual && alsoSells(user) && !getPedidosAccessScope(user, access).error) {
    const own = ownScope(user, access);
    return {
      kind: 'mixed',
      where: `(${own.where} OR (q.store_location = $4 AND q.status IN ${ORDER_STATUSES}))`,
      params: [...own.params, getPedidosAccessScope(user, access).city]
    };
  }
  return access.historial_individual ? ownScope(user, access) : null;
};

// Pedidos pide la lista completa solo con pedidos_global. Quien tiene
// historial global y pedidos de su almacén ve ahí los suyos.
const ordersScope = (user, access) => {
  if (!access.pedidos_global && !access.pedidos_individual) return null;
  if (!access.pedidos_global && access.historial_global) return ownScope(user, access);
  if (!access.pedidos_global && alsoSells(user)) return storeScope(user, access);
  return quoteScope(user, access);
};

const accessOf = (user) => sanitizePanelAccess(user.panel_access, user.role);
const canSeeHistory = (access) => Boolean(access.historial_global || access.historial_individual);

const loadOrders = async (db, scope) => {
  const counts = await db.query(
    `SELECT COUNT(*) FILTER (WHERE q.status IN ${PREP})::int AS prep,
            COUNT(*) FILTER (WHERE q.status IN ${PREP} AND ${WAITING} <= NOW() - INTERVAL '${LATE_HOURS} hours')::int AS late,
            COUNT(*) FILTER (WHERE q.status = 'Embalado')::int AS ship,
            COALESCE(SUM(q.package_count) FILTER (WHERE q.status = 'Embalado'), 0)::int AS packages
     FROM quotes q WHERE ${scope.where}`,
    scope.params
  );
  const waiting = await db.query(
    `SELECT q.id, q.customer_name, ${WAITING} AS waiting_since,
            ${WAITING} <= NOW() - INTERVAL '${LATE_HOURS} hours' AS late
     FROM quotes q WHERE ${scope.where} AND q.status IN ${PREP}
     ORDER BY ${WAITING} ASC, q.id ASC LIMIT ${LIST_LIMIT}`,
    scope.params
  );
  return { ...counts.rows[0], waiting: waiting.rows };
};

// Pedidos del sitio que siguen en Cotizado, de las últimas 48 h.
const WEB_PENDING = `q.status = 'Cotizado' AND q.origen_detalle LIKE 'sitio web · %'
  AND COALESCE(q.phone_status, '') <> 'equivocado' AND q.created_at > NOW() - INTERVAL '${WEB_PENDING_HOURS} hours'`;

const loadList = async (db, scope, condition, columns, order) => {
  const count = await db.query(`SELECT COUNT(*)::int AS count FROM quotes q WHERE ${scope.where} AND ${condition}`, scope.params);
  const items = await db.query(
    `SELECT q.id, q.customer_name, ${columns} FROM quotes q WHERE ${scope.where} AND ${condition} ORDER BY ${order} LIMIT ${LIST_LIMIT}`,
    scope.params
  );
  return { count: count.rows[0].count, items: items.rows };
};

// Productos sin stock o en su mínimo: la misma regla que «Bajo mínimo» en Inventario.
const loadLowStock = async (db, user, access) => {
  const inventory = getInventoryAccessScope(user, access);
  if (inventory.error) return null;
  const stores = inventory.isGlobal ? ACTIVE_INVENTORY_SCOPES : [inventory.scope].filter((scope) => scope.active !== false);
  if (stores.length === 0) return null;
  const low = stores
    .map(({ stockField: s, minField: m }) => `COALESCE(${s}, 0) <= 0 OR (COALESCE(${m}, 0) > 0 AND ${s} <= ${m})`)
    .join(' OR ');
  const result = await db.query(`SELECT COUNT(*)::int AS count FROM products WHERE is_active = TRUE AND (${low})`);
  return { count: result.rows[0].count };
};

// Lotes que llegaron de la planta y esperan que Almacén los cuente. Quien
// atiende un solo almacén cuenta los suyos.
const loadReception = async (db, user, access) => {
  if (!access.recepcion_panel) return null;
  const inventory = getInventoryAccessScope(user, access);
  const own = !inventory.error && !inventory.isGlobal ? inventory.scope.canonical : null;
  const result = await db.query(
    `SELECT COUNT(*)::int AS count FROM production_kanban_cards
     WHERE is_active = TRUE AND source = 'min_stock' AND stage = 'recepcion'${own ? ' AND store_location = $1' : ''}`,
    own ? [own] : []
  );
  return { count: result.rows[0].count };
};

// Quién pidió una contraseña nueva desde el ingreso. Solo lo atiende Admin.
const loadPasswordHelp = async (db, user) => {
  if (normalizeRole(user.role) !== 'admin') return null;
  const result = await db.query(
    `SELECT id, COALESCE(NULLIF(TRIM(display_name), ''), email) AS name, password_help_at
     FROM users WHERE password_help_at IS NOT NULL AND is_active = TRUE ORDER BY password_help_at ASC LIMIT 20`
  );
  return { count: result.rows.length, items: result.rows.slice(0, LIST_LIMIT) };
};

// Campañas que Marketing dejó listas y esperan que Admin las programe.
const loadCampaignReview = async (db, user) => {
  if (normalizeRole(user.role) !== 'admin') return null;
  const result = await db.query(
    `SELECT id, name, start_date::text AS start_date, review_requested_at FROM marketing_campaigns
     WHERE status = 'borrador' AND review_requested_at IS NOT NULL ORDER BY start_date, id LIMIT 20`
  );
  return { count: result.rows.length, items: result.rows.slice(0, LIST_LIMIT) };
};

// Conversaciones con mensajes sin leer (no la suma de mensajes).
const loadWhatsApp = async (db, user, inboxAccess) => {
  if (!inboxAccess) return null;
  const all = inboxAccess.scope === 'all';
  const result = await db.query(
    `SELECT COUNT(*)::int AS unread FROM whatsapp_conversations WHERE unread_count > 0${all ? '' : ' AND assigned_user_id = $1'}`,
    all ? [] : [Number(user.id)]
  );
  return { unread: result.rows[0].unread };
};

// Clientes con seguimiento para hoy o atrasado: la misma cuenta que la vista
// «Seguimiento» de Clientes. A un vendedor le salen primero los suyos.
const TODAY_BO = "(NOW() AT TIME ZONE 'America/La_Paz')::date";
const loadFollowups = async (db, user, access) => {
  const mine = '(c.assigned_user_id = $1 OR c.created_by = $1)';
  const due = `c.follow_up_at IS NOT NULL AND c.follow_up_at <= ${TODAY_BO}`;
  const counts = await db.query(
    `SELECT COUNT(*)::int AS count, COUNT(*) FILTER (WHERE ${mine})::int AS mine,
            COUNT(*) FILTER (WHERE c.follow_up_at < ${TODAY_BO})::int AS late
     FROM customers c WHERE ${due}`,
    [Number(user.id)]
  );
  const items = await db.query(
    `SELECT c.id, c.name, c.phone, to_char(c.follow_up_at, 'YYYY-MM-DD') AS follow_up_at, c.follow_up_note
     FROM customers c WHERE ${due}
     ORDER BY ($2::boolean AND ${mine}) DESC, c.follow_up_at ASC, c.id ASC LIMIT ${LIST_LIMIT}`,
    [Number(user.id), !access.historial_global]
  );
  return { ...counts.rows[0], items: items.rows };
};

const buildNavSummary = async (db, user, { inboxAccess = null, canEditCustomers = false } = {}) => {
  const access = accessOf(user);
  const scope = quoteScope(user, access);
  // Sin Historial, una marcada que todavía no es pedido no se puede abrir.
  const flagged = `q.review_flag_at IS NOT NULL${canSeeHistory(access) ? '' : ` AND q.status IN ${ORDER_STATUSES}`}`;
  const pedidos = ordersScope(user, access);
  const [orders, web, review, stock, whatsapp, followups, reception, passwords, campaigns] = await Promise.all([
    pedidos ? loadOrders(db, pedidos) : null,
    scope && canSeeHistory(access) ? loadList(db, scope, WEB_PENDING, 'q.created_at, q.vendor', 'q.created_at DESC') : null,
    scope ? loadList(db, scope, flagged, 'q.status, q.review_flag_at, q.review_flag_note', 'q.review_flag_at DESC') : null,
    loadLowStock(db, user, access),
    loadWhatsApp(db, user, inboxAccess),
    canEditCustomers ? loadFollowups(db, user, access) : null,
    loadReception(db, user, access),
    loadPasswordHelp(db, user),
    loadCampaignReview(db, user)
  ]);
  return { orders, web, review, stock, whatsapp, followups, reception, passwords, campaigns };
};

const QUOTE_REF_RE = /^(?:#|n\.?\s?[º°o]\.?)?\s*(\d{1,9})$/i;
const EXPLICIT_REF_RE = /^(?:#|n\.?\s?[º°o]\.?)\s*\d+$/i;
const escapeLike = (value) => value.replace(/[\\%_]/g, (char) => `\\${char}`);
const FOLD_FROM = 'áéíóúüñàèìòùâêîôûäëïöãõç';
const FOLD_TO = 'aeiouunaeiouaeiouaeioaoc';
const fold = (value) => String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const FOLD_SQL = (column) => `TRANSLATE(LOWER(COALESCE(${column}, '')), '${FOLD_FROM}', '${FOLD_TO}')`;

// Qué busca lo escrito: un N.º, un celular o un nombre.
const parseSearch = (raw) => {
  const text = String(raw || '').trim().slice(0, 80);
  const ref = text.match(QUOTE_REF_RE);
  const explicit = EXPLICIT_REF_RE.test(text);
  let digits = /^[\d\s()+-]+$/.test(text) ? text.replace(/\D/g, '') : '';
  if (digits.length > 8 && digits.startsWith('591')) digits = digits.slice(3);
  return {
    text,
    id: ref && Number(ref[1]) <= 2147483647 ? Number(ref[1]) : null,
    digits: !explicit && digits.length >= 4 ? digits : '',
    name: !explicit && !digits && text.length >= 2 ? fold(text) : ''
  };
};

// Búsqueda de la barra superior. Pedidos y cotizaciones salen de las mismas
// filas que ve en su lista; clientes solo si tiene acceso a Clientes.
const searchEverything = async (db, user, raw, { canSeeCustomers = false } = {}) => {
  const { id, digits, name } = parseSearch(raw);
  const access = accessOf(user);
  const scope = quoteScope(user, access);
  const quotes = async () => {
    if (!scope || (id === null && !digits && !name)) return [];
    const params = [...scope.params];
    const any = [];
    let exactFirst = '';
    if (id !== null) { params.push(id); any.push(`q.id = $${params.length}`); exactFirst = `(q.id = $${params.length}) DESC, `; }
    if (digits) { params.push(`%${digits}%`); any.push(`REGEXP_REPLACE(COALESCE(q.customer_phone, ''), '[^0-9]', '', 'g') LIKE $${params.length}`); }
    if (name) { params.push(`%${escapeLike(name)}%`); any.push(`${FOLD_SQL('q.customer_name')} LIKE $${params.length}`); }
    // Sin Historial, una cotización que todavía no es pedido no se puede abrir.
    const openable = canSeeHistory(access) ? '' : ` AND q.status IN ${ORDER_STATUSES}`;
    const result = await db.query(
      `SELECT q.id, q.customer_name, q.status, q.total, q.created_at FROM quotes q
       WHERE ${scope.where}${openable} AND (${any.join(' OR ')})
       ORDER BY ${exactFirst}q.created_at DESC LIMIT 6`,
      params
    );
    return result.rows.map((row) => ({ ...row, total: Number(row.total || 0) }));
  };
  const customers = async () => {
    if (!canSeeCustomers || (!digits && !name)) return [];
    const result = await db.query(
      `SELECT c.id, c.name, c.phone FROM customers c
       WHERE ${digits ? "COALESCE(c.phone_normalized, '') LIKE $1" : `${FOLD_SQL('c.name')} LIKE $1`}
       ORDER BY c.updated_at DESC NULLS LAST LIMIT 5`,
      [`%${digits || escapeLike(name)}%`]
    );
    return result.rows;
  };
  const [quoteRows, customerRows] = await Promise.all([quotes(), customers()]);
  return { quotes: quoteRows, customers: customerRows };
};

module.exports = { buildNavSummary, ordersScope, parseSearch, quoteScope, searchEverything };
