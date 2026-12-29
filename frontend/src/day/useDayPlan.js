import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../apiClient';
import { useToast } from '../ui/toastContext';
import { boliviaNow, placePending, tasksOf } from '../dayPlanRules';

const REFRESH_MS = 45000;
const HIDDEN_KEY = 'pcx.plan.pendientes';
const readHidden = () => { try { return JSON.parse(localStorage.getItem(HIDDEN_KEY)) || []; } catch { return []; } };

// Reloj de Bolivia, al minuto: mueve la línea de «ahora» y cambia de día solo.
export function useClock() {
  const [now, setNow] = useState(() => boliviaNow());
  useEffect(() => {
    const timer = setInterval(() => setNow(boliviaNow()), 30000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

// El plan de un día: carga, se refresca solo y guarda cada cambio al momento.
export function useDayPlan({ token, userId, date }) {
  const toast = useToast();
  const [data, setData] = useState({ date: '', team: [], tasks: [], pending: [] });
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState(readHidden);
  const [saving, setSaving] = useState(false);
  const seq = useRef(0);
  const paused = useRef(false); // mientras se arrastra un bloque

  const load = useCallback(async () => {
    seq.current += 1;
    const mine = seq.current;
    try {
      const res = await apiRequest(`/api/day-plan?date=${date}`, { token });
      // Una respuesta que salió antes del último cambio, o de otro día, no lo pisa.
      if (mine !== seq.current || paused.current) return;
      setData({ date, team: res?.team || [], tasks: res?.tasks || [], pending: res?.pending || [] });
      setFailed(false);
    } catch {
      if (mine === seq.current) setFailed(true);
    }
  }, [date, token]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const refresh = () => { if (!document.hidden && !paused.current) load(); };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearTimeout(first); clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [load]);

  const setTasks = useCallback((change) => setData((prev) => ({ ...prev, tasks: change(prev.tasks) })), []);
  const putTask = useCallback((task) => setTasks((list) => list.map((t) => (t.id === task.id ? task : t))), [setTasks]);

  // Pide al servidor y avisa si falla. Devuelve la respuesta, o null.
  const send = useCallback(async (path, method, body, problem) => {
    seq.current += 1;
    try {
      const res = await apiRequest(`/api/day-plan${path}`, { method, token, body });
      seq.current += 1;
      return res || {};
    } catch (err) {
      toast.error(err?.message || problem);
      return null;
    }
  }, [token, toast]);

  const patch = async (task, body) => {
    const { participant_ids: ids, ...fields } = body;
    const people = ids && data.team.filter((m) => ids.includes(m.id)).map(({ id, name }) => ({ id, name }));
    setTasks((list) => list.map((t) => (t.id === task.id ? { ...t, ...fields, participants: people || t.participants } : t)));
    const res = await send(`/${task.id}`, 'PATCH', body, 'No se pudo guardar el cambio');
    if (res) putTask(res.task); else load();
    return Boolean(res);
  };
  const add = async (body) => {
    setSaving(true);
    const res = await send('', 'POST', { date, ...body }, 'No se pudo agregar la tarea');
    setSaving(false);
    if (res) setTasks((list) => [...list, res.task]);
    return Boolean(res);
  };
  const remove = async (task) => {
    const res = await send(`/${task.id}`, 'DELETE', undefined, 'No se pudo eliminar');
    if (res) setTasks((list) => list.filter((t) => t.id !== task.id));
    return Boolean(res);
  };
  const moveTo = async (task, target) => {
    const res = await send(`/${task.id}`, 'PATCH', { task_date: target }, 'No se pudo mover');
    if (res) setTasks((list) => list.filter((t) => t.id !== task.id));
    return Boolean(res);
  };

  // Lista dentro del bloque: el servidor dice si con eso quedó todo hecho.
  const putSubtasks = (taskId, change, done) => setTasks((list) => list.map((t) => (
    t.id === taskId ? { ...t, subtasks: change(t.subtasks || []), is_done: typeof done === 'boolean' ? done : t.is_done } : t
  )));
  const addSubtask = async (task, body) => {
    const res = await send(`/${task.id}/subtasks`, 'POST', body, 'No se pudo agregar');
    if (res) putSubtasks(task.id, (subs) => [...subs, res.subtask], res.task_done);
    return Boolean(res);
  };
  const patchSubtask = async (task, sub, body) => {
    const res = await send(`/subtasks/${sub.id}`, 'PATCH', body, 'No se pudo guardar el cambio');
    if (res) putSubtasks(task.id, (subs) => subs.map((s) => (s.id === sub.id ? res.subtask : s)), res.task_done);
  };
  const removeSubtask = async (task, sub) => {
    const res = await send(`/subtasks/${sub.id}`, 'DELETE', undefined, 'No se pudo eliminar');
    if (res) putSubtasks(task.id, (subs) => subs.filter((s) => s.id !== sub.id), res.task_done);
  };

  const ready = data.date === date;
  const tasks = useMemo(() => (ready ? data.tasks : []), [ready, data.tasks]);
  const mine = useMemo(() => tasksOf(tasks, userId), [tasks, userId]);
  const pending = useMemo(() => (ready ? data.pending.filter((t) => !hidden.includes(t.id)) : []), [ready, data.pending, hidden]);

  const bringPending = async () => {
    setSaving(true);
    let moved = 0;
    for (const slot of placePending(pending, mine, boliviaNow().minute)) {
      const res = await send(`/${slot.id}`, 'PATCH', { task_date: date, start_minute: slot.start_minute, end_minute: slot.end_minute }, 'No se pudo pasar a hoy');
      if (!res) break;
      moved += 1;
    }
    setSaving(false);
    if (moved > 0) await load();
  };
  const hidePending = () => {
    const next = [...hidden, ...pending.map((t) => t.id)].slice(-60);
    setHidden(next);
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(next)); } catch { /* sin espacio: solo se oculta por ahora */ }
  };

  return {
    ready, failed, saving, team: data.team, tasks, mine, pending, load, paused,
    add, patch, putTask, remove, moveTo, addSubtask, patchSubtask, removeSubtask, bringPending, hidePending
  };
}
