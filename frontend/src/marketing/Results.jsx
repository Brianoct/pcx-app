import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import { money, rangeText, shortDate } from './marketingRules';
import '../crm.css';
import '../admin/admin.css';
import './marketing.css';

const signed = (value) => `${value >= 0 ? '+' : '−'}${money(Math.abs(value))}`;

// Resultados: qué campañas movieron ventas y cuánto costó cada una.
export default function Results({ token }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiRequest('/api/campaigns/investment', { token }).then(setData).catch((err) => { setData({ items: [], totals: null }); setError(err.message || 'No se pudo cargar'); });
  }, [token]);
  if (!data) return <div className="mk-page"><p className="ad-loading">Cargando resultados…</p></div>;
  const measured = data.items.filter((item) => item.phase === 'en_curso' || item.phase === 'terminada');
  const coming = data.items.filter((item) => !measured.includes(item) && item.invested > 0);
  const { totals } = data;
  return (
    <div className="mk-page">
      {error && <p className="ad-note is-warn">{error}</p>}
      {totals && totals.invested > 0 && (
        <section className="mk-card">
          <dl className="mk-money" style={{ marginBottom: 0 }}>
            <div><dt>Invertido</dt><dd>{money(totals.invested)}</dd></div>
            <div><dt>Ventas sobre lo normal</dt><dd className={totals.extra_sales >= 0 ? 'is-good' : 'is-bad'}>{signed(totals.extra_sales)}</dd></div>
            <div><dt>Por cada Bs invertido</dt><dd>{totals.multiple.toLocaleString('es-BO')} Bs</dd></div>
          </dl>
          <p className="mk-muted">Lo normal es el promedio diario de los 30 días antes de cada campaña. Compara ventas, no ganancia.</p>
        </section>
      )}
      {measured.length === 0 && <p className="mk-muted">Aquí se compara cada campaña con un mes normal, desde su primer día.</p>}
      <ul className="mk-results">
        {measured.map((item) => (
          <li key={item.id}>
            <button type="button" className="mk-result" onClick={() => navigate(`/campanas?c=${item.id}`)}>
              <strong>{item.name}</strong>
              <b className={item.extra_sales >= 0 ? 'is-good' : 'is-bad'}>{signed(item.extra_sales)}</b>
              <small>{item.kind === 'live' ? `${shortDate(item.start_date)}, 3 días` : rangeText(item.start_date, item.end_date)}{item.phase === 'en_curso' ? ', en curso' : ''}. Vendió {money(item.window_sales)}, lo normal {money(item.baseline_sales)}</small>
              <small>{item.invested > 0 ? `costó ${money(item.invested)}` : 'sin costos'}</small>
            </button>
          </li>
        ))}
      </ul>
      {coming.length > 0 && <><h3 style={{ margin: '20px 0 8px' }}>Ya con inversión, por empezar</h3><ul className="mk-results">{coming.map((item) => <li key={item.id}><button type="button" className="mk-result" onClick={() => navigate(`/campanas?c=${item.id}`)}><strong>{item.name}</strong><b>{money(item.invested)}</b><small>{rangeText(item.start_date, item.end_date)}</small><small>invertido</small></button></li>)}</ul></>}
    </div>
  );
}
