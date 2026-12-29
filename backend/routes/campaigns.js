const express = require('express');
const { pool } = require('../db');
const { authenticateToken, requireRole } = require('../lib/authMiddleware');
const { ROLE_KEYS, normalizeRole } = require('../lib/rbac');
const { AREA_KEYS: CAMPAIGN_AREAS, areaForRole } = require('../lib/areas');
const {
  MAX_DISCOUNT, SCOPES, TODAY_BO, addDays, asPlan, campaignChecks, canPublish, daysBetween, loadPlannedDiscounts, phaseOf, suggestedTasks, syncCampaignPromos
} = require('../lib/campaignPlan');
const { computeRentabilidad } = require('../lib/rentabilidad');
const { builtInPlans } = require('../lib/siteCampaign');
const { createHttpError } = require('../lib/util');

const router = express.Router();

const EDIT_ROLES = ['Marketing', 'Marketing Lider', 'Admin'];
const LEAD_ROLES = ['Marketing Lider', 'Admin'];
const PAID_STATUSES = ['Pagado', 'Embalado', 'Enviado'];

const isValidDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

const fail = (res, err, text) => {
  const status = err?.statusCode || 500;
  if (status >= 500) console.error(text, err);
  return res.status(status).json({ error: status < 500 ? err.message : text, ...(err?.checks ? { checks: err.checks } : {}) });
};
const idOf = (value) => { const id = Number.parseInt(value, 10); return Number.isInteger(id) && id > 0 ? id : null; };
const canEdit = (role) => EDIT_ROLES.some((allowed) => normalizeRole(allowed) === normalizeRole(role || ''));
const todayOf = async (db = pool) => (await db.query(`SELECT ${TODAY_BO}::text AS today`)).rows[0].today;

const CAMPAIGN_FIELDS = `c.id, c.name, c.objective, c.start_date::text AS start_date, c.end_date::text AS end_date, c.status, c.kind,
  c.live_time::text AS live_time, c.expected_return, c.discount_percent, c.discount_scope, c.seller_note, c.customer_message,
  c.parent_id, c.review_requested_at, c.announced_at, c.created_at`;
const TASK_FIELDS = `t.id, t.campaign_id, t.area, t.title, t.position, t.done, t.done_at, t.due_date::text AS due_date,
  COALESCE(NULLIF(TRIM(du.display_name), ''), split_part(du.email, '@', 1)) AS done_by`;

const taskRow = (row) => ({
  id: Number(row.id), area: row.area, title: row.title, position: Number(row.position || 0),
  done: Boolean(row.done), done_at: row.done_at, done_by: row.done_by || null, due_date: row.due_date || null
});

// Quien no edita campañas ve las que se están preparando con sus tareas, pero
// no la oferta: un descuento anunciado antes de tiempo frena las ventas de hoy.
const campaignRow = (row, { editor, today }) => {
  const phase = phaseOf(row, today);
  const hidden = !editor && phase === 'preparacion';
  return {
    id: Number(row.id), name: row.name, kind: row.kind || 'campana', status: row.status, phase,
    objective: hidden ? '' : row.objective,
    start_date: row.start_date, end_date: row.end_date,
    live_time: row.live_time ? String(row.live_time).slice(0, 5) : null,
    parent_id: row.parent_id === null ? null : Number(row.parent_id),
    offer_hidden: hidden,
    discount_percent: hidden || row.discount_percent === null ? null : Number(row.discount_percent),
    discount_scope: hidden ? null : row.discount_scope,
    seller_note: hidden ? '' : row.seller_note,
    customer_message: hidden ? '' : row.customer_message,
    expected_return: !editor || row.expected_return === null ? null : Number(row.expected_return),
    review_requested_at: editor ? row.review_requested_at : null,
    announced_at: row.announced_at, created_at: row.created_at,
    created_by: row.created_by || null
  };
};

const loadCampaigns = async (role) => {
  const editor = canEdit(role);
  const today = await todayOf();
  const [campaigns, tasks, promos, combos] = await Promise.all([
    pool.query(
      `SELECT ${CAMPAIGN_FIELDS}, COALESCE(NULLIF(TRIM(u.display_name), ''), split_part(u.email, '@', 1)) AS created_by
       FROM marketing_campaigns c LEFT JOIN users u ON u.id = c.created_by
       ORDER BY c.start_date DESC, c.id DESC`
    ),
    pool.query(`SELECT ${TASK_FIELDS} FROM marketing_campaign_tasks t LEFT JOIN users du ON du.id = t.done_by ORDER BY t.campaign_id, t.due_date NULLS LAST, t.position, t.id`),
    pool.query('SELECT id, campaign_id, tool, name FROM promo_tools WHERE campaign_id IS NOT NULL ORDER BY id'),
    pool.query('SELECT id, campaign_id, name FROM combos WHERE campaign_id IS NOT NULL ORDER BY id')
  ]);
  const group = (rows, map) => rows.reduce((acc, row) => {
    const key = Number(row.campaign_id);
    acc.set(key, [...(acc.get(key) || []), map(row)]);
    return acc;
  }, new Map());
  const tasksOf = group(tasks.rows, taskRow);
  const promosOf = group(promos.rows, (row) => ({ id: Number(row.id), tool: row.tool, name: row.name }));
  const combosOf = group(combos.rows, (row) => ({ id: Number(row.id), name: row.name }));
  return campaigns.rows.map((row) => {
    const base = campaignRow(row, { editor, today });
    return {
      ...base,
      tasks: tasksOf.get(base.id) || [],
      promos: base.offer_hidden ? [] : promosOf.get(base.id) || [],
      combos: base.offer_hidden ? [] : combosOf.get(base.id) || []
    };
  });
};

