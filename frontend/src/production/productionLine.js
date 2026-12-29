// Línea de producción: de «minutos de trabajo» a «hora de término».
// Lógica pura (sin React) para poder probarla.
//
// Cómo se calcula:
//  - Cada estación atiende un lote a la vez, en el orden de su columna.
//  - Un lote dura en una estación sus piezas × minutos ESTÁNDAR por pieza
//    (los que Admin define en Estructura). En la estación actual solo cuenta
//    lo que falta según el contador «hechas».
//  - Los lotes en planta van primero (los más avanzados primero) y luego la
//    cola en su orden. Cada lote entra a su siguiente estación cuando termina
//    la anterior Y la estación queda libre.
//  - Los minutos corren solo dentro del horario de planta.
// Es una estimación: sin minutos estándar un paso cuenta como cero y el lote
// queda marcado como incompleto.
import { BOARD_STAGES, estimateLot, groupIntoBatches, stockRatio } from './productionShared';

const STATION_KEYS = BOARD_STAGES.map((stage) => stage.key);
const DAY_MS = 86400000;

const isoDay = (date) => (date.getDay() === 0 ? 7 : date.getDay());
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const pad = (n) => String(n).padStart(2, '0');
export const localIso = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const DEFAULT_SCHEDULE = { work_start_minute: 480, work_minutes_per_day: 480, work_days: [1, 2, 3, 4, 5] };
const safeSchedule = (schedule) => {
  const days = Array.isArray(schedule?.work_days) ? schedule.work_days.filter((d) => d >= 1 && d <= 7) : [];
  const perDay = Number(schedule?.work_minutes_per_day);
  const start = Number(schedule?.work_start_minute);
  return {
    work_start_minute: Number.isFinite(start) && start >= 0 ? start : DEFAULT_SCHEDULE.work_start_minute,
    work_minutes_per_day: Number.isFinite(perDay) && perDay >= 60 ? perDay : DEFAULT_SCHEDULE.work_minutes_per_day,
    work_days: days.length > 0 ? days : DEFAULT_SCHEDULE.work_days
  };
};

// Recorre las jornadas desde `from`. visit(inicio, fin) devuelve true para cortar.
const walkShifts = (from, schedule, visit) => {
  const plan = safeSchedule(schedule);
  let day = startOfDay(from);
  for (let i = 0; i < 800; i += 1) {
    if (plan.work_days.includes(isoDay(day))) {
      const shiftStart = new Date(day.getTime() + plan.work_start_minute * 60000);
      const shiftEnd = new Date(shiftStart.getTime() + plan.work_minutes_per_day * 60000);
      const begin = from > shiftStart ? from : shiftStart;
      if (begin < shiftEnd && visit(begin, shiftEnd)) return;
    }
    day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  }
};

// La fecha en que se cumplen `minutes` de trabajo contados desde `from`.
// Con `asStart`, un minuto que cae justo al cierre de la jornada pasa al
// inicio de la siguiente: nada empieza a la hora de salida.
export const addWorkMinutes = (from, minutes, schedule, { asStart = false } = {}) => {
  let left = Math.max(0, Number(minutes) || 0);
  let result = null;
  walkShifts(from, schedule, (begin, end) => {
    const available = (end - begin) / 60000;
    if (asStart ? left < available : left <= available) { result = new Date(begin.getTime() + left * 60000); return true; }
    left -= available;
    return false;
  });
  return result || new Date(from.getTime() + left * 60000);
};

// Minutos de trabajo entre `from` y `to` (0 si `to` ya pasó).
export const workMinutesBetween = (from, to, schedule) => {
  if (!(to > from)) return 0;
  let total = 0;
  walkShifts(from, schedule, (begin, end) => {
    if (begin >= to) return true;
    total += ((end < to ? end : to) - begin) / 60000;
    return end >= to;
  });
  return total;
};

const lotPosition = (lot) => lot.members.reduce((best, card) => {
  const pos = card.queue_position;
  return pos !== null && pos !== undefined && (best === null || pos < best) ? Number(pos) : best;
}, null);

