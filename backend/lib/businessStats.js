// Estadísticas: un solo cálculo para toda la página, pensado para decidir.
//
//  · «Venta» es dinero cobrado: sale del libro de comisiones (fecha de cobro),
//    el mismo de Inicio, Comisiones y Pagos. Por eso los totales coinciden.
//  · Un mes en curso se compara con los mismos días del mes anterior.
//  · Cada producto recibe su parte de lo realmente cobrado: el descuento de la
//    cotización se reparte entre sus líneas y el envío local queda aparte.
//  · Resultado = ventas + otros ingresos − costo de productos − comisiones − gastos − campañas.
//    El costo es el de hoy en Estructura; lo que no lo tiene se avisa.
const { pool } = require('../db');
const { computeTeamCommissions } = require('./commissionTeam');
const { computeRentabilidad } = require('./rentabilidad');
const { parseVariantSku } = require('./kanban');
const { ORIGENES, USOS } = require('./segmentacion');
const { createHttpError } = require('./util');

const DAY = 86400000;
const BOLIVIA_OFFSET = 4 * 3600000; // sin horario de verano
const PERIOD_MONTHS = [1, 3, 12];
const HISTORY_MONTHS = 12;
const LOW_MARGIN_PCT = 20;
const RUNOUT_DAYS = 14;
const COLOR_BASES = ['T6195', 'T9495'];
const PAID = "('Pagado', 'Embalado', 'Enviado')";
const PHONE = (alias) => `regexp_replace(COALESCE(${alias}.customer_phone, ''), '\\D', '', 'g')`;

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const pct = (value, total) => (Number(total) > 0 ? Math.round((Number(value || 0) / Number(total)) * 1000) / 10 : 0);
const sum = (rows, field) => rows.reduce((acc, row) => acc + Number(row[field] || 0), 0);
const plain = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// ── Periodo ────────────────────────────────────────────────────────────────
// Las fechas «locales» son relojes de Bolivia guardados como si fueran UTC.
const monthStart = (year, month) => new Date(Date.UTC(year, month - 1, 1));
const shiftMonths = (date, n) => {
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + n, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(date.getUTCDate(), lastDay);
  return new Date(first.getTime() + (day - 1) * DAY + (date.getTime() % DAY));
};
// Hora local → texto UTC como lo guardan las tablas.
const toDb = (local) => new Date(local.getTime() + BOLIVIA_OFFSET).toISOString().replace('Z', '');

const buildPeriod = ({ month, year, months = 1, now = new Date() } = {}) => {
  const local = new Date(now.getTime() - BOLIVIA_OFFSET);
  const m = month === undefined ? local.getUTCMonth() + 1 : Number(month);
  const y = year === undefined ? local.getUTCFullYear() : Number(year);
  const span = Number(months);
  if (!Number.isInteger(m) || m < 1 || m > 12) throw createHttpError(400, 'Mes inválido. Debe estar entre 1 y 12');
  if (!Number.isInteger(y) || y < 2000 || y > 3000) throw createHttpError(400, 'Año inválido');
  if (!PERIOD_MONTHS.includes(span)) throw createHttpError(400, 'Periodo inválido: 1, 3 o 12 meses');
  const end = monthStart(y, m + 1);
  const start = monthStart(y, m + 1 - span);
  const inProgress = local >= start && local < end;
  const until = inProgress ? local : end;
  const previous = shiftMonths(until, -span);
  return {
    month: m, year: y, months: span, local, start, end, until, in_progress: inProgress,
    prev_start: monthStart(y, m + 1 - 2 * span),
    // Mismo tramo del periodo anterior, sin pasarse a este.
    prev_until: previous > start ? start : previous,
    elapsed_days: (until.getTime() - start.getTime()) / DAY,
    total_days: Math.round((end.getTime() - start.getTime()) / DAY)
  };
};

// ── Cuentas ────────────────────────────────────────────────────────────────
// +1 se cobró en el periodo, −1 se devolvió, 0 solo cambió el total.
const saleSign = (row) => {
  const net = Number(row.net || 0);
  const total = Number(row.total || 0);
  if (!(total > 0)) return Math.sign(net);
  return Math.abs(net) >= total / 2 ? Math.sign(net) : 0;
};

