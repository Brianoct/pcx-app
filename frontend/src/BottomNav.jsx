import { NavLink } from 'react-router-dom';
import NavIcon from './NavIcon';
import { NAV_ICON_BY_PATH } from './navConfig';
import { badgeText, badgeTitle, navBadge, phoneTabs } from './navSearch';
import { useNavSummary } from './navSummaryContext';

// Barra fija del celular. Ocupa su propio espacio abajo: no tapa la página.
export default function BottomNav({ items, menuOpen, onMore }) {
  const { summary } = useNavSummary();
  const tabs = [{ to: '/', label: 'Inicio' }, ...phoneTabs(items)];
  return (
    <nav className="bottom-nav" aria-label="Secciones principales">
      {tabs.map((tab) => {
        const count = navBadge(tab.to, summary);
        return (
          <NavLink key={tab.to} to={tab.to} end={tab.to === '/'} className={({ isActive }) => `bottom-nav-item ${isActive ? 'active' : ''}`}>
            <span className="bottom-nav-icon">
              <NavIcon name={NAV_ICON_BY_PATH[tab.to]} size={20} />
              {count > 0 && <span className="nav-count" title={badgeTitle(tab.to, count)}>{badgeText(count)}</span>}
            </span>
            {tab.label}
          </NavLink>
        );
      })}
      <button type="button" className="bottom-nav-item" aria-expanded={menuOpen} onClick={onMore}>
        <span className="bottom-nav-icon"><NavIcon name="menu" size={20} /></span>
        Más
      </button>
    </nav>
  );
}