// Orden de una columna: primero lo ordenado a mano, luego lo de siempre
// (cola: por fecha de inicio y luego lo más corto de stock; estación: el que
// llegó antes), y por cantidad.
const lotNeed = (lot) => Math.min(...lot.members.map(stockRatio));
export const sortColumn = (lots, { queue = false } = {}) => [...lots].sort((a, b) => {
  const pa = lotPosition(a);
  const pb = lotPosition(b);
  if (pa !== null && pb !== null && pa !== pb) return pa - pb;
  if (pa !== null && pb === null) return -1;
  if (pa === null && pb !== null) return 1;
  const ka = queue ? (a.planned_date || '9999') : String(a.oldest_move || '9999');
  const kb = queue ? (b.planned_date || '9999') : String(b.oldest_move || '9999');
  if (ka !== kb) return ka < kb ? -1 : 1;
  const need = queue ? lotNeed(a) - lotNeed(b) : 0;
  if (need !== 0) return need;
  if (b.total_qty !== a.total_qty) return b.total_qty - a.total_qty;
  return String(a.display_name).localeCompare(String(b.display_name));
});

const dueState = (finishAt, dueDate) => {
  if (!dueDate || !finishAt) return { key: 'none', days: 0 };
  const due = new Date(`${String(dueDate).slice(0, 10)}T00:00:00`);
  const days = Math.round((startOfDay(finishAt) - due) / DAY_MS);
  if (days > 0) return { key: 'late', days };
  if (days === 0) return { key: 'tight', days: 0 };
  return { key: 'ok', days };
};

// Cronómetro del lote en su estación actual (lo adjunta el servidor a cada
// tarjeta; todas las del lote comparten el mismo).
export const lotWork = (lot) => lot.members.map((card) => card.work).find(Boolean) || null;
export const lotWorkedMinutes = (lot, schedule, now = new Date()) => {
  const work = lotWork(lot);
  if (!work) return 0;
  const running = work.running_since ? workMinutesBetween(new Date(work.running_since), now, schedule) : 0;
  return Number(work.worked_minutes || 0) + running;
};

// 75.5 → "01:15:30"
export const formatTimer = (minutes) => {
  const secs = Math.max(0, Math.round((Number(minutes) || 0) * 60));
  return `${pad(Math.floor(secs / 3600))}:${pad(Math.floor((secs % 3600) / 60))}:${pad(secs % 60)}`;
};

