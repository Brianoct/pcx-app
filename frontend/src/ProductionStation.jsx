import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from './apiClient';
import { STAGE_LABEL } from './productionShared';
import { buildLine, formatLoad, formatTimer, formatWhen, lotWork, lotWorkedMinutes, workMinutesBetween } from './productionLine';

// Pantalla de estación: lo que usa el operario en su celular o tablet.
// Elige su estación y ve sus lotes en orden. Dos toques por lote: «Empezar»
// y «Terminar y pasar a …». «Pausa» detiene el reloj (almuerzo, cambio de
// tarea). El tiempo solo corre dentro del horario de planta, así que un reloj
// olvidado no suma la noche. Ese tiempo real es la base del costo por lote.

const STATION_PREF_KEY = 'pcx_station';
const REFRESH_MS = 30000;

function ProductionStation({ token, onCommissionChanged }) {
  const [cards, setCards] = useState([]);
  const [schedule, setSchedule] = useState(null);
  const [station, setStation] = useState(() => { try { return localStorage.getItem(STATION_PREF_KEY) || ''; } catch { return ''; } });
  const [now, setNow] = useState(() => new Date());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async ({ silent = false } = {}) => {
    try {
      const data = await apiRequest('/api/production/kanban', { token });
      setCards(Array.isArray(data?.cards) ? data.cards : []);
      setSchedule(data?.schedule || null);
      if (!silent) setError('');
    } catch (err) {
      if (!silent) setError(err.message || 'No se pudo cargar la estación');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const refresh = setInterval(() => { if (!document.hidden) load({ silent: true }); }, REFRESH_MS);
    const tick = setInterval(() => setNow(new Date()), 1000);
    return () => { clearInterval(refresh); clearInterval(tick); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // La línea se recalcula con los datos, no cada segundo; el reloj sí.
  const line = useMemo(() => buildLine(cards, schedule, new Date()), [cards, schedule]);
  const withLots = line.stations.filter((entry) => entry.lots.length > 0);
  const current = line.stations.find((entry) => entry.key === station) || null;

  const pickStation = (key) => {
    setStation(key);
    setNotice('');
    try { localStorage.setItem(STATION_PREF_KEY, key); } catch { /* modo privado */ }
  };

  const act = async (entry, action) => {
    if (busy) return;
    const lot = entry.lot;
    const ids = lot.members.map((member) => member.id);
    setBusy(`${lot.key}:${action}`);
    setError('');
    setNotice('');
    try {
      if (action === 'finish') {
        const next = lot.route[lot.route.indexOf(lot.stage) + 1];
        await apiRequest('/api/production/kanban/batch-stage', { method: 'PATCH', token, body: { card_ids: ids, stage: next } });
        if (next === 'embalado' && typeof onCommissionChanged === 'function') onCommissionChanged();
        setNotice(`${lot.display_name}: ${lot.total_qty} pzs pasaron a ${STAGE_LABEL[next] || next}.`);
      } else {
        await apiRequest(`/api/production/work/${action}`, { method: 'POST', token, body: { card_ids: ids } });
      }
      await load({ silent: true });
    } catch (err) {
      setError(err.message || 'No se pudo registrar');
      load({ silent: true });
    } finally {
      setBusy('');
    }
  };

  const inShift = workMinutesBetween(now, new Date(now.getTime() + 60000), schedule) > 0;

  const renderLot = (entry, index) => {
    const lot = entry.lot;
    const work = lotWork(lot);
    const running = Boolean(work?.running_since);
    const worked = lotWorkedMinutes(lot, schedule, now);
    const standard = entry.here?.standard;
    const next = lot.route[lot.route.indexOf(lot.stage) + 1];
    const pct = standard > 0 ? Math.min(100, Math.round((worked / standard) * 100)) : 0;
    const over = standard > 0 && worked > standard;
    const started = running || worked > 0;
    return (
      <div key={lot.key} className={`pst-lot ${running ? 'is-running' : ''} ${started && !running ? 'is-paused' : ''}`}>
        <div className="pst-lot-head">
          <span className="pst-n">{index + 1}</span>
          <div>
            <b>{lot.display_name}</b>
            <span>{lot.total_qty} pzs{lot.due_date && entry.due.key === 'late' ? ` · llega tarde ${entry.due.days} d` : ''}</span>
          </div>
          {running && <span className="pst-badge is-run">EN CURSO</span>}
          {started && !running && <span className="pst-badge is-pause">EN PAUSA</span>}
        </div>
        {started && (
          <>
            <div className={`pst-timer ${over ? 'is-over' : ''}`}>{formatTimer(worked)}</div>
            <div className="pst-sub">
              {standard > 0 ? `Estándar ${formatLoad(standard)}${over ? ` · pasado por ${formatLoad(worked - standard)}` : ''}` : 'Sin tiempo estándar'}
              {running && work.running_by ? ` · ${work.running_by}` : ''}
            </div>
            {standard > 0 && <div className="pst-bar"><i className={over ? 'is-over' : ''} style={{ width: `${Math.max(3, pct)}%` }} /></div>}
          </>
        )}
        {!started && <div className="pst-sub">{standard > 0 ? `Estándar ${formatLoad(standard)}` : 'Sin tiempo estándar'}{entry.here ? ` · empezaría ${formatWhen(entry.here.startAt, now)}` : ''}</div>}
        {running && !inShift && <div className="pst-warn">🌙 Fuera del horario de planta: el reloj está detenido y sigue solo al empezar la jornada.</div>}
        {lot.pending_tasks > 0 && <div className="pst-warn">📏 Tiene una medición pendiente. Se registra desde Kanban.</div>}
        <div className="pst-actions">
          {!running && (
            <button type="button" className="pst-btn is-start" disabled={Boolean(busy)} onClick={() => act(entry, 'start')}>
              ▶ {started ? 'Continuar' : 'Empezar'}
            </button>
          )}
          {running && (
            <button type="button" className="pst-btn is-pause" disabled={Boolean(busy)} onClick={() => act(entry, 'pause')}>⏸ Pausa</button>
          )}
          {started && next && (
            <button type="button" className="pst-btn is-finish" disabled={Boolean(busy)} onClick={() => act(entry, 'finish')}>
              ✓ Terminar y pasar a {STAGE_LABEL[next] || next}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="pst">
      <h2>Estación</h2>
      <div className="pst-pills" role="tablist" aria-label="Estación de trabajo">
        {line.stations.map((entry) => (
          <button key={entry.key} type="button" role="tab" aria-selected={entry.key === station} className={`pst-pill ${entry.key === station ? 'is-on' : ''}`} onClick={() => pickStation(entry.key)}>
            {entry.label}{entry.lots.length > 0 && <span>{entry.lots.length}</span>}
          </button>
        ))}
      </div>
      {error && <div className="pline-error" role="alert">{error}</div>}
      {notice && <div className="pst-notice" role="status">✓ {notice}</div>}
      {loading && <div className="pline-empty">Cargando…</div>}
      {!loading && !current && (
        <div className="pline-empty">Elige tu estación arriba.{withLots.length > 0 ? ` Con lotes ahora: ${withLots.map((entry) => entry.label).join(', ')}.` : ''}</div>
      )}
      {!loading && current && current.lots.length === 0 && <div className="pline-empty">No hay lotes en {current.label} ahora.</div>}
      {!loading && current && current.lots.map(renderLot)}
    </div>
  );
}

export default ProductionStation;
