import { useEffect, useId, useRef, useState } from 'react';
import { SEARCH_SCOPES, scopeOf } from './quoteSearch';

// Caja de búsqueda con un selector de «en qué buscar» delante. `count` («3 de
// 240») se muestra dentro de la caja mientras haya algo filtrado.
export function ScopedSearch({ term, scope, onTerm, onScope, count = '' }) {
  const current = SEARCH_SCOPES.find((s) => s.key === scopeOf(scope));
  return (
    <div className="scoped-search">
      <select className="scoped-search-scope" value={current.key} onChange={(e) => onScope(e.target.value)} aria-label="En qué buscar">
        {SEARCH_SCOPES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
      </select>
      <input
        className="scoped-search-input"
        type="search"
        inputMode={current.key === 'id' || current.key === 'phone' ? 'numeric' : 'text'}
        placeholder={current.placeholder}
        value={term}
        onChange={(e) => onTerm(e.target.value)}
        aria-label="Buscar"
      />
      {count && <span className="scoped-search-count" role="status">{count}</span>}
    </div>
  );
}

// Un solo botón «Filtros»; los selectores viven en el panel que abre.
export function FilterMenu({ active = 0, onClear, children }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const buttonRef = useRef(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!boxRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="filter-menu" ref={boxRef}>
      <button ref={buttonRef} type="button" className={`filter-menu-btn ${active > 0 ? 'is-on' : ''}`} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)}>
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" fill="none" /></svg>
        <span>Filtros</span>
        {active > 0 && <span className="filter-menu-badge">{active}</span>}
      </button>
      {open && (
        <div className="filter-menu-panel" id={panelId} role="group" aria-label="Filtros">
          {children}
          <div className="filter-menu-foot">
            <button type="button" className="filter-menu-clear" disabled={active === 0} onClick={onClear}>Quitar filtros</button>
            <button type="button" className="filter-menu-done" onClick={() => setOpen(false)}>Listo</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function FilterSelect({ label, value, onChange, options }) {
  return (
    <label className="filter-field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
    </label>
  );
}

// Rango de fechas (día de Bolivia).
export function DateRange({ from, to, onFrom, onTo }) {
  return (
    <div className="filter-dates">
      <label className="filter-field"><span>Desde</span><input type="date" value={from} max={to || undefined} onChange={(e) => onFrom(e.target.value)} /></label>
      <label className="filter-field"><span>Hasta</span><input type="date" value={to} min={from || undefined} onChange={(e) => onTo(e.target.value)} /></label>
    </div>
  );
}

// Filtros en uso, cada uno se quita con un toque. Sin filtros no ocupa lugar.
export function FilterChips({ chips, onRemove }) {
  if (chips.length === 0) return null;
  return (
    <div className="filter-chips">
      {chips.map((chip) => (
        <button key={chip.key} type="button" className="filter-chip" onClick={() => onRemove(chip.key)} title="Quitar este filtro">
          {chip.label}<span aria-hidden="true"> ✕</span>
        </button>
      ))}
    </div>
  );
}
