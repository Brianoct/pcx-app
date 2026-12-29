// Clientes: buscador, vistas con su cantidad y una fila por cliente. Todo lo
// demás (notas, cotizaciones, datos) vive en la ficha que abre el nombre. Los
// clientes se crean y actualizan solos al cotizar.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { API_BASE, apiRequest } from './apiClient';
import { useToast } from './ui/toastContext';
import { canAccessPanel } from './roleAccess';
import NavIcon from './NavIcon';
import { WhatsAppIcon } from './WhatsAppIcon';
import { FilterChips, FilterMenu, FilterSelect } from './QuoteFilters';
import PipelineBoard from './crm/PipelineBoard';
import CustomerHub from './crm/CustomerHub';
import FollowUpPicker from './crm/FollowUpPicker';
import LostReasonDialog from './crm/LostReasonDialog';
import { USOS, origenLabel, usoLabel } from './segmentacion';
import {
  LINE_LABEL, LINE_OPTIONS, NO_FILTERS, RECENCY_OPTIONS, SORTS, STAGES, agoLabel, boliviaDay, customerParams, filterChips, formatBs,
  isDue, origenOptions, segmentoOptions, setFilter, setView, sortCustomers, stageLabel, startQuote, viewsFor, waLink
} from './crmRules';

const PAGE_LIMIT = 500;

