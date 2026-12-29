import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getNavLabel } from './navConfig';
import AlertsBell from './AlertsBell';
import GlobalSearch from './GlobalSearch';
import NavIcon from './NavIcon';
import { useOutbox } from './OutboxProvider';
import { useOnlineStatus } from './useOnlineStatus';
import OutboxPanel from './OutboxPanel';

function SyncStatus() {
  const isOnline = useOnlineStatus();
  const { items, pendingCount, errorCount, authPaused } = useOutbox();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (errorCount > 0) {
      setOpen(true);
    }
  }, [errorCount]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (open && !event.target.closest('.sync-status')) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const queuedCount = Array.isArray(items) ? items.length : 0;

  let chip = null;
  if (!isOnline) {
    chip = { className: 'offline', label: 'Sin conexión' };
  } else if (authPaused) {
    chip = { className: 'warning', label: 'Sesión expirada' };
  } else if (errorCount > 0) {
    chip = { className: 'error', label: `${errorCount} ${errorCount === 1 ? 'error' : 'errores'}` };
  } else if (pendingCount > 0) {
    chip = { className: 'pending', label: `Sincronizando ${pendingCount}` };
  } else if (queuedCount > 0) {
    chip = { className: 'pending', label: `${queuedCount} en cola` };
  }

  if (!chip) return null;

  return (
    <div className="sync-status">
      <button
        type="button"
        className={`sync-chip ${chip.className}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
      >
        {chip.label}
      </button>
      {open && <OutboxPanel isOnline={isOnline} authPaused={authPaused} />}
    </div>
  );
}

const todayText = () => {
  const text = new Intl.DateTimeFormat('es-BO', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  return text.charAt(0).toUpperCase() + text.slice(1);
};

function TopBar({ displayName, commission, isTopSeller, items, homeGreets, onToggleSidebar }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [searching, setSearching] = useState(false);
  const visible = useMemo(() => new Set(items.map((item) => item.to)), [items]);

  // Ctrl K (o ⌘ K) abre el buscador desde cualquier pantalla.
  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearching(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // El Inicio nuevo ya saluda en la página: la barra no lo repite.
  const isHome = pathname === '/';
  const bare = isHome && homeGreets;

  return (
    <header className={`topbar ${bare ? 'is-bare' : ''}`}>
      <button type="button" className="topbar-menu-btn" onClick={onToggleSidebar} aria-label="Mostrar u ocultar el menú" title="Mostrar u ocultar el menú">
        <NavIcon name="menu" size={20} />
      </button>
      {!bare && (isHome ? (
        <div className="topbar-greet">
          <h1 className="topbar-title">Hola, {displayName}</h1>
          <span className="topbar-greet-sub">{todayText()}</span>
        </div>
      ) : (
        <h1 className="topbar-title">{getNavLabel(pathname)}</h1>
      ))}
      <button type="button" className="topbar-search" onClick={() => setSearching(true)} aria-label="Buscar cliente, celular, N.º de pedido o sección">
        <NavIcon name="search" />
        <span className="topbar-search-text">Buscar cliente, celular, N.º de pedido o sección</span>
        <span className="topbar-search-short">Buscar cliente o N.º</span>
        <kbd>Ctrl K</kbd>
      </button>
      <div className="topbar-right">
        <SyncStatus />
        {visible.has('/cotizar') && !['/cotizar', '/whatsapp'].includes(pathname) && (
          <button type="button" className="topbar-quote" onClick={() => navigate('/cotizar')}>
            <NavIcon name="plus" /> Cotizar
          </button>
        )}
        <AlertsBell visible={visible} />
        {commission && (
          <button
            type="button"
            className="topbar-commission"
            onClick={() => navigate('/')}
            title={isTopSeller ? 'Vendedor top del mes' : 'Tu comisión de este mes'}
          >
            <span>{isTopSeller ? '★ Top vendedor' : 'Mi comisión'}</span>
            <strong>{commission}</strong>
          </button>
        )}
      </div>
      {searching && <GlobalSearch items={items} onClose={() => setSearching(false)} />}
    </header>
  );
}

export default TopBar;