// Arma la línea completa a partir de las tarjetas del tablero.
export const buildLine = (cards, schedule, now = new Date()) => {
  const batches = [...groupIntoBatches(Array.isArray(cards) ? cards : []).values()];
  const queue = sortColumn(batches.filter((lot) => lot.stage === 'planificacion'), { queue: true });
  const byStation = Object.fromEntries(STATION_KEYS.map((key) => [key, sortColumn(batches.filter((lot) => lot.stage === key))]));

  const freeAt = Object.fromEntries(STATION_KEYS.map((key) => [key, 0]));
  const plan = new Map();
  const schedulePlan = (lot, readyAt) => {
    const estimate = estimateLot(lot.members, lot.route, lot.stage === 'planificacion' ? lot.route[1] : lot.stage);
    const minutesBy = Object.fromEntries(estimate.stages.map((s) => [s.process, s.minutes]));
    const idx = lot.stage === 'planificacion' ? 1 : lot.route.indexOf(lot.stage);
    const steps = [];
    let cursor = readyAt;
    let unknown = 0;
    lot.route.slice(Math.max(idx, 0)).filter((stage) => STATION_KEYS.includes(stage)).forEach((stage) => {
      let minutes = minutesBy[stage];
      if (minutes === undefined) { unknown += 1; minutes = 0; }
      if (stage === lot.stage && lot.total_qty > 0) {
        const byCounter = minutes * Math.max(0, 1 - Math.min(1, lot.processed / lot.total_qty));
        // Con cronómetro: lo que falta del estándar tras lo ya trabajado.
        const worked = lotWorkedMinutes(lot, schedule, now);
        minutes = worked > 0 ? Math.min(byCounter, Math.max(0, minutes - worked)) : byCounter;
      }
      const start = Math.max(cursor, freeAt[stage]);
      const end = start + minutes;
      freeAt[stage] = end;
      cursor = end;
      steps.push({ stage, minutes, start, end, known: minutesBy[stage] !== undefined, standard: minutesBy[stage] ?? null });
    });
    const finishAt = addWorkMinutes(now, cursor, schedule);
    plan.set(lot.key, {
      lot,
      steps: steps.map((step) => ({ ...step, startAt: addWorkMinutes(now, step.start, schedule, { asStart: true }), endAt: addWorkMinutes(now, step.end, schedule) })),
      unknown,
      remainingMinutes: steps.reduce((sum, step) => sum + step.minutes, 0),
      finishAt,
      due: dueState(finishAt, lot.due_date)
    });
  };

  // En planta: los más avanzados primero, para que liberen lo que sigue.
  [...STATION_KEYS].reverse().forEach((key) => byStation[key].forEach((lot) => schedulePlan(lot, 0)));
  queue.forEach((lot) => {
    const planned = lot.planned_date ? new Date(`${lot.planned_date}T00:00:00`) : null;
    schedulePlan(lot, planned ? workMinutesBetween(now, planned, schedule) : 0);
  });

  const dayMinutes = safeSchedule(schedule).work_minutes_per_day;
  const stations = BOARD_STAGES.map(({ key, label }) => {
    const lots = byStation[key].map((lot) => {
      const entry = plan.get(lot.key);
      return { ...entry, here: entry.steps[0] || null };
    });
    const loadMinutes = lots.reduce((sum, entry) => sum + (entry.here ? entry.here.minutes : 0), 0);
    const last = lots[lots.length - 1];
    return {
      key, label, lots, loadMinutes,
      freeAt: lots.length > 0 && last.here ? last.here.endAt : null,
      loadPct: Math.min(100, Math.round((loadMinutes / dayMinutes) * 100)),
      unknown: lots.some((entry) => entry.here && !entry.here.known),
      // Sin lotes hoy, pero algún lote de la cola o de planta pasará por aquí.
      upcoming: [...plan.values()].some((entry) => entry.steps.some((step) => step.stage === key))
    };
  });

  const inPlant = stations.reduce((sum, station) => sum + station.lots.length, 0);
  const bottleneck = stations.reduce((best, station) => (station.loadMinutes > 0 && (!best || station.loadMinutes > best.loadMinutes) ? station : best), null);
  const plantFinish = stations.flatMap((station) => station.lots).reduce((latest, entry) => (!latest || entry.finishAt > latest ? entry.finishAt : latest), null);
  const queueEntries = queue.map((lot) => {
    const entry = plan.get(lot.key);
    return { ...entry, enterAt: entry.steps[0] ? entry.steps[0].startAt : null };
  });
  const missing = [...plan.values()].filter((entry) => entry.unknown > 0).length;
  return { stations, queue: queueEntries, kpis: { inPlant, inQueue: queue.length, bottleneck, plantFinish, missing } };
};

// 130 → "2 h 10" · 40 → "40 min" · 0 → "0 min"
export const formatLoad = (minutes) => {
  const total = Math.round(Number(minutes) || 0);
  if (total < 60) return `${total} min`;
  const mins = total % 60;
  return `${Math.floor(total / 60)} h${mins > 0 ? ` ${pad(mins)}` : ''}`;
};

const DAY_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
// "hoy 13:40" · "mañana 09:10" · "jue 31, 15:30"
export const formatWhen = (date, now = new Date(), { time = true } = {}) => {
  if (!date) return '—';
  const days = Math.round((startOfDay(date) - startOfDay(now)) / DAY_MS);
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const day = days === 0 ? 'hoy' : days === 1 ? 'mañana' : `${DAY_SHORT[date.getDay()]} ${date.getDate()}`;
  if (!time) return day;
  return days <= 1 ? `${day} ${clock}` : `${day}, ${clock}`;
};

// Mueve un elemento de la lista una posición (o a un índice) sin mutarla.
export const moveItem = (list, from, to) => {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};