const sanitizeTasks = (rawTasks) => {
  const tasks = [];
  for (const raw of rawTasks) {
    const title = String(raw?.title || '').trim();
    if (!title) continue;
    tasks.push({ id: idOf(raw?.id), ...parseTask(raw) });
  }
  return tasks;
};

const parseTask = (raw = {}) => {
  const area = String(raw.area || '').trim().toLowerCase();
  const title = String(raw.title || '').trim();
  if (!title) throw createHttpError(400, 'Escribe la tarea');
  if (title.length > 300) throw createHttpError(400, 'Cada tarea debe tener máximo 300 caracteres');
  if (!CAMPAIGN_AREAS.includes(area)) throw createHttpError(400, `Área inválida: ${raw.area}`);
  const due = String(raw.due_date || '').trim() || null;
  if (due && !isValidDate(due)) throw createHttpError(400, 'Fecha límite inválida');
  return { area, title, due_date: due };
};

// Lo que no viene en el pedido se queda como estaba (`current`).
const parseCampaign = (body = {}, current = null) => {
  const pick = (field, fallback) => (body[field] !== undefined ? body[field] : current ? current[field] : fallback);
  const text = (field, max) => String(pick(field, '') || '').trim().slice(0, max);
  const name = text('name', 200);
  if (!name) throw createHttpError(400, 'El nombre de la campaña es obligatorio');
  if (name.length > 120) throw createHttpError(400, 'Nombre máximo 120 caracteres');
  const start = pick('start_date');
  const end = pick('end_date');
  if (!isValidDate(start) || !isValidDate(end)) throw createHttpError(400, 'Fechas inválidas (AAAA-MM-DD)');
  if (String(end) < String(start)) throw createHttpError(400, 'La fecha de fin no puede ser anterior al inicio');
  const kind = String(current ? current.kind : body.kind || 'campana').trim().toLowerCase();
  if (!['campana', 'live'].includes(kind)) throw createHttpError(400, 'Tipo inválido');
  const time = String(pick('live_time', '') || '').trim().slice(0, 5) || null;
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw createHttpError(400, 'Hora inválida (HH:MM)');
  const rawReturn = pick('expected_return', null);
  const expected = rawReturn === null || String(rawReturn).trim() === '' ? null : Number(rawReturn);
  if (expected !== null && (!Number.isFinite(expected) || expected < 0)) throw createHttpError(400, 'Meta de ventas inválida');
  const rawPercent = pick('discount_percent', null);
  const percent = kind === 'live' || rawPercent === null || String(rawPercent).trim() === '' || Number(rawPercent) === 0 ? null : Number(rawPercent);
  if (percent !== null && (!Number.isInteger(percent) || percent < 1 || percent > MAX_DISCOUNT)) {
    throw createHttpError(400, `El descuento debe ser un número entero de 1 a ${MAX_DISCOUNT}`);
  }
  const scope = String(pick('discount_scope', 'todos') || 'todos');
  if (!SCOPES.includes(scope)) throw createHttpError(400, 'Alcance del descuento inválido');
  return {
    name, objective: text('objective', 1000), start_date: String(start), end_date: String(end), kind, live_time: time,
    expected_return: expected, discount_percent: percent, discount_scope: scope,
    seller_note: text('seller_note', 1500), customer_message: text('customer_message', 1500),
    parent_id: kind === 'live' ? idOf(pick('parent_id', null)) : null
  };
};

const getCampaign = async (db, id, { lock = false } = {}) => {
  const res = await db.query(
    `SELECT ${CAMPAIGN_FIELDS}, NULL AS created_by FROM marketing_campaigns c WHERE c.id = $1${lock ? ' FOR UPDATE' : ''}`, [id]
  );
  if (res.rowCount === 0) throw createHttpError(404, 'Campaña no encontrada');
  return res.rows[0];
};

