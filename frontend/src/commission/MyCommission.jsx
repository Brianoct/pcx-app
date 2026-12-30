import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import { boliviaToday } from '../campaignShared';
import MonthBar from '../finance/MonthBar';
import { validMonth } from '../finance/financeRules';
import { monthName } from '../stats/statsRules';
import { dayText, money, partName, partView, statusText, whenText } from './myCommissionRules';
import '../finance/finance.css';
import './myCommission.css';

const PAGE = 30;

// Lo que le toca a cada persona este mes, con qué cuenta y qué pedidos la
// forman. Es el mismo monto que ve Admin al pagar.
export default function MyCommission({ token, seesTeam = false }) {
  const [params, setParams] = useSearchParams();
  const current = boliviaToday().slice(0, 7);
  const month = validMonth(params.get('mes'), current);
  const [state, setState] = useState({ key: '', data: null, error: '' });
  const [view, setView] = useState({ part: '', limit: PAGE });

  useEffect(() => {
    let active = true;
    apiRequest(`/api/commission/mine?month=${Number(month.slice(5))}&year=${month.slice(0, 4)}`, { token })
      .then((data) => active && setState({ key: month, data, error: '' }))
      .catch((err) => active && setState({ key: month, data: null, error: err.message || 'No se pudo cargar tu comisión' }));
    return () => { active = false; };
  }, [month, token]);

  const change = (next) => { setView({ part: '', limit: PAGE }); setParams(next === current ? {} : { mes: next }, { replace: true }); };
  const bar = <MonthBar month={month} current={current} onChange={change}>{seesTeam && <Link className="stk-link mc-team" to={month === current ? '/admin/comisiones' : `/admin/comisiones?tab=comisiones&mes=${month}`}>Ver todo el equipo</Link>}</MonthBar>;
  const { data, error } = state;
  if (state.key !== month || !data) return <div className="mc">{bar}<p className="mc-soft" role="status">{state.key === month ? error : 'Cargando tu comisión…'}</p></div>;

  const listed = data.parts.filter((part) => part.orders);
  const orders = view.part ? data.orders.filter((row) => row.part === view.part) : data.orders;
  const nameOf = (key) => partName(listed.find((part) => part.key === key));
  const notes = whenText(data.parts);
  return (
    <div className="mc">
      {bar}
      <section className="mc-total">
        <small>Tu comisión de {monthName(month)}</small>
        <strong>{money(data.commission)}</strong>
        <p>{statusText(data, month === current)}</p>
      </section>

      <section>
        <h2>Cómo se calcula</h2>
        {data.parts.length === 0 && <p className="mc-soft">No hay comisión registrada para ti en este mes.</p>}
        <ul className="mc-list">
          {data.parts.map((part) => {
            const { title, sum } = partView(part);
            return <li key={part.key}><span><strong>{title}</strong>{sum && <small>{sum}</small>}</span><b>{money(part.commission)}</b></li>;
          })}
        </ul>
        {data.is_top_seller && <p className="mc-note is-top">★ Vas primero en ventas este mes: por eso tu porcentaje es el más alto.</p>}
        {data.top_rule && !data.is_top_seller && <p className="mc-note">Quien más vende en el mes gana {data.top_rule.top}% de todas sus ventas en vez de {data.top_rule.regular}%.</p>}
        {listed.length > 1 && <p className="mc-note">Si una venta tuya también sale de tu almacén, suma en las dos partes.</p>}
      </section>

      {listed.length > 0 && (
        <section>
          <h2>Pedidos que la forman</h2>
          {listed.length > 1 && (
            <div className="seg mc-seg" role="group" aria-label="Qué pedidos ver">
              {[['', 'Todos', data.orders.length], ...listed.map((part) => [part.key, partName(part), data.orders.filter((row) => row.part === part.key).length])].map(([key, label, count]) => (
                <button key={key || 'todos'} type="button" aria-pressed={view.part === key} onClick={() => setView({ part: key, limit: PAGE })}>{label} {count}</button>
              ))}
            </div>
          )}
          {orders.length === 0 ? <p className="mc-soft">Todavía no hay pedidos en este mes.</p> : (
            <ul className="mc-list">
              {orders.slice(0, view.limit).map((row) => (
                <li key={`${row.part}-${row.id}`} className={row.total < 0 ? 'is-minus' : ''}>
                  <span>
                    <strong>{row.customer || row.note || 'Sin nombre'}</strong>
                    <small>{[row.quote_id && `N.º ${row.quote_id}`, dayText(row.date), listed.length > 1 && !view.part && (nameOf(row.part) === 'Envíos' ? 'Envío' : 'Venta')].filter(Boolean).join(' · ')}</small>
                    {row.customer && row.note && <em>{row.note}</em>}
                  </span>
                  <b>{row.pays === null ? money(row.total) : money(row.pays)}{row.pays !== null && <small>de {money(row.total)}</small>}</b>
                </li>
              ))}
            </ul>
          )}
          {orders.length > view.limit && <button type="button" className="crm-second-btn mc-more" onClick={() => setView({ ...view, limit: view.limit + 100 })}>Ver más ({orders.length - view.limit})</button>}
        </section>
      )}
      {notes.length > 0 && <p className="mc-soft">{notes.join(' ')}</p>}
    </div>
  );
}
