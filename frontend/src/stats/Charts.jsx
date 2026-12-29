import { useState } from 'react';
import { bs } from '../home/homeRules';
import { monthName } from './statsRules';

const compact = (value) => (value >= 10000 ? `${Math.round(value / 1000)} mil` : value >= 1000 ? `${(value / 1000).toLocaleString('es-BO', { maximumFractionDigits: 1 })} mil` : Math.round(value));

// Ventas acumuladas día a día: este mes contra el anterior completo.
export function PaceChart({ now, before, nowLabel, beforeLabel }) {
  const [day, setDay] = useState(null);
  const days = Math.max(now.length, before.length, 2);
  const max = Math.max(1, ...now, ...before);
  const x = (i) => (i / (days - 1)) * 100;
  const y = (value) => 100 - (value / max) * 96;
  const path = (values) => values.map((value, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)} ${y(value).toFixed(2)}`).join('');
  const point = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    setDay(Math.max(0, Math.min(days - 1, Math.round(((event.clientX - box.left) / box.width) * (days - 1)))));
  };
  const step = (event) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!move) return;
    event.preventDefault();
    setDay((current) => Math.max(0, Math.min(days - 1, (current ?? now.length - 1) + move)));
  };
  return (
    <div className="st-pace">
      <p className="st-legend"><span className="is-now">{nowLabel}</span><span className="is-before">{beforeLabel}</span></p>
      <div className="st-plot">
        <span className="st-top">{compact(max)} Bs</span>
        <div
          className="st-area" role="img" tabIndex={0} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setDay(null)} onKeyDown={step} onBlur={() => setDay(null)}
          aria-label={`Ventas acumuladas. ${nowLabel}: ${bs(now[now.length - 1])}. ${beforeLabel}: ${bs(before[before.length - 1])}.`}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {[4, 52, 100].map((line) => <line key={line} x1="0" x2="100" y1={line} y2={line} className="st-grid" />)}
            <path d={path(before)} className="st-line is-before" />
            <path d={path(now)} className="st-line is-now" />
            {day !== null && <line x1={x(day)} x2={x(day)} y1="0" y2="100" className="st-cursor" />}
          </svg>
          {day === null && now.length > 0 && <i className="st-dot" style={{ left: `${x(now.length - 1)}%`, top: `${y(now[now.length - 1])}%` }} />}
          {day !== null && (
            <span className={`st-tip${x(day) > 55 ? ' is-left' : ''}`} style={{ left: `${x(day)}%` }}>
              <b>Día {day + 1}</b>
              {day < now.length && <span>{nowLabel}: {bs(now[day])}</span>}
              {day < before.length && <span>{beforeLabel}: {bs(before[day])}</span>}
            </span>
          )}
        </div>
        <p className="st-days"><span>1</span><span>{Math.round(days / 2)}</span><span>{days}</span></p>
      </div>
    </div>
  );
}

// Una columna por mes; tocarla abre ese mes.
export function MonthColumns({ history, selected, onPick }) {
  const max = Math.max(1, ...history.map((row) => row.sales));
  return (
    <div className="st-months">
      {history.map((row) => (
        <button key={row.month} type="button" className={row.month === selected ? 'is-now' : ''} onClick={() => onPick(row.month)} aria-label={`${monthName(row.month)}: ${bs(row.sales)} en ${row.orders} ventas`} title={`${monthName(row.month)}: ${bs(row.sales)} en ${row.orders} ventas`}>
          <b>{compact(row.sales)}</b>
          <span className="st-col"><i style={{ height: `${Math.max(1, (Math.max(0, row.sales) / max) * 100)}%` }} /></span>
          <small>{monthName(row.month, true)}</small>
        </button>
      ))}
    </div>
  );
}

// Barras de una sola magnitud, con el valor y su parte del total.
export function ShareBars({ rows, limit = 6, empty = 'Sin ventas en el periodo.' }) {
  if (rows.length === 0) return <p className="hm-empty">{empty}</p>;
  const shown = rows.slice(0, limit);
  const rest = rows.slice(limit);
  const list = rest.length > 0
    ? [...shown, { key: 'resto', label: `Otros ${rest.length}`, sales: rest.reduce((a, r) => a + r.sales, 0), pct: rest.reduce((a, r) => a + r.pct, 0) }]
    : shown;
  const max = Math.max(1, ...list.map((row) => row.sales));
  return (
    <dl className="hm-bars st-shares">
      {list.map((row) => (
        <div key={row.key || 'sin-dato'} className={row.key ? '' : 'is-unknown'}>
          <dt>{row.label}</dt>
          <dd><span className="hm-meter"><i style={{ width: `${(Math.max(0, row.sales) / max) * 100}%` }} /></span><b>{bs(row.sales)}</b><small>{Math.round(row.pct)}%</small></dd>
        </div>
      ))}
    </dl>
  );
}
