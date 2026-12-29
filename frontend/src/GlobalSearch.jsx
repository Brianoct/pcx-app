import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from './apiClient';
import { useAuth } from './authContext';
import { ageText } from './historyRow';
import NavIcon from './NavIcon';
import { NAV_ICON_BY_PATH } from './navConfig';
import { matchSections, quotePath } from './navSearch';

const EMPTY = { term: '', quotes: [], customers: [], error: false };

// Buscador de toda la app: secciones, pedidos, cotizaciones y clientes.
// Flechas para moverse, Enter para abrir, Escape para salir.
export default function GlobalSearch({ items, onClose }) {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [term, setTerm] = useState('');
  const [found, setFound] = useState(EMPTY);
  const [active, setActive] = useState(0);
  const listRef = useRef(null);
  const query = term.trim();
  const canSearch = query.length >= 2 || /\d/.test(query);

  // Lo que escribía antes de abrir (el botón) recupera el foco al cerrar.
  useEffect(() => {
    const before = document.activeElement;
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus(); };
  }, []);

  useEffect(() => {
    if (!canSearch) return undefined;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const data = await apiRequest(`/api/nav/search?q=${encodeURIComponent(query)}`, { token });
        if (!stale) setFound({ term: query, quotes: data?.quotes || [], customers: data?.customers || [], error: false });
      } catch {
        if (!stale) setFound({ ...EMPTY, term: query, error: true });
      }
    }, 220);
    return () => { stale = true; clearTimeout(timer); };
  }, [query, canSearch, token]);

  const visible = useMemo(() => new Set(items.map((item) => item.to)), [items]);
  const searching = canSearch && found.term !== query;
  const groups = useMemo(() => {
    const sections = matchSections(items, query).map((item) => ({
      key: `s${item.to}`, to: item.to, icon: NAV_ICON_BY_PATH[item.to.split('?')[0]] || 'user', title: item.label, detail: 'Sección'
    }));
    const current = canSearch && found.term === query ? found : EMPTY;
    const quotes = current.quotes.map((quote) => ({
      key: `q${quote.id}`, to: quotePath(quote, visible), icon: 'orders',
      title: `#${quote.id} ${quote.customer_name || 'Sin nombre'}`,
      detail: [quote.status, ageText(quote.created_at)].filter(Boolean).join(' · ')
    })).filter((row) => row.to);
    const customers = visible.has('/crm') ? current.customers.map((customer) => ({
      key: `c${customer.id}`, to: `/crm?q=${encodeURIComponent(customer.phone || customer.name || '')}`, icon: 'users',
      title: customer.name || 'Sin nombre', detail: customer.phone || ''
    })) : [];
    return [
      { key: 'sections', label: 'Secciones', rows: sections },
      { key: 'quotes', label: 'Pedidos y cotizaciones', rows: quotes },
      { key: 'customers', label: 'Clientes', rows: customers }
    ].filter((group) => group.rows.length > 0);
  }, [items, query, canSearch, found, visible]);
  const rows = groups.flatMap((group) => group.rows);
  const selected = Math.min(active, rows.length - 1);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const open = (row) => {
    if (!row) return;
    onClose();
    navigate(row.to);
  };
  const onKeyDown = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); }
    if (event.key === 'Tab') event.preventDefault();
    if (event.key === 'Enter') { event.preventDefault(); open(rows[selected]); }
    if (['ArrowDown', 'ArrowUp'].includes(event.key) && rows.length > 0) {
      event.preventDefault();
      setActive((selected + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
    }
  };

  let note = '';
  if (!canSearch) note = 'Escribe un nombre, un celular, un N.º o una sección.';
  else if (searching) note = 'Buscando…';
  else if (found.error) note = 'No se pudo buscar pedidos ni clientes. Revisa la conexión.';
  else if (rows.length === 0) note = `Nada con «${query}».`;

  return (
    <div className="gsearch-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="gsearch" role="dialog" aria-modal="true" aria-label="Buscar en toda la app" onKeyDown={onKeyDown}>
        <div className="gsearch-box">
          <NavIcon name="search" />
          <input
            autoFocus
            type="text"
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-controls="gsearch-list"
            aria-activedescendant={rows[selected] ? `gs-${rows[selected].key}` : undefined}
            aria-label="Buscar cliente, celular, N.º de pedido o sección"
            autoComplete="off"
            spellCheck="false"
            enterKeyHint="go"
            placeholder="Cliente, celular, N.º o sección"
            value={term}
            onChange={(event) => { setTerm(event.target.value); setActive(0); }}
          />
          <button type="button" className="gsearch-close" onClick={onClose} aria-label="Cerrar la búsqueda"><NavIcon name="close" /></button>
        </div>
        <div className="gsearch-list" id="gsearch-list" role="listbox" aria-label="Resultados" ref={listRef}>
          {groups.map((group) => (
            <div key={group.key} role="group" aria-label={group.label}>
              <div className="gsearch-group">{group.label}</div>
              {group.rows.map((row) => (
                <button
                  key={row.key}
                  id={`gs-${row.key}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={rows[selected]?.key === row.key}
                  className="gsearch-row"
                  onMouseMove={() => setActive(rows.indexOf(row))}
                  onClick={() => open(row)}
                >
                  <NavIcon name={row.icon} />
                  <span className="gsearch-title">{row.title}</span>
                  {group.key !== 'sections' && <span className="gsearch-detail">{row.detail}</span>}
                </button>
              ))}
            </div>
          ))}
          {note && <p className="gsearch-note" role="status">{note}</p>}
        </div>
      </div>
    </div>
  );
}
