import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import AdminSheet, { Field } from '../admin/AdminSheet';
import { boliviaToday } from '../campaignShared';
import RowMenu from '../RowMenu';
import { useToast } from '../ui/toastContext';
import LotSheet from './LotSheet';
import { arrivals, canDrop, count, dayText, idleDays, lotStatus, waitText } from './prodRules';
import { DEFAULT_SCHEDULE, formatLoad, formatWhen, lotWork, moveItem } from './productionLine';
import useProduction from './useProduction';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import './production.css';

// La fábrica de izquierda a derecha: lo que espera, cada estación con su carga
// y sus lotes en orden, y lo que ya salió. Un lote se abre al tocarlo; también
// se arrastra para cambiar el orden o pasarlo a la estación de al lado.
const DAY_NAMES = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [7, 'Dom']];
const toClock = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const fromClock = (text) => { const [h, m] = String(text).split(':').map(Number); return h * 60 + (m || 0); };

function ScheduleSheet({ token, schedule, onClose, onSaved }) {
  const toast = useToast();
  const [draft, setDraft] = useState({ ...DEFAULT_SCHEDULE, ...schedule });
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const data = await apiRequest('/api/production/schedule', { method: 'PATCH', token, body: draft });
      toast.success('Horario guardado');
      onSaved(data.schedule);
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar el horario');
      setSaving(false);
    }
  };
  const dirty = JSON.stringify(draft) !== JSON.stringify({ ...DEFAULT_SCHEDULE, ...schedule });
  return (
    <AdminSheet title="Horario de planta" subtitle="Con él se calculan las horas de término" dirty={dirty} onClose={onClose} onSubmit={save} footer={<button type="submit" className="btn btn-primary ad-add" disabled={!dirty || saving}>Guardar horario</button>}>
      <div className="ad-fields">
        <Field label="Empieza"><input type="time" value={toClock(draft.work_start_minute)} onChange={(event) => setDraft({ ...draft, work_start_minute: fromClock(event.target.value) })} /></Field>
        <Field label="Horas por día" hint="Sin contar el almuerzo"><input type="number" min="1" max="24" step="0.5" value={draft.work_minutes_per_day / 60} onChange={(event) => setDraft({ ...draft, work_minutes_per_day: Math.round(Number(event.target.value) * 60) })} /></Field>
      </div>
      <div className="pr-days">
        {DAY_NAMES.map(([day, name]) => (
          <label key={day} className="ad-check"><input type="checkbox" checked={draft.work_days.includes(day)} onChange={(event) => setDraft({ ...draft, work_days: event.target.checked ? [...draft.work_days, day].sort() : draft.work_days.filter((d) => d !== day) })} />{name}</label>
        ))}
      </div>
    </AdminSheet>
  );
}

