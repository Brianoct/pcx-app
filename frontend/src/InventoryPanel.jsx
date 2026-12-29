// Inventario: stock, mínimo y máximo por almacén.
//
// Los números se corrigen en la misma tabla y quedan como cambios sin guardar;
// la barra de abajo los guarda todos juntos.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { buildAccessForUser, canAccessPanel } from './roleAccess';
import { sortProductsByCatalogOrder } from './productCatalog';
import { apiRequest } from './apiClient';
import { useOutbox } from './OutboxProvider';
import { useToast } from './ui/toastContext';
import { useLeaveGuard } from './useLeaveGuard';
import NavIcon from './NavIcon';
import {
  applyEdit, buildWrites, matchesSearch, matchesView, missingMins, savedValue, stockLevel, STORES, storeOfCity, valueOf, VIEWS
} from './inventoryRules';

const LEVEL_LABELS = { critical: 'Sin stock', low: 'Bajo mínimo', nomin: 'Sin mínimo', over: 'Sobre máximo' };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

// Casilla de número. Al entrar selecciona todo, así que se escribe encima;
// dejarla vacía vuelve al valor guardado. Enter y las flechas bajan y suben
// por la misma columna.
function NumberCell({ value, saved, onChange, column, label, className = '', dashWhenZero = false }) {
  const [text, setText] = useState(null);
  const shown = dashWhenZero && !value ? '' : String(value);
  const move = (event, step) => {
    event.preventDefault();
    const cells = [...document.querySelectorAll(`.stk-page [data-column="${column}"]`)];
    const next = cells[cells.indexOf(event.currentTarget) + step];
    if (next) next.focus();
    else event.currentTarget.blur();
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      enterKeyHint="next"
      autoComplete="off"
      className={`stk-input ${className} ${value !== saved ? 'is-changed' : ''}`}
      placeholder={dashWhenZero ? '–' : ''}
      value={text === null ? shown : text}
      data-column={column}
      aria-label={label}
      title={value !== saved ? `${label}. Guardado: ${saved}` : label}
      onFocus={(e) => { setText(shown); e.target.select(); }}
      onChange={(e) => {
        const next = e.target.value.replace(/\D/g, '').slice(0, 6);
        setText(next);
        onChange(next === '' ? saved : Number(next));
      }}
      onBlur={() => setText(null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'ArrowDown') move(e, 1);
        else if (e.key === 'ArrowUp') move(e, -1);
      }}
    />
  );
}