// Todo lo que hace falta para revisar una campaña antes de programarla.
const reviewCampaign = async (db, campaign, { withLosses = false } = {}) => {
  const [today, promos, combos, tasks, planned, loose] = await Promise.all([
    todayOf(db),
    db.query('SELECT id, tool, name, config, follows_campaign, active, starts_on::text AS starts_on, ends_on::text AS ends_on FROM promo_tools WHERE campaign_id = $1 ORDER BY id', [campaign.id]),
    db.query(
      `SELECT c.id, c.name, c.sf_price, c.cf_price, c.image_url,
              COALESCE(json_agg(json_build_object('sku', ci.sku, 'quantity', ci.quantity)) FILTER (WHERE ci.sku IS NOT NULL), '[]') AS items
       FROM combos c LEFT JOIN combo_items ci ON ci.combo_id = c.id WHERE c.campaign_id = $1 GROUP BY c.id ORDER BY c.id`, [campaign.id]
    ),
    db.query(`SELECT ${TASK_FIELDS} FROM marketing_campaign_tasks t LEFT JOIN users du ON du.id = t.done_by WHERE t.campaign_id = $1 ORDER BY t.due_date NULLS LAST, t.position, t.id`, [campaign.id]),
    loadPlannedDiscounts(db),
    db.query(
      `SELECT id, tool, name FROM promo_tools
       WHERE active = TRUE AND campaign_id IS DISTINCT FROM $1
         AND (starts_on IS NULL OR starts_on <= $3::date) AND (ends_on IS NULL OR ends_on >= $2::date)`,
      [campaign.id, campaign.start_date, campaign.end_date]
    )
  ]);
  const skus = [...new Set([
    ...promos.rows.filter((p) => p.tool === 'regalo').flatMap((p) => p.config?.gift_items || []),
    ...combos.rows.flatMap((c) => c.items)
  ].map((item) => String(item?.sku || '').toUpperCase()).filter(Boolean))];
  const stockRes = skus.length === 0 ? { rows: [] } : await db.query(
    'SELECT UPPER(sku) AS sku, COALESCE(stock_cochabamba, 0) + COALESCE(stock_santacruz, 0) AS units FROM products WHERE UPPER(sku) = ANY($1::text[])', [skus]
  );
  const stock = Object.fromEntries(stockRes.rows.map((row) => [row.sku, Number(row.units)]));
  const percent = Number(campaign.discount_percent) || 0;
  let losing = null;
  if (withLosses && percent > 0) {
    const costs = await computeRentabilidad({});
    const rate = (Number(costs.commission_leader_pct || 0) + Number(costs.commission_seller_pct || 0)) / 100;
    losing = [...costs.products, ...costs.combos]
      .filter((p) => p.direct_cost !== null && p.direct_cost !== undefined && Number(p.sf) > 0 && (Number(p.sf) * (100 - percent) / 100) * (1 - rate) < Number(p.direct_cost))
      .map((p) => p.name);
  }
  const own = `c${campaign.id}`;
  const others = [...planned.filter((c) => c.key !== own).map(asPlan), ...builtInPlans()];
  const checks = campaignChecks(campaign, { promos: promos.rows, combos: combos.rows, tasks: tasks.rows, others, loosePromos: loose.rows, losing, stock, today });
  return { today, promos: promos.rows, combos: combos.rows, tasks: tasks.rows, checks };
};

const assertPublishable = async (db, campaign) => {
  const { checks } = await reviewCampaign(db, campaign);
  const blocks = checks.filter((check) => check.level === 'block');
  if (blocks.length > 0) {
    const err = createHttpError(409, blocks[0].text);
    err.checks = blocks;
    throw err;
  }
};
const PUBLISH_DENIED = 'Un descuento en todos los productos solo lo programa Admin. Pídele que la revise.';

const inTransaction = async (work) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Dos personas programando a la vez no pueden cruzar descuentos.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('marketing_campaigns'))");
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

// Todo el equipo ve las campañas: cada área tiene su parte.
router.get('/api/campaigns', authenticateToken, async (req, res) => {
  try {
    res.json({ campaigns: await loadCampaigns(req.user.role), areas: CAMPAIGN_AREAS });
  } catch (err) { fail(res, err, 'No se pudieron cargar las campañas'); }
});

