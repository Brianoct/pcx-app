import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import logo from './assets/PCX.png';
import { askInstall, setInstallLater, useInstall } from './installApp';
import NavIcon from './NavIcon';
import { NAV_ICON_BY_PATH } from './navConfig';
import { badgeText, badgeTitle, isShortMenu, navBadge } from './navSearch';
import { useNavSummary } from './navSummaryContext';
import { canUseSandbox, isSandboxActive, setSandboxActive } from './sandbox';

function UserMenu({ displayName, roleName, commission, onLogout, onNavigate }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { kind: installable } = useInstall();
  const root = useRef(null);
  const button = useRef(null);
  const initial = String(displayName || '?').trim().charAt(0).toUpperCase();

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Sin la ventana del navegador, los pasos se explican en Inicio.
  const install = async () => {
    setOpen(false);
    if (await askInstall()) return;
    setInstallLater(false);
    onNavigate?.();
    navigate('/');
  };

  return (
    <div className="sidebar-footer" ref={root}>
      {commission && (
        <button type="button" className="sidebar-commission" onClick={() => { onNavigate?.(); navigate('/mi-comision'); }}>
          <span>Mi comisión</span><strong>{commission}</strong><NavIcon name="chevron" size={16} />
        </button>
      )}
      {open && (
        <div className="sidebar-user-menu">
          <button type="button" onClick={() => { setOpen(false); onNavigate?.(); navigate('/perfil'); }}>
            <NavIcon name="user" /> Perfil
          </button>
          {canUseSandbox(roleName) && !isSandboxActive() && (
            <button type="button" onClick={() => setSandboxActive(true)} title="Modo de práctica: una copia con datos ficticios, sin tocar el negocio real.">
              <NavIcon name="flask" /> Entrar a sandbox
            </button>
          )}
          {installable && <button type="button" onClick={install}><NavIcon name="plus" /> Instalar la app</button>}
          <button type="button" onClick={onLogout}><NavIcon name="logout" /> Cerrar sesión</button>
        </div>
      )}
      <button type="button" ref={button} className="sidebar-user" aria-expanded={open} onClick={() => setOpen((prev) => !prev)}>
        <span className="sidebar-user-avatar" aria-hidden="true">{initial}</span>
        <span className="sidebar-user-info">
          <strong>{displayName}</strong>
          {roleName && <small>{roleName}</small>}
        </span>
        <NavIcon name="updown" size={16} />
      </button>
    </div>
  );
}

function Sidebar({ sections, displayName, roleName, commission, onLogout, onNavigate }) {
  const { pathname } = useLocation();
  const { summary } = useNavSummary();
  const groups = sections.filter((section) => !section.daily);
  const daily = sections.find((section) => section.daily);
  const short = isShortMenu(sections);
  const activeGroup = groups.find((group) => group.items.some((item) => item.to === pathname))?.key || '';

  // Menú corto: todo abierto. Menú largo: un grupo abierto a la vez, y al
  // entrar a una sección se abre el suyo.
  const [openGroup, setOpenGroup] = useState(activeGroup);
  const [closed, setClosed] = useState([]);
  const [lastActive, setLastActive] = useState(activeGroup);
  if (activeGroup !== lastActive) {
    setLastActive(activeGroup);
    if (activeGroup) setOpenGroup(activeGroup);
  }
  const isOpen = (key) => (short ? !closed.includes(key) : openGroup === key);
  const toggle = (key, target) => {
    if (short) {
      setClosed((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
      return;
    }
    setOpenGroup((prev) => (prev === key ? '' : key));
    // Los últimos grupos pueden abrirse fuera de la vista.
    requestAnimationFrame(() => target.parentElement?.scrollIntoView({ block: 'nearest' }));
  };

  const link = (item, sub = false) => {
    const count = navBadge(item.to, summary);
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.to === '/'}
        className={({ isActive }) => `sidebar-link ${sub ? 'is-sub' : ''} ${isActive ? 'active' : ''}`}
        onClick={onNavigate}
      >
        {!sub && <NavIcon name={NAV_ICON_BY_PATH[item.to]} />}
        <span className="sidebar-link-label">{item.label}</span>
        {count > 0 && <span className="sidebar-badge" title={badgeTitle(item.to, count)}>{badgeText(count)}</span>}
      </NavLink>
    );
  };

  return (
    <aside className="sidebar" aria-label="Menú">
      <div className="sidebar-header">
        <img src={logo} alt="PCX" className="app-logo" />
      </div>
      <nav className="sidebar-nav">
        {daily?.items.map((item) => link(item))}
        {daily && groups.length > 0 && <div className="sidebar-rule" />}
        {groups.map((group) => (
          <div key={group.key} className="sidebar-group">
            <button
              type="button"
              className={`sidebar-link sidebar-group-btn ${activeGroup === group.key && !isOpen(group.key) ? 'has-active' : ''}`}
              aria-expanded={isOpen(group.key)}
              onClick={(event) => toggle(group.key, event.currentTarget)}
            >
              <NavIcon name={group.icon} />
              <span className="sidebar-link-label">{group.label}</span>
              <span className="sidebar-chevron"><NavIcon name="chevron" size={16} /></span>
            </button>
            {isOpen(group.key) && <div className="sidebar-sub">{group.items.map((item) => link(item, true))}</div>}
          </div>
        ))}
      </nav>
      <UserMenu displayName={displayName} roleName={roleName} commission={commission} onLogout={onLogout} onNavigate={onNavigate} />
    </aside>
  );
}

export default Sidebar;
