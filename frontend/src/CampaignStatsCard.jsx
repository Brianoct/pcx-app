import { useEffect, useState } from 'react';
import { apiRequest } from './apiClient';

// Resultado de Black Friday y Cyber Monday 2026, comparado con los 4 días
// anteriores. Los datos vienen de /api/admin/campaign-stats.
const formatBs = (value) => `${Number(value || 0).toLocaleString('es-BO', { maximumFractionDigits: 0 })} Bs`;
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const dayLabel = (iso) => {
  const date = new Date(`${iso}T12:00:00Z`);
  return `${DIAS[date.getUTCDay()]} ${date.getUTCDate()}`;
};
const versus = (value, base) => {
  if (!base) return '';
  const pct = Math.round(((value - base) / base) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}% frente a los 4 días anteriores`;
};

export default function CampaignStatsCard({ token }) {
  const [state, setState] = useState({ loading: true, data: null, error: '' });

  useEffect(() => {
    let alive = true;
    apiRequest('/api/admin/campaign-stats', { token })
      .then((data) => { if (alive) setState({ loading: false, data, error: '' }); })
      .catch((err) => { if (alive) setState({ loading: false, data: null, error: err.message || 'No se pudo cargar' }); });
    return () => { alive = false; };
  }, [token]);

  const periods = state.data?.periods || [];
  const base = periods.find((p) => p.key === 'antes');
  const campaigns = periods.filter((p) => p.key !== 'antes');

  return (
    <section className="card dashboard-card ls-card cs-card">
      <div className="dashboard-card-head">
        <h3>🏷️ Black Friday y Cyber Monday</h3>
      </div>

      {state.loading ? (
        <p className="dashboard-muted">Calculando el resultado de las campañas…</p>
      ) : state.error ? (
        <p className="dashboard-muted">{state.error}</p>
      ) : (
        <>
          <div className="ls-tiles">
            {[...campaigns, base].filter(Boolean).map((period) => (
              <div key={period.key} className={`ls-tile cs-tile cs-tile--${period.key}`}>
                <span className="ls-tile-name">{period.name}</span>
                <strong className="ls-tile-value">{period.sales} {period.sales === 1 ? 'venta' : 'ventas'}</strong>
                <span className="cs-revenue">{formatBs(period.revenue)}</span>
                <span className="ls-tile-detail">{period.label}</span>
                {period.key !== 'antes' && base && (
                  <span className="ls-tile-detail">{versus(period.revenue, base.revenue) || 'Sin ventas en los 4 días anteriores'}</span>
                )}
                <ul className="ls-top">
                  <li>Ticket promedio <em>{formatBs(period.avg_ticket)}</em></li>
                  <li>Unidades vendidas <em>{period.units}</em></li>
                  <li>Cotizaciones creadas <em>{period.quotes}</em></li>
                  <li>Cerradas <em>{period.close_rate_pct}%</em></li>
                  <li>Ventas con descuento <em>{period.discounted_sales} de {period.sales}</em></li>
                  <li>Descuento otorgado <em>{formatBs(period.discount)}</em></li>
                </ul>
              </div>
            ))}
          </div>

          <div className="cs-split">
            {campaigns.map((period) => (
              <div key={period.key} className="ls-table-wrap">
                <table className="ls-table">
                  <thead>
                    <tr><th>{period.name}</th><th>Ventas</th><th>Ingresos</th></tr>
                  </thead>
                  <tbody>
                    {period.days.map((day) => (
                      <tr key={day.day}>
                        <td>{dayLabel(day.day)}</td>
                        <td>{day.sales}</td>
                        <td>{formatBs(day.revenue)}</td>
                      </tr>
                    ))}
                    {period.sellers.map((seller) => (
                      <tr key={seller.vendor} className="cs-seller">
                        <td>{seller.vendor}</td>
                        <td>{seller.sales}</td>
                        <td>{formatBs(seller.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
          <p className="dashboard-muted cs-note">
            Cuenta las cotizaciones creadas en esas fechas que quedaron confirmadas, pagadas, embaladas o enviadas. Arriba por día, abajo por vendedor.
          </p>
        </>
      )}
    </section>
  );
}
