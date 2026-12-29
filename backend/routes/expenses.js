const express = require('express');
const { pool } = require('../db');
const { authenticateToken } = require('../lib/authMiddleware');
const { getExpensesAccessScope, mapExpenseRow, normalizeExpensePayload, pendingRecurring } = require('../lib/expenses');
const { normalizeText, sanitizePanelAccess } = require('../lib/rbac');
const { loadUserContext } = require('../lib/users');
const { clearFinanceCache } = require('../lib/finance');
const { normalizeDepartmentLabel, parseBooleanLike } = require('../lib/util');

const router = express.Router();

// ─── EXPENSES / COST ACCOUNTABILITY ──────────────────────────────────────────
router.get('/api/expenses', authenticateToken, async (req, res) => {
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
  const scope = getExpensesAccessScope(userContext, access);
  if (scope.error) return res.status(403).json({ error: scope.error });

  const monthRaw = req.query?.month;
  const yearRaw = req.query?.year;
  const month = monthRaw !== undefined ? Number.parseInt(monthRaw, 10) : null;
  const year = yearRaw !== undefined ? Number.parseInt(yearRaw, 10) : null;
  if (monthRaw !== undefined && (!Number.isInteger(month) || month < 1 || month > 12)) {
    return res.status(400).json({ error: 'Mes inválido. Debe estar entre 1 y 12' });
  }
  if (yearRaw !== undefined && (!Number.isInteger(year) || year < 2000 || year > 3000)) {
    return res.status(400).json({ error: 'Año inválido' });
  }

  const recurringOnly = parseBooleanLike(req.query?.recurring_only, false);
  const departmentFilter = normalizeDepartmentLabel(req.query?.department || '');
  const search = String(req.query?.q || '').trim();

  try {
    const where = [];
    const params = [];

    if (scope.isAdmin) {
      if (departmentFilter) {
        params.push(departmentFilter);
        where.push(`LOWER(e.department) = LOWER($${params.length})`);
      }
    } else {
      params.push(scope.department);
      where.push(`LOWER(e.department) = LOWER($${params.length})`);
    }

    if (Number.isInteger(month)) {
      params.push(month);
      where.push(`EXTRACT(MONTH FROM e.expense_date) = $${params.length}`);
    }
    if (Number.isInteger(year)) {
      params.push(year);
      where.push(`EXTRACT(YEAR FROM e.expense_date) = $${params.length}`);
    }
    if (recurringOnly) {
      where.push('e.is_recurring = TRUE');
    }
    if (search) {
      params.push(`%${search}%`);
      where.push(`(
        e.concept ILIKE $${params.length}
        OR COALESCE(e.vendor, '') ILIKE $${params.length}
        OR COALESCE(e.category, '') ILIKE $${params.length}
      )`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const result = await pool.query(
      `SELECT
         e.id, e.department, e.category, e.concept, e.vendor,
         e.quantity, e.amount, e.currency, e.is_recurring, e.recurrence_period,
         e.expense_date::text AS expense_date, e.notes, e.created_by, e.created_at, e.updated_at,
         u.email AS created_by_email, last.amount AS previous_amount
       FROM department_expenses e
       LEFT JOIN users u ON u.id = e.created_by
       -- Uno que se repite: cuánto costó la vez anterior.
       LEFT JOIN LATERAL (
         SELECT p.amount FROM department_expenses p
         WHERE e.is_recurring AND LOWER(p.department) = LOWER(e.department) AND LOWER(p.concept) = LOWER(e.concept)
           AND p.currency = e.currency AND p.expense_date < e.expense_date
         ORDER BY p.expense_date DESC, p.id DESC LIMIT 1
       ) last ON TRUE
       ${whereSql}
       ORDER BY e.expense_date DESC, e.id DESC
       LIMIT 500`,
      params
    );
    res.json((result.rows || []).map((row) => mapExpenseRow(row)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudieron cargar gastos' });
  }
});

// Lo que se paga siempre y todavía no está en el mes, con su último monto.
router.get('/api/expenses/pending', authenticateToken, async (req, res) => {
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  const scope = getExpensesAccessScope(userContext, sanitizePanelAccess(userContext.panel_access, userContext.role));
  if (scope.error) return res.status(403).json({ error: scope.error });
  const month = String(req.query?.month || '');
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'Mes inválido' });
  try {
    const result = await pool.query(
      `SELECT e.id, e.department, e.category, e.concept, e.vendor, e.quantity, e.amount, e.currency, e.is_recurring,
              e.recurrence_period, e.expense_date::text AS expense_date, e.notes, e.created_by
       FROM department_expenses e
       WHERE e.expense_date >= $1::date - INTERVAL '15 months' AND e.expense_date < $1::date + INTERVAL '1 month'
         AND ($2::text IS NULL OR LOWER(e.department) = LOWER($2))`,
      [`${month}-01`, scope.isAdmin ? null : scope.department]
    );
    res.json(pendingRecurring(result.rows, month).map(mapExpenseRow));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudieron cargar los gastos pendientes' });
  }
});

router.post('/api/expenses', authenticateToken, async (req, res) => {
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
  const scope = getExpensesAccessScope(userContext, access);
  if (scope.error) return res.status(403).json({ error: scope.error });

  try {
    const body = scope.isAdmin
      ? req.body
      : { ...(req.body || {}), department: scope.department };
    const normalized = normalizeExpensePayload(body, { partial: false });
    if (!scope.isAdmin && normalizeText(normalized.department) !== normalizeText(scope.department)) {
      return res.status(403).json({ error: 'No puedes registrar gastos para otro departamento' });
    }
    if (!normalized.is_recurring) {
      normalized.recurrence_period = null;
    }

    const result = await pool.query(
      `INSERT INTO department_expenses (
         department, category, concept, vendor, quantity, amount, currency,
         is_recurring, recurrence_period, expense_date, notes, created_by, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::date, $11, $12, NOW(), NOW())
       RETURNING id, department, category, concept, vendor, quantity, amount, currency, is_recurring, recurrence_period, expense_date::text AS expense_date, notes, created_by, created_at, updated_at`,
      [
        normalized.department,
        normalized.category,
        normalized.concept,
        normalized.vendor,
        normalized.quantity,
        normalized.amount,
        normalized.currency,
        Boolean(normalized.is_recurring),
        normalized.recurrence_period,
        normalized.expense_date,
        normalized.notes,
        req.user.id
      ]
    );
    clearFinanceCache();
    res.status(201).json(mapExpenseRow({ ...result.rows[0], created_by_email: userContext.email }));
  } catch (err) {
    const statusCode = err?.statusCode || 500;
    if (statusCode >= 400 && statusCode < 500) {
      return res.status(statusCode).json({ error: err.message || 'Datos de gasto inválidos' });
    }
    console.error(err);
    res.status(500).json({ error: 'No se pudo registrar gasto' });
  }
});

router.patch('/api/expenses/:id', authenticateToken, async (req, res) => {
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
  const scope = getExpensesAccessScope(userContext, access);
  if (scope.error) return res.status(403).json({ error: scope.error });

  const expenseId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ error: 'ID de gasto inválido' });
  }

  try {
    const existingRes = await pool.query(
      `SELECT id, department, category, concept, vendor, quantity, amount, currency, is_recurring, recurrence_period, expense_date::text AS expense_date, notes, created_by
       FROM department_expenses
       WHERE id = $1`,
      [expenseId]
    );
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: 'Gasto no encontrado' });
    }

    const current = existingRes.rows[0];
    if (!scope.isAdmin && normalizeText(current.department) !== normalizeText(scope.department)) {
      return res.status(403).json({ error: 'No autorizado para editar este gasto' });
    }

    const normalized = normalizeExpensePayload(req.body, { partial: true });
    if (Object.keys(normalized).length === 0) {
      return res.status(400).json({ error: 'No se enviaron cambios' });
    }
    if (!scope.isAdmin && Object.prototype.hasOwnProperty.call(normalized, 'department')
      && normalizeText(normalized.department) !== normalizeText(scope.department)) {
      return res.status(403).json({ error: 'No puedes mover gastos a otro departamento' });
    }

    const nextDepartment = scope.isAdmin
      ? (normalized.department ?? current.department)
      : scope.department;
    const nextCategory = normalized.category ?? current.category;
    const nextConcept = normalized.concept ?? current.concept;
    const nextVendor = Object.prototype.hasOwnProperty.call(normalized, 'vendor')
      ? normalized.vendor
      : current.vendor;
    const nextQuantity = Object.prototype.hasOwnProperty.call(normalized, 'quantity')
      ? normalized.quantity
      : Math.max(1, Number.parseInt(current.quantity, 10) || 1);
    const nextAmount = Object.prototype.hasOwnProperty.call(normalized, 'amount')
      ? normalized.amount
      : Number(current.amount || 0);
    const nextCurrency = normalized.currency ?? current.currency;
    const nextIsRecurring = Object.prototype.hasOwnProperty.call(normalized, 'is_recurring')
      ? Boolean(normalized.is_recurring)
      : Boolean(current.is_recurring);
    const requestedRecurrence = Object.prototype.hasOwnProperty.call(normalized, 'recurrence_period')
      ? normalized.recurrence_period
      : current.recurrence_period;
    const nextRecurrence = nextIsRecurring ? requestedRecurrence : null;
    if (nextIsRecurring && !nextRecurrence) {
      return res.status(400).json({ error: 'Debes indicar frecuencia para gastos recurrentes' });
    }
    const nextExpenseDate = Object.prototype.hasOwnProperty.call(normalized, 'expense_date')
      ? normalized.expense_date
      : current.expense_date;
    const nextNotes = Object.prototype.hasOwnProperty.call(normalized, 'notes')
      ? normalized.notes
      : current.notes;

    const result = await pool.query(
      `UPDATE department_expenses
       SET department = $1,
           category = $2,
           concept = $3,
           vendor = $4,
           quantity = $5,
           amount = $6,
           currency = $7,
           is_recurring = $8,
           recurrence_period = $9,
           expense_date = $10::date,
           notes = $11,
           updated_at = NOW()
       WHERE id = $12
       RETURNING id, department, category, concept, vendor, quantity, amount, currency, is_recurring, recurrence_period, expense_date::text AS expense_date, notes, created_by, created_at, updated_at`,
      [
        nextDepartment,
        nextCategory,
        nextConcept,
        nextVendor,
        nextQuantity,
        nextAmount,
        nextCurrency,
        nextIsRecurring,
        nextRecurrence,
        nextExpenseDate,
        nextNotes,
        expenseId
      ]
    );

    const row = result.rows[0];
    clearFinanceCache();
    const ownerRes = await pool.query('SELECT email FROM users WHERE id = $1', [row.created_by]);
    res.json(mapExpenseRow({ ...row, created_by_email: ownerRes.rows[0]?.email || null }));
  } catch (err) {
    const statusCode = err?.statusCode || 500;
    if (statusCode >= 400 && statusCode < 500) {
      return res.status(statusCode).json({ error: err.message || 'Datos inválidos' });
    }
    console.error(err);
    res.status(500).json({ error: 'No se pudo actualizar gasto' });
  }
});

router.delete('/api/expenses/:id', authenticateToken, async (req, res) => {
  const userContext = await loadUserContext(req.user.id);
  if (!userContext) return res.status(401).json({ error: 'Usuario no encontrado' });
  const access = sanitizePanelAccess(userContext.panel_access, userContext.role);
  const scope = getExpensesAccessScope(userContext, access);
  if (scope.error) return res.status(403).json({ error: scope.error });

  const expenseId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ error: 'ID de gasto inválido' });
  }

  try {
    const rowRes = await pool.query(
      'SELECT id, department FROM department_expenses WHERE id = $1',
      [expenseId]
    );
    if (rowRes.rowCount === 0) {
      return res.status(404).json({ error: 'Gasto no encontrado' });
    }
    if (!scope.isAdmin && normalizeText(rowRes.rows[0].department) !== normalizeText(scope.department)) {
      return res.status(403).json({ error: 'No autorizado para eliminar este gasto' });
    }
    await pool.query('DELETE FROM department_expenses WHERE id = $1', [expenseId]);
    clearFinanceCache();
    res.json({ message: 'Gasto eliminado', id: expenseId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo eliminar gasto' });
  }
});

module.exports = router;