export default function CrmPanel({ token, access }) {
  const toast = useToast();
  const [wantsBoard, setBoard] = useState(false);
  const [customers, setCustomers] = useState([]);
  const [due, setDue] = useState(0);
  const [summary, setSummary] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState('');
  // El buscador de la barra abre Clientes con el nombre o celular (?q=).
  const [searchParams, setSearchParams] = useSearchParams();
  // Inicio enlaza a una vista (?ver=hoy, ?ver=embudo) o a una ficha (?ficha=).
  const linkedSearch = searchParams.get('q');
  const linkedView = searchParams.get('ver');
  const linkedId = searchParams.get('ficha');
  const [search, setSearch] = useState(linkedSearch || '');
  const [state, setState] = useState({ view: 'todos', filters: NO_FILTERS });
  const [sort, setSort] = useState('compra');
  // 'read' = Marketing: ve, filtra y exporta; no edita.
  const [readOnly, setReadOnly] = useState(false);
  const board = wantsBoard && !readOnly;
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(null);
  const [losing, setLosing] = useState(null);
  const request = useRef(0);
  const canQuote = canAccessPanel(access, 'cotizar');

  useEffect(() => {
    if (!linkedSearch && !linkedView && !linkedId) return;
    if (linkedId) setOpenId(Number(linkedId));
    else {
      setSearch(linkedSearch || '');
      setState({ view: linkedView === 'hoy' ? 'hoy' : 'todos', filters: NO_FILTERS });
      setBoard(linkedView === 'embudo');
    }
    setSearchParams({}, { replace: true });
  }, [linkedSearch, linkedView, linkedId, setSearchParams]);

  const query = useMemo(() => new URLSearchParams(customerParams({ ...state, search })).toString(), [state, search]);
  const load = useCallback(async () => {
    request.current += 1;
    const mine = request.current;
    try {
      const data = await apiRequest(`/api/customers?${query}${query ? '&' : ''}limit=${PAGE_LIMIT}`, { token });
      if (mine !== request.current) return; // llegó tarde: ya se pidió otra cosa
      setCustomers(Array.isArray(data?.customers) ? data.customers : []);
      setDue(Number(data?.follow_ups_due || 0));
      setSummary(data?.summary || null);
      setReadOnly(data?.scope === 'read');
      setFailed('');
      setLoaded(true);
    } catch (err) {
      if (mine === request.current) setFailed(err.message || 'No se pudieron cargar los clientes');
    }
  }, [token, query]);
  const typing = search || state.filters.city;
  useEffect(() => {
    const timer = setTimeout(load, typing ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, typing]);

  const patch = async (customer, body, okMsg) => {
    try {
      const data = await apiRequest(`/api/customers/${customer.id}`, { method: 'PATCH', token, body });
      const next = { ...customer, ...data.customer };
      // La fila se queda en la lista; solo se ajusta la cantidad de la vista.
      setCustomers((prev) => prev.map((c) => (c.id === customer.id ? { ...c, ...data.customer } : c)));
      setDue((prev) => Math.max(0, prev + Number(isDue(next.follow_up_at)) - Number(isDue(customer.follow_up_at))));
      if ('segmento' in body && customer.segmento && customer.segmento_auto) setSummary((prev) => prev && { ...prev, segmento_sugeridos: Math.max(0, prev.segmento_sugeridos - 1) });
      if (okMsg) toast.success(okMsg);
    } catch (err) {
      toast.error(err.message || 'No se pudo actualizar');
    }
  };
  const changeStage = (customer, stage) => { if (stage === 'perdido') setLosing(customer); else patch(customer, { pipeline_stage: stage }); };

  const copyPhones = async () => {
    const phones = customers.map((c) => String(c.phone || '').trim()).filter(Boolean);
    if (phones.length === 0) { toast.error('No hay celulares en la lista'); return; }
    try {
      await navigator.clipboard.writeText(phones.join('\n'));
      toast.success(`${phones.length} celulares copiados`);
    } catch {
      toast.error('No se pudo copiar. Usa Exportar.');
    }
  };
  // Trae TODAS las filas del filtro, no solo las que se ven.
  const exportCsv = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/customers/export.csv?${query}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error('No se pudo exportar');
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `clientes-${boliviaDay()}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err.message || 'No se pudo exportar');
    }
  };

  const chips = filterChips(state.filters);
  const sorted = useMemo(() => sortCustomers(customers, sort), [customers, sort]);
  const spent = customers.reduce((sum, c) => sum + Number(c.total_spent || 0), 0);
  const field = (key, label, options) => <FilterSelect label={label} value={state.filters[key]} onChange={(value) => setState((prev) => setFilter(prev, key, value))} options={options} />;

  return (
    <div className="container cu-page">
      <div className="cu-head">
        {!board && (
          <>
            <label className="stk-search">
              <NavIcon name="search" size={18} />
              <input type="search" placeholder="Nombre, celular o #N.º de cotización" aria-label="Buscar cliente" value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
            <FilterMenu active={chips.length} onClear={() => setState((prev) => ({ ...prev, filters: NO_FILTERS }))}>
              {field('stage', 'Etapa', [{ key: '', label: 'Todas' }, ...STAGES])}
              {field('line', 'Qué línea compró', LINE_OPTIONS)}
              {field('recency', 'Última compra', RECENCY_OPTIONS)}
              {field('segmento', 'Dónde usa el tablero', segmentoOptions(summary))}
              {field('origen', 'Cómo nos conoció', origenOptions(summary))}
              <label className="filter-field"><span>Ciudad</span><input type="text" value={state.filters.city} onChange={(event) => setState((prev) => setFilter(prev, 'city', event.target.value))} /></label>
            </FilterMenu>
          </>
        )}
        {readOnly ? <span className="cu-readonly" title="Ves, filtras y exportas. La etapa, el seguimiento y las notas los maneja Ventas.">Solo lectura</span> : (
          <div className="cu-head-side">
            <div className="seg" role="group" aria-label="Cómo ver los clientes">
              <button type="button" aria-pressed={!board} onClick={() => { setBoard(false); if (board) load(); }}>Lista</button>
              <button type="button" aria-pressed={board} onClick={() => setBoard(true)}>Embudo</button>
            </div>
            <button type="button" className="stk-suggest cu-new" onClick={() => setCreating({})}><NavIcon name="plus" size={17} /><span>Nuevo cliente</span></button>
          </div>
        )}
      </div>

      {board ? <PipelineBoard token={token} access={access} /> : (
        <>
          <div className="stage-tabs" role="group" aria-label="Qué clientes ver">
            {viewsFor({ summary, due, readOnly, current: state.view }).map((view) => (
              <button key={view.key} type="button" className={`stage-tab ${state.view === view.key ? 'is-on' : ''}`} aria-pressed={state.view === view.key} onClick={() => setState((prev) => setView(prev, view.key))}>
                {view.label}{view.count !== null && <span className="stage-tab-count">{view.count}</span>}
              </button>
            ))}
          </div>
          <FilterChips chips={chips} onRemove={(key) => setState((prev) => setFilter(prev, key, ''))} />

          {loaded && customers.length > 0 && (
            <div className="cu-bar">
              <span className="cu-bar-total">
                {customers.length >= PAGE_LIMIT ? `Primeros ${PAGE_LIMIT} clientes` : <><strong>{customers.length}</strong> cliente{customers.length === 1 ? '' : 's'}</>} · {formatBs(spent)}
              </span>
              <label className="cu-sort"><span>Orden</span>
                <select value={sort} onChange={(event) => setSort(event.target.value)}>{SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
              </label>
              <button type="button" className="cu-tool" onClick={copyPhones}>Copiar celulares</button>
              <button type="button" className="cu-tool" onClick={exportCsv} title="Todos los clientes de este filtro, en un archivo para Excel">Exportar</button>
            </div>
          )}

          {failed ? <p className="stk-empty is-error">{failed} <button type="button" className="stk-link" onClick={load}>Reintentar</button></p>
            : !loaded ? <p className="stk-empty">Cargando clientes…</p>
              : customers.length === 0 ? (
                <div className="stk-empty">
                  <p>{state.view === 'hoy' && !search && chips.length === 0 ? 'Nadie con seguimiento para hoy.' : 'Ningún cliente coincide.'}</p>
                  {!readOnly && search.trim() && <button type="button" className="stk-suggest cu-new-empty" onClick={() => setCreating(/\d{7}/.test(search.replace(/\D/g, '')) ? { phone: search.trim() } : { name: search.trim() })}><NavIcon name="plus" size={17} />Crear «{search.trim()}»</button>}
                </div>
              ) : (
                <div className={`cu-table ${readOnly ? 'is-read' : ''}`}>
                  <div className="cu-row is-head" aria-hidden="true"><span>Cliente</span><span>Compras</span><span>Etapa</span>{!readOnly && <span>Seguimiento</span>}<span>Segmento y origen</span><span /></div>
                  {sorted.map((customer) => (
                    <CustomerRow
                      key={customer.id} customer={customer} readOnly={readOnly} canQuote={canQuote}
                      onOpen={() => setOpenId(customer.id)}
                      onStage={(stage) => changeStage(customer, stage)}
                      onFollowUp={(day) => patch(customer, day ? { follow_up_at: day } : { follow_up_at: null, follow_up_note: null }, day ? 'Seguimiento agendado' : 'Seguimiento quitado')}
                      onSegmento={(value) => patch(customer, { segmento: value || null })}
                    />
                  ))}
                </div>
              )}
        </>
      )}

      <CustomerHub token={token} access={access} open={openId !== null || Boolean(creating)} initialCustomerId={openId} create={creating} onClose={() => { setOpenId(null); setCreating(null); load(); }} />
      {losing && <LostReasonDialog name={losing.name} onCancel={() => setLosing(null)} onPick={(reason) => { patch(losing, { pipeline_stage: 'perdido', lost_reason: reason }); setLosing(null); }} />}
    </div>
  );
}

function CustomerRow({ customer, readOnly, canQuote, onOpen, onStage, onFollowUp, onSegmento }) {
  const chat = waLink(customer.phone);
  const place = customer.ciudad || customer.provincia || customer.department;
  const bought = Number(customer.paid_count) > 0;
  const suggested = customer.segmento && customer.segmento_auto;
  const from = customer.segmento_fuente === 'nombre' ? 'el nombre' : 'sus cotizaciones';
  return (
    <div className={`cu-row ${!readOnly && isDue(customer.follow_up_at) ? 'is-due' : ''}`} data-id={customer.id}>
      <button type="button" className="cu-who" onClick={onOpen} title="Abrir la ficha">
        <strong>{customer.name}</strong>
        <small>{[customer.phone || 'Sin celular', place, customer.owner_name && `Atiende ${customer.owner_name}`].filter(Boolean).join(' · ')}</small>
      </button>
      <div className="cu-buy">
        {bought ? (
          <>
            <strong>{formatBs(customer.total_spent)}</strong>
            <small>{customer.paid_count} compra{Number(customer.paid_count) === 1 ? '' : 's'} · {agoLabel(customer.last_paid_at)}{customer.lines_bought?.length ? ` · ${customer.lines_bought.map((line) => LINE_LABEL[line]).join(' y ')}` : ''}</small>
          </>
        ) : <small>{customer.last_quote_at ? `Sin compras · cotizó ${agoLabel(customer.last_quote_at)}` : 'Sin compras'}</small>}
      </div>
      <div className="cu-stage">
        {readOnly ? <span className={`cu-stage-pill is-${customer.pipeline_stage}`}>{stageLabel(customer.pipeline_stage)}</span> : (
          <select className={`cu-stage-pill is-${customer.pipeline_stage}`} value={customer.pipeline_stage} onChange={(event) => onStage(event.target.value)} aria-label={`Etapa de ${customer.name}`}>
            {STAGES.map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}
          </select>
        )}
      </div>
      {!readOnly && <FollowUpPicker value={customer.follow_up_at} note={customer.follow_up_note} name={customer.name} onChange={onFollowUp} />}
      <div className="cu-seg">
        {readOnly ? <span>{usoLabel(customer.segmento) || 'Sin segmento'}</span> : (
          <span className="cu-seg-line">
            <select className={suggested ? 'is-auto' : customer.segmento ? '' : 'is-empty'} value={customer.segmento || ''} onChange={(event) => onSegmento(event.target.value)} aria-label={`Segmento de ${customer.name}`} title={suggested ? `Sugerido por ${from}` : 'Dónde usa el tablero'}>
              <option value="">Sin segmento</option>
              {USOS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
            </select>
            {suggested && <button type="button" className="cu-confirm" onClick={() => onSegmento(customer.segmento)} title={`Sugerido por ${from}. Toca para confirmar.`} aria-label={`Confirmar el segmento de ${customer.name}`}><NavIcon name="check" size={15} /></button>}
          </span>
        )}
        {(customer.origen || customer.last_uso_detalle) && <small title={customer.last_uso_detalle || undefined}>{customer.origen ? `Llegó por ${origenLabel(customer.origen)}` : customer.last_uso_detalle}</small>}
      </div>
      <div className="cu-actions">
        {!readOnly && canQuote && <button type="button" className="cu-quote" onClick={() => startQuote({ customerName: customer.name, customerPhone: customer.phone || '' })}>Cotizar</button>}
        {chat && <a className="cu-wa" href={chat} target="_blank" rel="noopener noreferrer" title="Abrir su chat de WhatsApp" aria-label={`WhatsApp de ${customer.name}`}><WhatsAppIcon /></a>}
      </div>
    </div>
  );
}
