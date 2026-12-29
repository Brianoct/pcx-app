import { useState } from 'react';
import { monthName } from '../stats/statsRules';
import { bs, change, compact, minus, monthTitle, statement, trendSeries } from './financeRules';

const SERIES = { income: 'Entró', costs: 'Salió' };

// Lo que entró y lo que salió en los últimos meses, en una sola escala.
export function Trend({ months, series }) {
  const [picked, setPicked] = useState(null);
  if (months.length < 2) return <p className="mk-muted">La comparación aparece desde el segundo mes con datos.</p>;
  const max = Math.max(1, ...months.flatMap((row) => series.map((key) => row[key])));
  const row = months.find((item) => item.month === picked) || months[months.length - 1];
  return (
    <div className="fi-trend">
      {series.length > 1 && <p className="fi-legend">{series.map((key) => <span key={key} className={`is-${key}`}>{SERIES[key]}</span>)}</p>}
      <div className="fi-cols">
        {months.map((item) => (
          <button key={item.month} type="button" aria-pressed={item.month === row.month} onClick={() => setPicked(item.month)} onPointerEnter={() => setPicked(item.month)}
            aria-label={`${monthName(item.month)}: ${series.map((key) => `${SERIES[key].toLowerCase()} ${bs(item[key])}`).join(', ')}${series.length > 1 ? `, quedó ${bs(item.total)}` : ''}`}>
            {series.length === 1 && <b>{compact(item.income)}</b>}
            <span className="fi-pair">{series.map((key) => <i key={key} className={`is-${key}`} style={{ height: `${Math.max(1, (Math.max(0, item[key]) / max) * 100)}%` }} />)}</span>
            <small>{monthName(item.month, true)}</small>
          </button>
        ))}
      </div>
      <p className="fi-picked"><strong>{monthTitle(row.month)}{row.in_progress ? ', hasta hoy' : ''}:</strong> {series.map((key) => `${SERIES[key].toLowerCase()} ${bs(row[key])}`).join(', ')}{series.length > 1 ? `, quedó ${bs(row.total)}` : ''}</p>
    </div>
  );
}

export function Lines({ rows, total, totalLabel, before, negative = false }) {
  const show = negative ? minus : bs;
  return (
    <table className="fi-lines">
      <thead><tr><th scope="col"><span className="sr-only">Concepto</span></th><th scope="col">Este mes</th><th scope="col">{before}</th></tr></thead>
      <tbody>
        {rows.map((row) => <tr key={row.key || row.label}><th scope="row">{row.label}{row.detail && <small>{row.detail}</small>}</th><td>{show(row.value ?? row.amount)}</td><td>{bs(row.before)}</td></tr>)}
      </tbody>
      {total && <tfoot><tr><th scope="row">{totalLabel}</th><td>{show(total[0])}</td><td>{bs(total[1])}</td></tr></tfoot>}
    </table>
  );
}

// Lo que se comparte con el equipo. Solo dibuja las partes elegidas.
export default function Board({ data, trend, parts }) {
  const before = monthName(data.before.month, true);
  const { income, costs } = statement(data);
  const growth = data.in_progress ? '' : change(data.income, data.before.income);
  return (
    <div className="fi-board">
      <section className="fi-headline">
        {parts.income && <div><small>Entró</small><strong>{bs(data.income)}</strong><span>{data.orders} {data.orders === 1 ? 'venta' : 'ventas'}{growth ? `, ${growth} contra ${before}` : ''}</span></div>}
        {parts.expenses && !parts.result && <div><small>Gastos</small><strong>{bs(data.expenses)}</strong><span>{before}: {bs(data.before.expenses)}</span></div>}
        {parts.result && <div><small>Salió</small><strong>{bs(data.costs)}</strong><span>{before}: {bs(data.before.costs)}</span></div>}
        {parts.result && <div><small>Quedó</small><strong className={data.total < 0 ? 'is-bad' : ''}>{bs(data.total)}</strong><span>{data.margin_pct === null ? 'sin ingresos' : `${data.margin_pct.toLocaleString('es-BO')}% de lo que entró`}</span></div>}
      </section>
      {parts.income && <section><h3>Lo que entró</h3><Lines rows={income} total={[data.income, data.before.income]} totalLabel="Total" before={before} /></section>}
      {parts.result && <section><h3>Lo que salió</h3><Lines rows={costs} total={[data.costs, data.before.costs]} totalLabel="Total" before={before} negative /></section>}
      {parts.expenses && <section><h3>Gastos por categoría</h3>{data.expense_groups.length === 0 ? <p className="mk-muted">Sin gastos registrados.</p> : <Lines rows={data.expense_groups} total={[data.expenses, data.before.expenses]} totalLabel="Total de gastos" before={before} />}</section>}
      {parts.trend && trend && <section><h3>Últimos meses</h3><Trend months={trend} series={trendSeries(parts)} /></section>}
      {parts.notes && data.notes && <section className="is-notes"><h3>Notas</h3><p>{data.notes}</p></section>}
    </div>
  );
}
