import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import { SandboxBanner } from './SandboxControls';
import { isSandboxActive } from './sandbox';
import SiteQuoteAlert from './SiteQuoteAlert';
import BottomNav from './BottomNav';
import NavSummaryProvider from './NavSummaryProvider';
import { getSearchItems, getSidebarSections, usesNewHome } from './navConfig';
import './shell.css';
import './stock.css';
import './crm.css';

const DESKTOP_QUERY = '(min-width: 1024px)';
const money = new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function AppShell({ access, displayName, roleName, features, currentCommission, isTopSeller, onLogout, children }) {
  // Mobile: off-canvas drawer. Desktop: persistent, hideable for full-width work.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarHidden, setSidebarHidden] = useState(
    () => localStorage.getItem('sidebar_hidden') === '1'
  );
  const location = useLocation();
  const sections = useMemo(() => getSidebarSections(access, features), [access, features]);
  const items = useMemo(() => getSearchItems(sections), [sections]);
  // Marketing no cobra comisión: el monto en cero solo confunde. Admin lo
  // conserva porque sigue su propia comisión desde ahí.
  const commission = String(roleName || '').trim().toLowerCase().startsWith('marketing')
    ? '' : `${money.format(currentCommission || 0)} Bs`;

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname, location.search]);

  const toggleSidebar = () => {
    if (window.matchMedia(DESKTOP_QUERY).matches) {
      setSidebarHidden((prev) => {
        localStorage.setItem('sidebar_hidden', prev ? '0' : '1');
        return !prev;
      });
    } else {
      setDrawerOpen((prev) => !prev);
    }
  };

  return (
    <NavSummaryProvider>
      <div className={`app-shell ${drawerOpen ? 'drawer-open' : ''} ${sidebarHidden ? 'sidebar-hidden' : ''} ${isSandboxActive() ? 'sandbox-active' : ''}`}>
        {drawerOpen && <div className="sidebar-overlay" onClick={() => setDrawerOpen(false)} />}
        <Sidebar
          sections={sections}
          displayName={displayName}
          roleName={roleName}
          commission={commission}
          onLogout={onLogout}
          onNavigate={() => setDrawerOpen(false)}
        />
        <div className="shell-main">
          <SandboxBanner />
          <SiteQuoteAlert access={access} />
          <TopBar
            displayName={displayName}
            commission={commission}
            isTopSeller={isTopSeller}
            items={items}
            homeGreets={usesNewHome(access, roleName)}
            onToggleSidebar={toggleSidebar}
          />
          <main className="shell-content">
            {children}
          </main>
          <BottomNav items={items} menuOpen={drawerOpen} onMore={() => setDrawerOpen((prev) => !prev)} />
        </div>
      </div>
    </NavSummaryProvider>
  );
}

export default AppShell;
