import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { areaForRole } from './campaignShared';
import { ageText } from './historyRow';
import NavIcon from './NavIcon';
import { COSTING_PATH, NAV_ICON_BY_PATH, getSearchItems, getSidebarSections } from './navConfig';
import { quotePath } from './navSearch';
import { useNavSummary } from './navSummaryContext';

const QUICK = ['/cotizar', '/pedidos', '/history', '/inventory', '/produccion-kanban', COSTING_PATH];
const QUICK_STORE = ['/pedidos', '/inventory', '/recepcion', '/envio-local', '/cotizar', '/calendario'];

const firstName = (user) => String(user?.display_name || user?.email || '').trim().split(/[\s@]/)[0] || '';
const todayText = () => {
  const text = new Intl.DateTimeFormat('es-BO', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// Tarjetas de «Para hoy»: solo las que el servidor manda para esta persona.
const todayCards = (summary) => {
  const { orders, web, stock } = summary;
  return [
    orders && {
      key: 'prep', icon: 'package', label: 'Por preparar', value: orders.prep, to: '/pedidos?etapa=prep', urgent: orders.late > 0,
      detail: orders.late > 0 ? `${orders.late} con más de 24 h` : orders.prep > 0 ? 'todos de las últimas 24 h' : 'al día'
    },
    orders && {
      key: 'ship', icon: 'truck', label: 'Por enviar', value: orders.ship, to: '/pedidos?etapa=ship',
      detail: orders.packages > 0 ? `${orders.packages} ${orders.packages === 1 ? 'bulto' : 'bultos'}` : orders.ship > 0 ? 'ya embalados' : 'al día'
    },
    web && {
      key: 'web', icon: 'globe', label: 'Pedidos web', value: web.count, to: '/history?ver=web', urgent: web.count > 0,
      detail: web.count > 0 ? 'sin cerrar · 48 h' : 'al día'
    },
    stock && {
      key: 'stock', icon: 'alert', label: 'Stock bajo', value: stock.count, to: '/inventory?ver=bajo',
      detail: stock.count === 1 ? 'producto' : 'productos'
    }
  ].filter(Boolean);
};

// Inicio de Admin y Almacén: lo que pide atención hoy, con un toque a cada
// lista. Las cuentas salen del mismo resumen que el menú y la campana.
export default function Home({ user, role, access, features }) {
  const navigate = useNavigate();
  const { summary, failed, refresh } = useNavSummary({ fresh: true });
  const isStore = areaForRole(role) === 'almacen';
  const items = useMemo(() => getSearchItems(getSidebarSections(access, features)), [access, features]);
  const visible = useMemo(() => new Set(items.map((item) => item.to)), [items]);
  const quick = (isStore ? QUICK_STORE : QUICK).map((path) => items.find((item) => item.to === path)).filter(Boolean);
  const cards = summary ? todayCards(summary) : [];

  const lists = summary ? [
    summary.orders && {
      key: 'waiting', icon: 'clock', label: 'Pedidos que más esperan', empty: 'No hay pedidos por preparar.', rows: summary.orders.waiting,
      detail: (row) => ageText(row.waiting_since), late: (row) => row.late,
      to: (row) => `/pedidos?n=${row.id}`
    },
    summary.review && {
      key: 'review', icon: 'flag', label: 'Marcados para revisar', empty: 'Nada marcado para revisar.', rows: summary.review.items,
      detail: (row) => row.review_flag_note || ageText(row.review_flag_at), late: () => false,
      to: (row) => quotePath(row, visible)
    }
  ].filter(Boolean) : [];

  const attention = lists.length > 0 && (
    <section key="attention" aria-labelledby="home-attention">
      <h2 id="home-attention">Atención</h2>
      <div className="hm-lists">
        {lists.map((list) => (
          <div key={list.key} className="hm-list">
            <h3><NavIcon name={list.icon} /> {list.label}</h3>
            {list.rows.length === 0 ? <p className="hm-empty">{list.empty}</p> : list.rows.map((row) => (
              <button key={row.id} type="button" className="hm-row" onClick={() => { const path = list.to(row); if (path) navigate(path); }}>
                <span>#{row.id} {row.customer_name || 'Sin nombre'}</span>
                <small className={list.late(row) ? 'is-late' : ''}>{list.detail(row)}</small>
              </button>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
  const shortcuts = quick.length > 0 && (
    <section key="quick" aria-labelledby="home-quick">
      <h2 id="home-quick">Accesos rápidos</h2>
      <div className="hm-quick">
        {quick.map((item) => (
          <button key={item.to} type="button" onClick={() => navigate(item.to)}>
            <NavIcon name={item.to === COSTING_PATH ? 'calculator' : NAV_ICON_BY_PATH[item.to]} /> {item.label}
          </button>
        ))}
      </div>
    </section>
  );

  return (
    <div className="hm">
      <header>
        <h1>Hola, {firstName(user)}</h1>
        <p>{todayText()}</p>
      </header>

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

      {/* Almacén ve primero los pedidos; Admin, sus accesos. */}
      {isStore ? [attention, shortcuts] : [shortcuts, attention]}
    </div>
  );
}
