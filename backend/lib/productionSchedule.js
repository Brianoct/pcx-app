// Horario de planta (production_settings): a qué hora arranca, cuántos
// minutos se trabajan al día y qué días. La Línea de producción lo usa para
// pasar de «faltan 9 h de trabajo» a «termina el jueves a las 15:30».
const { pool } = require('../db');
const { createHttpError } = require('./util');

const DEFAULT_SCHEDULE = { work_start_minute: 480, work_minutes_per_day: 480, work_days: [1, 2, 3, 4, 5] };

const parseWorkDays = (value) => {
  const list = (Array.isArray(value) ? value : String(value || '').split(','))
    .map((day) => Number.parseInt(day, 10))
    .filter((day) => Number.isInteger(day) && day >= 1 && day <= 7);
  return [...new Set(list)].sort((a, b) => a - b);
};

// Valida y completa un horario. Lanza 400 con el motivo si no sirve.
const normalizeSchedule = (payload = {}, current = DEFAULT_SCHEDULE) => {
  const start = payload.work_start_minute === undefined ? current.work_start_minute : Number.parseInt(payload.work_start_minute, 10);
  const minutes = payload.work_minutes_per_day === undefined ? current.work_minutes_per_day : Number.parseInt(payload.work_minutes_per_day, 10);
  const days = payload.work_days === undefined ? current.work_days : parseWorkDays(payload.work_days);
  if (!Number.isInteger(start) || start < 0 || start > 1380) throw createHttpError(400, 'La hora de inicio no es válida');
  if (!Number.isInteger(minutes) || minutes < 60 || minutes > 1440) throw createHttpError(400, 'Las horas por día deben estar entre 1 y 24');
  if (start + minutes > 1440) throw createHttpError(400, 'La jornada no puede pasar de la medianoche');
  if (days.length === 0) throw createHttpError(400, 'Elige al menos un día de trabajo');
  return { work_start_minute: start, work_minutes_per_day: minutes, work_days: days };
};

const loadSchedule = async (db = pool) => {
  const res = await db.query('SELECT work_start_minute, work_minutes_per_day, work_days FROM production_settings WHERE id = 1');
  const row = res.rows[0];
  if (!row) return { ...DEFAULT_SCHEDULE };
  const days = parseWorkDays(row.work_days);
  return {
    work_start_minute: Number(row.work_start_minute),
    work_minutes_per_day: Number(row.work_minutes_per_day),
    work_days: days.length > 0 ? days : DEFAULT_SCHEDULE.work_days
  };
};

const saveSchedule = async (payload, userId, db = pool) => {
  const next = normalizeSchedule(payload, await loadSchedule(db));
  await db.query(
    `INSERT INTO production_settings (id, work_start_minute, work_minutes_per_day, work_days, updated_by, updated_at)
     VALUES (1, $1, $2, $3, $4, NOW())
     ON CONFLICT (id) DO UPDATE
     SET work_start_minute = EXCLUDED.work_start_minute, work_minutes_per_day = EXCLUDED.work_minutes_per_day,
         work_days = EXCLUDED.work_days, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [next.work_start_minute, next.work_minutes_per_day, next.work_days.join(','), userId || null]
  );
  return next;
};

// Orden pedido por el cliente: lista de lotes, cada uno con sus tarjetas.
// Devuelve [{ id, position }] sin repetidos, o lanza 400.
const normalizeOrder = (lots) => {
  if (!Array.isArray(lots) || lots.length === 0 || lots.length > 500) throw createHttpError(400, 'Falta el orden de los lotes');
  const seen = new Set();
  const out = [];
  lots.forEach((lot, index) => {
    const ids = (Array.isArray(lot) ? lot : [lot]).map((id) => Number.parseInt(id, 10));
    if (ids.length === 0 || ids.some((id) => !Number.isInteger(id) || id <= 0)) throw createHttpError(400, 'El orden trae un lote inválido');
    for (const id of ids) {
      if (seen.has(id)) throw createHttpError(400, 'Un lote aparece dos veces en el orden');
      seen.add(id);
      out.push({ id, position: index + 1 });
    }
  });
  return out;
};

module.exports = { DEFAULT_SCHEDULE, loadSchedule, normalizeOrder, normalizeSchedule, parseWorkDays, saveSchedule };
