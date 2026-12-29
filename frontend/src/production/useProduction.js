import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../apiClient';
import { boliviaToday } from '../campaignShared';
import { useToast } from '../ui/toastContext';
import { nextStage, stageName } from './prodRules';
import { buildLine } from './productionLine';

const REFRESH_MS = 45000;
const idsOf = (lot) => lot.members.map((card) => card.id);

// Los lotes y todo lo que se hace con ellos, igual en Planificación, Planta,
// Estación y Recepción. Se actualiza solo mientras la página está a la vista.
export default function useProduction(token, { onCommissionChanged } = {}) {
  const toast = useToast();
  const [cards, setCards] = useState([]);
  const [schedule, setSchedule] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async ({ silent = false } = {}) => {
    try {
      const data = await apiRequest('/api/production/kanban', { token });
      setCards(Array.isArray(data?.cards) ? data.cards : []);
      setSchedule(data?.schedule || null);
      setNow(new Date());
      setFailed('');
    } catch (err) {
      if (!silent) setFailed(err.message || 'No se pudo cargar la producción');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    reload();
    const again = () => { if (!document.hidden) reload({ silent: true }); };
    const timer = setInterval(again, REFRESH_MS);
    document.addEventListener('visibilitychange', again);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', again); };
  }, [reload]);

  const line = useMemo(() => buildLine(cards, schedule, now), [cards, schedule, now]);

  // Guarda y vuelve a leer: la pantalla siempre termina mostrando lo real.
  const run = async (path, options) => {
    if (busy) return null;
    setBusy(true);
    try {
      return (await apiRequest(path, { token, ...options })) || {};
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar');
      return null;
    } finally {
      await reload({ silent: true });
      setBusy(false);
    }
  };

  const patchStage = (body) => run('/api/production/kanban/batch-stage', { method: 'PATCH', body });
  // Vuelve a su estación con las piezas que ya tenía hechas.
  const undoMove = async (lot, stage) => {
    const res = await patchStage({ card_ids: idsOf(lot), stage: lot.stage, from_stage: stage, undo: true });
    const counted = lot.members.filter((card) => Number(card.processed_count) > 0);
    if (res && lot.stage !== 'planificacion') for (const card of counted) await setDone([card], lot.stage, Number(card.processed_count));
  };
  const move = async (lot, stage = nextStage(lot)) => {
    if (!stage) return false;
    const res = await patchStage({ card_ids: idsOf(lot), stage, from_stage: lot.stage });
    if (!res) return false;
    if (stage === 'embalado') onCommissionChanged?.();
    toast.success(`${lot.display_name}: pasó a ${stageName(stage)}`, {
      duration: 9000,
      action: { label: 'Deshacer', onClick: () => undoMove(lot, stage) }
    });
    return true;
  };
  const start = (lot) => move(lot);
  // Con la fecha de hoy el lote entra en el acto: es lo mismo que empezarlo.
  const plan = async (lot, date, { quiet = false } = {}) => {
    if (date && date <= boliviaToday()) return start(lot);
    const res = await run('/api/production/kanban/batch-planned-date', { method: 'PATCH', body: { card_ids: idsOf(lot), planned_date: date || null } });
    if (res && !quiet) toast.success(date ? `${lot.display_name}: fecha guardada` : `${lot.display_name}: quedó sin fecha`);
    return Boolean(res);
  };
  const setDue = (lot, date) => run('/api/production/kanban/batch-due-date', { method: 'PATCH', body: { card_ids: idsOf(lot), due_date: date || null } });
  const work = (lot, action) => run(`/api/production/work/${action}`, { method: 'POST', body: { card_ids: idsOf(lot) } });
  const reorder = (entries) => run('/api/production/kanban/order', { method: 'PATCH', body: { lots: entries.map((entry) => idsOf(entry.lot)) } });
  // Piezas hechas: no bloquea la pantalla ni recarga, se va contando.
  async function setDone(members, stage, processed) {
    try {
      await apiRequest('/api/production/kanban/batch-progress', { method: 'PATCH', token, body: { card_ids: members.map((card) => card.id), stage, processed } });
      await reload({ silent: true });
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar el avance');
      await reload({ silent: true });
    }
  }

  return { cards, schedule, line, now, loading, failed, busy, reload, move, start, plan, setDue, work, reorder, setDone, run, setSchedule };
}