const linesOf = (row) => (Array.isArray(row.line_items) ? row.line_items : [])
  .map((line) => ({
    sku: String(line?.sku || '').trim().toUpperCase(),
    name: line?.displayName || line?.name || '',
    qty: Number(line?.qty || 0),
    amount: Number(line?.lineTotal ?? line?.line_total ?? 0) || 0
  }))
  .filter((line) => line.sku);

const splitSale = (row) => {
  const net = Number(row.net || 0);
  const total = Number(row.total || 0);
  const delivery = total > 0 ? Math.min(Number(row.delivery_fee_bs || 0), total) * (net / total) : 0;
  const lines = linesOf(row);
  const base = sum(lines, 'amount');
  const sign = saleSign(row);
  return {
    delivery: base > 0 ? delivery : 0,
    lines: lines.map((line) => ({ ...line, units: line.qty * sign, revenue: base > 0 ? (net - delivery) * (line.amount / base) : 0 }))
  };
};

const totalsOf = (rows) => {
  const sales = sum(rows, 'net');
  const orders = rows.reduce((acc, row) => acc + saleSign(row), 0);
  return { sales: round2(sales), orders, avg_ticket: orders > 0 ? round2(sales / orders) : 0 };
};

const productTotals = (rows) => {
  const bySku = new Map();
  let delivery = 0;
  for (const row of rows) {
    const split = splitSale(row);
    delivery += split.delivery;
    for (const line of split.lines) {
      const entry = bySku.get(line.sku) || { units: 0, revenue: 0, name: line.name };
      entry.units += line.units;
      entry.revenue += line.revenue;
      bySku.set(line.sku, entry);
    }
  }
  return { bySku, delivery };
};

// `catalog`: productos y combos con su costo directo (materiales y equipos).
// `rate`: comisiones del periodo como parte de lo vendido.
const productRows = (now, before, catalog, rate) => {
  const known = new Map(catalog.map((item) => [item.sku, item]));
  const keys = new Set([...known.keys(), ...now.bySku.keys()]);
  return [...keys].map((sku) => {
    const item = known.get(sku) || {};
    const sold = now.bySku.get(sku) || { units: 0, revenue: 0 };
    const cost = item.direct_cost ?? null;
    const profit = cost === null || (sold.units === 0 && Math.abs(sold.revenue) < 0.005)
      ? null
      : sold.revenue * (1 - rate) - sold.units * cost;
    const list = Number(item.sf || 0);
    return {
      sku,
      name: item.name || sold.name || sku,
      line: item.product_line || null,
      type: item.product_type || null,
      units: sold.units,
      prev_units: before.bySku.get(sku)?.units || 0,
      revenue: round2(sold.revenue),
      direct_cost: cost,
      profit: profit === null ? null : round2(profit),
      margin_pct: profit !== null && sold.revenue > 0 ? pct(profit, sold.revenue) : null,
      list_price: list,
      list_margin_pct: cost !== null && list > 0 ? pct(list * (1 - rate) - cost, list) : null,
      real_delta_pct: item.real_delta_pct ?? null
    };
  }).sort((a, b) => (b.profit ?? -Infinity) - (a.profit ?? -Infinity) || b.revenue - a.revenue);
};

const groupSales = (rows, keyOf, labelOf = (key) => key) => {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row) || '';
    const entry = groups.get(key) || { key, label: key ? labelOf(key) : 'Sin dato', sales: 0, orders: 0 };
    entry.sales += Number(row.net || 0);
    entry.orders += saleSign(row);
    groups.set(key, entry);
  }
  const total = sum(rows, 'net');
  return [...groups.values()]
    .map((entry) => ({ ...entry, sales: round2(entry.sales), pct: pct(entry.sales, total) }))
    .sort((a, b) => Number(a.key === '') - Number(b.key === '') || b.sales - a.sales);
};

const labelIn = (list) => (key) => list.find((item) => item.key === key)?.label || key;

