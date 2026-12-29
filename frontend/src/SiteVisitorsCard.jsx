import { useEffect, useState } from 'react';
import { apiRequest } from './apiClient';
import { looksAutomated } from './siteVisitors';

// Visitantes del sitio público: cuántos entran, de dónde llegan y en qué
// paso del pedido se quedan. Datos de /api/admin/site-stats.
const SOURCE_LABEL = { tiktok: 'TikTok', facebook: 'Facebook', instagram: 'Instagram', google: 'Google', whatsapp: 'WhatsApp', otro: 'Otro sitio', directo: 'Directo' };
const LINE_LABEL = { acero: 'Acero · taller', armonia: 'Armonía · casa u oficina' };
const PERIODS = [7, 14, 30];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const dayLabel = (iso) => {
  const date = new Date(`${iso}T12:00:00Z`);
  return `${DIAS[date.getUTCDay()]} ${date.getUTCDate()}`;
};
const formatBs = (value) => `${Number(value || 0).toLocaleString('es-BO', { maximumFractionDigits: 0 })} Bs`;
// Nombre del país en español a partir de su código (BO → Bolivia).
const countryName = (code) => {
  try { return new Intl.DisplayNames(['es'], { type: 'region' }).of(code) || code; } catch { return code; }
};
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
// Para mostrar: una parte chica pero real no se lee como «0%».
const pctText = (part, whole) => {
  const value = pct(part, whole);
  if (value === 0 && part > 0) return '<1%';
  if (value === 100 && part < whole) return '>99%';
  return `${value}%`;
};

