// Estadísticas (solo Admin): el cálculo vive en lib/businessStats.js.
const express = require('express');
const { authenticateToken, requireRole } = require('../lib/authMiddleware');
const { answerAdminAiQuestion } = require('../lib/aiAssistant');
const { loadBusinessStats } = require('../lib/businessStats');

const router = express.Router();

// ?month&year (por defecto, el mes en curso) y ?months=1|3|12 que terminan en él.
router.get('/api/admin/stats', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const { month, year, months } = req.query;
    res.json(await loadBusinessStats({ month, year, months }));
  } catch (err) {
    if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Error en estadísticas:', err);
    res.status(500).json({ error: 'Error al obtener estadísticas' });
  }
});

router.post('/api/admin/ai-analytics', authenticateToken, requireRole(['admin']), async (req, res) => {
  const question = String(req.body?.question || req.body?.prompt || '').trim();
  const month = req.body?.month;
  const year = req.body?.year;
  if (!question) {
    return res.status(400).json({ error: 'Pregunta requerida para análisis IA' });
  }

  try {
    const payload = await answerAdminAiQuestion({ question, month, year });
    return res.json(payload);
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('Admin AI analytics error:', err);
    return res.status(500).json({ error: 'No se pudo ejecutar el análisis IA' });
  }
});

module.exports = router;
