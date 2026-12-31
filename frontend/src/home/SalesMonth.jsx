import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import NavIcon from '../NavIcon';
import { boliviaNow } from '../dayPlanRules';
import { bs, changeText, percent } from './homeRules';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function Stat({ icon, label, value, detail, goal, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className="hm-card" {...(onClick ? { type: 'button', onClick } : {})}>
      <span className="hm-card-label"><NavIcon name={icon} /> {label}</span>
      <strong className="is-money">{value}</strong>
      {goal && (
        <>
          <span className="hm-meter" role="img" aria-label={`${goal.pct}% de la meta`}><i style={{ width: `${Math.min(100, goal.pct)}%` }} /></span>
          <span className="hm-card-detail">{goal.pct}% de la meta de {goal.text}</span>
        </>
      )}
      {detail && <span className="hm-card-detail">{detail}</span>}
    </Tag>
  );
}

const goalOf = (value, target, text) => (Number(target) > 0 ? { pct: percent(value, target), text } : null);

export function Funnel({ funnel, onOpen }) {
  const rows = [['Contactados', funnel.contactado], ['Cotizados', funnel.cotizado], ['Negociando', funnel.negociando], ['Ganados este mes', funnel.ganados_mes]];
  const max = Math.max(1, ...rows.map(([, n]) => n));
  const closed = funnel.ganados_mes + funnel.perdidos_mes;
  return (
    <div className="hm-list">
      <h3><NavIcon name="users" /> Embudo de clientes {onOpen && <button type="button" className="stk-link" onClick={onOpen}>Ver el embudo</button>}</h3>
      <dl className="hm-bars">
        {rows.map(([label, n]) => (
          <div key={label}><dt>{label}</dt><dd><span className="hm-meter"><i style={{ width: `${(n / max) * 100}%` }} /></span><b>{n}</b></dd></div>
        ))}
      </dl>
      <p className="hm-note">{closed > 0 ? `De ${closed} cerrados este mes, ${percent(funnel.ganados_mes, closed)}% ganados.` : 'Todavía sin cierres este mes.'}</p>
    </div>
  );
}

