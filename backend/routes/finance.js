// Finanzas (solo Admin): resumen del mes, otros ingresos y notas de reunión.
const express = require('express');
const { pool } = require('../db');
const { authenticateToken, requireRole } = require('../lib/authMiddleware');
const { boliviaMonth, clearFinanceCache, loadFinance, loadTrend, parseMonth } = require('../lib/finance');
const { createHttpError } = require('../lib/util');

const router = express.Router();
const adminOnly = [authenticateToken, requireRole(['Admin'])];

const handle = (text, work) => async (req, res) => {
  try {
    await work(req, res);
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error(text, err);
    return res.status(500).json({ error: text });
  }
};
const idOf = (value) => {
  const id = Number.parseInt(value, 10);
  if (!Number.isInteger(id) || id <= 0) throw createHttpError(400, 'ID inválido');
  return id;
};

const parseIncome = (body = {}) => {
  const concept = String(body.concept || '').trim().slice(0, 140);
  const date = String(body.income_date || '').trim();
  const amount = Math.round(Number(body.amount) * 100) / 100;
  if (!concept) throw createHttpError(400, 'Escribe de qué es el ingreso');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw createHttpError(400, 'Fecha inválida');
  if (!Number.isFinite(amount) || amount <= 0) throw createHttpError(400, 'El monto debe ser mayor a 0');
  return [date, concept, String(body.category || 'Otros').trim().slice(0, 80) || 'Otros', amount, String(body.notes || '').trim().slice(0, 600) || null];
};

router.get('/api/finance/summary', ...adminOnly, handle('No se pudo cargar Finanzas', async (req, res) => {
  res.json(await loadFinance(parseMonth(req.query.month || boliviaMonth())));
}));

router.get('/api/finance/trend', ...adminOnly, handle('No se pudo cargar la tendencia', async (req, res) => {
  res.json({ months: await loadTrend(parseMonth(req.query.month || boliviaMonth())) });
}));

router.post('/api/finance/income', ...adminOnly, handle('No se pudo guardar el ingreso', async (req, res) => {
  const result = await pool.query('INSERT INTO other_income (income_date, concept, category, amount, notes, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [...parseIncome(req.body), req.user.id]);
  clearFinanceCache();
  res.status(201).json({ id: Number(result.rows[0].id), message: 'Ingreso guardado' });
}));

router.put('/api/finance/income/:id', ...adminOnly, handle('No se pudo guardar el ingreso', async (req, res) => {
  const result = await pool.query('UPDATE other_income SET income_date = $2, concept = $3, category = $4, amount = $5, notes = $6 WHERE id = $1 RETURNING id', [idOf(req.params.id), ...parseIncome(req.body)]);
  if (result.rowCount === 0) throw createHttpError(404, 'Ingreso no encontrado');
  clearFinanceCache();
  res.json({ message: 'Ingreso guardado' });
}));

router.delete('/api/finance/income/:id', ...adminOnly, handle('No se pudo quitar el ingreso', async (req, res) => {
  const result = await pool.query('DELETE FROM other_income WHERE id = $1 RETURNING id', [idOf(req.params.id)]);
  if (result.rowCount === 0) throw createHttpError(404, 'Ingreso no encontrado');
  clearFinanceCache();
  res.json({ message: 'Ingreso quitado' });
}));

router.put('/api/finance/notes', ...adminOnly, handle('No se pudieron guardar las notas', async (req, res) => {
  const month = parseMonth(req.body?.month);
  await pool.query(
    `INSERT INTO finance_month_notes (month, notes, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (month) DO UPDATE SET notes = EXCLUDED.notes, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [month, String(req.body?.notes || '').trim().slice(0, 3000), req.user.id]
  );
  res.json({ message: 'Notas guardadas' });
}));

module.exports = router;
