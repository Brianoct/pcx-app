import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import NavIcon from '../NavIcon';
import { boliviaNow } from '../dayPlanRules';
import { bs, changeText, percent } from '../home/homeRules';
import { MonthColumns, PaceChart, ShareBars } from './Charts';
import Products from './Products';
import { PERIODS, compareText, cumulative, daysInMonth, monthName, monthOptions, periodText, readParams, resultRows, shiftMonth } from './statsRules';
import './stats.css';

const BoliviaSalesMap = lazy(() => import('../BoliviaSalesMap'));
const SiteVisitorsCard = lazy(() => import('../SiteVisitorsCard'));
const CampaignStatsCard = lazy(() => import('../CampaignStatsCard'));
const MorningBrief = lazy(() => import('../MorningBrief'));

function Card({ icon, label, value, detail, note, tone }) {
  return (
    <div className="hm-card">
      <span className="hm-card-label"><NavIcon name={icon} /> {label}</span>
      <strong className={`is-money ${tone || ''}`}>{value}</strong>
      {detail && <span className="hm-card-detail">{detail}</span>}
      {note && <span className="hm-card-detail">{note}</span>}
    </div>
  );
}

// Lo pesado o que se mira de vez en cuando: se carga al abrirlo.
function More({ title, detail, children }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="st-more" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary><NavIcon name="chevron" /><span>{title}</span><small>{detail}</small></summary>
      {open && <Suspense fallback={<p className="hm-status">Cargando…</p>}>{children}</Suspense>}
    </details>
  );
}

function Result({ result }) {
  const base = Math.max(1, result.sales);
  const warnings = [
    result.uncosted.count > 0 && <>Falta el costo de {result.uncosted.count === 1 ? 'un producto vendido' : `${result.uncosted.count} productos vendidos`} ({Math.round(result.uncosted.pct)}% de las ventas): el resultado real es menor. <Link to="/admin?tab=estructura">Cargar costos</Link></>,
    result.sales > 0 && result.expenses === 0 && <>No hay gastos registrados en el periodo. <Link to="/gastos">Registrar gastos</Link></>,
    result.overlap > 0 && `En Gastos hay ${bs(result.overlap)} de material o comisiones que ya están contados arriba: se restan dos veces.`,
    result.foreign_expenses > 0 && 'Los gastos en otra moneda no están incluidos.'
  ].filter(Boolean);
  return (
    <div className="hm-list">
      <h3><NavIcon name="wallet" /> Cuánto queda</h3>
      <dl className="st-result">
        <div className="is-sum"><dt>Ventas cobradas</dt><dd>{bs(result.sales)}</dd></div>
        {resultRows(result).map((row) => (
          <div key={row.key}><dt>{row.label}</dt><dd><small>{percent(row.value, base)}%</small> {row.plus ? '+' : '−'} {bs(row.value)}</dd></div>
        ))}
        <div className={`is-total${result.total < 0 ? ' is-low' : ''}`}><dt>Resultado estimado</dt><dd><small>{percent(result.total, base)}%</small> {bs(result.total)}</dd></div>
      </dl>
      {warnings.map((text, i) => <p key={i} className="hm-note st-warn"><NavIcon name="alert" /><span>{text}</span></p>)}
      {result.expense_groups.length > 1 && <p className="hm-note">Gastos: {result.expense_groups.slice(0, 4).map((row) => `${row.label} ${bs(row.amount)}`).join(' · ')}</p>}
    </div>
  );
}

