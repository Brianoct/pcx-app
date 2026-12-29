import { useNavigate } from 'react-router-dom';
import BoliviaSalesMap from '../BoliviaSalesMap';
import NavIcon from '../NavIcon';
import { formatCampaignDate } from '../campaignShared';
import { Funnel } from './SalesMonth';
import { bs } from './homeRules';

const KIND = { campana: 'Campaña', live: 'Live', evento: 'Evento' };
const pathOf = (item) => (item.type === 'evento' ? '/campanas' : `/campanas?c=${item.id}`);

// Inicio de Marketing: campañas, agenda, embudo y ventas por departamento.
export default function MarketingMonth({ data, today }) {
  const navigate = useNavigate();
  const { geo, agenda, campaigns, promos, funnel } = data;
  const live = campaigns.proximo_live;
  const cards = [
    { key: 'campanas', icon: 'megaphone', label: 'Campañas activas', value: campaigns.activas, detail: campaigns.borradores > 0 ? `${campaigns.borradores} en preparación` : 'nada en preparación', to: '/campanas' },
    { key: 'live', icon: 'clock', label: 'Próximo live', value: live ? formatCampaignDate(live.start_date) : 'Ninguno', detail: live ? [live.name, live.live_time].filter(Boolean).join(' · ') : 'sin fecha agendada', to: live?.id ? `/campanas?c=${live.id}` : '/campanas' },
    { key: 'cupones', icon: 'ticket', label: 'Cupones usados', value: promos.cupones_canjeados_mes, detail: `de ${promos.cupones_emitidos_mes} emitidos este mes`, to: '/promos' },
    { key: 'inversion', icon: 'wallet', label: 'Inversión del mes', value: bs(campaigns.inversion_mes_bs), detail: 'en campañas', to: '/marketing-inversion' },
    { key: 'nuevos', icon: 'users', label: 'Clientes nuevos', value: funnel.nuevos_mes, detail: 'este mes', to: '/crm' }
  ];
  const when = (item) => {
    if (item.date <= today && item.end_date && item.end_date >= today && item.end_date !== item.date) return `hasta el ${formatCampaignDate(item.end_date)}`;
    return [item.date === today ? 'hoy' : formatCampaignDate(item.date), item.time].filter(Boolean).join(' · ');
  };
  return (
    <>
      <section aria-labelledby="home-mkt">
        <h2 id="home-mkt">Marketing</h2>
        <div className="hm-cards">
          {cards.map((card) => (
            <button key={card.key} type="button" className="hm-card" onClick={() => navigate(card.to)}>
              <span className="hm-card-label"><NavIcon name={card.icon} /> {card.label}</span>
              <strong className="is-money">{card.value}</strong>
              <span className="hm-card-detail">{card.detail}</span>
            </button>
          ))}
        </div>
        <div className="hm-lists hm-gap">
          <div className="hm-list">
            <h3><NavIcon name="plan" /> Próximos 14 días <button type="button" className="stk-link" onClick={() => navigate('/campanas')}>Ver la agenda</button></h3>
            {agenda.length === 0 ? <p className="hm-empty">Nada agendado.</p> : agenda.map((item) => (
              <button key={`${item.type}-${item.id}`} type="button" className="hm-row" onClick={() => navigate(pathOf(item))}>
                <span>{KIND[item.type] || KIND.evento}: {item.title}</span>
                <small>{when(item)}</small>
              </button>
            ))}
          </div>
          <Funnel funnel={funnel} />
        </div>
      </section>
      <section>
        <BoliviaSalesMap salesByDepartment={geo.salesByDepartment} topLocations={geo.topLocations} title="Ventas del mes por departamento" />
      </section>
    </>
  );
}