// Ventas y comisión del mes: salen del mismo registro con el que se paga.
// `panel` trae metas, embudo y cotizaciones cuando el Panel de Ventas está activo.
export default function SalesMonth({ token, user, panel }) {
  const navigate = useNavigate();
  const [today] = useState(() => boliviaNow().date);
  const [thisYear, thisMonth] = today.split('-').map(Number);
  const [period, setPeriod] = useState({ month: thisMonth, year: thisYear });
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const isNow = period.month === thisMonth && period.year === thisYear;

  useEffect(() => {
    let active = true;
    apiRequest(`/api/ventas/comisiones?month=${period.month}&year=${period.year}`, { token })
      .then((res) => { if (active) { setData(res); setFailed(false); } })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [token, period]);

  const head = (
    <div className="hm-head">
      <h2 id="home-month">{data?.scope === 'team' ? 'Ventas del equipo' : 'Mis ventas'}</h2>
      <span className="hm-period">
        <select value={period.month} onChange={(event) => setPeriod({ ...period, month: Number(event.target.value) })} aria-label="Mes">
          {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
        </select>
        <select value={period.year} onChange={(event) => setPeriod({ ...period, year: Number(event.target.value) })} aria-label="Año">
          {[2, 1, 0].map((back) => thisYear - back).filter((y) => y >= 2024).map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </span>
    </div>
  );
  if (!data) {
    return <section aria-labelledby="home-month">{head}<p className="hm-status">{failed ? 'No se pudieron cargar las ventas.' : 'Cargando las ventas…'}</p></section>;
  }

  const team = data.scope === 'team';
  const key = team ? 'team' : 'my';
  const history = data.history || [];
  const [before, current] = [history[history.length - 2], history[history.length - 1]];
  const versus = (field) => (before && current ? changeText(current[`${key}_${field}`], before[`${key}_${field}`], before.label.toLowerCase()) : '');
  const sums = (team ? data.team : data.me) || { sales: 0, commission: 0, closed: 0 };
  const goals = isNow && panel?.goals ? panel.goals : null;
  const max = Math.max(1, ...history.map((m) => Number(m[`${key}_sales`] || 0)));
  const quotesOf = (id) => (isNow ? (panel?.per_vendor || []).find((row) => row.user_id === id) : null);
  const newCustomers = goals && panel?.funnel;

  return (
    <section aria-labelledby="home-month">
      {head}
      {failed && <p className="hm-status">No se pudo cargar ese mes. Se muestra el anterior.</p>}
      <div className="hm-cards">
        <Stat icon="cash" label="Ventas" value={bs(sums.sales)} detail={versus('sales')} goal={!team && goals ? goalOf(sums.sales, goals.monthly_target_bs, bs(goals.monthly_target_bs)) : null} />
        <Stat
          icon="wallet" label={team ? 'Comisiones del equipo' : data.me?.is_second ? 'Comisión por mis ventas' : 'Mi comisión'} value={bs(sums.commission)}
          detail={team ? (data.me ? `La tuya: ${bs(data.me.commission)}` : versus('commission')) : `${data.me?.rule || ''}. Ver la cuenta`}
          onClick={team ? undefined : () => navigate(`/mi-comision?mes=${period.year}-${String(period.month).padStart(2, '0')}`)}
        />
        <Stat icon="check" label="Ventas cerradas" value={sums.closed} detail={versus('closed')} goal={!team && goals ? goalOf(sums.closed, goals.monthly_units_expected, goals.monthly_units_expected) : null} />
        {newCustomers && <Stat icon="users" label="Clientes nuevos" value={panel.funnel.nuevos_mes} goal={!team ? goalOf(panel.funnel.nuevos_mes, goals.monthly_new_customers, goals.monthly_new_customers) : null} detail={team ? 'este mes' : ''} />}
      </div>

      <div className="hm-lists hm-gap">
        <div className="hm-list">
          <h3><NavIcon name="history" /> Últimos 6 meses</h3>
          <dl className="hm-bars is-months">
            {history.map((m) => (
              <div key={`${m.year}-${m.month}`} className={m === current ? 'is-now' : ''}>
                <dt>{m.label}</dt>
                <dd><span className="hm-meter"><i style={{ width: `${(Number(m[`${key}_sales`] || 0) / max) * 100}%` }} /></span><b>{bs(m[`${key}_sales`])}</b></dd>
              </div>
            ))}
          </dl>
          {!team && !data.me?.is_top && !data.me?.is_second && <p className="hm-note">Quien más vende en el mes gana {data.settings?.top_percent}% en vez de {data.settings?.regular_percent}%.</p>}
        </div>
        {isNow && panel?.funnel && <Funnel funnel={panel.funnel} onOpen={() => navigate('/crm?ver=embudo')} />}
      </div>

      {team && data.rows?.length > 0 && (
        <div className="hm-list hm-gap">
          <h3><NavIcon name="users" /> Por vendedor</h3>
          <div className="hm-table-wrap">
            <table className="hm-table">
              <thead><tr><th>Vendedor</th><th>Ventas</th><th>Cerradas</th>{isNow && panel?.per_vendor && <th>Cotizaciones</th>}<th>Comisión</th><th>Regla</th></tr></thead>
              <tbody>
                {data.rows.map((row) => {
                  const quotes = quotesOf(row.user_id);
                  return (
                    <tr key={row.user_id}>
                      <td><strong>{row.user_id === Number(user?.id) ? `${row.name} (yo)` : row.name}</strong></td>
                      <td>{bs(row.sales)}</td>
                      <td>{row.closed}{goals && !row.is_lider && Number(goals.monthly_units_expected) > 0 ? <small> de {goals.monthly_units_expected}</small> : null}</td>
                      {isNow && panel?.per_vendor && <td>{quotes ? <>{quotes.quotes_month} <small>{quotes.conversion_pct ?? 0}% vendidas</small></> : '0'}</td>}
                      <td>{bs(row.commission)}</td>
                      <td>{row.rule}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
