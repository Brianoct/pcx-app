import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from './apiClient';
import { STAGE_LABEL } from './productionShared';
import { formatLoad } from './productionLine';

// Análisis de costo por lote (solo Admin). Cada lote junta el costo de sus
// materiales (lista de materiales de Estructura) con el tiempo real que el
// cronómetro de estación registró, convertido a mano de obra y equipo.
// Donde no hubo cronómetro se usa el estándar y queda marcado.

const bs = (value) => `${Number(value || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs`;
const dateText = (value) => (value ? new Date(value).toLocaleDateString('es-BO', { day: 'numeric', month: 'short' }) : '—');
const varianceTone = (pct) => (pct === null ? 'mut' : pct > 25 ? 'bad' : pct > 10 ? 'warn' : 'ok');
const varianceText = (pct) => (pct === null ? '—' : `${pct > 0 ? '+' : ''}${pct}%`);

function ProductionCosts({ token }) {
  const [data, setData] = useState(null);
  const [days, setDays] = useState(90);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest(`/api/production/lot-costs?days=${days}`, { token })
      .then((res) => { if (active) { setData(res); setError(''); } })
      .catch((err) => { if (active) setError(err.message || 'No se pudo cargar el análisis de costos'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, days]);

  const lots = useMemo(() => data?.lots || [], [data]);
  const lot = lots.find((entry) => entry.id === selected) || lots[0] || null;
  const worst = data?.stations?.[0];
  const maxVariance = Math.max(1, ...(data?.stations || []).map((s) => Math.abs(s.variance_pct)));

  return (
    <div className="pcost">
      <div className="pline-head">
        <div>
          <h2>Costo por lote</h2>
          <p>Materiales más el tiempo real de cada estación, contra el estándar y el precio de venta.</p>
        </div>
        <label className="pcost-days">Periodo
          <select value={days} onChange={(e) => { setLoading(true); setDays(Number(e.target.value)); setSelected(null); }}>
            <option value={30}>30 días</option>
            <option value={90}>90 días</option>
            <option value={180}>6 meses</option>
            <option value={365}>1 año</option>
          </select>
        </label>
      </div>
      {error && <div className="pline-error" role="alert">{error}</div>}
      {loading && <div className="pline-empty">Calculando…</div>}
      {!loading && lots.length === 0 && !error && (
        <div className="pcost-card">
          <b>Todavía no hay lotes con tiempo registrado.</b>
          <p>Los lotes aparecen aquí cuando el equipo usa «Empezar» y «Terminar» en Producción, Estación. Los costos de materiales, las tarifas y los minutos estándar se cargan en <Link to="/admin?tab=estructura">Admin, Estructura</Link>.</p>
        </div>
      )}
      {!loading && lot && (
        <div className="pcost-grid">
          <aside className="pcost-list" aria-label="Lotes">
            {lots.map((entry) => (
              <button key={entry.id} type="button" className={`pcost-item ${entry.id === lot.id ? 'is-on' : ''}`} onClick={() => setSelected(entry.id)}>
                <b>{entry.name}</b>
                <span>{entry.qty} pzs · {dateText(entry.last_at)}{entry.in_progress ? ` · en ${STAGE_LABEL[entry.last_stage] || entry.last_stage}` : ' · terminado'}</span>
                <span className="pcost-item-cost">{entry.totals.total > 0 ? `${bs(entry.totals.per_piece)} por pieza` : `${formatLoad(entry.totals.real_minutes)} medidos`}</span>
              </button>
            ))}
          </aside>

          <div className="pcost-detail">
            <div className="pcost-card">
              <div className="pcost-title">
                <b>{lot.name} · {lot.qty} pzs</b>
                <span className={`pline-pill ${lot.in_progress ? 'is-warn' : 'is-ok'}`}>{lot.in_progress ? 'En producción: costo parcial' : 'Terminado'}</span>
              </div>
              {lot.skus.length > 1 && <small>{lot.skus.map((s) => `${s.sku} × ${s.qty}`).join(' · ')}</small>}
              <div className="pcost-big">
                <div><span>Costo por pieza</span><b>{bs(lot.totals.per_piece)}</b><small>estándar {bs(lot.totals.std_per_piece)}</small></div>
                <div><span>Precio sin factura</span><b>{bs(lot.totals.price)}</b></div>
                <div><span>Margen por pieza</span><b>{bs(lot.totals.margin)}</b><small>{lot.totals.margin_pct === null ? '' : `${lot.totals.margin_pct.toLocaleString('es-BO')}%`}</small></div>
              </div>
              {lot.totals.total > 0 && (
                <>
                  <div className="pcost-stack" aria-hidden="true">
                    <i className="is-mat" style={{ width: `${(lot.totals.materials / lot.totals.total) * 100}%` }} />
                    <i className="is-lab" style={{ width: `${(lot.totals.labor / lot.totals.total) * 100}%` }} />
                    <i className="is-eq" style={{ width: `${(lot.totals.equipment / lot.totals.total) * 100}%` }} />
                  </div>
                  <div className="pcost-legend">
                    <span><i className="is-mat" />Materiales {bs(lot.totals.materials)}</span>
                    <span><i className="is-lab" />Mano de obra {bs(lot.totals.labor)}</span>
                    <span><i className="is-eq" />Equipo {bs(lot.totals.equipment)}</span>
                    <span><b>Total del lote {bs(lot.totals.total)}</b></span>
                  </div>
                </>
              )}
              {lot.notes.length > 0 && <ul className="pcost-notes">{lot.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
            </div>

            <div className="pcost-card">
              <b>Tiempo y proceso</b>
              <div className="pcost-scroll">
                <table>
                  <thead><tr><th>Estación</th><th>Estándar</th><th>Real</th><th>Min/pz</th><th>Mano de obra</th><th>Equipo</th><th>Diferencia</th></tr></thead>
                  <tbody>
                    {lot.stations.map((s) => (
                      <tr key={s.stage} className={s.measured ? '' : 'is-estimated'}>
                        <td>{STAGE_LABEL[s.stage] || s.stage}{s.people.length > 0 && <small> · {s.people.join(', ')}</small>}</td>
                        <td>{s.std_minutes === null ? '—' : formatLoad(s.std_minutes)}</td>
                        <td>{s.measured ? formatLoad(s.real_minutes) : 'sin reloj'}</td>
                        <td>{s.minutes_per_piece === null ? '—' : s.minutes_per_piece.toLocaleString('es-BO')}</td>
                        <td>{bs(s.labor_cost)}</td>
                        <td>{bs(s.equipment_cost)}</td>
                        <td><span className={`pline-pill is-${s.measured ? varianceTone(s.variance_pct) : 'mut'}`}>{s.measured ? varianceText(s.variance_pct) : 'estándar'}</span></td>
                      </tr>
                    ))}
                    <tr className="pcost-total"><td>Total</td><td /><td>{formatLoad(lot.totals.real_minutes)}</td><td /><td>{bs(lot.totals.labor)}</td><td>{bs(lot.totals.equipment)}</td><td /></tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="pcost-card">
              <div className="pcost-title"><b>Materiales</b><Link to="/admin?tab=materiales">Editar costos de materiales</Link></div>
              {lot.materials.length === 0 ? <p className="pline-empty">Este producto no tiene materiales cargados en Estructura.</p> : (
                <div className="pcost-scroll">
                  <table>
                    <thead><tr><th>Material</th><th>Cantidad</th><th>Costo unitario</th><th>Merma</th><th>Costo</th></tr></thead>
                    <tbody>
                      {lot.materials.map((m) => (
                        <tr key={m.name}><td>{m.name}</td><td>{m.qty.toLocaleString('es-BO')} {m.unit_measure}</td><td>{bs(m.unit_cost_bs)}</td><td>{m.waste_pct}%</td><td>{bs(m.cost)}</td></tr>
                      ))}
                      <tr className="pcost-total"><td>Total</td><td /><td /><td /><td>{bs(lot.totals.materials)}</td></tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {data.stations.length > 0 && (
              <div className="pcost-card">
                <b>Dónde se va el tiempo · últimos {data.days} días</b>
                {worst && worst.variance_pct > 10 && <p className="pcost-lead">{STAGE_LABEL[worst.stage] || worst.stage} es la estación que más se pasa del estándar: {varianceText(worst.variance_pct)}.</p>}
                <div className="pcost-bars">
                  {data.stations.map((s) => (
                    <div key={s.stage} className="pcost-bar-row">
                      <span>{STAGE_LABEL[s.stage] || s.stage}</span>
                      <div className="pline-bar"><i className={`is-${varianceTone(s.variance_pct)}`} style={{ width: `${Math.max(4, (Math.abs(s.variance_pct) / maxVariance) * 100)}%` }} /></div>
                      <span>{varianceText(s.variance_pct)} · {s.lots} lote{s.lots === 1 ? '' : 's'}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default ProductionCosts;