export default function InventoryPanel({ token, role, access }) {
  const toast = useToast();
  const { isOnline, enqueueWrite } = useOutbox();
  const [products, setProducts] = useState([]);
  const [edits, setEdits] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [userCity, setUserCity] = useState('');
  const [storeView, setStoreView] = useState('all');
  const [view, setView] = useState('todos');
  const [search, setSearch] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  // Sugerencias de mín/máx según las ventas: «Aplicar» solo llena los campos.
  const [suggestions, setSuggestions] = useState(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const pageRef = useRef(null);
  const headRef = useRef(null);

  // El Inicio y la campana abren la lista ya filtrada (?ver=bajo).
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedView = searchParams.get('ver');
  useEffect(() => {
    if (!linkedView) return;
    if (VIEWS.some((item) => item.key === linkedView)) {
      setSearch('');
      setStoreView('all');
      setOnlyChanged(false);
      setView(linkedView);
    }
    setSearchParams({}, { replace: true });
  }, [linkedView, setSearchParams]);

  const load = useCallback(async () => {
    const me = await apiRequest('/api/me', { token });
    const data = await apiRequest('/api/products', { token });
    setUserCity(me.city || '');
    setProducts(sortProductsByCatalogOrder(data));
  }, [token]);

  useEffect(() => {
    load().catch((err) => setError(err.message)).finally(() => setLoading(false));
  }, [load]);

  const changedSkus = Object.keys(edits);
  const changedCount = changedSkus.length;
  useLeaveGuard(changedCount > 0, 'Tienes cambios de inventario sin guardar. ¿Salir y perderlos?');

  // Al volver a la pestaña se trae el stock de nuevo (los pedidos lo mueven),
  // salvo que haya cambios sin guardar.
  useEffect(() => {
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || changedCount > 0 || Date.now() - last < 60000) return;
      last = Date.now();
      load().catch(() => {});
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load, changedCount]);

  // La cabecera de la tabla se pega justo debajo del buscador fijo.
  useEffect(() => {
    const page = pageRef.current;
    const head = headRef.current;
    if (!page || !head || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => page.style.setProperty('--stk-head', `${head.offsetHeight}px`));
    observer.observe(head);
    return () => observer.disconnect();
  }, [loading]);

  useEffect(() => {
    if (!showSuggestions) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') setShowSuggestions(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [showSuggestions]);

  const isGlobal = canAccessPanel(buildAccessForUser(role, access), 'inventarioGlobal');
  const ownStore = storeOfCity(userCity);
  const editableStores = useMemo(() => (isGlobal ? STORES : [ownStore].filter(Boolean)), [isGlobal, ownStore]);
  const stores = isGlobal && storeView !== 'all' ? editableStores.filter((store) => store.key === storeView) : editableStores;

  if (loading) return <p className="stk-empty">Cargando inventario…</p>;
  if (error) return <p className="stk-empty is-error">No se pudo cargar el inventario: {error}</p>;
  if (editableStores.length === 0) {
    return <p className="stk-empty is-error">Tu usuario no tiene una ciudad con almacén. Pide a un administrador que la configure.</p>;
  }

  const setValue = (product, field, value) => setEdits((prev) => applyEdit(prev, product, field, value));
  const discard = () => { setEdits({}); setOnlyChanged(false); };

  const save = async () => {
    if (saving || changedCount === 0) return;
    const missing = missingMins(products, edits, editableStores);
    if (missing.length > 0) {
      const first = missing[0];
      toast.error(`Falta el mínimo (1 o más) de ${first.name || first.sku} en ${first.location}${missing.length > 1 ? ` y ${missing.length - 1} más` : ''}.`);
      // Se muestra la fila que falta, aunque esté filtrada.
      setStoreView('all');
      setOnlyChanged(true);
      setSearch('');
      setTimeout(() => {
        const cell = document.querySelector(`.stk-page [data-sku="${CSS.escape(first.sku)}"] [data-column="${first.field}"]`);
        cell?.scrollIntoView({ block: 'center' });
        cell?.focus();
      }, 0);
      return;
    }
    const writes = buildWrites(products, edits, editableStores);
    setSaving(true);
    const doneSkus = new Set();
    // Lo que ya llegó deja de estar pendiente, aunque otro producto falle.
    const settle = ({ sku, values }) => {
      doneSkus.add(sku);
      setProducts((prev) => prev.map((p) => (p.sku === sku ? { ...p, ...values } : p)));
      setEdits((prev) => {
        const left = Object.fromEntries(Object.entries(prev[sku] || {}).filter(([field, value]) => values[field] !== value));
        const next = { ...prev };
        if (Object.keys(left).length > 0) next[sku] = left;
        else delete next[sku];
        return next;
      });
    };
    try {
      for (const write of writes) {
        const options = { method: 'PATCH', token, body: write.body };
        if (isOnline) await apiRequest(write.path, options);
        else enqueueWrite({ label: write.label, path: write.path, options: { ...options, retries: 0 }, meta: write.meta });
        settle(write);
      }
      setOnlyChanged(false);
      if (isOnline) {
        toast.success(`Inventario guardado: ${plural(doneSkus.size, 'producto', 'productos')}.`);
        load().catch(() => {});
      } else {
        toast.info(`Sin conexión: ${plural(doneSkus.size, 'producto quedó', 'productos quedaron')} en cola y se enviarán solos.`);
      }
    } catch (err) {
      console.error(err);
      toast.error(`No se guardó todo: ${err.message}. Lo que falta sigue marcado.`);
    } finally {
      setSaving(false);
    }
  };

  const openSuggestions = async () => {
    setLoadingSuggestions(true);
    try {
      setSuggestions(await apiRequest('/api/inventory/minmax-suggestions?days=90', { token }));
      setShowSuggestions(true);
    } catch (err) {
      toast.error(`No se pudieron calcular las sugerencias: ${err.message}`);
    } finally {
      setLoadingSuggestions(false);
    }
  };

  const suggestedRows = (suggestions?.rows || []).filter((row) => editableStores.some((store) => (row.cities[store.key]?.monthly || 0) > 0));
  const applySuggestions = (rows) => {
    const bySku = new Map(products.map((product) => [product.sku, product]));
    let next = edits;
    const applied = new Set();
    for (const row of rows) {
      const product = bySku.get(row.sku);
      if (!product) continue;
      for (const store of editableStores) {
        const city = row.cities[store.key];
        if (!city || !(city.monthly > 0)) continue;
        next = applyEdit(next, product, store.minField, city.suggested_min);
        next = applyEdit(next, product, store.maxField, city.suggested_max);
        applied.add(row.sku);
      }
    }
    setEdits(next);
    if (rows.length !== 1) setShowSuggestions(false);
    toast.info(applied.size > 0
      ? `Sugerencias puestas en ${plural(applied.size, 'producto', 'productos')}. Revisa y guarda los cambios.`
      : 'No hay sugerencias para aplicar.');
  };

  const showChangedOnly = onlyChanged && changedCount > 0;
  const found = products.filter((product) => matchesSearch(product, search));
  const visible = showChangedOnly
    ? products.filter((product) => edits[product.sku])
    : found.filter((product) => matchesView(product, stores, view));
  const openView = (key) => { setView(key); setOnlyChanged(false); };

  const renderCells = (product, store) => {
    const name = product.name || product.sku;
    const cell = (field, what, extra) => (
      <NumberCell
        value={valueOf(product, field, edits)}
        saved={savedValue(product, field)}
        onChange={(value) => setValue(product, field, value)}
        column={field}
        label={`${what} de ${name} en ${store.location}`}
        {...extra}
      />
    );
    return (
      <>
        {cell(store.field, 'Stock', { className: `is-stock is-${stockLevel(product, store, edits)}` })}
        {cell(store.minField, 'Mínimo', { dashWhenZero: true })}
        {cell(store.maxField, 'Máximo', { dashWhenZero: true })}
      </>
    );
  };
  const renderLevel = (product, store) => {
    const level = stockLevel(product, store, edits);
    return LEVEL_LABELS[level] ? <span className={`stk-level is-${level}`}>{LEVEL_LABELS[level]}</span> : null;
  };

  return (
    <div className="container stk-page" ref={pageRef} style={{ '--stk-stores': stores.length }}>
      <div className="stk-head" ref={headRef}>
        <label className="stk-search">
          <NavIcon name="search" />
          <input type="search" placeholder="Buscar producto o código" value={search} onChange={(e) => { setSearch(e.target.value); setOnlyChanged(false); }} aria-label="Buscar producto o código" />
        </label>
        <div className="stk-tools">
          {isGlobal && (
            <div className="seg" role="group" aria-label="Almacén">
              {[{ key: 'all', location: 'Ambos' }, ...STORES].map((store) => (
                <button key={store.key} type="button" aria-pressed={storeView === store.key} onClick={() => setStoreView(store.key)}>{store.location}</button>
              ))}
            </div>
          )}
          <button type="button" className="stk-suggest" onClick={openSuggestions} disabled={loadingSuggestions} title="Calcula mínimo y máximo con las ventas de los últimos 90 días">
            <NavIcon name="bulb" /><span>{loadingSuggestions ? 'Calculando…' : 'Sugerir mín/máx'}</span>
          </button>
        </div>
        <div className="stage-tabs" role="group" aria-label="Qué productos ver">
          {VIEWS.map((item) => (
            <button key={item.key} type="button" className={`stage-tab ${!showChangedOnly && view === item.key ? 'is-on' : ''}`} aria-pressed={!showChangedOnly && view === item.key} onClick={() => openView(item.key)}>
              {item.label}<span className="stage-tab-count">{found.filter((product) => matchesView(product, stores, item.key)).length}</span>
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="stk-empty">
          {products.length === 0 ? 'No hay productos registrados.' : (search ? 'Ningún producto coincide con lo que buscas.' : 'Nada por aquí: ningún producto está en este caso.')}
        </p>
      ) : (
        <div className={`stk-table ${stores.length === 1 ? 'is-one' : ''}`} role="table" aria-label="Inventario">
          <div className="stk-row is-head" role="row">
            <div role="columnheader">Producto</div>
            {stores.map((store) => (
              <div key={store.key} className="stk-store" role="columnheader">
                <strong>{store.location}</strong>
                <span className="stk-cols"><span>Stock</span><span>Mínimo</span><span>Máximo</span></span>
              </div>
            ))}
          </div>
          {visible.map((product) => (
            <div key={product.sku} className={`stk-row ${edits[product.sku] ? 'is-changed' : ''}`} role="row" data-sku={product.sku}>
              <div className="stk-product" role="cell">
                <span className="stk-name">{product.name || product.sku}</span>
                <small className="stk-sub">{product.sku}{product.last_updated ? ` · ${new Date(product.last_updated).toLocaleDateString('es-BO')}` : ''}</small>
                <span className="stk-cols stk-captions" aria-hidden="true"><span>Stock</span><span>Mín</span><span>Máx</span></span>
              </div>
              {stores.map((store) => (
                <div key={store.key} className="stk-store" role="cell">
                  <span className="stk-store-name">{store.location}</span>
                  <span className="stk-cols">{renderCells(product, store)}</span>
                  {renderLevel(product, store)}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {changedCount > 0 && (
        <div className="stk-savebar" role="region" aria-label="Cambios sin guardar">
          <span className="stk-savebar-text">
            <strong>{plural(changedCount, 'producto cambiado', 'productos cambiados')}</strong>
            <button type="button" className="stk-link" onClick={() => setOnlyChanged(!showChangedOnly)}>{showChangedOnly ? 'Ver todos' : 'Ver cuáles'}</button>
          </span>
          <button type="button" className="stk-discard" onClick={discard} disabled={saving}>Descartar</button>
          <button type="button" className="btn btn-primary stk-save" onClick={save} disabled={saving}>{saving ? 'Guardando…' : 'Guardar cambios'}</button>
        </div>
      )}

      {showSuggestions && suggestions && (
        <div className="invsg-overlay" onClick={() => setShowSuggestions(false)}>
          <div className="invsg-panel" role="dialog" aria-modal="true" aria-label="Sugerencias de mínimo y máximo" onClick={(e) => e.stopPropagation()}>
            <div className="invsg-head">
              <div>
                <h3>Sugerencias de mínimo y máximo</h3>
                <p className="invsg-sub">
                  Según las ventas de los últimos {suggestions.window_days} días del almacén que atiende cada destino. El mínimo
                  cubre unas 3 semanas de venta y el máximo suma un mes más, porque se produce cerca de una vez al mes.
                </p>
              </div>
              <button type="button" className="invsg-close" onClick={() => setShowSuggestions(false)} aria-label="Cerrar"><NavIcon name="close" /></button>
            </div>
            {suggestedRows.length === 0 ? (
              <p className="stk-empty">Sin ventas cobradas en esos días: no hay base para sugerir niveles.</p>
            ) : (
              <>
                <div className="invsg-table-wrap">
                  <table className="invsg-table">
                    <thead>
                      <tr>
                        <th>Producto</th>
                        {editableStores.map((store) => <th key={store.key}>{store.location}<small>venta al mes · mínimo · máximo</small></th>)}
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {suggestedRows.map((row) => (
                        <tr key={row.sku}>
                          <td className="invsg-name"><strong>{row.name}</strong><small>{row.sku}</small></td>
                          {editableStores.map((store) => {
                            const city = row.cities[store.key];
                            if (!city || !(city.monthly > 0)) return <td key={store.key} className="invsg-empty">sin ventas</td>;
                            return (
                              <td key={store.key}>
                                <span className="invsg-monthly">{city.monthly} al mes</span>
                                <span className={`invsg-level ${city.suggested_min !== city.current_min ? 'is-diff' : ''}`}>mín {city.current_min} → <strong>{city.suggested_min}</strong></span>
                                <span className={`invsg-level ${city.suggested_max !== city.current_max ? 'is-diff' : ''}`}>máx {city.current_max} → <strong>{city.suggested_max}</strong></span>
                              </td>
                            );
                          })}
                          <td><button type="button" className="stk-discard" onClick={() => applySuggestions([row])}>Aplicar</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="invsg-foot">
                  <span className="invsg-note">Aplicar solo llena los campos. Se guardan con «Guardar cambios».</span>
                  <button type="button" className="btn btn-primary stk-save" onClick={() => applySuggestions(suggestedRows)}>Aplicar todas</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
