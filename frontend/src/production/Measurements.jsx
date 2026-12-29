import { useEffect, useState } from 'react';
import { apiRequest } from '../apiClient';
import { useToast } from '../ui/toastContext';
import { stageName } from './prodRules';

// Preguntas sobre el material usado en un lote. Alimentan el costo real.
export default function Measurements({ token, lot, onResolved }) {
  const toast = useToast();
  const [tasks, setTasks] = useState([]);
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const pending = lot.pending_tasks;
  const ids = lot.members.map((card) => card.id).join(',');

  useEffect(() => {
    if (!pending) return undefined;
    let active = true;
    Promise.all(ids.split(',').map((id) => apiRequest(`/api/production/kanban/cards/${id}/tasks`, { token }).catch(() => ({ tasks: [] }))))
      .then((results) => { if (active) setTasks(results.flatMap((res) => res?.tasks || [])); });
    return () => { active = false; };
  }, [ids, pending, token]);

  const resolve = async (task, skip) => {
    setBusy(true);
    try {
      await apiRequest(`/api/production/tasks/${task.id}/${skip ? 'skip' : 'complete'}`, { method: 'POST', token, body: skip ? {} : { qty_used: Number(values[task.id]) } });
      setTasks((prev) => prev.filter((row) => row.id !== task.id));
      toast.success(skip ? 'Medición omitida' : 'Medición guardada');
      onResolved?.();
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar la medición');
    } finally {
      setBusy(false);
    }
  };
  if (!pending) return null;
  return tasks.map((task) => (
    <form key={task.id} className="pr-measure" onSubmit={(event) => { event.preventDefault(); resolve(task, false); }}>
      <label htmlFor={`measure-${task.id}`}>¿Cuánto <b>{task.material_name}</b> usaste en {stageName(task.process)}{task.batch_qty > 0 ? ` para ${task.batch_qty} piezas` : ''}?</label>
      <div>
        <input id={`measure-${task.id}`} type="number" min="0" step="0.01" inputMode="decimal" value={values[task.id] ?? ''} onChange={(event) => setValues((prev) => ({ ...prev, [task.id]: event.target.value }))} />
        <span>{task.unit_measure}</span>
        <button type="submit" className="crm-second-btn" disabled={busy || (values[task.id] ?? '') === ''}>Guardar</button>
        <button type="button" className="stk-link" disabled={busy} onClick={() => resolve(task, true)}>Omitir</button>
      </div>
    </form>
  ));
}
