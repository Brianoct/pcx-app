import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from './apiClient';
import { STAGE_LABEL, formatShortDate } from './productionShared';
import { buildLine, formatLoad, formatWhen, lotWork, moveItem } from './productionLine';

// Línea de producción: la fábrica de izquierda a derecha.
//  - A la izquierda, la cola (el programa): lo que espera para entrar, en el
//    orden en que entrará. Se reordena arrastrando o con las flechas.
//  - Cada estación muestra su carga, a qué hora queda libre y sus lotes en
//    orden; el primero es el que se está trabajando.
//  - Cada lote dice cuándo estaría terminado, y avisa si no llega a su entrega.
// Los lotes se siguen moviendo de estación desde el Kanban; aquí se ve y se
// ordena. Los tiempos salen de los minutos estándar de Estructura y del
// horario de planta (lo edita Admin aquí mismo).

const REFRESH_MS = 60000;
const DAY_NAMES = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [7, 'Dom']];
const toClock = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const fromClock = (text) => { const [h, m] = String(text).split(':').map(Number); return h * 60 + (m || 0); };

const duePill = (entry, now) => {
  const when = formatWhen(entry.finishAt, now, { time: false });
  const approx = entry.unknown > 0 ? '≥ ' : '';
  if (entry.due.key === 'late') return { kind: 'bad', text: `Listo ${approx}${when} · tarde ${entry.due.days} día${entry.due.days === 1 ? '' : 's'}` };
  if (entry.due.key === 'tight') return { kind: 'warn', text: `Listo ${approx}${when} · justo` };
  if (entry.due.key === 'ok') return { kind: 'ok', text: `Listo ${approx}${when}` };
  return { kind: 'mut', text: `Listo ${approx}${when}` };
};