const saveTasks = async (db, campaignId, tasks) => {
  const keep = tasks.map((task) => task.id).filter(Boolean);
  await db.query('DELETE FROM marketing_campaign_tasks WHERE campaign_id = $1 AND NOT (id = ANY($2::bigint[]))', [campaignId, keep]);
  for (let i = 0; i < tasks.length; i += 1) {
    const task = tasks[i];
    if (task.id) {
      await db.query('UPDATE marketing_campaign_tasks SET area = $2, title = $3, position = $4, due_date = COALESCE($6::date, due_date) WHERE id = $1 AND campaign_id = $5', [task.id, task.area, task.title, i, campaignId, task.due_date]);
    } else {
      await addTask(db, campaignId, task, i);
    }
  }
};
const addTask = (db, campaignId, task, position = null) => db.query(
  `INSERT INTO marketing_campaign_tasks (campaign_id, area, title, due_date, position)
   VALUES ($1, $2, $3, $4::date, COALESCE($5, (SELECT COALESCE(MAX(position), -1) + 1 FROM marketing_campaign_tasks WHERE campaign_id = $1))) RETURNING id`,
  [campaignId, task.area, task.title, task.due_date, position]
);
const insertCampaign = async (db, data, userId) => Number((await db.query(
  `INSERT INTO marketing_campaigns (name, objective, start_date, end_date, status, kind, live_time, expected_return,
     discount_percent, discount_scope, seller_note, customer_message, parent_id, created_by)
   VALUES ($1, $2, $3, $4, 'borrador', $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
  [data.name, data.objective, data.start_date, data.end_date, data.kind, data.live_time, data.expected_return,
    data.discount_percent, data.discount_scope, data.seller_note, data.customer_message, data.parent_id, userId]
)).rows[0].id);

router.post('/api/campaigns', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  try {
    const data = parseCampaign(req.body);
    const tasks = Array.isArray(req.body?.tasks) ? sanitizeTasks(req.body.tasks) : [];
    const id = await inTransaction(async (db) => {
      const created = await insertCampaign(db, data, req.user.id);
      await saveTasks(db, created, tasks);
      if (req.body?.suggest_tasks === true) {
        for (const task of suggestedTasks({ campaign: data, today: await todayOf(db) })) await addTask(db, created, task);
      }
      return created;
    });
    res.status(201).json({ message: 'Campaña creada', id });
  } catch (err) { fail(res, err, 'No se pudo crear la campaña'); }
});

// Edita solo lo que viene. En una ya programada, fechas y descuento piden el
// mismo permiso que programarla y pasan otra vez por la revisión.
router.put('/api/campaigns/:id', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });
  try {
    await inTransaction(async (db) => {
      const current = await getCampaign(db, id, { lock: true });
      const next = parseCampaign(req.body, current);
      const offerChanged = ['start_date', 'end_date', 'discount_percent', 'discount_scope'].some((field) => String(next[field] ?? '') !== String(current[field] ?? ''));
      if (current.status === 'anunciada' && offerChanged) {
        if (!canPublish(req.user.role, current) || !canPublish(req.user.role, next)) throw createHttpError(403, PUBLISH_DENIED);
        await assertPublishable(db, { ...current, ...next, id });
      }
      await db.query(
        `UPDATE marketing_campaigns SET name = $2, objective = $3, start_date = $4, end_date = $5, live_time = $6, expected_return = $7,
           discount_percent = $8, discount_scope = $9, seller_note = $10, customer_message = $11, parent_id = $12, updated_at = NOW() WHERE id = $1`,
        [id, next.name, next.objective, next.start_date, next.end_date, next.live_time, next.expected_return,
          next.discount_percent, next.discount_scope, next.seller_note, next.customer_message, next.parent_id === id ? null : next.parent_id]
      );
      if (Array.isArray(req.body?.tasks)) await saveTasks(db, id, sanitizeTasks(req.body.tasks));
      // Al mover la campaña, las tareas pendientes se mueven con ella.
      if (next.start_date !== current.start_date && !Array.isArray(req.body?.tasks)) {
        await db.query('UPDATE marketing_campaign_tasks SET due_date = due_date + ($2::date - $3::date) WHERE campaign_id = $1 AND done = FALSE AND due_date IS NOT NULL', [id, next.start_date, current.start_date]);
      }
      await syncCampaignPromos(db, id);
    });
    res.json({ message: 'Campaña actualizada' });
  } catch (err) { fail(res, err, 'No se pudo actualizar la campaña'); }
});

const STATUS_TEXT = { anunciada: 'Campaña programada', borrador: 'Volvió a preparación', finalizada: 'Campaña terminada' };
router.patch('/api/campaigns/:id/status', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const status = String(req.body?.status || '').trim();
  const id = idOf(req.params.id);
  if (!id || !STATUS_TEXT[status]) return res.status(400).json({ error: 'Estado inválido' });
  try {
    await inTransaction(async (db) => {
      const campaign = await getCampaign(db, id, { lock: true });
      if (!canPublish(req.user.role, campaign) && !(campaign.kind === 'live' && !campaign.discount_percent)) {
        throw createHttpError(403, campaign.discount_percent ? PUBLISH_DENIED : 'La programa el líder de Marketing o Admin.');
      }
      if (status === 'anunciada') await assertPublishable(db, campaign);
      const today = await todayOf(db);
      await db.query(
        `UPDATE marketing_campaigns SET status = $2, updated_at = NOW(),
           announced_at = CASE WHEN $2 = 'anunciada' THEN NOW() ELSE announced_at END,
           announced_by = CASE WHEN $2 = 'anunciada' THEN $3::integer ELSE announced_by END,
           review_requested_at = NULL, review_requested_by = NULL,
           -- Terminada antes de tiempo: sus resultados se miden hasta hoy.
           end_date = CASE WHEN $2 = 'finalizada' AND $4::date BETWEEN start_date AND end_date THEN $4::date ELSE end_date END
         WHERE id = $1`,
        [id, status, req.user.id, today]
      );
      await syncCampaignPromos(db, id);
    });
    res.json({ message: STATUS_TEXT[status] });
  } catch (err) { fail(res, err, 'No se pudo cambiar el estado'); }
});

// Marketing la deja lista y Admin la ve en su campana.
router.post('/api/campaigns/:id/review', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });
  try {
    const result = await pool.query(
      `UPDATE marketing_campaigns SET review_requested_at = NOW(), review_requested_by = $2 WHERE id = $1 AND status = 'borrador' RETURNING id`, [id, req.user.id]
    );
    if (result.rowCount === 0) throw createHttpError(409, 'Solo se pide revisión de una campaña en preparación');
    res.json({ message: 'Admin ya la ve en sus avisos' });
  } catch (err) { fail(res, err, 'No se pudo pedir la revisión'); }
});

// Repetir: misma oferta, guion y tareas en otra fecha. Los combos no se copian
// porque cada uno pertenece a una sola campaña.
router.post('/api/campaigns/:id/duplicate', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const id = idOf(req.params.id);
  const start = String(req.body?.start_date || '');
  if (!id || !isValidDate(start)) return res.status(400).json({ error: 'Elige la fecha de inicio' });
  try {
    const created = await inTransaction(async (db) => {
      const source = await getCampaign(db, id);
      const today = await todayOf(db);
      const move = daysBetween(source.start_date, start);
      const data = { ...parseCampaign({ name: String(req.body?.name || source.name) }, source), start_date: start, end_date: addDays(source.end_date, move), parent_id: null };
      const copy = await insertCampaign(db, data, req.user.id);
      const tasks = await db.query('SELECT area, title, due_date::text AS due_date FROM marketing_campaign_tasks WHERE campaign_id = $1 ORDER BY position, id', [id]);
      for (const task of tasks.rows) {
        const due = task.due_date ? addDays(task.due_date, move) : null;
        await addTask(db, copy, { ...task, due_date: due && due < today ? today : due });
      }
      await db.query(
        `INSERT INTO promo_tools (tool, name, campaign_id, active, follows_campaign, starts_on, ends_on, config, created_by)
         SELECT tool, name, $2, FALSE, TRUE, $3::date, $4::date, config, $5 FROM promo_tools WHERE campaign_id = $1 ORDER BY id`,
        [id, copy, data.start_date, data.end_date, req.user.id]
      );
      return copy;
    });
    res.status(201).json({ message: 'Copia lista para preparar', id: created });
  } catch (err) { fail(res, err, 'No se pudo repetir la campaña'); }
});

router.delete('/api/campaigns/:id', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });
  try {
    await inTransaction(async (db) => {
      const campaign = await getCampaign(db, id, { lock: true });
      if (campaign.status === 'anunciada' && !canPublish(req.user.role, campaign)) throw createHttpError(403, 'Está programada: pídele a Admin que la quite.');
      const used = await db.query(
        `SELECT (SELECT COUNT(*) FROM combos WHERE campaign_id = $1)::int AS combos,
                (SELECT COUNT(*) FROM promo_codes pc JOIN promo_tools t ON t.id = pc.tool_id WHERE t.campaign_id = $1)::int AS codes,
                (SELECT COUNT(*) FROM quotes q WHERE jsonb_typeof(q.promos) = 'array' AND EXISTS (
                   SELECT 1 FROM jsonb_array_elements(q.promos) p WHERE p->>'key' = 'c' || $1::text OR p->>'campaign_id' = $1::text))::int AS quotes`, [id]
      );
      const { combos, codes, quotes } = used.rows[0];
      if (combos > 0) throw createHttpError(409, 'Primero quita sus combos: si no, quedarían a la venta sin fecha.');
      if (quotes > 0 || codes > 0) throw createHttpError(409, 'Ya tiene ventas o códigos de clientes. Termínala en vez de borrarla, así quedan sus resultados.');
      await db.query('DELETE FROM promo_tools WHERE campaign_id = $1 AND follows_campaign = TRUE', [id]);
      await db.query('DELETE FROM marketing_campaigns WHERE id = $1', [id]);
    });
    res.json({ message: 'Campaña eliminada' });
  } catch (err) { fail(res, err, 'No se pudo eliminar la campaña'); }
});

// ─── Tareas ──────────────────────────────────────────────────────────────────
router.post('/api/campaigns/:id/tasks', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });
  try {
    await getCampaign(pool, id);
    const result = await addTask(pool, id, parseTask(req.body));
    res.status(201).json({ id: Number(result.rows[0].id), message: 'Tarea agregada' });
  } catch (err) { fail(res, err, 'No se pudo agregar la tarea'); }
});

// Agrega el plan sugerido sin repetir las tareas que ya están.
router.post('/api/campaigns/:id/plan', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });
  try {
    const added = await inTransaction(async (db) => {
      const campaign = await getCampaign(db, id, { lock: true });
      const { today, promos, combos, tasks } = await reviewCampaign(db, campaign);
      const have = new Set(tasks.map((task) => `${task.area}|${task.title.toLowerCase()}`));
      const rows = suggestedTasks({ campaign, promos, combos, today }).filter((task) => !have.has(`${task.area}|${task.title.toLowerCase()}`));
      for (const task of rows) await addTask(db, id, task);
      return rows.length;
    });
    res.status(201).json({ added, message: added > 0 ? `${added} tareas agregadas` : 'El plan ya estaba completo' });
  } catch (err) { fail(res, err, 'No se pudo armar el plan'); }
});

router.patch('/api/campaigns/tasks/:taskId', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const taskId = idOf(req.params.taskId);
  if (!taskId) return res.status(400).json({ error: 'ID inválido' });
  try {
    const task = parseTask(req.body);
    const result = await pool.query('UPDATE marketing_campaign_tasks SET area = $2, title = $3, due_date = $4::date WHERE id = $1 RETURNING id', [taskId, task.area, task.title, task.due_date]);
    if (result.rowCount === 0) throw createHttpError(404, 'Tarea no encontrada');
    res.json({ message: 'Tarea guardada' });
  } catch (err) { fail(res, err, 'No se pudo guardar la tarea'); }
});

router.delete('/api/campaigns/tasks/:taskId', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const taskId = idOf(req.params.taskId);
  if (!taskId) return res.status(400).json({ error: 'ID inválido' });
  try {
    const result = await pool.query('DELETE FROM marketing_campaign_tasks WHERE id = $1 RETURNING id', [taskId]);
    if (result.rowCount === 0) throw createHttpError(404, 'Tarea no encontrada');
    res.json({ message: 'Tarea quitada' });
  } catch (err) { fail(res, err, 'No se pudo quitar la tarea'); }
});

// Cada quien marca las de su área; Marketing y Admin, todas.
router.patch('/api/campaigns/tasks/:taskId/done', authenticateToken, async (req, res) => {
  const done = Boolean(req.body?.done);
  const taskId = idOf(req.params.taskId);
  if (!taskId) return res.status(400).json({ error: 'ID inválido' });
  try {
    const taskRes = await pool.query('SELECT id, area FROM marketing_campaign_tasks WHERE id = $1', [taskId]);
    if (taskRes.rowCount === 0) throw createHttpError(404, 'Tarea no encontrada');
    if (!canEdit(req.user.role) && areaForRole(req.user.role) !== taskRes.rows[0].area) {
      throw createHttpError(403, 'Solo el área responsable puede marcar esta tarea');
    }
    await pool.query(
      `UPDATE marketing_campaign_tasks
       SET done = $2, done_by = CASE WHEN $2::boolean THEN $3::integer ELSE NULL END, done_at = CASE WHEN $2::boolean THEN NOW() ELSE NULL END
       WHERE id = $1`,
      [taskId, done, req.user.id]
    );
    res.json({ message: done ? 'Tarea lista' : 'Tarea pendiente' });
  } catch (err) { fail(res, err, 'No se pudo actualizar la tarea'); }
});

// ─── Combos de la campaña ────────────────────────────────────────────────────
// Un combo unido a una campaña deja de venderse fuera de ella.
const setCombo = (value) => async (req, res) => {
  const id = idOf(req.params.id);
  const comboId = idOf(req.params.comboId);
  if (!id || !comboId) return res.status(400).json({ error: 'ID inválido' });
  try {
    await getCampaign(pool, id);
    const result = await pool.query(
      value ? 'UPDATE combos SET campaign_id = $1 WHERE id = $2 AND (campaign_id IS NULL OR campaign_id = $1) RETURNING id'
        : 'UPDATE combos SET campaign_id = NULL WHERE id = $2 AND campaign_id = $1 RETURNING id',
      [id, comboId]
    );
    if (result.rowCount === 0) throw createHttpError(409, value ? 'Ese combo no existe o ya es de otra campaña' : 'Ese combo no es de esta campaña');
    res.json({ message: value ? 'Combo agregado: solo se venderá en estas fechas' : 'Combo quitado: vuelve a venderse siempre' });
  } catch (err) { fail(res, err, 'No se pudo cambiar el combo'); }
};
router.put('/api/campaigns/:id/combos/:comboId', authenticateToken, requireRole(LEAD_ROLES), setCombo(true));
router.delete('/api/campaigns/:id/combos/:comboId', authenticateToken, requireRole(LEAD_ROLES), setCombo(false));

// ─── Costos ──────────────────────────────────────────────────────────────────
router.post('/api/campaigns/:id/costs', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const campaignId = idOf(req.params.id);
  const concept = String(req.body?.concept || '').trim().slice(0, 160);
  const amount = Number(req.body?.amount);
  if (!campaignId) return res.status(400).json({ error: 'ID inválido' });
  if (!concept) return res.status(400).json({ error: 'El concepto es obligatorio' });
  if (!Number.isFinite(amount) || amount < 0) return res.status(400).json({ error: 'Monto inválido' });
  try {
    const result = await pool.query('INSERT INTO campaign_costs (campaign_id, concept, amount, created_by) VALUES ($1, $2, $3, $4) RETURNING id', [campaignId, concept, amount, req.user.id]);
    res.status(201).json({ message: 'Costo registrado', id: Number(result.rows[0].id) });
  } catch (err) {
    if (err?.code === '23503') return res.status(404).json({ error: 'Campaña no encontrada' });
    fail(res, err, 'No se pudo registrar el costo');
  }
});

router.delete('/api/campaigns/costs/:costId', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM campaign_costs WHERE id = $1 RETURNING id', [idOf(req.params.costId) || 0]);
    if (result.rowCount === 0) throw createHttpError(404, 'Ítem no encontrado');
    res.json({ message: 'Costo quitado' });
  } catch (err) { fail(res, err, 'No se pudo eliminar'); }
});

// ─── Resultados ──────────────────────────────────────────────────────────────
// Ventas de las fechas contra un ritmo normal (promedio diario de los 30 días
// previos). `offer_*`: ventas que llevaron la oferta de esta campaña.
// Las horas de quotes están en UTC: el día de Bolivia empieza a las 04:00.
const LIVE_WINDOW_DAYS = 3; // día del live + 2 días de cola de pedidos
const RESULTS_SQL = `
  WITH w AS (
    SELECT c.id, c.start_date, CASE WHEN c.kind = 'live' THEN c.start_date + ${LIVE_WINDOW_DAYS - 1} ELSE c.end_date END AS end_date
    FROM marketing_campaigns c WHERE ($1::bigint IS NULL OR c.id = $1) ORDER BY c.start_date DESC, c.id DESC LIMIT 60
  )
  SELECT w.id, w.end_date::text AS window_end, (w.end_date - w.start_date + 1) AS days,
         GREATEST(0, LEAST(w.end_date, ${TODAY_BO}) - w.start_date + 1) AS elapsed,
         COALESCE(s.sales, 0) AS sales, COALESCE(s.orders, 0)::int AS orders, COALESCE(s.offer_sales, 0) AS offer_sales, COALESCE(s.offer_orders, 0)::int AS offer_orders,
         COALESCE(b.daily, 0) AS daily, COALESCE(k.invested, 0) AS invested
  FROM w
  LEFT JOIN LATERAL (
    SELECT SUM(q.total) AS sales, COUNT(*) AS orders, SUM(q.total) FILTER (WHERE o.used) AS offer_sales, COUNT(*) FILTER (WHERE o.used) AS offer_orders
    FROM quotes q
    CROSS JOIN LATERAL (SELECT jsonb_typeof(q.promos) = 'array' AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(q.promos) = 'array' THEN q.promos ELSE '[]'::jsonb END) p
      WHERE (p->>'key' = 'c' || w.id AND p->>'leads' = 'true') OR p->>'campaign_id' = w.id::text) AS used) o
    WHERE q.status = ANY($2) AND q.created_at >= w.start_date + INTERVAL '4 hours' AND q.created_at < w.end_date + INTERVAL '28 hours'
  ) s ON TRUE
  LEFT JOIN LATERAL (
    SELECT SUM(q.total) / 30.0 AS daily FROM quotes q
    WHERE q.status = ANY($2) AND q.created_at >= w.start_date - 30 + INTERVAL '4 hours' AND q.created_at < w.start_date + INTERVAL '4 hours'
  ) b ON TRUE
  LEFT JOIN LATERAL (SELECT SUM(amount) AS invested FROM campaign_costs WHERE campaign_id = w.id) k ON TRUE`;

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const loadResults = async (id = null) => {
  const result = await pool.query(RESULTS_SQL, [id, PAID_STATUSES]);
  return new Map(result.rows.map((row) => {
    // En curso se compara contra los días que ya pasaron, no contra todos.
    const base = round2(Number(row.daily) * Number(row.elapsed));
    const sales = round2(row.sales);
    const invested = round2(row.invested);
    const extra = round2(sales - base);
    return [Number(row.id), {
      window_end: row.window_end, window_days: Number(row.days), window_sales: sales, window_orders: row.orders,
      offer_sales: round2(row.offer_sales), offer_orders: row.offer_orders,
      baseline_sales: base, extra_sales: extra, invested,
      multiple: invested > 0 && Number(row.elapsed) > 0 ? Math.round((extra / invested) * 10) / 10 : null
    }];
  }));
};

router.get('/api/campaigns/investment', authenticateToken, requireRole(EDIT_ROLES), async (_req, res) => {
  try {
    const [today, campaigns, costs, results] = await Promise.all([
      todayOf(),
      pool.query(`SELECT ${CAMPAIGN_FIELDS}, NULL AS created_by FROM marketing_campaigns c ORDER BY c.start_date DESC, c.id DESC LIMIT 60`),
      pool.query('SELECT id, campaign_id, concept, amount FROM campaign_costs ORDER BY created_at, id'),
      loadResults()
    ]);
    const items = campaigns.rows.map((row) => {
      const base = campaignRow(row, { editor: true, today });
      return {
        ...base, ...results.get(base.id),
        costs: costs.rows.filter((cost) => Number(cost.campaign_id) === base.id).map((cost) => ({ id: Number(cost.id), concept: cost.concept, amount: Number(cost.amount) }))
      };
    });
    // El total suma lo que ya se puede medir, también lo que salió mal.
    const measured = items.filter((item) => item.invested > 0 && item.start_date <= today);
    const invested = round2(measured.reduce((acc, item) => acc + item.invested, 0));
    const extra = round2(measured.reduce((acc, item) => acc + item.extra_sales, 0));
    res.json({ items, totals: { invested, extra_sales: extra, multiple: invested > 0 ? Math.round((extra / invested) * 10) / 10 : null } });
  } catch (err) { fail(res, err, 'No se pudo cargar el resumen de resultados'); }
});

// Una campaña completa. Va después de /investment para no confundirse con ella.
router.get('/api/campaigns/:id', authenticateToken, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });
  try {
    const editor = canEdit(req.user.role);
    const campaign = await getCampaign(pool, id);
    const isAdmin = normalizeRole(req.user.role || '') === ROLE_KEYS.admin;
    const [review, lives, costs, results] = await Promise.all([
      reviewCampaign(pool, campaign, { withLosses: isAdmin && campaign.status !== 'finalizada' }),
      pool.query(`SELECT id, name, start_date::text AS start_date, live_time::text AS live_time, status FROM marketing_campaigns WHERE parent_id = $1 ORDER BY start_date, live_time NULLS LAST`, [id]),
      editor ? pool.query('SELECT id, concept, amount FROM campaign_costs WHERE campaign_id = $1 ORDER BY created_at, id', [id]) : { rows: [] },
      editor ? loadResults(id) : new Map()
    ]);
    const base = campaignRow(campaign, { editor, today: review.today });
    res.json({
      ...base,
      today: review.today,
      tasks: review.tasks.map(taskRow),
      promos: base.offer_hidden ? [] : review.promos.map((p) => ({ ...p, id: Number(p.id) })),
      combos: base.offer_hidden ? [] : review.combos.map((c) => ({ ...c, id: Number(c.id), sf_price: Number(c.sf_price), cf_price: Number(c.cf_price) })),
      lives: lives.rows.map((row) => ({ ...row, id: Number(row.id), live_time: row.live_time ? String(row.live_time).slice(0, 5) : null, phase: phaseOf({ ...row, end_date: row.start_date }, review.today) })),
      checks: editor ? review.checks : [],
      costs: costs.rows.map((cost) => ({ id: Number(cost.id), concept: cost.concept, amount: Number(cost.amount) })),
      results: editor && base.start_date <= review.today ? results.get(id) || null : null,
      can: { edit: editor, publish: editor && (canPublish(req.user.role, campaign) || campaign.kind === 'live'), offers: editor && canPublish(req.user.role, {}) }
    });
  } catch (err) { fail(res, err, 'No se pudo cargar la campaña'); }
});

// ─── Eventos del calendario de Marketing ─────────────────────────────────────
// Además de campañas y lives, Marketing anota sus propios eventos (sesiones
// de fotos, ferias, entregas de artes). Todos los ven; edita Marketing/Admin.

const parseEvent = (body = {}) => {
  const title = String(body.title || '').trim().slice(0, 160);
  if (!title) return { error: 'El título es obligatorio' };
  if (!isValidDate(body.event_date)) return { error: 'Fecha inválida (AAAA-MM-DD)' };
  let eventTime = null;
  if (body.event_time !== undefined && body.event_time !== null && String(body.event_time).trim() !== '') {
    eventTime = String(body.event_time).trim().slice(0, 5);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(eventTime)) return { error: 'Hora inválida (HH:MM)' };
  }
  return { title, event_date: body.event_date, event_time: eventTime, note: String(body.note || '').trim().slice(0, 1000) };
};

router.get('/api/marketing-events', authenticateToken, async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT e.id, e.title, e.event_date::text AS event_date, e.event_time, e.note,
              COALESCE(NULLIF(TRIM(u.display_name), ''), split_part(u.email, '@', 1)) AS author
       FROM marketing_events e
       LEFT JOIN users u ON u.id = e.created_by
       WHERE e.event_date >= (NOW() AT TIME ZONE 'America/La_Paz')::date - INTERVAL '12 months'
       ORDER BY e.event_date, e.event_time NULLS LAST, e.id`
    );
    res.json({
      events: result.rows.map((row) => ({
        id: Number(row.id),
        title: row.title,
        event_date: String(row.event_date).slice(0, 10),
        event_time: row.event_time ? String(row.event_time).slice(0, 5) : null,
        note: row.note || '',
        author: row.author || null
      }))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudieron cargar los eventos' });
  }
});

router.post('/api/marketing-events', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const parsed = parseEvent(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  try {
    const result = await pool.query(
      `INSERT INTO marketing_events (title, event_date, event_time, note, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [parsed.title, parsed.event_date, parsed.event_time, parsed.note, req.user.id]
    );
    res.status(201).json({ message: 'Evento creado', id: Number(result.rows[0].id) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo crear el evento' });
  }
});

router.put('/api/marketing-events/:id', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  const parsed = parseEvent(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  try {
    const result = await pool.query(
      `UPDATE marketing_events SET title = $2, event_date = $3, event_time = $4, note = $5, updated_at = NOW()
       WHERE id = $1 RETURNING id`,
      [req.params.id, parsed.title, parsed.event_date, parsed.event_time, parsed.note]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Evento no encontrado' });
    res.json({ message: 'Evento actualizado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo actualizar el evento' });
  }
});

router.delete('/api/marketing-events/:id', authenticateToken, requireRole(EDIT_ROLES), async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM marketing_events WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Evento no encontrado' });
    res.json({ message: 'Evento eliminado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo eliminar el evento' });
  }
});

module.exports = router;