// Vuelve a comprar quien ya había pagado antes; una cotización vieja no cuenta.
const customerStats = (rows, firstPaid) => {
  const people = new Map();
  let repeat = 0;
  let fresh = 0;
  for (const row of rows) {
    const first = row.phone ? firstPaid.get(row.phone) : null;
    const isRepeat = Boolean(first && row.paid_at && new Date(first) < new Date(row.paid_at));
    if (isRepeat) repeat += Number(row.net || 0); else fresh += Number(row.net || 0);
    if (!row.phone) continue;
    const person = people.get(row.phone) || { name: row.customer_name || 'Sin nombre', orders: 0, sales: 0 };
    person.orders += saleSign(row);
    person.sales += Number(row.net || 0);
    people.set(row.phone, person);
  }
  const top = [...people.values()].filter((p) => p.sales > 0).sort((a, b) => b.sales - a.sales).slice(0, 5)
    .map((p) => ({ ...p, sales: round2(p.sales) }));
  return { repeat: round2(repeat), fresh: round2(fresh), repeat_pct: pct(repeat, repeat + fresh), top };
};

const colorRows = (bySku, names) => COLOR_BASES.map((base) => {
  const colors = [];
  let name = '';
  for (const [sku, sold] of bySku) {
    const variant = parseVariantSku(sku);
    if (!variant || variant.base !== base || sold.units <= 0) continue;
    const full = String(names.get(sku) || sold.name || '').trim();
    if (!name && full.toLowerCase().endsWith(variant.colorLabel.toLowerCase())) name = full.slice(0, -variant.colorLabel.length).trim();
    colors.push({ code: variant.colorCode, label: variant.colorLabel, units: sold.units });
  }
  return { base, name: name || base, total: sum(colors, 'units'), colors: colors.sort((a, b) => b.units - a.units) };
}).filter((group) => group.total > 0);

// Gastos que ya están contados en otra línea del resultado.
const overlapOf = (expenses) => expenses.filter((row) => /material|insumo|materia prima|comision/.test(plain(`${row.category} ${row.concept}`)));

// Días que alcanza el stock al ritmo de 30 días, y lo que lleva 90 sin venderse.
const stockOutlook = (stock, sold30, sold90) => {
  const runout = stock
    .filter((p) => (sold30.get(p.sku) || 0) >= 3)
    .map((p) => ({ sku: p.sku, name: p.name, stock: Number(p.stock), sold: sold30.get(p.sku), days: Math.max(0, Math.floor(Number(p.stock) / (sold30.get(p.sku) / 30))) }))
    .filter((p) => p.days < RUNOUT_DAYS)
    .sort((a, b) => a.days - b.days || b.sold - a.sold);
  const still = stock
    .filter((p) => Number(p.stock) > 0 && !((sold90.get(p.sku) || 0) > 0))
    .map((p) => ({ sku: p.sku, name: p.name, stock: Number(p.stock), value: round2(Number(p.stock) * Number(p.sf_price || 0)) }))
    .sort((a, b) => b.value - a.value);
  return { runout, still: { count: still.length, value: round2(sum(still, 'value')), items: still } };
};

const soldBySku = (rows, comboItems) => {
  const units = new Map();
  const add = (sku, qty) => units.set(sku, (units.get(sku) || 0) + qty);
  for (const row of rows) {
    const qty = Number(row.units || 0);
    const parts = comboItems.get(row.sku);
    if (parts) parts.forEach((part) => add(part.sku, qty * Number(part.quantity || 0)));
    else add(row.sku, qty);
  }
  return units;
};

// ── Lectura ────────────────────────────────────────────────────────────────
const SOLD_ROWS = `
  SELECT e.quote_id, e.user_id, e.prev, e.net, q.total, q.line_items, q.delivery_fee_bs, q.paid_at,
         q.customer_name, q.store_location, q.department,
         COALESCE(NULLIF(TRIM(q.ciudad), ''), NULLIF(TRIM(q.provincia), '')) AS city,
         ${PHONE('q')} AS phone,
         COALESCE(q.origen, c.origen) AS origen,
         COALESCE(q.uso, CASE WHEN c.segmento_auto IS NOT TRUE OR c.segmento_fuente = 'cotizaciones' THEN c.segmento END) AS uso
  FROM (
    SELECT quote_id, user_id, (created_at < $1::timestamp) AS prev, SUM(total) AS net
    FROM commission_entries
    WHERE kind = 'venta'
      AND ((created_at >= $1::timestamp AND created_at < $2::timestamp) OR (created_at >= $3::timestamp AND created_at < $4::timestamp))
    GROUP BY 1, 2, 3
    HAVING ABS(SUM(total)) > 0.004
  ) e
  LEFT JOIN quotes q ON q.id = e.quote_id
  LEFT JOIN LATERAL (
    SELECT origen, segmento, segmento_auto, segmento_fuente FROM customers
    WHERE phone_normalized = ${PHONE('q')} AND phone_normalized <> '' LIMIT 1
  ) c ON TRUE`;

