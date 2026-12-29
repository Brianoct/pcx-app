import { useEffect, useState } from 'react';
import { boliviaToday } from '../campaignShared';
import DoneCounter from './DoneCounter';
import { Breakdown } from './LotSheet';
import Measurements from './Measurements';
import { comingTo, count, lotBreakdown, lotStatus, nextStage, stageName } from './prodRules';
import { formatLoad, formatTimer, formatWhen, lotWork, lotWorkedMinutes, workMinutesBetween } from './productionLine';
import useProduction from './useProduction';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import './production.css';

// La pantalla del operario, en su celular o tablet: su estación, el lote que
// toca y dos toques, «Empezar» y «Terminar». El reloj solo corre dentro del
// horario de planta. Ese tiempo real es la base del costo por lote.
const STATION_KEY = 'pcx_station';
const savedStation = () => { try { return localStorage.getItem(STATION_KEY) || ''; } catch { return ''; } };

function Lot({ token, api, entry, index, clock }) {
  const { lot } = entry;
  const work = lotWork(lot);
  const running = Boolean(work?.running_since);
  const worked = lotWorkedMinutes(lot, api.schedule, clock);
  const started = running || worked > 0;
  const standard = entry.here?.standard;
  const over = standard > 0 && worked > standard;
  const next = nextStage(lot);
  const status = lotStatus(entry, boliviaToday());
  const paint = lot.route.indexOf('pintado');
  const byColor = lot.is_variant_group && paint >= 0 && lot.route.indexOf(lot.stage) >= paint;
  const inShift = workMinutesBetween(clock, new Date(clock.getTime() + 60000), api.schedule) > 0;
  const [full, setFull] = useState(index === 0);
  const show = full || started;
  return (
    <li className={`pr-job ${running ? 'is-running' : ''}`}>
      <div className="pr-job-head">
        <div><strong>{lot.display_name}</strong><span>{lot.total_qty} piezas{standard > 0 ? ` · ${formatLoad(standard)} estándar` : ''}</span></div>
        {['bad', 'warn'].includes(status.tone) && <em className={`pr-pill is-${status.tone}`}>{status.text}</em>}
        {started && !running && <em className="pr-pill">En pausa</em>}
        {!show && <button type="button" className="crm-second-btn" onClick={() => setFull(true)}>Ver</button>}
      </div>
      {show && (
        <>
          {started && (
            <div className={`pr-timer ${over ? 'is-over' : ''}`}>
              <b>{formatTimer(worked)}</b>
              <span>{over ? `${formatLoad(worked - standard)} más que el estándar` : running && work.running_by ? work.running_by : ''}</span>
              {standard > 0 && <span className="pr-bar"><i style={{ width: `${Math.min(100, (worked / standard) * 100)}%` }} /></span>}
            </div>
          )}
          {running && !inShift && <p className="pr-soft">Fuera del horario de planta: el reloj espera a la siguiente jornada.</p>}
          {(byColor || lot.stage === 'embalado') && <Breakdown lot={lot} />}
          {started && (byColor
            ? lotBreakdown(lot.members).rows.map((row) => <DoneCounter key={row.sku} label={row.label} swatch={row.swatch} qty={row.qty} done={row.done} onSave={(value) => api.setDone(row.members, lot.stage, value)} />)
            : <DoneCounter label="Hechas" qty={lot.total_qty} done={lot.processed} onSave={(value) => api.setDone(lot.members, lot.stage, value)} />)}
          <Measurements token={token} lot={lot} onResolved={() => api.reload({ silent: true })} />
          <div className="pr-job-actions">
            {!running && <button type="button" className="pr-big is-start" disabled={api.busy} onClick={() => api.work(lot, 'start')}>{started ? 'Continuar' : 'Empezar'}</button>}
            {running && <button type="button" className="pr-big" disabled={api.busy} onClick={() => api.work(lot, 'pause')}>Pausa</button>}
            {started && next && <button type="button" className="pr-big is-finish" disabled={api.busy} onClick={() => api.move(lot, next)}>Terminar y pasar a {stageName(next)}</button>}
          </div>
        </>
      )}
    </li>
  );
}

export default function ProductionStation({ token, onCommissionChanged }) {
  const api = useProduction(token, { onCommissionChanged });
  const [station, setStation] = useState(savedStation);
  const [choosing, setChoosing] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => { const tick = setInterval(() => setClock(new Date()), 1000); return () => clearInterval(tick); }, []);

  const current = api.line.stations.find((entry) => entry.key === station);
  const pick = (key) => {
    setStation(key);
    setChoosing(false);
    try { localStorage.setItem(STATION_KEY, key); } catch { /* modo privado */ }
  };
  if (api.loading) return <div className="pr-page is-narrow"><p className="ad-loading">Cargando…</p></div>;
  const failed = api.failed && <div className="ad-note is-warn" role="alert">{api.failed} <button type="button" className="stk-link" onClick={() => api.reload()}>Reintentar</button></div>;

  if (!current || choosing) {
    return (
      <div className="pr-page is-narrow">
        <header className="pr-head"><div><h2>¿En qué estación trabajas?</h2><p>Queda guardada en este dispositivo.</p></div></header>
        {failed}
        <div className="pr-stations">
          {api.line.stations.map((entry) => (
            <button key={entry.key} type="button" className={entry.key === station ? 'is-on' : ''} onClick={() => pick(entry.key)}><strong>{entry.label}</strong><span>{entry.lots.length > 0 ? count(entry.lots.length, 'lote') : 'sin lotes'}</span></button>
          ))}
        </div>
      </div>
    );
  }
  const coming = comingTo(api.line, station);
  return (
    <div className="pr-page is-narrow">
      <header className="pr-head">
        <div><h2>{current.label}</h2><p>{current.lots.length > 0 ? `${count(current.lots.length, 'lote')} · ${current.loadMinutes > 0 ? `${formatLoad(current.loadMinutes)} de trabajo` : 'sin minutos estándar'}` : 'Sin lotes ahora'}</p></div>
        <button type="button" className="crm-second-btn" onClick={() => setChoosing(true)}>Cambiar estación</button>
      </header>
      {failed}
      <ol className="pr-jobs">{current.lots.map((entry, index) => <Lot key={entry.lot.key} token={token} api={api} entry={entry} index={index} clock={clock} />)}</ol>
      {coming.length > 0 && (
        <section>
          <div className="pr-section-head"><h3>Viene después</h3></div>
          <ul className="ad-list">{coming.map(({ entry, step }) => <li key={entry.lot.key} className="pr-coming"><span><strong>{entry.lot.display_name}</strong><small>{entry.lot.total_qty} piezas · ahora en {stageName(entry.lot.stage)}</small></span><span>{entry.unknown === 0 ? formatWhen(step.startAt, api.now) : 'sin hora'}</span></li>)}</ul>
        </section>
      )}
      {current.lots.length === 0 && coming.length === 0 && <p className="pr-empty">Nada en camino a esta estación.</p>}
    </div>
  );
}
