import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AdminSheet from '../admin/AdminSheet';
import { apiRequest } from '../apiClient';
import { costSummary, count, stageName } from './prodRules';
import { formatLoad } from './productionLine';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import './production.css';

// Costo por lote (solo Admin): materiales de Estructura más el tiempo real del
// cronómetro de Estación. Donde no hubo cronómetro se usa el estándar.
const bs = (value) => `${Number(value || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs`;
const dateText = (value) => (value ? new Date(value).toLocaleDateString('es-BO', { day: 'numeric', month: 'short' }) : '');
const pctText = (pct) => (pct === null ? '—' : `${pct > 0 ? '+' : ''}${pct}%`);
const tone = (pct) => (pct === null ? '' : pct > 25 ? 'is-bad' : pct > 10 ? 'is-warn' : 'is-ok');
const PERIODS = [[30, '30 días'], [90, '90 días'], [180, '6 meses'], [365, '1 año']];

function LotCost({ lot, onClose }) {
  const { totals } = lot;
  const parts = [['Materiales', totals.materials], ['Mano de obra', totals.labor], ['Equipo', totals.equipment]];
  return (
    <AdminSheet title={lot.name} subtitle={`${count(lot.qty, 'pieza')} · ${lot.in_progress ? `en ${stageName(lot.last_stage)}, costo parcial` : `terminado el ${dateText(lot.last_at)}`}`} onClose={onClose}>
      <table className="pr-table">
        <tbody>
          {parts.map(([name, value]) => <tr key={name}><td>{name}</td><td>{totals.total > 0 ? `${Math.round((value / totals.total) * 100)}%` : ''}</td><td>{bs(value)}</td></tr>)}
          <tr className="is-total"><td>Costo del lote</td><td /><td>{bs(totals.total)}</td></tr>
          <tr><td>Costo por pieza</td><td>estándar {bs(totals.std_per_piece)}</td><td><b>{bs(totals.per_piece)}</b></td></tr>
          <tr><td>Precio sin factura</td><td /><td>{bs(totals.price)}</td></tr>
          <tr><td>Deja por pieza</td><td>{totals.margin_pct === null ? '' : `${Math.round(totals.margin_pct)}%`}</td><td className={totals.margin < 0 ? 'is-bad' : ''}><b>{bs(totals.margin)}</b></td></tr>
        </tbody>
      </table>
      {lot.notes.length > 0 && <div className="ad-note is-warn">{lot.notes.map((note) => <p key={note}>{note}</p>)}</div>}
      <h4>Tiempo por estación</h4>
      <table className="pr-table">
        <thead><tr><th>Estación</th><th>Estándar</th><th>Real</th><th>Diferencia</th></tr></thead>
        <tbody>
          {lot.stations.map((row) => (
            <tr key={row.stage}>
              <td>{stageName(row.stage)}{row.people.length > 0 && <small>{row.people.join(', ')}</small>}</td>
              <td>{row.std_minutes === null ? '—' : formatLoad(row.std_minutes)}</td>
              <td>{row.measured ? formatLoad(row.real_minutes) : 'sin reloj'}</td>
              <td>{row.measured ? <em className={`pr-pill ${tone(row.variance_pct)}`}>{pctText(row.variance_pct)}</em> : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4>Materiales</h4>
      {lot.materials.length === 0 ? <p className="pr-soft">Sin materiales cargados en Estructura.</p> : (
        <table className="pr-table">
          <tbody>{lot.materials.map((row) => <tr key={row.name}><td>{row.name}<small>{bs(row.unit_cost_bs)} por {row.unit_measure}, merma {row.waste_pct}%</small></td><td>{row.qty.toLocaleString('es-BO')} {row.unit_measure}</td><td>{bs(row.cost)}</td></tr>)}</tbody>
        </table>
      )}
      <p className="pr-links"><Link to="/admin?tab=materiales">Precios de materiales</Link><Link to="/admin?tab=estructura">Minutos y tarifas</Link></p>
    </AdminSheet>
  );
}

export default function ProductionCosts({ token }) {
  const [data, setData] = useState(null);
  const [days, setDays] = useState(90);
  const [openId, setOpenId] = useState(null);
  const [failed, setFailed] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest(`/api/production/lot-costs?days=${days}`, { token })
      .then((res) => { if (active) { setData(res); setFailed(''); } })
      .catch((err) => { if (active) setFailed(err.message || 'No se pudo cargar el costo por lote'); });
    return () => { active = false; };
  }, [token, days]);

  const lots = data?.lots || [];
  const stations = data?.stations || [];
  const { marginPct, losing, pieces } = costSummary(lots);
  const worst = stations[0];
  const open = lots.find((lot) => lot.id === openId);
  return (
    <div className="pr-page">
      <header className="pr-head">
        <div><h2>Costo por lote</h2><p>Materiales más el tiempo real de cada estación.</p></div>
        <div className="seg" role="group" aria-label="Periodo">{PERIODS.map(([value, label]) => <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}>{label}</button>)}</div>
      </header>
      {failed && <div className="ad-note is-warn" role="alert">{failed}</div>}
      {!data && !failed && <p className="ad-loading">Calculando…</p>}
      {data && lots.length === 0 && <p className="pr-empty">Todavía no hay lotes medidos en este periodo. Aparecen cuando el equipo usa «Empezar» y «Terminar» en Estación.</p>}
      {lots.length > 0 && (
        <>
          <dl className="pr-kpis is-three">
            <div><dt>Margen de lo fabricado</dt><dd>{marginPct === null ? '—' : `${marginPct}%`}<small>{pieces} piezas, a precio sin factura</small></dd></div>
            <div className={losing > 0 ? 'is-bad' : ''}><dt>Lotes a pérdida</dt><dd>{losing}<small>{losing > 0 ? 'cuestan más que su precio' : 'ninguno'}</small></dd></div>
            <div><dt>Estación que más se pasa</dt><dd>{worst && worst.variance_pct > 0 ? stageName(worst.stage) : 'Ninguna'}<small>{worst && worst.variance_pct > 0 ? `${pctText(worst.variance_pct)} sobre el estándar` : 'todas dentro del estándar'}</small></dd></div>
          </dl>
          <div className="pr-cost">
            <section>
              <div className="pr-section-head"><h3>Lotes <em>{lots.length}</em></h3></div>
              <ul className="ad-list">
                {lots.map((lot) => (
                  <li key={lot.id}>
                    <button type="button" className="ad-row pr-cost-row" onClick={() => setOpenId(lot.id)}>
                      <span className="ad-name"><strong>{lot.name}</strong><small>{lot.qty} piezas · {lot.in_progress ? `en ${stageName(lot.last_stage)}` : dateText(lot.last_at)}</small></span>
                      <span className="ad-amount">{lot.totals.total > 0 ? bs(lot.totals.per_piece) : '—'}<small>por pieza</small></span>
                      <span className={`ad-amount ${lot.totals.margin < 0 ? 'is-bad' : ''}`}>{lot.totals.price > 0 && lot.totals.total > 0 ? `${Math.round(lot.totals.margin_pct)}%` : '—'}<small>margen{lot.in_progress ? ' parcial' : ''}</small></span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            {stations.length > 0 && (
              <section>
                <div className="pr-section-head"><h3>Tiempo contra el estándar</h3></div>
                <ul className="ad-list">{stations.map((row) => <li key={row.stage} className="pr-coming"><span><strong>{stageName(row.stage)}</strong><small>{count(row.lots, 'lote')}</small></span><em className={`pr-pill ${tone(row.variance_pct)}`}>{pctText(row.variance_pct)}</em></li>)}</ul>
              </section>
            )}
          </div>
        </>
      )}
      {open && <LotCost lot={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}
