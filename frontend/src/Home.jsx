import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from './apiClient';
import { areaForRole, formatCampaignDate } from './campaignShared';
import { alsoSells } from './roleAccess';
import { waLink } from './crmRules';
import { boliviaNow, longDate } from './dayPlanRules';
import { ageText } from './historyRow';
import InstallCard from './home/InstallCard';
import MarketingMonth from './home/MarketingMonth';
import MyDay from './home/MyDay';
import SalesMonth from './home/SalesMonth';
import { nextCampaign, productionOf, todayCards } from './home/homeRules';
import NavIcon from './NavIcon';
import { COSTING_PATH, NAV_ICON_BY_PATH, allowsAny, getSearchItems, getSidebarSections } from './navConfig';
import { quotePath } from './navSearch';
import { useNavSummary } from './navSummaryContext';

const QUICK = {
  admin: ['/cotizar', '/pedidos', '/history', '/inventory', '/produccion-linea', COSTING_PATH],
  almacen: ['/pedidos', '/inventory', '/recepcion', '/envio-local', '/cotizar', '/calendario']
};
const REFRESH_MS = 60000;

const firstName = (user) => String(user?.display_name || user?.email || '').trim().split(/[\s@]/)[0] || '';

// Un dato propio del puesto. Se repite cada minuto con la app a la vista; si
// falla, queda lo último que llegó.
const useArea = (path, token) => {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!path) return undefined;
    let active = true;
    const load = () => {
      if (document.hidden) return;
      apiRequest(path, { token }).then((res) => { if (active) { setData(res); setFailed(false); } }).catch(() => { if (active) setFailed(true); });
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { active = false; clearInterval(timer); };
  }, [path, token]);
  return { data, failed };
};

function CampaignLine({ token }) {
  const navigate = useNavigate();
  const { data } = useArea('/api/campaigns', token);
  const today = boliviaNow().date;
  const next = nextCampaign(data?.campaigns || [], today);
  if (!next) return null;
  const live = next.kind === 'live';
  const isToday = next.start_date === today;
  return (
    <button type="button" className={`hm-campaign ${live && isToday ? 'is-now' : ''}`} onClick={() => navigate(`/campanas?c=${next.id}`)}>
      <NavIcon name="megaphone" size={17} />
      <span>
        <b>{live ? (isToday ? 'Live hoy' : 'Próximo live') : 'Campaña'}: {next.name}</b>
        {' · '}{live ? [!isToday && formatCampaignDate(next.start_date), next.live_time].filter(Boolean).join(' · ') || 'hoy' : (next.start_date > today ? `empieza el ${formatCampaignDate(next.start_date)}` : `hasta el ${formatCampaignDate(next.end_date)}`)}
      </span>
      <NavIcon name="chevron" size={16} />
    </button>
  );
}