export default function ProductionPlant({ token, isAdmin, canReceive, onCommissionChanged }) {
  const api = useProduction(token, { onCommissionChanged });
  const [openKey, setOpenKey] = useState(null);
  const [drag, setDrag] = useState(null); // { stage, index, lot }
  const [editing, setEditing] = useState(false);
  const today = boliviaToday();
  const { line, now } = api;
  const { kpis } = line;
  const stations = line.stations.filter((station) => station.lots.length > 0 || station.upcoming);
  const inPlant = line.stations.flatMap((station) => station.lots);
  const pieces = inPlant.reduce((sum, entry) => sum + entry.lot.total_qty, 0);
  const late = inPlant.filter((entry) => lotStatus(entry, today).tone === 'bad');
  const waiting = arrivals(api.cards);
  const columns = [{ key: 'planificacion', lots: line.queue }, ...stations];
  const column = columns.find((col) => col.lots.some((entry) => entry.lot.key === openKey));
  const open = column?.lots.find((entry) => entry.lot.key === openKey);
  const plan = { ...DEFAULT_SCHEDULE, ...api.schedule };
  const hours = `${DAY_NAMES.filter(([day]) => plan.work_days.includes(day)).map(([, name]) => name).join(' ')}, ${toClock(plan.work_start_minute)} a ${toClock(plan.work_start_minute + plan.work_minutes_per_day)}`;

  const accepts = (stage) => Boolean(drag) && !api.busy && (drag.stage === stage || (stage !== 'planificacion' && canDrop(drag.lot, stage)));
  const dropOn = (stage, lots, index = lots.length - 1) => (event) => {
    if (!accepts(stage)) return;
    event.preventDefault();
    event.stopPropagation();
    if (drag.stage !== stage) api.move(drag.lot, stage);
    else if (index !== drag.index) api.reorder(moveItem(lots, drag.index, index));
    setDrag(null);
  };

  const card = (entry, index, stage, lots) => {
    const { lot } = entry;
    const status = lotStatus(entry, today);
    const running = Boolean(lotWork(lot)?.running_since);
    const idle = stage === 'planificacion' ? 0 : idleDays(lot, now);
    const time = stage === 'planificacion'
      ? (lot.planned_date ? `entra ${dayText(lot.planned_date, today)}` : 'sin fecha')
      : entry.here?.known ? formatLoad(entry.here.minutes) : 'sin tiempo';
    return (
      <li key={lot.key} onDragOver={(event) => { if (accepts(stage)) event.preventDefault(); }} onDrop={dropOn(stage, lots, index)}>
        <button type="button" draggable className={`pr-lot is-${status.tone} ${running ? 'is-running' : ''} ${drag?.lot.key === lot.key ? 'is-dragging' : ''}`} onClick={() => setOpenKey(lot.key)}
          onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', lot.key); setDrag({ stage, index, lot }); }} onDragEnd={() => setDrag(null)}>
          <strong>{lot.display_name}</strong>
          <span>{lot.total_qty} pzs · {time}</span>
          {running && <em className="is-run">En curso</em>}
          {status.tone !== 'none' && status.tone !== 'ok' && <em className={`is-${status.tone}`}>{status.text}</em>}
          {idle > 0 && <em>{count(idle, 'día')} aquí</em>}
          {lot.pending_tasks > 0 && <em className="is-warn">Falta medir</em>}
        </button>
      </li>
    );
  };

  const col = (stage, title, lots, head) => (
    <section key={stage} className={`pr-col ${accepts(stage) && drag.stage !== stage ? 'is-target' : ''} ${lots.length === 0 ? 'is-free' : ''}`} aria-label={title} onDragOver={(event) => { if (accepts(stage)) event.preventDefault(); }} onDrop={dropOn(stage, lots)}>
      <header><h3>{title}{lots.length > 0 && <em>{lots.length}</em>}</h3>{head}</header>
      <ol>{lots.map((entry, index) => card(entry, index, stage, lots))}</ol>
    </section>
  );

  return (
    <div className="pr-page is-wide">
      <header className="pr-head">
        <div><h2>Planta</h2><p>{hours}</p></div>
        <Link className="crm-second-btn" to="/produccion-planificacion">Planificar</Link>
        {isAdmin && <RowMenu label="Más opciones de planta" items={[{ key: 'hours', icon: '', label: 'Cambiar horario de planta', onClick: () => setEditing(true) }]} />}
      </header>
      {api.failed && <div className="ad-note is-warn" role="alert">{api.failed} <button type="button" className="stk-link" onClick={() => api.reload()}>Reintentar</button></div>}
      {api.loading ? <p className="ad-loading">Cargando…</p> : (
        <>
          <dl className="pr-kpis">
            <div><dt>En planta</dt><dd>{count(kpis.inPlant, 'lote')}<small>{pieces} piezas</small></dd></div>
            <div className={late.length > 0 ? 'is-bad' : ''}><dt>Atrasados</dt><dd>{late.length}<small>{late.length > 0 ? late.slice(0, 2).map((entry) => entry.lot.display_name).join(', ') : 'todo a tiempo'}</small></dd></div>
            <div><dt>Más cargada</dt><dd>{kpis.bottleneck?.label || 'Ninguna'}<small>{kpis.bottleneck ? `${formatLoad(kpis.bottleneck.loadMinutes)} de trabajo` : 'sin carga'}</small></dd></div>
            <div><dt>Termina todo</dt><dd>{kpis.plantFinish ? formatWhen(kpis.plantFinish, now) : '—'}<small>lo que hoy está en planta</small></dd></div>
          </dl>
          {kpis.missing > 0 && (
            <p className="pr-soft">{count(kpis.missing, 'lote')} con pasos sin minutos estándar: sus horas son un mínimo. {isAdmin && <Link to="/admin?tab=estructura">Cargar minutos</Link>}</p>
          )}
          <div className="pr-queue">{col('planificacion', 'Por entrar', line.queue, <p>{line.queue.length > 0 ? 'en este orden' : 'nada esperando'}</p>)}</div>
          {/* Lo cargado ocupa más ancho que lo libre: la planta entera entra en la pantalla. */}
          <div className="pr-board" style={{ '--pr-cols': [...stations.map((station) => station.lots.length), waiting.length].map((lots) => (lots > 0 ? 'minmax(108px, 3fr)' : 'minmax(76px, 2fr)')).join(' ') }}>
            {stations.map((station) => col(station.key, station.label, station.lots, (
              <>
                <p>{station.lots.length === 0 ? 'libre' : station.unknown && station.loadMinutes === 0 ? 'sin tiempos' : `${station.unknown ? 'más de ' : ''}${formatLoad(station.loadMinutes)}`}</p>
                <p className="pr-free">{station.lots.length > 0 && station.loadMinutes > 0 ? `libre ${formatWhen(station.freeAt, now)}` : ''}</p>
                <span className={`pr-bar ${kpis.bottleneck?.key === station.key && kpis.inPlant > 1 ? 'is-neck' : ''}`}><i style={{ width: `${station.loadPct}%` }} /></span>
              </>
            )))}
            <section className={`pr-col is-out ${waiting.length === 0 ? 'is-free' : ''}`} aria-label="Por recibir" onDragOver={(event) => { if (accepts('recepcion')) event.preventDefault(); }} onDrop={dropOn('recepcion', [])}>
              <header><h3>Por recibir{waiting.length > 0 && <em>{waiting.length}</em>}</h3><p>{waiting.length > 0 ? 'en Almacén' : 'nada'}</p></header>
              <ol>
                {waiting.map((row) => <li key={row.id}><div className="pr-lot is-none"><strong>{row.product_name}</strong><span>{row.required_qty} pzs · {row.store_location}</span><em>{waitText(row.last_moved_at, now)}</em></div></li>)}
              </ol>
              {canReceive && waiting.length > 0 && <Link to="/recepcion">Ir a Recepción</Link>}
            </section>
          </div>
        </>
      )}
      {open && <LotSheet key={open.lot.stage} token={token} entry={open} column={column.lots} api={api} onClose={() => setOpenKey(null)} />}
      {editing && <ScheduleSheet token={token} schedule={api.schedule} onClose={() => setEditing(false)} onSaved={(schedule) => { api.setSchedule(schedule); setEditing(false); }} />}
    </div>
  );
}