const LOCAL_DAY = "(created_at - INTERVAL '4 hours')";

const loadBusinessStats = async ({ month, year, months, now } = {}, db = pool) => {
  const period = buildPeriod({ month, year, months, now });
  const range = [toDb(period.start), toDb(period.until)];
  const prevRange = [toDb(period.prev_start), toDb(period.prev_until)];
  const historyStart = monthStart(period.year, period.month + 1 - HISTORY_MONTHS);
  const periodMonths = Array.from({ length: period.months }, (_, i) => shiftMonths(period.start, i));
  const today = toDb(period.local);

  const [soldRes, dailyRes, historyRes, quotesRes, prevQuotesRes, openRes, usersRes, goalsRes, expensesRes, campaignRes,
    newCustomersRes, qualityRes, stockRes, recentRes, comboItemsRes, otherIncomeRes, margins, ...commissions] = await Promise.all([
    db.query(SOLD_ROWS, [...range, ...prevRange]),
    db.query(
      `SELECT to_char(${LOCAL_DAY}, 'YYYY-MM-DD') AS day, SUM(total) AS sales FROM commission_entries
       WHERE kind = 'venta' AND created_at >= $1::timestamp AND created_at < $2::timestamp GROUP BY 1 ORDER BY 1`,
      // El mes anterior entero: su curva muestra también cómo terminó.
      [toDb(period.prev_start), range[1]]
    ),
    db.query(
      `SELECT to_char(${LOCAL_DAY}, 'YYYY-MM') AS month, SUM(total) AS sales,
              COUNT(DISTINCT quote_id) FILTER (WHERE total > 0 AND reason IN ('pago', 'historico'))::int AS orders
       FROM commission_entries WHERE kind = 'venta' AND created_at >= $1::timestamp AND created_at < $2::timestamp GROUP BY 1`,
      [toDb(historyStart), toDb(period.end)]
    ),
    db.query(
      `SELECT user_id, COUNT(*)::int AS quotes, COUNT(*) FILTER (WHERE status IN ${PAID})::int AS sold,
              COUNT(*) FILTER (WHERE status = 'Cotizado')::int AS open, COALESCE(SUM(total) FILTER (WHERE status = 'Cotizado'), 0) AS open_bs
       FROM quotes WHERE created_at >= $1::timestamp AND created_at < $2::timestamp GROUP BY user_id`,
      range
    ),
    db.query(
      `SELECT COUNT(*)::int AS quotes, COUNT(*) FILTER (WHERE status IN ${PAID})::int AS sold
       FROM quotes WHERE created_at >= $1::timestamp AND created_at < $2::timestamp`,
      prevRange
    ),
    db.query(
      `SELECT COUNT(*)::int AS n, COALESCE(SUM(total), 0) AS total FROM quotes
       WHERE status = 'Cotizado' AND created_at <= $1::timestamp - INTERVAL '3 days' AND created_at > $1::timestamp - INTERVAL '30 days'`,
      [today]
    ),
    db.query(`SELECT id, COALESCE(NULLIF(TRIM(display_name), ''), split_part(email, '@', 1)) AS name, role, is_active FROM users`),
    db.query('SELECT monthly_target_bs FROM sales_goals WHERE id = 1'),
    db.query(
      `SELECT category, concept, currency, SUM(amount) AS amount FROM department_expenses
       WHERE expense_date >= $1::date AND expense_date < $2::date GROUP BY 1, 2, 3`,
      [period.start.toISOString().slice(0, 10), period.end.toISOString().slice(0, 10)]
    ),
    db.query(
      `SELECT COALESCE(SUM(amount), 0) AS amount FROM campaign_costs
       WHERE created_at >= ($1::timestamp AT TIME ZONE 'UTC') AND created_at < ($2::timestamp AT TIME ZONE 'UTC')`,
      range
    ),
    db.query(
      `SELECT COUNT(*) FILTER (WHERE created_at >= ($1::timestamp AT TIME ZONE 'UTC') AND created_at < ($2::timestamp AT TIME ZONE 'UTC'))::int AS n,
              COUNT(*) FILTER (WHERE created_at >= ($3::timestamp AT TIME ZONE 'UTC') AND created_at < ($4::timestamp AT TIME ZONE 'UTC'))::int AS prev
       FROM customers`,
      [...range, ...prevRange]
    ),
    db.query(
      `SELECT COALESCE(SUM(quantity), 0)::int AS total, COALESCE(SUM(quantity) FILTER (WHERE result = 'rejected'), 0)::int AS rejected
       FROM quality_control_records WHERE created_at >= $1::timestamp AND created_at < $2::timestamp AND result IN ('passed', 'rejected')`,
      range
    ),
    db.query(
      `SELECT UPPER(sku) AS sku, name, sf_price, COALESCE(stock_cochabamba, 0) + COALESCE(stock_santacruz, 0) AS stock
       FROM products WHERE is_active = TRUE`
    ),
    db.query(
      `SELECT UPPER(TRIM(li->>'sku')) AS sku,
              SUM(COALESCE((li->>'qty')::numeric, 0)) FILTER (WHERE q.paid_at > $1::timestamp - INTERVAL '30 days') AS d30,
              SUM(COALESCE((li->>'qty')::numeric, 0)) AS d90
       FROM quotes q, LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(q.line_items) = 'array' THEN q.line_items ELSE '[]'::jsonb END) li
       WHERE q.status IN ${PAID} AND q.paid_at > $1::timestamp - INTERVAL '90 days'
       GROUP BY 1`,
      [today]
    ),
    db.query('SELECT combo_id, UPPER(sku) AS sku, quantity FROM combo_items'),
    db.query(
      'SELECT COALESCE(SUM(amount), 0) AS amount FROM other_income WHERE income_date >= $1::date AND income_date < $2::date',
      [period.start.toISOString().slice(0, 10), period.end.toISOString().slice(0, 10)]
    ),
    computeRentabilidad({}),
    ...periodMonths.map((date) => computeTeamCommissions(date.getUTCMonth() + 1, date.getUTCFullYear()))
  ]);

  const failed = commissions.find((row) => row?.error);
  if (failed) throw createHttpError(400, failed.error);

  const current = soldRes.rows.filter((row) => !row.prev);
  const previous = soldRes.rows.filter((row) => row.prev);
  const phones = [...new Set(current.map((row) => row.phone).filter(Boolean))];
  const firstRes = phones.length === 0 ? { rows: [] } : await db.query(
    `SELECT ${PHONE('q')} AS phone, MIN(q.paid_at) AS first FROM quotes q
     WHERE ${PHONE('q')} = ANY($1::text[]) AND q.status IN ${PAID} GROUP BY 1`,
    [phones]
  );

  const commissionByUser = new Map();
  for (const row of commissions.flatMap((entry) => entry.users || [])) {
    const id = Number(row.user_id);
    commissionByUser.set(id, (commissionByUser.get(id) || 0) + Number(row.commission || 0));
  }
  const commissionTotal = [...commissionByUser.values()].reduce((a, b) => a + b, 0);

  const totals = totalsOf(current);
  const before = totalsOf(previous);
  const settingsRate = (Number(margins.commission_leader_pct) + Number(margins.commission_seller_pct)) / 100;
  const rate = totals.sales > 0 ? Math.min(1, commissionTotal / totals.sales) : settingsRate;

  const catalog = [
    ...margins.products.map((p) => ({ ...p, sku: String(p.sku).toUpperCase() })),
    ...margins.combos.map((c) => ({ ...c, sku: `COMBO_${c.id}`, product_type: 'combo' }))
  ];
  const soldNow = productTotals(current);
  const soldBefore = productTotals(previous);
  const products = productRows(soldNow, soldBefore, catalog, rate);
  const uncosted = products.filter((p) => p.units > 0 && p.direct_cost === null);
  const productCost = products.reduce((acc, p) => acc + (p.direct_cost === null ? 0 : p.units * p.direct_cost), 0);

  const inBs = expensesRes.rows.filter((row) => /^(BS|BOB)$/i.test(row.currency || 'BS'));
  const foreign = expensesRes.rows.length - inBs.length;
  const expenses = sum(inBs, 'amount');
  const campaigns = Number(campaignRes.rows[0]?.amount || 0);
  const otherIncome = Number(otherIncomeRes.rows[0]?.amount || 0);
  const byCategory = new Map();
  for (const row of inBs) byCategory.set(row.category, (byCategory.get(row.category) || 0) + Number(row.amount || 0));

  const quotes = { quotes: sum(quotesRes.rows, 'quotes'), sold: sum(quotesRes.rows, 'sold'), open: sum(quotesRes.rows, 'open'), open_bs: round2(sum(quotesRes.rows, 'open_bs')) };
  const users = new Map(usersRes.rows.map((user) => [Number(user.id), user]));
  const sellerIds = new Set([...current.map((row) => row.user_id), ...quotesRes.rows.map((row) => row.user_id)].map((id) => (id === null ? null : Number(id))));
  const sellers = [...sellerIds].map((id) => {
    const own = (rows) => totalsOf(rows.filter((row) => (row.user_id === null ? null : Number(row.user_id)) === id));
    const mine = own(current);
    const made = quotesRes.rows.find((row) => (row.user_id === null ? null : Number(row.user_id)) === id) || {};
    return {
      user_id: id,
      name: id === null ? 'Sin vendedor' : users.get(id)?.name || 'Usuario borrado',
      ...mine,
      prev_sales: own(previous).sales,
      quotes: made.quotes || 0,
      quotes_sold: made.sold || 0,
      open: made.open || 0,
      open_bs: round2(made.open_bs),
      commission: round2(commissionByUser.get(id) || 0)
    };
  }).sort((a, b) => b.sales - a.sales || b.quotes - a.quotes);

  const comboItems = new Map();
  for (const row of comboItemsRes.rows) {
    const key = `COMBO_${row.combo_id}`;
    comboItems.set(key, [...(comboItems.get(key) || []), row]);
  }
  const recent = (field) => soldBySku(recentRes.rows.map((row) => ({ sku: row.sku, units: row[field] })), comboItems);

  const historyBy = new Map(historyRes.rows.map((row) => [row.month, row]));
  const history = Array.from({ length: HISTORY_MONTHS }, (_, i) => {
    const key = shiftMonths(historyStart, i).toISOString().slice(0, 7);
    return { month: key, sales: round2(historyBy.get(key)?.sales), orders: historyBy.get(key)?.orders || 0 };
  });
  const firstSale = history.findIndex((row) => row.sales !== 0);

  const lineOf = new Map(catalog.map((item) => [item.sku, item.product_line]));
  const lineTotal = (bySku, line) => [...bySku].reduce((acc, [sku, sold]) => (lineOf.get(sku) === line ? { sales: acc.sales + sold.revenue, units: acc.units + sold.units } : acc), { sales: 0, units: 0 });

  const data = {
    period: {
      month: period.month, year: period.year, months: period.months, in_progress: period.in_progress,
      from: period.start.toISOString().slice(0, 10),
      until: period.until.toISOString().slice(0, 10),
      prev_from: period.prev_start.toISOString().slice(0, 10),
      prev_until: period.prev_until.toISOString().slice(0, 10)
    },
    totals: {
      ...totals, ...quotes,
      close_pct: pct(quotes.sold, quotes.quotes),
      new_customers: newCustomersRes.rows[0]?.n || 0,
      // Los primeros días dicen poco: la proyección aparece tras una semana.
      projection: period.in_progress && period.months === 1 && period.elapsed_days >= 7 ? round2((totals.sales / period.elapsed_days) * period.total_days) : null
    },
    before: { ...before, quotes: prevQuotesRes.rows[0]?.quotes || 0, close_pct: pct(prevQuotesRes.rows[0]?.sold, prevQuotesRes.rows[0]?.quotes), new_customers: newCustomersRes.rows[0]?.prev || 0 },
    result: {
      sales: totals.sales,
      delivery: round2(soldNow.delivery),
      other_income: round2(otherIncome),
      product_cost: round2(productCost),
      commissions: round2(commissionTotal),
      expenses: round2(expenses),
      campaigns: round2(campaigns),
      total: round2(totals.sales + otherIncome - productCost - commissionTotal - expenses - campaigns),
      uncosted: { count: uncosted.length, sales: round2(sum(uncosted, 'revenue')), pct: pct(sum(uncosted, 'revenue'), totals.sales) },
      expense_groups: [...byCategory].map(([label, amount]) => ({ label, amount: round2(amount) })).sort((a, b) => b.amount - a.amount),
      overlap: round2(sum(overlapOf(inBs), 'amount')),
      foreign_expenses: foreign
    },
    daily: period.months === 1 ? dailyRes.rows.map((row) => ({ day: row.day, sales: round2(row.sales) })) : [],
    history: firstSale === -1 ? [] : history.slice(firstSale),
    products,
    lines: [['acero', 'Acero'], ['armonia', 'Armonía']].map(([key, label]) => {
      const nowLine = lineTotal(soldNow.bySku, key);
      const own = products.filter((p) => p.line === key && p.profit !== null);
      return {
        key, label, sales: round2(nowLine.sales), units: nowLine.units, pct: pct(nowLine.sales, totals.sales),
        prev_sales: round2(lineTotal(soldBefore.bySku, key).sales),
        margin_pct: sum(own, 'revenue') > 0 ? pct(sum(own, 'profit'), sum(own, 'revenue')) : null
      };
    }),
    colors: colorRows(soldNow.bySku, new Map(catalog.map((item) => [item.sku, item.name]))),
    sellers,
    goal: period.months === 1 ? Number(goalsRes.rows[0]?.monthly_target_bs || 0) : 0,
    customers: customerStats(current, new Map(firstRes.rows.map((row) => [row.phone, row.first]))),
    origins: groupSales(current, (row) => row.origen, labelIn(ORIGENES)),
    uses: groupSales(current, (row) => row.uso, labelIn(USOS)),
    departments: groupSales(current, (row) => String(row.department || '').trim()),
    cities: groupSales(current, (row) => (row.city ? `${String(row.department || '').trim()}|${row.city}` : '')),
    stores: groupSales(current, (row) => String(row.store_location || '').trim()),
    stock: stockOutlook(stockRes.rows, recent('d30'), recent('d90')),
    open_quotes: { count: openRes.rows[0]?.n || 0, total: round2(openRes.rows[0]?.total) },
    quality: { total: qualityRes.rows[0]?.total || 0, rejected: qualityRes.rows[0]?.rejected || 0 }
  };
  return { ...data, alerts: buildAlerts(data) };
};