// Inicio de todo el equipo: lo que pide atención hoy, el plan propio y los
// números del puesto. Las cuentas salen del mismo resumen que el menú.
export default function Home({ token, user, role, access, features }) {
  const navigate = useNavigate();
  const { summary, failed, refresh } = useNavSummary({ fresh: true });
  const area = areaForRole(role);
  const items = useMemo(() => getSearchItems(getSidebarSections(access, features)), [access, features]);
  const visible = useMemo(() => new Set(items.map((item) => item.to)), [items]);
  const quick = (QUICK[area] || []).map((path) => items.find((item) => item.to === path)).filter(Boolean);

  const sells = area === 'ventas' || alsoSells(user);
  const isSales = sells && allowsAny(access, ['cotizar', 'historial_global', 'historial_individual']);
  const seesSales = sells && allowsAny(access, ['rendimiento_global', 'rendimiento_individual', ...(features?.panel_ventas ? ['cotizar'] : [])]);
  const { data: sales } = useArea(isSales ? '/api/ventas/dashboard' : '', token);
  const marketing = useArea(area === 'marketing' && features?.panel_marketing ? '/api/marketing/dashboard' : '', token);
  const { data: overview } = useArea(area === 'produccion' ? '/api/dashboard/overview' : '', token);
  const production = productionOf(overview);

  // Una tarjeta solo aparece si la persona puede abrir esa página.
  const cards = todayCards({ summary, sales, production }).filter((card) => visible.has(card.to.split('?')[0]));
  const followups = summary?.followups?.items || (marketing.data?.seguimientos?.proximos || []).filter((c) => c.follow_up_at <= boliviaNow().date).slice(0, 5);
  const showFollowups = Boolean(summary?.followups) && visible.has('/crm') && (sells || followups.length > 0);
  const today = boliviaNow().date;
  const openQuote = (row) => { const path = quotePath(row, visible); if (path) navigate(path); };

  const lists = [
    summary?.orders && {
      key: 'waiting', icon: 'clock', label: 'Pedidos que más esperan', empty: 'No hay pedidos por preparar.', rows: summary.orders.waiting,
      detail: (row) => ageText(row.waiting_since), late: (row) => row.late, open: (row) => navigate(`/pedidos?n=${row.id}`)
    },
    summary?.review?.count > 0 && {
      key: 'review', icon: 'flag', label: 'Marcados para revisar', rows: summary.review.items,
      detail: (row) => row.review_flag_note || ageText(row.review_flag_at), late: () => false, open: openQuote
    }
  ].filter(Boolean);

  return (
    <div className="hm">
      <header>
        <h1>Hola, {firstName(user)}</h1>
        <p>{longDate(today)}</p>
      </header>
      <InstallCard />
      {allowsAny(access, ['campanas_live', 'admin']) && <CampaignLine token={token} />}

      {!summary && (failed ? (
        <p className="hm-status" role="status">No se pudo cargar lo de hoy. <button type="button" onClick={() => refresh({ force: true })}>Reintentar</button></p>
      ) : <p className="hm-status" role="status">Cargando lo de hoy…</p>)}

      {cards.length > 0 && (
        <section aria-labelledby="home-today">
          <h2 id="home-today">Para hoy</h2>
          <div className="hm-cards">
            {cards.map((card) => (
              <button key={card.key} type="button" className={`hm-card ${card.urgent ? 'is-urgent' : ''}`} onClick={() => navigate(card.to)}>
                <span className="hm-card-label"><NavIcon name={card.icon} /> {card.label}</span>
                <strong>{card.value}</strong>
                <span className="hm-card-detail">{card.detail}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="hm-lists">
          {allowsAny(access, ['calendario', 'admin']) && <MyDay token={token} user={user} />}
          {(showFollowups || (area === 'marketing' && followups.length > 0)) && (
            <div className="hm-list">
              <h3><NavIcon name="clock" /> Seguimientos {summary?.followups && <button type="button" className="stk-link" onClick={() => navigate('/crm?ver=hoy')}>Ver todos</button>}</h3>
              {followups.length === 0 ? <p className="hm-empty">Ningún cliente por contactar hoy.</p> : followups.map((row) => (
                <div key={row.id} className="hm-row is-split">
                  <button type="button" onClick={() => navigate(`/crm?ficha=${row.id}`)} title="Abrir la ficha">
                    <span>{row.name}</span>
                    <small className={row.follow_up_at < today ? 'is-late' : ''}>{row.follow_up_at < today ? formatCampaignDate(row.follow_up_at) : 'hoy'}</small>
                    {row.follow_up_note && <em>{row.follow_up_note}</em>}
                  </button>
                  {waLink(row.phone) && <a href={waLink(row.phone)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp a ${row.name}`} title="Abrir WhatsApp"><NavIcon name="chat" size={17} /></a>}
                </div>
              ))}
            </div>
          )}
          {lists.map((list) => (
            <div key={list.key} className="hm-list">
              <h3><NavIcon name={list.icon} /> {list.label}</h3>
              {list.rows.length === 0 ? <p className="hm-empty">{list.empty}</p> : list.rows.map((row) => (
                <button key={row.id} type="button" className="hm-row" onClick={() => list.open(row)}>
                  <span>#{row.id} {row.customer_name || 'Sin nombre'}</span>
                  <small className={list.late(row) ? 'is-late' : ''}>{list.detail(row)}</small>
                </button>
              ))}
            </div>
          ))}
          {production && (
            <div className="hm-list">
              <h3><NavIcon name="factory" /> Lotes por etapa <button type="button" className="stk-link" onClick={() => navigate('/produccion-linea')}>Ver la planta</button></h3>
              {production.stages.length === 0 ? <p className="hm-empty">No hay lotes en la planta.</p> : (
                <dl className="hm-bars">
                  {production.stages.map((stage) => (
                    <div key={stage.key}>
                      <dt>{stage.label}</dt>
                      <dd>
                        <span className="hm-meter"><i style={{ width: `${(stage.count / Math.max(...production.stages.map((s) => s.count))) * 100}%` }} /></span>
                        <b>{stage.count}{stage.stuck > 0 && <em title="Sin moverse en 48 horas"> · {stage.stuck} parados</em>}</b>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          )}
        </div>
      </section>

      {quick.length > 0 && (
        <section aria-labelledby="home-quick">
          <h2 id="home-quick">Accesos rápidos</h2>
          <div className="hm-quick">
            {quick.map((item) => (
              <button key={item.to} type="button" onClick={() => navigate(item.to)}>
                <NavIcon name={item.to === COSTING_PATH ? 'calculator' : NAV_ICON_BY_PATH[item.to]} /> {item.label}
              </button>
            ))}
          </div>
        </section>
      )}

      {seesSales && <SalesMonth token={token} user={user} panel={features?.panel_ventas ? sales : null} />}
      {marketing.data ? <MarketingMonth data={marketing.data} today={today} /> : marketing.failed && <p className="hm-status">No se pudieron cargar los datos de Marketing.</p>}
    </div>
  );
}
