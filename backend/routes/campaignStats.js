// Resultado de Black Friday y Cyber Monday 2026: ventas cerradas, ingresos y
// descuentos de cada campaña, comparados con los 4 días anteriores. Una venta
// cuenta en la campaña si la cotización se creó en esas fechas (hora de
// Bolivia) y quedó cerrada, igual que el resto de Estadísticas.
const express = require('express');
const { pool } = require('../db');
const { authenticateToken, requireRole } = require('../lib/authMiddleware');
const { COMPLETED_STATUSES, buildReportingCreatedAtExpr } = require('../lib/reporting');

const router = express.Router();

// Fechas locales [from, to): las mismas de frontend/src/cyberMonday.js.
const PERIODS = [
  { key: 'antes', name: '4 días anteriores', from: '2026-11-22', to: '2026-11-26', label: 'dom 22 a mié 25 de noviembre' },
  { key: 'bf', name: 'Black Friday', from: '2026-11-26', to: '2026-11-30', label: 'jue 26 a dom 29 de noviembre' },
  { key: 'cm', name: 'Cyber Monday', from: '2026-11-30', to: '2026-12-04', label: 'lun 30 de noviembre a jue 3 de diciembre' }
];

const round2 = (n) => Number(Number(n || 0).toFixed(2));
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

const computeCampaignStats = async (db = pool) => {
  const createdAt = buildReportingCreatedAtExpr('q');
  const closed = `q.status IN (${COMPLETED_STATUSES.map((s) => `'${s}'`).join(', ')})`;
  const discountBs = 'COALESCE(q.subtotal, 0) * COALESCE(q.discount_percent, 0) / 100';
  const range = [PERIODS[0].from, PERIODS[PERIODS.length - 1].to];

  const [dayRes, sellerRes, unitsRes] = await Promise.all([
    db.query(
      `SELECT to_char(${createdAt}, 'YYYY-MM-DD') AS day,
              COUNT(*)::int AS quotes,
              COUNT(*) FILTER (WHERE ${closed})::int AS sales,
              COALESCE(SUM(q.total) FILTER (WHERE ${closed}), 0)::numeric AS revenue,
              COALESCE(SUM(${discountBs}) FILTER (WHERE ${closed}), 0)::numeric AS discount,
              COUNT(*) FILTER (WHERE ${closed} AND COALESCE(q.discount_percent, 0) > 0)::int AS discounted
       FROM quotes q
       WHERE ${createdAt} >= $1::timestamp AND ${createdAt} < $2::timestamp
       GROUP BY 1`,
      range
    ),
    db.query(
      `SELECT to_char(${createdAt}, 'YYYY-MM-DD') AS day,
              COALESCE(NULLIF(TRIM(q.vendor), ''), 'Sin vendedor') AS vendor,
              COUNT(*)::int AS sales,
              COALESCE(SUM(q.total), 0)::numeric AS revenue
       FROM quotes q
       WHERE ${closed} AND ${createdAt} >= $1::timestamp AND ${createdAt} < $2::timestamp
       GROUP BY 1, 2`,
      range
    ),
    db.query(
      `SELECT to_char(${createdAt}, 'YYYY-MM-DD') AS day,
              COALESCE(SUM(COALESCE((li->>'qty')::numeric, 0)), 0)::numeric AS units
       FROM quotes q, LATERAL jsonb_array_elements(q.line_items) li
       WHERE ${closed} AND q.line_items IS NOT NULL
         AND ${createdAt} >= $1::timestamp AND ${createdAt} < $2::timestamp
       GROUP BY 1`,
      range
    )
  ]);

  const inPeriod = (period, day) => day >= period.from && day < period.to;
  const periods = PERIODS.map((period) => {
    const days = [];
    for (let i = 0; i < daysBetween(period.from, period.to); i += 1) {
      const day = new Date(Date.parse(period.from) + i * 86400000).toISOString().slice(0, 10);
      const row = dayRes.rows.find((r) => r.day === day);
      days.push({
        day,
        quotes: row ? row.quotes : 0,
        sales: row ? row.sales : 0,
        revenue: round2(row?.revenue)
      });
    }
    const rows = dayRes.rows.filter((r) => inPeriod(period, r.day));
    const sum = (field) => rows.reduce((acc, r) => acc + Number(r[field] || 0), 0);
    const sales = sum('sales');
    const quotes = sum('quotes');
    const revenue = sum('revenue');
    const sellers = new Map();
    for (const r of sellerRes.rows.filter((row) => inPeriod(period, row.day))) {
      const entry = sellers.get(r.vendor) || { vendor: r.vendor, sales: 0, revenue: 0 };
      entry.sales += r.sales;
      entry.revenue += Number(r.revenue || 0);
      sellers.set(r.vendor, entry);
    }
    return {
      key: period.key,
      name: period.name,
      label: period.label,
      quotes,
      sales,
      revenue: round2(revenue),
      avg_ticket: sales > 0 ? round2(revenue / sales) : 0,
      close_rate_pct: quotes > 0 ? Math.round((sales / quotes) * 100) : 0,
      discount: round2(sum('discount')),
      discounted_sales: sum('discounted'),
      units: Math.round(unitsRes.rows.filter((r) => inPeriod(period, r.day)).reduce((acc, r) => acc + Number(r.units || 0), 0)),
      days,
      sellers: [...sellers.values()]
        .map((s) => ({ ...s, revenue: round2(s.revenue) }))
        .sort((a, b) => b.revenue - a.revenue)
    };
  });

  return { periods };
};

router.get('/api/admin/campaign-stats', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    res.json(await computeCampaignStats());
  } catch (err) {
    console.error('Error en estadísticas de campañas:', err);
    res.status(500).json({ error: 'No se pudo calcular el resultado de las campañas' });
  }
});

module.exports = router;
module.exports.computeCampaignStats = computeCampaignStats;
