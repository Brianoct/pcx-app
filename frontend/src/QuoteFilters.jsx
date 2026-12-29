import { SEARCH_SCOPES, scopeOf } from './quoteSearch';

// Caja de búsqueda con un selector de «en qué buscar» delante.
export function ScopedSearch({ term, scope, onTerm, onScope }) {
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
    </div>
  );
}

// Rango de fechas (día de Bolivia).
export function DateRange({ from, to, onFrom, onTo }) {
  return (
    <div className="filter-dates">
      <label><span>Desde</span><input type="date" value={from} max={to || undefined} onChange={(e) => onFrom(e.target.value)} /></label>
      <label><span>Hasta</span><input type="date" value={to} min={from || undefined} onChange={(e) => onTo(e.target.value)} /></label>
    </div>
  );
}

// Filtros en uso, cada uno se quita con un toque.
export function FilterChips({ chips, shown, total, onRemove, onClear }) {
  if (chips.length === 0) return null;
  return (
    <div className="filter-chips" role="status">
      <span className="filter-chips-count">{shown} de {total}</span>
      {chips.map((chip) => (
        <button key={chip.key} type="button" className="filter-chip" onClick={() => onRemove(chip.key)} title="Quitar este filtro">
          {chip.label}<span aria-hidden="true"> ✕</span>
        </button>
      ))}
      {chips.length > 1 && <button type="button" className="filter-chip is-clear" onClick={onClear}>Quitar todos</button>}
    </div>
  );
}
