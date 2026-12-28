import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import { SandboxBanner } from './SandboxControls';
import { isSandboxActive } from './sandbox';
import SiteQuoteAlert from './SiteQuoteAlert';

const DESKTOP_QUERY = '(min-width: 1024px)';

function AppShell({ access, displayName, roleName, features, currentCommission, isTopSeller, onLogout, children }) {
  // Mobile: off-canvas drawer. Desktop: persistent, hideable for full-width work.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarHidden, setSidebarHidden] = useState(
    () => localStorage.getItem('sidebar_hidden') === '1'
  );
  const location = useLocation();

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
    <div className={`app-shell ${drawerOpen ? 'drawer-open' : ''} ${sidebarHidden ? 'sidebar-hidden' : ''} ${isSandboxActive() ? 'sandbox-active' : ''}`}>
      {drawerOpen && <div className="sidebar-overlay" onClick={() => setDrawerOpen(false)} />}
      <Sidebar
        access={access}
        displayName={displayName}
        roleName={roleName}
        features={features}
        onLogout={onLogout}
        onNavigate={() => setDrawerOpen(false)}
      />
      <div className="shell-main">
        <SandboxBanner />
        <SiteQuoteAlert access={access} />
        <TopBar
          displayName={displayName}
          roleName={roleName}
          currentCommission={currentCommission}
          isTopSeller={isTopSeller}
          onToggleSidebar={toggleSidebar}
        />
        <main className="shell-content">
          {children}
        </main>
      </div>
    </div>
  );
}

export default AppShell;