export default function SiteVisitorsCard({ token }) {
  const [days, setDays] = useState(14);
  const [result, setResult] = useState(null);
  // Por defecto no se cuentan los visitantes ubicados en otro país.
  const [scope, setScope] = useState('bolivia');

  useEffect(() => {
    let alive = true;
    // El cálculo puede tardar con muchas visitas: se espera más que lo normal
    // y no se reintenta (cada reintento volvía a lanzar el cálculo entero).
    apiRequest(`/api/admin/site-stats?days=${days}&scope=${scope}`, { token, timeoutMs: 60000, retries: 0 })
      .then((data) => { if (alive) setResult({ days, scope, data }); })
      .catch((err) => { if (alive) setResult({ days, scope, error: err.message || 'No se pudo cargar' }); });
    return () => { alive = false; };
  }, [token, days, scope]);

  const loading = !result || result.days !== days || result.scope !== scope;
  const data = !loading ? result.data : null;
  const error = !loading ? result.error : '';
  const maxDay = data ? Math.max(1, ...data.daily.map((d) => d.visitors)) : 1;
  const top = data?.funnel?.[0]?.visitors || 0;
  const located = data?.places ? data.places.bolivia_visitors + data.places.abroad_visitors + data.places.unknown_visitors : 0;

  return (
    <section className="card dashboard-card ls-card sv-card">
      <div className="dashboard-card-head">
        <h3>🌐 Visitantes del sitio</h3>
        <div className="sv-periods" role="group" aria-label="Periodo">
          {PERIODS.map((p) => (
            <button key={p} type="button" className={`sv-period ${p === days ? 'is-active' : ''}`} aria-pressed={p === days} onClick={() => setDays(p)}>
              {p} días
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="dashboard-muted">Calculando las visitas…</p>
      ) : error ? (
        <p className="dashboard-muted">{error}</p>
      ) : top === 0 ? (
        <p className="dashboard-muted">Todavía no hay visitas registradas en este periodo. El conteo empezó cuando se publicó esta tarjeta.</p>
      ) : (
        <>
          <div className="ls-tiles">
            <div className="ls-tile">
              <span className="ls-tile-name">Visitantes</span>
              <strong className="ls-tile-value">{data.visitors}</strong>
              <span className="ls-tile-detail">personas distintas en {data.days} días{data.scope === 'bolivia' ? ', sin contar otros países' : ', todos los países'}</span>
            </div>
            <div className="ls-tile">
              <span className="ls-tile-name">Pedidos enviados por la web</span>
              <strong className="ls-tile-value">{data.orders}</strong>
              <span className="ls-tile-detail">{formatBs(data.orders_total)} referenciales · {data.orders_units} unidades</span>
            </div>
            <div className="ls-tile">
              <span className="ls-tile-name">De visitante a pedido</span>
              <strong className="ls-tile-value">{pctText(data.funnel[4].visitors, top)}</strong>
              <span className="ls-tile-detail">{data.funnel[4].visitors} de {top} enviaron un pedido</span>
            </div>
            <div className="ls-tile">
              <span className="ls-tile-name">Pidieron un asesor</span>
              <strong className="ls-tile-value">{data.assisted}</strong>
              <span className="ls-tile-detail">tocaron un botón de WhatsApp</span>
            </div>
          </div>

          <div className="sv-grid">
            <div>
              <h4 className="sv-title">Embudo del pedido</h4>
              <ol className="sv-funnel">
                {data.funnel.map((step, i) => (
                  <li key={step.key}>
                    <div className="sv-funnel-row">
                      <span>{i + 1}. {step.label}</span>
                      <strong>{step.visitors} <em>{pctText(step.visitors, top)}</em></strong>
                    </div>
                    <div className="sv-bar"><span style={{ width: `${Math.max(step.visitors > 0 ? 2 : 0, pct(step.visitors, top))}%` }} /></div>
                    {i > 0 && data.funnel[i - 1].visitors > 0 && (
                      <small>Se pierde {pctText(data.funnel[i - 1].visitors - step.visitors, data.funnel[i - 1].visitors)} respecto al paso anterior</small>
                    )}
                  </li>
                ))}
              </ol>
            </div>

            <div>
              <h4 className="sv-title">De dónde llegan</h4>
              <ul className="sv-list">
                {data.sources.map((s) => (
                  <li key={s.source}>
                    <div className="sv-funnel-row"><span>{SOURCE_LABEL[s.source] || s.source}</span><strong>{s.visitors} <em>{pctText(s.visitors, top)}</em></strong></div>
                    <div className="sv-bar is-soft"><span style={{ width: `${pct(s.visitors, top)}%` }} /></div>
                  </li>
                ))}
              </ul>
              <h4 className="sv-title">Dispositivo</h4>
              <p className="sv-inline">
                {data.devices.map((d) => `${d.device === 'celular' ? 'Celular' : d.device === 'computadora' ? 'Computadora' : 'Sin dato'} ${pct(d.visitors, top)}%`).join(' · ')}
              </p>
            </div>
          </div>

          <div className="sv-grid">
            <div>
              <h4 className="sv-title">Acero frente a Armonía</h4>
              <div className="ls-table-wrap">
                <table className="ls-table">
                  <thead><tr><th>Línea</th><th>La eligieron</th><th>Agregaron</th><th>Enviaron</th></tr></thead>
                  <tbody>
                    {data.lines.map((l) => (
                      <tr key={l.line}><td>{LINE_LABEL[l.line]}</td><td>{l.chose}</td><td>{l.added}</td><td>{l.sent}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h4 className="sv-title">Productos más agregados</h4>
              {data.products.length === 0 ? (
                <p className="dashboard-muted">Nadie agregó productos en este periodo.</p>
              ) : (
                <ol className="sv-products">
                  {data.products.map((p) => (
                    <li key={p.sku}><span>{p.name}</span><em>{p.adds} {p.adds === 1 ? 'vez' : 'veces'}</em></li>
                  ))}
                </ol>
              )}
            </div>
          </div>

          {data.places && (data.places.bolivia_visitors + data.places.abroad_visitors + data.places.unknown_visitors) > 0 && (
            <div className="sv-grid">
              <div>
                <h4 className="sv-title">Desde Bolivia · {data.places.bolivia_visitors} visitantes ({pct(data.places.bolivia_visitors, located)}%)</h4>
                {data.places.departments.length === 0 ? (
                  <p className="dashboard-muted">Sin visitas desde Bolivia en este periodo.</p>
                ) : (
                  <ul className="sv-list">
                    {data.places.departments.map((d) => (
                      <li key={d.department}>
                        <div className="sv-funnel-row"><span>{d.department}</span><strong>{d.visitors} <em>{pct(d.visitors, data.places.bolivia_visitors)}%</em></strong></div>
                        <div className="sv-bar is-soft"><span style={{ width: `${pct(d.visitors, data.places.bolivia_visitors)}%` }} /></div>
                      </li>
                    ))}
                  </ul>
                )}
                {data.places.cities.length > 0 && (
                  <p className="sv-inline sv-cities">
                    <strong>Ciudades:</strong> {data.places.cities.map((c) => `${c.city} ${c.visitors}`).join(' · ')}
                  </p>
                )}
              </div>
              <div>
                <h4 className="sv-title">Fuera de Bolivia · {data.places.abroad_visitors} visitantes ({pct(data.places.abroad_visitors, located)}%)</h4>
                {data.places.abroad_visitors > 0 && (
                  <p className="sv-inline sv-cities">
                    {scope === 'bolivia' ? 'No están contados en los números de arriba. ' : 'Están contados en los números de arriba. '}
                    <button type="button" className="sv-link" onClick={() => setScope(scope === 'bolivia' ? 'all' : 'bolivia')}>
                      {scope === 'bolivia' ? 'Incluirlos' : 'Dejarlos fuera'}
                    </button>
                  </p>
                )}
                {data.places.countries.length === 0 ? (
                  <p className="dashboard-muted">Sin visitas desde otros países en este periodo.</p>
                ) : (
                  <ul className="sv-list">
                    {data.places.countries.map((c) => (
                      <li key={c.country}>
                        <div className="sv-funnel-row"><span>{countryName(c.country)}</span><strong>{c.visitors} <em>{pct(c.visitors, data.places.abroad_visitors)}%</em></strong></div>
                        <div className="sv-bar is-soft"><span style={{ width: `${pct(c.visitors, data.places.abroad_visitors)}%` }} /></div>
                        {Number.isFinite(c.engaged) && (
                          <p className={`sv-origin ${looksAutomated(c) ? 'is-bot' : ''}`}>
                            {pct(c.direct, c.visitors)}% sin origen · {pct(c.desktop, c.visitors)}% en computadora · {c.engaged === 0 ? 'nadie avanzó en el pedido' : `${c.engaged} ${c.engaged === 1 ? 'avanzó' : 'avanzaron'} en el pedido`}
                            {looksAutomated(c) && <strong> · Parece tráfico automático</strong>}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {data.places.unknown_visitors > 0 && (
                  <p className="sv-inline sv-cities">Sin ubicación: {data.places.unknown_visitors}.</p>
                )}
              </div>
            </div>
          )}

          <div>
            <h4 className="sv-title">Visitantes por día</h4>
            <div className="sv-days" role="img" aria-label={`Visitantes por día en los últimos ${data.days} días`}>
              {data.daily.map((d) => (
                <div key={d.day} className="sv-day" title={`${dayLabel(d.day)}: ${d.visitors} visitantes`}>
                  <span className="sv-day-count">{d.visitors > 0 ? d.visitors : ''}</span>
                  <span className="sv-day-bar" style={{ height: `${Math.round((d.visitors / maxDay) * 100)}%` }} />
                  <span className="sv-day-label">{dayLabel(d.day)}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="dashboard-muted sv-note">
            Cuenta personas distintas por navegador, sin datos personales. La ubicación es aproximada, estimada por la conexión: el país y el departamento son confiables, la ciudad menos. No incluye al equipo con sesión en la app. Los pedidos son los enviados a WhatsApp desde la web: que se conviertan en venta depende de Ventas.
          </p>
        </>
      )}
    </section>
  );
}