function Sellers({ sellers, goal, against }) {
  if (sellers.length === 0) return <p className="hm-empty">Sin ventas ni cotizaciones en el periodo.</p>;
  return (
    <div className="hm-table-wrap">
      <table className="hm-table st-table">
        <thead><tr><th>Vendedor</th><th>Ventas</th>{goal > 0 && <th>Meta</th>}<th>Cerradas</th><th>Ticket</th><th>Cotizó</th><th>Cierre</th><th>Por cerrar</th><th>Comisión</th></tr></thead>
        <tbody>
          {sellers.map((row) => (
            <tr key={row.user_id ?? 'nadie'}>
              <td><strong>{row.name}</strong></td>
              <td data-l="Ventas">{bs(row.sales)} <small>{changeText(row.sales, row.prev_sales, against).split(' que ')[0]}</small></td>
              {goal > 0 && <td data-l="Meta">{percent(row.sales, goal)}%</td>}
              <td data-l="Cerradas">{row.orders}</td>
              <td data-l="Ticket">{row.orders > 0 ? bs(row.avg_ticket) : '—'}</td>
              <td data-l="Cotizó">{row.quotes}</td>
              <td data-l="Cierre">{row.quotes > 0 ? `${percent(row.quotes_sold, row.quotes)}%` : '—'}</td>
              <td data-l="Por cerrar">{row.open > 0 ? <>{bs(row.open_bs)} <small>en {row.open}</small></> : '—'}</td>
              <td data-l="Comisión">{bs(row.commission)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const mapData = ({ departments, cities }) => ({
  salesByDepartment: departments.map((row) => ({ department: row.key || 'Sin departamento', total_sales: row.sales })),
  topLocations: departments.map((row) => ({
    location: row.key || 'Sin clasificar', order_count: row.orders, total_sales: row.sales,
    cities: cities.filter((city) => city.key.split('|')[0] === row.key && city.key).slice(0, 5).map((city) => ({ ciudad: city.key.split('|')[1], total_sales: city.sales }))
  }))
});

// Estadísticas (solo Admin), en el orden en que se decide: cómo va, qué
// atender, qué deja ganancia, quién vende y de dónde llegan los clientes.
export default function Stats({ token }) {
  const navigate = useNavigate();
  const [today] = useState(() => boliviaNow().date.slice(0, 7));
  const [params, setParams] = useSearchParams();
  const { month, months } = readParams(params, today);
  const [result, setResult] = useState({ key: '', data: null, error: '' });
  const [retry, setRetry] = useState(0);
  const key = `${month}|${months}|${retry}`;

  useEffect(() => {
    let active = true;
    const [year, number] = month.split('-').map(Number);
    apiRequest(`/api/admin/stats?month=${number}&year=${year}&months=${months}`, { token, timeoutMs: 30000 })
      .then((data) => { if (active) setResult({ key, data, error: '' }); })
      .catch((err) => { if (active) setResult((prev) => ({ key, data: prev.data, error: err.message || 'No se pudieron cargar las estadísticas.' })); });
    return () => { active = false; };
  }, [token, month, months, key]);

  const go = useCallback((next) => {
    const value = { month, months, ...next };
    setParams({ ...(value.month === today ? {} : { mes: value.month }), ...(value.months === 1 ? {} : { periodo: String(value.months) }) }, { replace: true });
  }, [month, months, setParams, today]);

  const { data } = result;
  const loading = result.key !== key;
  const options = monthOptions(today);

  const head = (
    <header className="st-head">
      <div><h1>Estadísticas</h1>{data && <p>{periodText(data.period)}</p>}</div>
      <div className="st-period">
        <span className="seg" role="group" aria-label="Periodo">
          {PERIODS.map(([value, label]) => <button key={value} type="button" aria-pressed={months === value} onClick={() => go({ months: value })}>{label}</button>)}
        </span>
        <span className="hm-period">
          <button type="button" className="st-step" aria-label="Mes anterior" onClick={() => go({ month: shiftMonth(month, -1) })}><NavIcon name="chevron" /></button>
          <select aria-label={months === 1 ? 'Mes' : 'Hasta el mes'} value={month} onChange={(event) => go({ month: event.target.value })}>
            {(options.includes(month) ? options : [...options, month]).map((option) => <option key={option} value={option}>{monthName(option)}</option>)}
          </select>
          <button type="button" className="st-step is-next" aria-label="Mes siguiente" disabled={month >= today} onClick={() => go({ month: shiftMonth(month, 1) })}><NavIcon name="chevron" /></button>
        </span>
      </div>
    </header>
  );
  if (!data) {
    return <main className="hm st">{head}<p className="hm-status">{result.error ? <>{result.error} <button type="button" onClick={() => setRetry(retry + 1)}>Reintentar</button></> : 'Calculando…'}</p></main>;
  }

  const { period, totals, before, result: money, customers } = data;
  const against = compareText(period);
  const nowDays = daysInMonth(period.from);
  const nowName = monthName(period.from.slice(0, 7)).split(' ')[0];
  const beforeName = monthName(period.prev_from.slice(0, 7)).split(' ')[0];

  return (
    <main className={`hm st${loading ? ' is-loading' : ''}`} aria-busy={loading}>
      {head}
      {result.error && <p className="hm-status">{result.error} Se muestra lo anterior. <button type="button" onClick={() => setRetry(retry + 1)}>Reintentar</button></p>}

      <section aria-labelledby="st-now">
        <h2 id="st-now">Cómo va</h2>
        <div className="hm-cards">
          <Card icon="cash" label="Ventas cobradas" value={bs(totals.sales)} detail={changeText(totals.sales, before.sales, against)} note={totals.projection ? `A este ritmo cierra en ${bs(totals.projection)}` : ''} />
          <Card icon="wallet" label="Resultado" value={bs(money.total)} tone={money.total < 0 ? 'is-low' : ''} detail={money.sales > 0 ? `estimado, ${percent(money.total, money.sales)}% de lo vendido` : 'estimado'} note={money.uncosted.pct >= 5 ? `sin el costo del ${Math.round(money.uncosted.pct)}%` : ''} />
          <Card icon="check" label="Ventas cerradas" value={totals.orders} detail={changeText(totals.orders, before.orders, against)} note={totals.orders > 0 ? `Ticket promedio ${bs(totals.avg_ticket)}` : ''} />
          <Card icon="quote" label="Tasa de cierre" value={`${Math.round(totals.close_pct)}%`} detail={`${totals.sold} de ${totals.quotes} cotizaciones`} note={totals.open > 0 ? `${totals.open} siguen abiertas` : ''} />
          <Card icon="users" label="Clientes nuevos" value={totals.new_customers} detail={changeText(totals.new_customers, before.new_customers, against)} />
        </div>
        <div className="hm-lists st-two hm-gap">
          {period.months === 1 && (
            <div className="hm-list">
              <h3><NavIcon name="history" /> Ventas acumuladas del mes</h3>
              <PaceChart
                now={cumulative(data.daily, period.from, nowDays, period.in_progress ? period.until : null)}
                before={cumulative(data.daily, period.prev_from, daysInMonth(period.prev_from))}
                nowLabel={nowName} beforeLabel={beforeName}
              />
            </div>
          )}
          <Result result={money} />
          {data.history.length > 1 && (
            <div className={`hm-list ${period.months === 1 ? 'st-wide' : ''}`}>
              <h3><NavIcon name="plan" /> Ventas por mes</h3>
              <MonthColumns history={data.history} selected={months === 1 ? month : ''} onPick={(value) => go({ month: value, months: 1 })} />
            </div>
          )}
        </div>
      </section>

      {data.alerts.length > 0 && (
        <section aria-labelledby="st-decide">
          <h2 id="st-decide">Para decidir</h2>
          <div className="hm-list st-alerts">
            {data.alerts.map((alert) => (
              <button key={alert.key} type="button" className={`is-${alert.level}`} onClick={() => navigate(alert.to)}>
                <NavIcon name={alert.level === 'info' ? 'bulb' : 'alert'} />
                <span><strong>{alert.title}</strong><small>{alert.detail}</small></span>
                <em>{alert.action}</em>
              </button>
            ))}
          </div>
        </section>
      )}

      <Products products={data.products} lines={data.lines} colors={data.colors} against={against} />

      <section aria-labelledby="st-sellers">
        <h2 id="st-sellers">Quién vende</h2>
        <div className="hm-list"><Sellers sellers={data.sellers} goal={data.goal} against={against} /></div>
      </section>

      <section aria-labelledby="st-customers">
        <h2 id="st-customers">De dónde llegan los clientes</h2>
        <div className="hm-lists">
          <div className="hm-list"><h3><NavIcon name="megaphone" /> Cómo nos conocieron</h3><ShareBars rows={data.origins} /></div>
          <div className="hm-list"><h3><NavIcon name="package" /> Para qué lo usan</h3><ShareBars rows={data.uses} /></div>
          <div className="hm-list"><h3><NavIcon name="truck" /> Departamento</h3><ShareBars rows={data.departments} /></div>
          <div className="hm-list st-repeat">
            <h3><NavIcon name="users" /> Clientes que repiten</h3>
            {customers.repeat + customers.fresh > 0 ? <p className="st-big"><strong>{Math.round(customers.repeat_pct)}%</strong> de las ventas viene de quien ya había comprado antes.</p> : <p className="hm-empty">Sin ventas en el periodo.</p>}
            {customers.top.length > 0 && (
              <ol className="st-top-list">{customers.top.map((row) => <li key={row.name + row.sales}><span>{row.name}</span><small>{row.orders === 1 ? '1 compra' : `${row.orders} compras`}</small><b>{bs(row.sales)}</b></li>)}</ol>
            )}
          </div>
          <div className="hm-list"><h3><NavIcon name="warehouse" /> Almacén que entrega</h3><ShareBars rows={data.stores} /></div>
        </div>
      </section>

      <section aria-labelledby="st-more">
        <h2 id="st-more">Más detalle</h2>
        <More title="Visitas al sitio web" detail="quién entra, qué mira y cuántos piden"><SiteVisitorsCard token={token} /></More>
        <More title="Mapa de ventas" detail="por departamento y ciudad"><BoliviaSalesMap {...mapData(data)} /></More>
        <More title="Resumen de la mañana" detail="el reporte automático de cada día"><MorningBrief token={token} /></More>
        <More title="Black Friday y Cyber Monday 2026" detail="resultado de la campaña"><CampaignStatsCard token={token} /></More>
      </section>
    </main>
  );
}