// ── Lo que pide una decisión ───────────────────────────────────────────────
const money = (value) => `${Math.round(Number(value || 0)).toLocaleString('es-BO')} Bs`;
const some = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const names = (rows, text) => `${rows.slice(0, 3).map(text).join(', ')}${rows.length > 3 ? ` y ${rows.length - 3} más` : ''}.`;

const buildAlerts = ({ totals, before, result, products, sellers, stock, open_quotes: open, quality, period, origins }) => {
  const alerts = [];
  const add = (key, level, title, detail, to, action) => alerts.push({ key, level, title, detail, to, action });

  const losing = products.filter((p) => p.units > 0 && p.profit !== null && p.profit < 0).sort((a, b) => a.profit - b.profit);
  if (losing.length > 0) {
    add('perdida', 'alta', `${some(losing.length, 'producto se vende', 'productos se venden')} a pérdida`,
      names(losing, (p) => `${p.name} (${money(p.profit)})`), `/admin?tab=estructura&sku=${encodeURIComponent(losing[0].sku)}`, 'Revisar costo y precio');
  }
  const thin = products.filter((p) => p.units > 0 && p.profit !== null && p.profit >= 0 && p.margin_pct !== null && p.margin_pct < LOW_MARGIN_PCT).sort((a, b) => a.margin_pct - b.margin_pct);
  if (thin.length > 0) {
    add('margen', 'alta', `${some(thin.length, 'producto deja', 'productos dejan')} menos de ${LOW_MARGIN_PCT}%`,
      names(thin, (p) => `${p.name} (${Math.round(p.margin_pct)}%)`), '/admin?tab=productos', 'Revisar precios');
  }
  // Stock y cotizaciones abiertas son de hoy: no dicen nada de un mes pasado.
  if (period.in_progress && stock.runout.length > 0) {
    add('stock', 'alta', `${some(stock.runout.length, 'producto se acaba', 'productos se acaban')} en menos de ${RUNOUT_DAYS} días`,
      names(stock.runout, (p) => `${p.name} (${p.stock <= 0 ? 'agotado' : some(p.days, 'día', 'días')})`), '/inventory?ver=bajo', 'Ver inventario');
  }
  if (period.in_progress && before.sales > 0 && totals.sales < before.sales * 0.9) {
    add('ritmo', 'alta', `Las ventas van ${Math.round((1 - totals.sales / before.sales) * 100)}% por debajo del periodo anterior`,
      `${money(totals.sales)} contra ${money(before.sales)} a esta misma altura.`, '/history?ver=porcerrar', 'Ver por cerrar');
  }
  if (period.in_progress && open.count > 0) {
    add('porcerrar', open.count >= 5 ? 'alta' : 'media', `${money(open.total)} en cotizaciones sin cerrar`,
      `${some(open.count, 'cotización', 'cotizaciones')} de hace 3 a 30 días.`, '/history?ver=porcerrar', 'Dar seguimiento');
  }
  if (result.uncosted.count > 0) {
    add('sincosto', 'media', `Falta el costo de ${some(result.uncosted.count, 'producto vendido', 'productos vendidos')}`,
      `Son ${money(result.uncosted.sales)} de ventas sin margen conocido: el resultado real es menor.`, '/admin?tab=estructura', 'Cargar costos');
  }
  if (totals.sales > 0 && result.expenses === 0) {
    add('gastos', 'media', 'No hay gastos registrados en el periodo', 'Sin ellos el resultado se ve mejor de lo que es.', '/gastos', 'Registrar gastos');
  }
  const measured = sellers.filter((s) => s.user_id !== null && s.quotes >= 10);
  const team = sum(measured, 'quotes') > 0 ? (sum(measured, 'quotes_sold') / sum(measured, 'quotes')) * 100 : 0;
  for (const seller of measured) {
    const own = (seller.quotes_sold / seller.quotes) * 100;
    if (measured.length > 1 && own < team * 0.6) {
      add(`cierre-${seller.user_id}`, 'media', `${seller.name} cierra ${Math.round(own)}% de lo que cotiza`,
        `El promedio del equipo es ${Math.round(team)}%. Tiene ${some(seller.open, 'cotización abierta', 'cotizaciones abiertas')} por ${money(seller.open_bs)}.`, '/history?ver=porcerrar', 'Ver por cerrar');
    }
  }
  if (quality.total >= 20 && quality.rejected / quality.total >= 0.03) {
    add('calidad', 'media', `${pct(quality.rejected, quality.total)}% de las piezas se rechazó en calidad`, `${quality.rejected} de ${quality.total} piezas revisadas.`, '/produccion-linea', 'Ver producción');
  }
  if (period.in_progress && stock.still.count > 0) {
    add('quieto', 'info', `${money(stock.still.value)} en stock que no se vende hace 90 días`,
      names(stock.still.items, (p) => `${p.name} (${p.stock})`), '/promos', 'Armar una promo');
  }
  const unknown = origins.find((row) => row.key === '');
  if (unknown && unknown.pct >= 40) {
    add('origen', 'info', `No sabemos de dónde llegó el ${Math.round(unknown.pct)}% de las ventas`, 'Sin ese dato no se puede decidir en qué canal invertir.', '/crm', 'Completar en Clientes');
  }
  const order = { alta: 0, media: 1, info: 2 };
  return alerts.sort((a, b) => order[a.level] - order[b.level]);
};

module.exports = { buildAlerts, buildPeriod, customerStats, loadBusinessStats, productRows, productTotals, saleSign, splitSale, stockOutlook, totalsOf };
