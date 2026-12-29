import { useState } from 'react';
import { Link } from 'react-router-dom';
import { boliviaToday } from '../campaignShared';
import LotSheet from './LotSheet';
import { byNeed, count, dayText, groupByDay, lotStatus, nextStage, stageName, stockNeed, suggestStart } from './prodRules';
import { formatLoad, formatWhen } from './productionLine';
import useProduction from './useProduction';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import './production.css';

// Qué se fabrica y cuándo. Arriba lo que falta programar, lo más urgente por
// stock primero, con la fecha en que la planta se libera a un clic. Abajo lo
// programado, por día. El día de la fecha (hora de Bolivia) el lote entra solo
// a planta y su cantidad queda fija.
export default function ProductionPlanning({ token, isAdmin }) {
  const api = useProduction(token);
  const [openKey, setOpenKey] = useState(null);
  const today = boliviaToday();
  const { queue, kpis } = api.line;
  const waiting = queue.filter((entry) => !entry.lot.planned_date).sort(byNeed);
  const days = groupByDay(queue);
  const open = queue.find((entry) => entry.lot.key === openKey);
  const suggested = waiting.map((entry) => ({ entry, day: suggestStart(entry, today) })).filter(({ day }) => day);
  const untimed = waiting.length - suggested.length;

  const planAll = async () => {
    const text = suggested.map(({ entry, day }) => `${entry.lot.display_name}: ${dayText(day, today)}`).join('\n');
    if (!window.confirm(`¿Programar ${count(suggested.length, 'lote')}?\n\n${text}\n\nLos de hoy entran a planta ahora.`)) return;
    for (const { entry, day } of suggested) if (!(await api.plan(entry.lot, day, { quiet: true }))) return;
  };

  const row = (entry) => {
    const { lot } = entry;
    const need = stockNeed(lot);
    const status = lotStatus(entry, today);
    const day = suggestStart(entry, today);
    const label = !day || day === today ? 'Empezar hoy' : `Entra ${dayText(day, today)}`;
    return (
      <li key={lot.key} className="pr-plan-row">
        <button type="button" className="pr-plan-name" onClick={() => setOpenKey(lot.key)}>
          <strong>{lot.display_name}</strong>
          <small>{lot.total_qty} piezas{lot.is_variant_group ? ` · ${lot.color_list.map((color) => `${color.label} ${color.qty}`).join(' · ')}` : ''}</small>
        </button>
        <span className={`pr-need ${need.empty ? 'is-empty' : ''}`}>{need.text}</span>
        <span className="pr-plan-work">{entry.unknown === 0 ? formatLoad(entry.remainingMinutes) : 'Sin tiempos'}{entry.unknown === 0 && <small>{lot.planned_date ? `listo ${formatWhen(entry.finishAt, api.now, { time: false })}` : 'de trabajo'}</small>}</span>
        <label className="pr-date"><span>Entra</span><input type="date" value={lot.planned_date || ''} min={today} disabled={api.busy} onChange={(event) => api.plan(lot, event.target.value)} /></label>
        <label className={`pr-date ${lot.planned_date ? `is-${status.tone}` : ''}`}><span>Entrega</span><input type="date" value={lot.due_date || ''} min={lot.planned_date || today} disabled={api.busy} title={status.text} onChange={(event) => api.setDue(lot, event.target.value)} /></label>
        {lot.planned_date
          ? <button type="button" className="crm-second-btn" disabled={api.busy} title={`Entra ahora a ${stageName(nextStage(lot))}`} onClick={() => api.start(lot)}>Empezar hoy</button>
          : <button type="button" className={day ? 'btn btn-primary ad-add' : 'crm-second-btn'} disabled={api.busy} onClick={() => api.plan(lot, day || today)}>{label}</button>}
      </li>
    );
  };

  return (
    <div className="pr-page">
      <header className="pr-head">
        <div>
          <h2>Planificación</h2>
          <p>{kpis.plantFinish ? `La planta termina lo que tiene ${formatWhen(kpis.plantFinish, api.now)}.` : 'La planta está libre.'} {count(kpis.inPlant, 'lote')} en proceso.</p>
        </div>
        <Link className="crm-second-btn" to="/produccion-linea">Ver la planta</Link>
      </header>
      {api.failed && <div className="ad-note is-warn" role="alert">{api.failed} <button type="button" className="stk-link" onClick={() => api.reload()}>Reintentar</button></div>}
      {api.loading ? <p className="ad-loading">Cargando…</p> : (
        <>
          <section aria-labelledby="plan-wait">
            <div className="pr-section-head">
              <h3 id="plan-wait">Sin programar <em>{waiting.length}</em></h3>
              {suggested.length > 1 && <button type="button" className="crm-second-btn" disabled={api.busy} onClick={planAll}>Programar los {suggested.length} en orden</button>}
            </div>
            {waiting.length === 0
              ? <p className="pr-empty">{queue.length === 0 ? 'Ningún producto bajó de su mínimo. Cuando pase, aparece aquí.' : 'Todo tiene fecha.'}</p>
              : <ul className="ad-list pr-plan">{waiting.map(row)}</ul>}
            {untimed > 0 && <p className="pr-soft">{count(untimed, 'lote')} sin minutos estándar: no se puede sugerir su fecha. {isAdmin && <Link to="/admin?tab=estructura">Cargar minutos</Link>}</p>}
          </section>
          {days.length > 0 && (
            <section aria-labelledby="plan-days">
              <div className="pr-section-head"><h3 id="plan-days">Programado</h3></div>
              {days.map(({ day, entries }) => (
                <div key={day} className="pr-day">
                  <h4>{dayText(day, today)}</h4>
                  <ul className="ad-list pr-plan">{entries.map(row)}</ul>
                </div>
              ))}
            </section>
          )}
        </>
      )}
      {open && <LotSheet token={token} entry={open} api={api} onClose={() => setOpenKey(null)} />}
    </div>
  );
}
