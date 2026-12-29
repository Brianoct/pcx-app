// Reglas del Plan del día, sin pantalla: horas, huecos libres y agrupación.
// Las usan la página Plan del día y «Mi día» en Inicio.

export const DAY_START = 7 * 60;
export const DAY_END = 19 * 60;
const WORK_START = 8 * 60;
const WORK_END = 18 * 60;

export const TASK_TYPES = [
  { key: 'tarea', label: 'Tarea' },
  { key: '3s', label: '3S' },
  { key: 'mejora', label: 'Mejora' }
];

const pad = (n) => String(n).padStart(2, '0');
export const minuteLabel = (minute) => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
export const dateText = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parts = (text) => String(text).split('-').map(Number);
export const shiftDate = (text, days) => { const [y, m, d] = parts(text); return dateText(new Date(y, m - 1, d + days)); };
export const longDate = (text) => {
  const [y, m, d] = parts(text);
  const label = new Intl.DateTimeFormat('es-BO', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(y, m - 1, d));
  return label.charAt(0).toUpperCase() + label.slice(1);
};
// «Hoy» y la hora son los de Bolivia, aunque el equipo tenga otra zona.
export const boliviaNow = (now = new Date()) => {
  const local = new Date(now.getTime() - 4 * 3600 * 1000);
  return { date: local.toISOString().slice(0, 10), minute: local.getUTCHours() * 60 + local.getUTCMinutes() };
};

// Cada media hora, más la hora que ya tenga el bloque: al arrastrar queda en
// cuartos de hora y el selector tiene que mostrarla.
export const timeOptions = (from, to, ...current) => {
  const set = new Set(current.filter((m) => Number.isFinite(m) && m >= from && m <= to));
  for (let m = Math.ceil(from / 30) * 30; m <= to; m += 30) set.add(m);
  return [...set].sort((a, b) => a - b);
};

export const isMine = (task, userId) => task.user_id === userId || (task.participants || []).some((p) => p.id === userId);
export const tasksOf = (tasks, userId) => tasks.filter((t) => isMine(t, userId)).sort((a, b) => a.start_minute - b.start_minute || a.id - b.id);

// Primer hueco libre desde ahora (hoy) o desde las 8:00 (otro día).
export const nextSlot = (tasks, fromMinute = WORK_START, duration = 60) => {
  const start = Math.max(WORK_START, Math.ceil(fromMinute / 30) * 30);
  const busy = tasks.map((t) => [t.start_minute, t.end_minute]).sort((a, b) => a[0] - b[0]);
  let at = start;
  for (const [from, to] of busy) {
    if (to <= at) continue;
    if (from >= at + duration) break;
    at = Math.ceil(to / 30) * 30;
  }
  if (at + duration > DAY_END) at = Math.min(start, DAY_END - duration);
  return { start: at, end: at + duration };
};

// Dónde cae cada pendiente al pasarlo a hoy: uno tras otro, en huecos libres.
export const placePending = (pending, tasks, fromMinute) => {
  const taken = [...tasks];
  return pending.map((task) => {
    const slot = nextSlot(taken, fromMinute, Math.min(task.end_minute - task.start_minute, 4 * 60));
    taken.push({ start_minute: slot.start, end_minute: slot.end });
    return { id: task.id, start_minute: slot.start, end_minute: slot.end };
  });
};

// Horas que muestra el tablero: la jornada, y más si alguien tiene algo antes o después.
export const boardRange = (tasks) => ({
  from: Math.min(WORK_START, ...tasks.map((t) => Math.floor(t.start_minute / 60) * 60)),
  to: Math.max(WORK_END, ...tasks.map((t) => Math.ceil(t.end_minute / 60) * 60))
});

// Los bloques que se cruzan comparten el ancho; los demás lo usan entero.
export const assignLanes = (tasks) => {
  const sorted = [...tasks].sort((a, b) => a.start_minute - b.start_minute || a.id - b.id);
  const out = [];
  let group = [];
  let groupEnd = -1;
  const close = () => { const count = Math.max(0, ...group.map((t) => t.lane)) + 1; out.push(...group.map((t) => ({ ...t, laneCount: count }))); group = []; };
  let ends = [];
  sorted.forEach((task) => {
    if (task.start_minute >= groupEnd) { close(); ends = []; groupEnd = -1; }
    let lane = ends.findIndex((end) => end <= task.start_minute);
    if (lane === -1) lane = ends.length;
    ends[lane] = task.end_minute;
    groupEnd = Math.max(groupEnd, task.end_minute);
    group.push({ ...task, lane });
  });
  close();
  return out;
};

// Quién ya tiene plan y quién falta: mi columna primero, siempre.
export const splitTeam = (team, tasks, userId) => {
  const has = (member) => tasks.some((t) => isMine(t, member.id));
  const byName = (a, b) => a.name.localeCompare(b.name, 'es');
  const planned = team.filter((m) => m.id !== userId && has(m)).sort(byName);
  const me = team.find((m) => m.id === userId);
  return {
    columns: me ? [me, ...planned] : planned,
    missing: team.filter((m) => m.id !== userId && !has(m)).sort(byName),
    planned: team.filter(has).length
  };
};

// 1 de 3S y 1 de Mejora por persona, cada día: cuáles me faltan.
export const missingTypes = (myTasks) => TASK_TYPES.filter((type) => type.key !== 'tarea' && !myTasks.some((t) => t.task_type === type.key));