function ProductionLine({ token, role }) {
  const isAdmin = String(role || '').trim().toLowerCase() === 'admin';
  const [cards, setCards] = useState([]);
  const [schedule, setSchedule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [saving, setSaving] = useState(false);
  const [drag, setDrag] = useState(null); // { column, index }
  const [openKey, setOpenKey] = useState(null);
  const [editingSchedule, setEditingSchedule] = useState(false);
  const [draft, setDraft] = useState(null);

  const load = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const data = await apiRequest('/api/production/kanban', { token });
      setCards(Array.isArray(data?.cards) ? data.cards : []);
      setSchedule(data?.schedule || null);
      setNow(new Date());
      setError('');
    } catch (err) {
      if (!silent) setError(err.message || 'No se pudo cargar la línea de producción');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load({ silent: true }); }, REFRESH_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const line = useMemo(() => buildLine(cards, schedule, now), [cards, schedule, now]);
  // Estaciones que hoy no tienen lotes ni los tendrán con lo que hay: fuera.
  const stations = useMemo(() => line.stations.filter((station) => station.lots.length > 0 || station.upcoming), [line]);

  // Guarda el nuevo orden de una columna (cola o estación).
  const reorder = async (column, entries, from, to) => {
    const next = moveItem(entries, from, to);
    if (next === entries || saving) return;
    const positions = new Map();
    next.forEach((entry, index) => entry.lot.members.forEach((member) => positions.set(member.id, index + 1)));
    const previous = cards;
    setCards((list) => list.map((card) => (positions.has(card.id) ? { ...card, queue_position: positions.get(card.id) } : card)));
    setSaving(true);
    setError('');
    try {
      await apiRequest('/api/production/kanban/order', { method: 'PATCH', token, body: { lots: next.map((entry) => entry.lot.members.map((member) => member.id)) } });
    } catch (err) {
      setCards(previous);
      setError(err.message || 'No se pudo guardar el orden');
      load({ silent: true });
    } finally {
      setSaving(false);
    }
  };

  const dragProps = (column, entries, index) => ({
    draggable: entries.length > 1,
    onDragStart: (event) => { setDrag({ column, index }); event.dataTransfer.effectAllowed = 'move'; },
    onDragEnd: () => setDrag(null),
    onDragOver: (event) => { if (drag && drag.column === column) event.preventDefault(); },
    onDrop: (event) => {
      event.preventDefault();
      if (drag && drag.column === column) reorder(column, entries, drag.index, index);
      setDrag(null);
    }
  });

  const Arrows = ({ column, entries, index, name }) => (entries.length > 1 ? (
    <span className="pline-arrows">
      <button type="button" disabled={index === 0 || saving} onClick={(event) => { event.stopPropagation(); reorder(column, entries, index, index - 1); }} aria-label={`Subir ${name}`}>▲</button>
      <button type="button" disabled={index === entries.length - 1 || saving} onClick={(event) => { event.stopPropagation(); reorder(column, entries, index, index + 1); }} aria-label={`Bajar ${name}`}>▼</button>
    </span>
  ) : null);

  const Detail = ({ entry }) => (
    <div className="pline-detail">
      <table>
        <tbody>
          {entry.steps.map((step) => (
            <tr key={step.stage}>
              <td>{STAGE_LABEL[step.stage]}</td>
              <td>{step.known ? formatLoad(step.minutes) : 'sin tiempo'}</td>
              <td>{formatWhen(step.startAt, now)} → {formatWhen(step.endAt, now)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="pline-detail-foot">
        {entry.lot.due_date ? <span>Entrega: <b>{formatShortDate(entry.lot.due_date)}</b></span> : <span>Sin fecha de entrega</span>}
        <Link to={entry.lot.stage === 'planificacion' ? '/produccion-planificacion' : '/produccion-kanban'}>
          {entry.lot.stage === 'planificacion' ? 'Programar en Planificación' : 'Mover en Kanban'}
        </Link>
      </div>
    </div>
  );

  const saveSchedule = async () => {
    setSaving(true);
    setError('');
    try {
      const data = await apiRequest('/api/production/schedule', { method: 'PATCH', token, body: draft });
      setSchedule(data.schedule);
      setEditingSchedule(false);
    } catch (err) {
      setError(err.message || 'No se pudo guardar el horario');
    } finally {
      setSaving(false);
    }
  };

  const plan = schedule || { work_start_minute: 480, work_minutes_per_day: 480, work_days: [1, 2, 3, 4, 5] };
  const scheduleText = `${DAY_NAMES.filter(([day]) => plan.work_days.includes(day)).map(([, name]) => name).join(' ')} · ${toClock(plan.work_start_minute)} a ${toClock(plan.work_start_minute + plan.work_minutes_per_day)}`;
  const { kpis } = line;

  return (
    <div className="pline">
      <div className="pline-head">
        <div>
          <h2>Línea de producción</h2>
          <p>Carga de cada estación, hora en que queda libre y el orden en que entra la cola.</p>
        </div>
        <div className="pline-schedule">
          <span>🕗 {scheduleText}</span>
          {isAdmin && !editingSchedule && (
            <button type="button" onClick={() => { setDraft({ ...plan }); setEditingSchedule(true); }}>Cambiar horario</button>
          )}
        </div>
      </div>

      {editingSchedule && draft && (
        <div className="pline-schedule-form">
          <label>Empieza
            <input type="time" value={toClock(draft.work_start_minute)} onChange={(e) => setDraft({ ...draft, work_start_minute: fromClock(e.target.value) })} />
          </label>
          <label>Horas de trabajo por día
            <input type="number" min="1" max="24" step="0.5" value={draft.work_minutes_per_day / 60} onChange={(e) => setDraft({ ...draft, work_minutes_per_day: Math.round(Number(e.target.value) * 60) })} />
          </label>
          <div className="pline-days">
            {DAY_NAMES.map(([day, name]) => (
              <label key={day}>
                <input type="checkbox" checked={draft.work_days.includes(day)} onChange={(e) => setDraft({ ...draft, work_days: e.target.checked ? [...draft.work_days, day].sort() : draft.work_days.filter((d) => d !== day) })} />
                {name}
              </label>
            ))}
          </div>
          <small>Cuenta solo el tiempo de trabajo: descuenta el almuerzo de las horas por día.</small>
          <div className="pline-form-actions">
            <button type="button" className="btn btn-primary" disabled={saving} onClick={saveSchedule}>Guardar horario</button>
            <button type="button" className="btn btn-secondary" onClick={() => setEditingSchedule(false)}>Cancelar</button>
          </div>
        </div>
      )}

      {error && <div className="pline-error" role="alert">{error}</div>}

      <div className="pline-kpis">
        <div><b>{kpis.inPlant} lote{kpis.inPlant === 1 ? '' : 's'}</b><span>en producción</span></div>
        <div><b>{kpis.inQueue} lote{kpis.inQueue === 1 ? '' : 's'}</b><span>en cola para entrar</span></div>
        <div><b>{kpis.bottleneck ? kpis.bottleneck.label : '—'}</b><span>{kpis.bottleneck ? `cuello de botella · ${formatLoad(kpis.bottleneck.loadMinutes)} de carga` : 'sin carga en planta'}</span></div>
        <div><b>{kpis.plantFinish ? formatWhen(kpis.plantFinish, now) : '—'}</b><span>termina todo lo que hoy está en planta</span></div>
      </div>

      {kpis.missing > 0 && (
        <div className="pline-note">
          ⚠️ {kpis.missing} lote{kpis.missing === 1 ? ' tiene' : 's tienen'} pasos sin minutos estándar. Esos pasos cuentan como cero, así que sus horas son un mínimo (marcadas con ≥).
          {isAdmin && ' Se completan en Admin, Estructura.'}
        </div>
      )}

      {loading ? <div className="pline-empty">Cargando…</div> : (
        <div className="pline-board">
          <section className="pline-queue">
            <h3>En cola · Programa</h3>
            <small>{line.queue.length > 1 ? 'Arrastra o usa las flechas para cambiar el orden' : 'Lo que espera para entrar a planta'}</small>
            {line.queue.length === 0 && <div className="pline-empty">Nada esperando.</div>}
            {line.queue.map((entry, index) => {
              const pill = duePill(entry, now);
              const open = openKey === entry.lot.key;
              return (
                <div key={entry.lot.key} className={`pline-q ${drag && drag.column === 'queue' && drag.index === index ? 'is-dragging' : ''}`} {...dragProps('queue', line.queue, index)}>
                  <div className="pline-q-row" onClick={() => setOpenKey(open ? null : entry.lot.key)}>
                    <span className="pline-n">{index + 1}</span>
                    <div className="pline-q-text">
                      <b>{entry.lot.display_name}</b>
                      <span>{entry.lot.total_qty} pzs · {entry.lot.planned_date ? `entra ${formatWhen(entry.enterAt, now)}` : 'sin fecha de inicio'}</span>
                      <span className={`pline-pill is-${pill.kind}`}>{pill.text}</span>
                    </div>
                    <Arrows column="queue" entries={line.queue} index={index} name={entry.lot.display_name} />
                  </div>
                  {open && <Detail entry={entry} />}
                </div>
              );
            })}
          </section>

          <div className="pline-flow">
            {stations.length === 0 && <div className="pline-empty">No hay lotes en planta.</div>}
            {stations.map((station) => {
              const neck = kpis.bottleneck && kpis.bottleneck.key === station.key && kpis.inPlant > 1;
              const tone = station.loadPct >= 100 ? 'bad' : station.loadPct >= 50 ? 'warn' : 'ok';
              return (
                <section key={station.key} className={`pline-st ${neck ? 'is-neck' : ''}`}>
                  <h3>{station.label}{neck && <span className="pline-pill is-warn">cuello</span>}</h3>
                  <div className="pline-load">{station.lots.length === 0 ? 'Libre' : (station.unknown && station.loadMinutes === 0 ? 'Sin tiempo' : `${station.unknown ? '≥ ' : ''}${formatLoad(station.loadMinutes)}`)}</div>
                  <div className="pline-eta">{station.lots.length === 0 ? 'sin lotes ahora' : (station.unknown && station.loadMinutes === 0 ? 'faltan minutos estándar' : `libre ${formatWhen(station.freeAt, now)}`)}</div>
                  <div className="pline-bar"><i className={`is-${tone}`} style={{ width: `${Math.max(station.lots.length > 0 ? 4 : 0, station.loadPct)}%` }} /></div>
                  {station.lots.map((entry, index) => {
                    const open = openKey === entry.lot.key;
                    const here = entry.here;
                    return (
                      <div key={entry.lot.key} className={`pline-lot ${index === 0 ? 'is-running' : ''} ${drag && drag.column === station.key && drag.index === index ? 'is-dragging' : ''}`} {...dragProps(station.key, station.lots, index)}>
                        <div className="pline-lot-row" onClick={() => setOpenKey(open ? null : entry.lot.key)}>
                          <div>
                            <b>{index === 0 ? '▶ ' : ''}{entry.lot.display_name}</b>
                            {lotWork(entry.lot)?.running_since && <span className="pline-pill is-ok">⏱ en curso</span>}
                            <span>{entry.lot.total_qty} pzs · {here && here.known ? `${index === 0 ? 'quedan ' : ''}${formatLoad(here.minutes)}` : 'sin tiempo estándar'}</span>
                            {entry.due.key === 'late' && <span className="pline-pill is-bad">tarde {entry.due.days} d</span>}
                          </div>
                          <Arrows column={station.key} entries={station.lots} index={index} name={entry.lot.display_name} />
                        </div>
                        {open && <Detail entry={entry} />}
                      </div>
                    );
                  })}
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default ProductionLine;
