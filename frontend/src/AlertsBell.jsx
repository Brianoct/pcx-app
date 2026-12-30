import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatCampaignDate } from './campaignShared';
import { ageText } from './historyRow';
import NavIcon from './NavIcon';
import { alertCount, badgeText, quotePath } from './navSearch';
import { useNavSummary } from './navSummaryContext';
import { enablePush, needsHomeScreen, pushState } from './pushClient';

// Campana: pedidos web que siguen sin cerrar y cotizaciones marcadas para
// revisar. El número baja solo cuando se resuelven, no al mirarlas.

// El aviso de un pedido web llega aunque la aplicación esté cerrada, pero cada
// persona lo activa una vez en su teléfono.
function PushRow() {
  const [state, setState] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { pushState().then(setState).catch(() => setState('')); }, []);
  if (needsHomeScreen()) return <p className="bell-push">Para que suene en tu iPhone, primero agrega PCX a la pantalla de inicio.</p>;
  if (state === 'blocked') return <p className="bell-push">Los avisos están bloqueados. Permítelos en los ajustes del navegador para este sitio.</p>;
  if (state !== 'off') return null;
  const turnOn = () => {
    setBusy(true); setError('');
    enablePush(localStorage.getItem('token')).then(setState, (err) => setError(err.message)).finally(() => setBusy(false));
  };
  return (
    <div className="bell-push">
      <button type="button" className="bell-all" disabled={busy} onClick={turnOn}>{busy ? 'Activando…' : 'Activar avisos en este teléfono'}</button>
      <small>{error || 'Suena cuando te llega un pedido web o un mensaje, con la aplicación cerrada.'}</small>
    </div>
  );
}

export default function AlertsBell({ visible }) {
  const { summary, refresh } = useNavSummary();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const button = useRef(null);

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

  if (!summary?.web && !summary?.review && !summary?.passwords && !summary?.campaigns) return null;
  const total = alertCount(summary);
  const go = (path) => { setOpen(false); navigate(path); };
  const history = visible.has('/history');
  const groups = [
    { key: 'web', icon: 'globe', label: 'Pedidos web sin cerrar', data: summary.web, all: '/history?ver=web', detail: (row) => ageText(row.created_at) },
    { key: 'review', icon: 'flag', label: 'Marcados para revisar', data: summary.review, all: '/history?ver=revisar', detail: (row) => row.review_flag_note || ageText(row.review_flag_at) }
  ].filter((group) => group.data?.count > 0);

  return (
    <div className="bell" ref={root}>
      <button
        type="button"
        ref={button}
        className="topbar-icon-btn"
        aria-expanded={open}
        aria-label={total > 0 ? `Avisos: ${total}` : 'Avisos: ninguno'}
        title="Avisos"
        onClick={() => { refresh(); setOpen((prev) => !prev); }}
      >
        <NavIcon name="bell" size={20} />
        {total > 0 && <span className="nav-count">{badgeText(total)}</span>}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label="Avisos">
          {summary.passwords?.count > 0 && (
            <section>
              <h2><NavIcon name="user" size={16} /> Piden contraseña nueva <span>{summary.passwords.count}</span></h2>
              {summary.passwords.items.map((row) => (
                <button key={row.id} type="button" className="bell-row" onClick={() => go(`/admin?tab=usuarios&usuario=${row.id}`)}>
                  <span>{row.name}</span><small>{ageText(row.password_help_at, undefined, 'recién')}</small>
                </button>
              ))}
            </section>
          )}
          {summary.campaigns?.count > 0 && (
            <section>
              <h2><NavIcon name="megaphone" size={16} /> Campañas por revisar <span>{summary.campaigns.count}</span></h2>
              {summary.campaigns.items.map((row) => (
                <button key={row.id} type="button" className="bell-row" onClick={() => go(`/campanas?c=${row.id}`)}>
                  <span>{row.name}</span><small>empieza el {formatCampaignDate(row.start_date)}</small>
                </button>
              ))}
            </section>
          )}
          {groups.length === 0 && !(summary.passwords?.count > 0) && !(summary.campaigns?.count > 0) && <p className="bell-empty">No hay avisos pendientes.</p>}
          {groups.map((group) => (
            <section key={group.key}>
              <h2><NavIcon name={group.icon} size={16} /> {group.label} <span>{group.data.count}</span></h2>
              {group.data.items.map((row) => {
                const path = quotePath(row, visible);
                return (
                  <button key={row.id} type="button" className="bell-row" disabled={!path} onClick={() => go(path)}>
                    <span>#{row.id} {row.customer_name || 'Sin nombre'}</span>
                    <small>{group.detail(row)}</small>
                  </button>
                );
              })}
              {history && group.data.count > group.data.items.length && (
                <button type="button" className="bell-all" onClick={() => go(group.all)}>Ver los {group.data.count}</button>
              )}
            </section>
          ))}
          <PushRow />
        </div>
      )}
    </div>
  );
}
