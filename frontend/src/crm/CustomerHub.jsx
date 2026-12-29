import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../apiClient';
import { canAccessPanel } from '../roleAccess';
import NavIcon from '../NavIcon';
import { ORIGENES, USOS } from '../segmentacion';
import {
  LINE_LABEL, STAGES, agoLabel, boliviaDay, followUpInfo, followUpPresets, formatBs, isDue, localPhone, shortDay, stageLabel, startQuote, waLink
} from '../crmRules';
import LostReasonDialog from './LostReasonDialog';

// Ficha del cliente y buscador de clientes. La usan Clientes, Embudo, Cotizar
// y la bandeja de WhatsApp.

// ─── Autocomplete input: type a name, pick an existing customer ──────────────
export function CustomerSearchField({ token, value, onChange, onPick, placeholder, maxLength, className, inputRef, onEnter, ariaLabel, inputId }) {
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const boxRef = useRef(null);
  const localInputRef = useRef(null);
  const setInputRefs = (element) => {
    localInputRef.current = element;
    if (inputRef) inputRef.current = element;
  };

  useEffect(() => {
    const onDocClick = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleChange = (text) => {
    onChange(text);
    if (timer.current) clearTimeout(timer.current);
    const term = text.trim();
    if (term.length < 2) {
      setSuggestions([]);
      setOpen(false);
      return;
    }
    timer.current = setTimeout(async () => {
      try {
        const data = await apiRequest(`/api/customers?search=${encodeURIComponent(term)}&limit=6`, { token });
        setSuggestions(Array.isArray(data?.customers) ? data.customers : []);
        // Solo se despliega si el vendedor sigue en el campo: si ya pasó al
        // teléfono, la lista llegaría tarde y taparía los campos de abajo.
        setOpen(document.activeElement === localInputRef.current);
      } catch {
        setSuggestions([]);
      }
    }, 250);
  };

  return (
    <div className="crm-search-box" ref={boxRef}>
      <input
        type="text"
        className={className || 'form-input'}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        onChange={(e) => handleChange(e.target.value)}
        onFocus={() => { if (suggestions.length > 0) setOpen(true); }}
        onBlur={() => window.setTimeout(() => {
          if (document.activeElement !== localInputRef.current) setOpen(false);
        }, 150)}
        onKeyDown={(e) => {
          // Enter pasa al siguiente campo (Cotizar encadena nombre → teléfono).
          if (e.key === 'Enter' && onEnter && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            setOpen(false);
            onEnter();
          }
        }}
        ref={setInputRefs}
        id={inputId}
        aria-label={ariaLabel}
        autoComplete="off"
      />
      {open && suggestions.length > 0 && (
        <div className="crm-suggestions">
          {suggestions.map((customer) => (
            <button
              key={customer.id}
              type="button"
              className="crm-suggestion"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { setOpen(false); setSuggestions([]); onPick(customer); }}
            >
              <span className="crm-suggestion-name">{customer.name}</span>
              <span className="crm-suggestion-meta">
                {customer.phone || 's/tel'}{customer.department ? ` · ${customer.department}` : ''}
                {customer.quotes_count > 0 ? ` · ${customer.quotes_count} cotiz.` : ''}
                {customer.owner_name ? ` · Atiende: ${customer.owner_name}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Panel lateral: buscador de clientes + ficha ─────────────────────────────
const EMPTY_CLIENT = { name: '', phone: '', ciudad: '', segmento: '', origen: '' };
const DATA_FIELDS = ['name', 'phone', 'ciudad', 'department', 'provincia', 'address', 'email', 'segmento', 'origen'];
const dataOf = (customer = {}) => Object.fromEntries(DATA_FIELDS.map((key) => [key, customer[key] || '']));

// `initialCustomerId`: abre directo esa ficha. `create`: abre el alta, con esos
// datos ya escritos. `onUseCustomer`: Cotizar elige un cliente de la lista.
// `onQuote`: qué hacer con «Cotizar» (la bandeja lo liga al chat).
export default function CustomerHub({ token, access = null, open, onClose, onUseCustomer, onQuote, initialCustomerId = null, create = null }) {
  const [customers, setCustomers] = useState([]);
  const [followUpsDue, setFollowUpsDue] = useState(0);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [detail, setDetail] = useState(null); // { customer, notes, quotes }
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [msg, setMsg] = useState('');
  const [creating, setCreating] = useState(false);
  const [newCustomer, setNewCustomer] = useState(EMPTY_CLIENT);
  const [sellers, setSellers] = useState([]);
  const [form, setForm] = useState(null);
  const [reason, setReason] = useState('');
  const [losing, setLosing] = useState(false);
  const sheetRef = useRef(null);
  const wanted = useRef(null);

  const customer = detail?.customer || null;
  const readOnly = detail?.scope === 'read';
  const canQuote = Boolean(access) && canAccessPanel(access, 'cotizar');
  const canSeeHistory = Boolean(access) && (canAccessPanel(access, 'historial_global') || canAccessPanel(access, 'historial_individual'));
  const single = initialCustomerId !== null || Boolean(create);
  const dirty = Boolean(form && customer) && JSON.stringify(form) !== JSON.stringify(dataOf(customer));

  const openDetail = useCallback(async (customerId) => {
    wanted.current = customerId;
    setLoadingDetail(true);
    setMsg('');
    try {
      const data = await apiRequest(`/api/customers/${customerId}`, { token });
      if (wanted.current !== customerId) return;
      setDetail(data);
      setForm(dataOf(data.customer));
      setReason(data.customer.follow_up_note || '');
      setNoteText('');
      setCreating(false);
    } catch (err) {
      if (wanted.current === customerId) setMsg(err.message || 'No se pudo cargar el cliente');
    } finally {
      if (wanted.current === customerId) setLoadingDetail(false);
    }
  }, [token]);

  // Cada vez que se abre empieza limpio: nada de la ficha anterior.
  const createKey = create ? JSON.stringify(create) : '';
  useEffect(() => {
    if (!open) { wanted.current = null; return; }
    setDetail(null);
    setMsg('');
    setNoteText('');
    setLoadingDetail(false);
    setCreating(Boolean(createKey));
    setNewCustomer({ ...EMPTY_CLIENT, ...(createKey ? JSON.parse(createKey) : {}) });
    if (initialCustomerId !== null) openDetail(initialCustomerId);
    sheetRef.current?.focus();
  }, [open, initialCustomerId, createKey, openDetail]);

  // Vendedores para «Atiende».
  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    apiRequest('/api/sellers/assignable', { token })
      .then((rows) => { if (active) setSellers(Array.isArray(rows) ? rows : []); })
      .catch(() => {});
    return () => { active = false; };
  }, [open, token]);

  const listing = open && !single;
  useEffect(() => {
    if (!listing) return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set('search', search.trim());
        if (dueOnly) params.set('due', '1');
        const data = await apiRequest(`/api/customers?${params.toString()}`, { token });
        if (!active) return;
        setCustomers(Array.isArray(data?.customers) ? data.customers : []);
        setFollowUpsDue(Number(data?.follow_ups_due || 0));
      } catch (err) {
        if (active) setMsg(err.message || 'No se pudieron cargar clientes');
      } finally {
        if (active) setLoading(false);
      }
    }, search ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [listing, search, dueOnly, token]);

  const patchCustomer = async (fields) => {
    if (!customer?.id) return false;
    setSaving(true);
    setMsg('');
    try {
      const data = await apiRequest(`/api/customers/${customer.id}`, { method: 'PATCH', token, body: fields });
      setDetail((prev) => (prev ? { ...prev, customer: { ...prev.customer, ...data.customer } } : prev));
      setCustomers((prev) => prev.map((c) => (c.id === customer.id ? { ...c, ...data.customer } : c)));
      return true;
    } catch (err) {
      setMsg(err.message || 'No se pudo guardar');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const addNote = async () => {
    if (!customer?.id || !noteText.trim()) return;
    setSaving(true);
    setMsg('');
    try {
      const data = await apiRequest(`/api/customers/${customer.id}/notes`, { method: 'POST', token, body: { note: noteText.trim() } });
      setDetail((prev) => (prev ? { ...prev, notes: [data.note, ...prev.notes] } : prev));
      setNoteText('');
    } catch (err) {
      setMsg(err.message || 'No se pudo agregar la nota');
    } finally {
      setSaving(false);
    }
  };

  const createCustomer = async (event) => {
    event.preventDefault();
    if (!newCustomer.name.trim()) { setMsg('Falta el nombre.'); return; }
    setSaving(true);
    setMsg('');
    try {
      const body = Object.fromEntries(Object.entries(newCustomer).map(([key, value]) => [key, String(value || '').trim() || null]));
      const data = await apiRequest('/api/customers', { method: 'POST', token, body });
      await openDetail(data.customer.id);
    } catch (err) {
      // Ese celular ya tiene ficha: se abre en vez de dejar un error.
      const existing = Number(err?.payload?.customer_id || 0);
      if (existing) { await openDetail(existing); setMsg('Ese celular ya era de este cliente. Esta es su ficha.'); } else setMsg(err.message || 'No se pudo crear el cliente');
    } finally {
      setSaving(false);
    }
  };

  // Datos escritos y sin guardar: pregunta antes de cerrar.
  const leave = (next) => {
    if ((dirty || noteText.trim()) && !window.confirm('Hay datos sin guardar en esta ficha. ¿Salir sin guardar?')) return;
    next();
  };
  const close = () => leave(onClose);
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const setStage = (stage) => {
    if (stage === customer.pipeline_stage) return;
    if (stage === 'perdido') setLosing(true); else patchCustomer({ pipeline_stage: stage });
  };
  const setFollowUp = (day) => patchCustomer({ follow_up_at: day || null, follow_up_note: day ? (reason.trim() || null) : null }).then((ok) => { if (ok && !day) setReason(''); });
  const saveReason = () => { if (reason.trim() !== (customer.follow_up_note || '')) patchCustomer({ follow_up_note: reason.trim() || null }); };
  const quote = () => leave(() => {
    if (onUseCustomer) { onUseCustomer(customer); onClose(); return; }
    if (onQuote) { onQuote(customer); return; }
    onClose();
    startQuote({ customerName: customer.name, customerPhone: customer.phone || '' });
  });
  const editForm = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const editNew = (key) => (event) => setNewCustomer((prev) => ({ ...prev, [key]: event.target.value }));
  const today = boliviaDay();
  const title = customer ? customer.name : creating ? 'Nuevo cliente' : single ? 'Cliente' : 'Clientes';
  const chat = customer ? waLink(customer.phone) : '';

  return (
    <div className="crm-overlay" onClick={close}>
      <div className="crm-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={sheetRef} onClick={(event) => event.stopPropagation()}>
        <div className="crm-head">
          {!single && (customer || creating) && (
            <button type="button" className="crm-round" onClick={() => leave(() => { wanted.current = null; setDetail(null); setCreating(false); setMsg(''); })} aria-label="Volver a la lista"><span className="crm-back-arrow"><NavIcon name="chevron" size={18} /></span></button>
          )}
          <div className="crm-head-title">
            <h3>{title}</h3>
            {customer && <p>{[customer.phone, customer.ciudad || customer.provincia || customer.department].filter(Boolean).join(' · ') || 'Sin celular'}</p>}
          </div>
          <button type="button" className="crm-round" onClick={close} aria-label="Cerrar"><NavIcon name="close" size={18} /></button>
        </div>

        {msg && <div className="crm-msg" role="status">{msg}</div>}

        {creating ? (
          <form className="crm-body crm-new-form" onSubmit={createCustomer}>
            <label>Nombre o taller<input type="text" maxLength={160} value={newCustomer.name} onChange={editNew('name')} autoFocus={!newCustomer.name} /></label>
            <label>Celular<input type="tel" inputMode="tel" maxLength={40} value={newCustomer.phone} onChange={editNew('phone')} /></label>
            <label>Ciudad<input type="text" maxLength={120} value={newCustomer.ciudad} onChange={editNew('ciudad')} /></label>
            <label>¿Dónde usa el tablero?
              <select value={newCustomer.segmento} onChange={editNew('segmento')}><option value="">Sin dato</option>{USOS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}</select>
            </label>
            <label>¿Cómo nos conoció?
              <select value={newCustomer.origen} onChange={editNew('origen')}><option value="">Sin dato</option>{ORIGENES.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
            </label>
            <button type="submit" className="btn btn-primary crm-main-btn" disabled={saving || !newCustomer.name.trim()}>{saving ? 'Guardando…' : 'Guardar cliente'}</button>
          </form>
        ) : loadingDetail ? (
          <div className="crm-empty">Cargando ficha…</div>
        ) : customer ? (
          <div className="crm-body">
            <div className="crm-actions">
              {(onUseCustomer || onQuote || canQuote) && !readOnly && (
                <button type="button" className="btn btn-primary crm-main-btn" onClick={quote}><NavIcon name="quote" size={17} />{onUseCustomer ? 'Usar en la cotización' : 'Cotizar'}</button>
              )}
              {chat && <a className="crm-second-btn" href={chat} target="_blank" rel="noopener noreferrer"><NavIcon name="chat" size={17} />WhatsApp</a>}
            </div>

            <dl className="crm-stats">
              <div><dt>Comprado</dt><dd>{formatBs(customer.total_spent)}</dd></div>
              <div><dt>Compras</dt><dd>{customer.paid_count || 0}</dd></div>
              <div><dt>Última</dt><dd>{agoLabel(customer.last_paid_at) || 'Ninguna'}</dd></div>
              <div><dt>Líneas</dt><dd>{(customer.lines_bought || []).map((line) => LINE_LABEL[line]).join(' y ') || 'Ninguna'}</dd></div>
            </dl>

            {readOnly ? (
              <section className="crm-section"><h4>Etapa</h4><p className="crm-text">{stageLabel(customer.pipeline_stage)}{customer.owner_name ? ` · Atiende ${customer.owner_name}` : ''}</p></section>
            ) : (
              <>
                <section className="crm-section">
                  <h4>Seguimiento <span className={`crm-follow-state is-${followUpInfo(customer.follow_up_at, today).kind}`}>{customer.follow_up_at ? followUpInfo(customer.follow_up_at, today).label : 'Sin fecha'}</span></h4>
                  <div className="crm-pills">
                    {followUpPresets(today).map((preset) => (
                      <button key={preset.key} type="button" className={customer.follow_up_at === preset.day ? 'is-active' : ''} aria-pressed={customer.follow_up_at === preset.day} onClick={() => setFollowUp(preset.day)}>{preset.label}</button>
                    ))}
                    <input type="date" aria-label="Otra fecha de seguimiento" value={customer.follow_up_at || ''} onChange={(event) => { if (event.target.value) setFollowUp(event.target.value); }} />
                    {customer.follow_up_at && <button type="button" className="is-done" disabled={saving} onClick={() => setFollowUp('')}><NavIcon name="check" size={14} />Ya lo contacté</button>}
                  </div>
                  <input
                    type="text" className="crm-input" maxLength={300} placeholder="Para qué (ej. confirmar la medida)" aria-label="Motivo del seguimiento"
                    value={reason} onChange={(event) => setReason(event.target.value)} onBlur={saveReason}
                    onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                  />
                </section>
                <section className="crm-section">
                  <h4>Etapa</h4>
                  <div className="crm-pills">
                    {STAGES.map((stage) => (
                      <button key={stage.key} type="button" disabled={saving} className={customer.pipeline_stage === stage.key ? 'is-active' : ''} aria-pressed={customer.pipeline_stage === stage.key} onClick={() => setStage(stage.key)}>{stage.label}</button>
                    ))}
                  </div>
                  {customer.pipeline_stage === 'perdido' && customer.lost_reason && <p className="crm-text">Motivo: {customer.lost_reason}</p>}
                </section>
              </>
            )}

            <section className="crm-section">
              <h4>Notas</h4>
              {!readOnly && (
                <div className="crm-note-add">
                  <textarea
                    rows={2} maxLength={1000} placeholder="Qué hablaron, qué pidió…" aria-label="Nota nueva" value={noteText}
                    onChange={(event) => setNoteText(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); addNote(); } }}
                  />
                  <button type="button" className="crm-second-btn" disabled={saving || !noteText.trim()} onClick={addNote}>Agregar</button>
                </div>
              )}
              {detail.notes.length === 0 && readOnly && <p className="crm-text">Sin notas.</p>}
              {detail.notes.map((note) => (
                <div key={note.id} className="crm-note">
                  <div>{note.note}</div>
                  <small>{[note.author, agoLabel(note.created_at, today)].filter(Boolean).join(' · ')}</small>
                </div>
              ))}
            </section>

            <section className="crm-section">
              <h4>Cotizaciones <span className="crm-count">{customer.quotes_count ?? detail.quotes.length}</span></h4>
              {detail.quotes.length === 0 && <p className="crm-text">Todavía no tiene.</p>}
              {detail.quotes.map((row) => {
                const cells = (
                  <>
                    <strong>N.º {row.id}</strong>
                    <span className={`crm-status is-${String(row.status || '').toLowerCase()}`}>{row.status}</span>
                    <small>{agoLabel(row.created_at, today)}</small>
                    <b>{formatBs(row.total)}</b>
                  </>
                );
                return canSeeHistory
                  ? <a key={row.id} className="crm-quote" href={`#/history?n=${row.id}`} onClick={(event) => { event.preventDefault(); leave(() => { onClose(); window.location.hash = `#/history?n=${row.id}`; }); }}>{cells}</a>
                  : <div key={row.id} className="crm-quote">{cells}</div>;
              })}
            </section>

            {!readOnly && form && (
              <section className="crm-section">
                <h4>Datos</h4>
                <div className="crm-ficha-grid">
                  <label>Nombre<input maxLength={160} value={form.name} onChange={editForm('name')} /></label>
                  <label>Celular<input maxLength={40} inputMode="tel" value={form.phone} onChange={editForm('phone')} /></label>
                  <label>Dónde usa el tablero
                    <select value={form.segmento} onChange={editForm('segmento')}><option value="">Sin dato</option>{USOS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}</select>
                  </label>
                  <label>Cómo nos conoció
                    <select value={form.origen} onChange={editForm('origen')}><option value="">Sin dato</option>{ORIGENES.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
                  </label>
                  <label>Ciudad<input maxLength={120} value={form.ciudad} onChange={editForm('ciudad')} /></label>
                  <label>Departamento<input maxLength={120} value={form.department} onChange={editForm('department')} /></label>
                  <label>Provincia<input maxLength={120} value={form.provincia} onChange={editForm('provincia')} /></label>
                  <label>Dirección<input maxLength={240} value={form.address} onChange={editForm('address')} /></label>
                  <label>Correo<input maxLength={160} type="email" value={form.email} onChange={editForm('email')} /></label>
                  <label>Atiende
                    <select value={customer.assigned_user_id || ''} disabled={saving || !detail.can_change_owner} onChange={(event) => patchCustomer({ assigned_user_id: event.target.value ? Number(event.target.value) : null })}>
                      <option value="">Sin asignar</option>
                      {customer.assigned_user_id && !sellers.some((s) => s.id === customer.assigned_user_id) && <option value={customer.assigned_user_id}>{customer.owner_name || 'Otro usuario'}</option>}
                      {sellers.map((seller) => <option key={seller.id} value={seller.id}>{seller.display_name || String(seller.email || '').split('@')[0]}</option>)}
                    </select>
                  </label>
                </div>
                <p className="crm-text is-hint">Las próximas ventas, pedidos web y chats de este cliente van a quien lo atiende.{!detail.can_change_owner && ' Solo Admin puede cambiarlo.'}</p>
              </section>
            )}
            {dirty && (
              <div className="crm-savebar">
                <button type="button" className="crm-second-btn" disabled={saving} onClick={() => setForm(dataOf(customer))}>Descartar</button>
                <button type="button" className="btn btn-primary crm-main-btn" disabled={saving || !form.name.trim()} onClick={async () => {
                  // Solo lo que cambió: guardar el celular no confirma un segmento sugerido.
                  const before = dataOf(customer);
                  const changed = Object.fromEntries(Object.entries(form).filter(([key, value]) => value !== before[key]).map(([key, value]) => [key, value.trim() || null]));
                  if (await patchCustomer(changed)) setForm((prev) => Object.fromEntries(Object.entries(prev).map(([key, value]) => [key, value.trim()])));
                }}>{saving ? 'Guardando…' : 'Guardar datos'}</button>
              </div>
            )}
          </div>
        ) : single ? null : (
          <div className="crm-body">
            <div className="crm-toolbar">
              <label className="stk-search crm-search"><NavIcon name="search" size={18} /><input type="search" placeholder="Buscar nombre o celular" aria-label="Buscar cliente" value={search} onChange={(event) => setSearch(event.target.value)} autoFocus /></label>
              <button type="button" className="crm-second-btn" onClick={() => { setNewCustomer({ ...EMPTY_CLIENT, ...(/\d{7}/.test(search.replace(/\D/g, '')) ? { phone: localPhone(search) } : { name: search.trim() }) }); setMsg(''); setCreating(true); }}><NavIcon name="plus" size={16} />Nuevo</button>
            </div>
            {followUpsDue > 0 && <div className="crm-pills"><button type="button" className={dueOnly ? 'is-active' : ''} aria-pressed={dueOnly} onClick={() => setDueOnly((prev) => !prev)}>Con seguimiento para hoy ({followUpsDue})</button></div>}
            <div className="crm-list">
              {loading && customers.length === 0 ? <div className="crm-empty">Cargando clientes…</div>
                : customers.length === 0 ? <div className="crm-empty">Ningún cliente coincide.</div>
                  : customers.map((item) => (
                    <div key={item.id} className="crm-row">
                      <button type="button" className="crm-row-main" onClick={() => (onUseCustomer ? (onUseCustomer(item), onClose()) : openDetail(item.id))}>
                        <strong>{item.name}</strong>
                        <small>{[item.phone || 'Sin celular', item.quotes_count > 0 && `${item.quotes_count} cotiz.`, item.total_spent > 0 && formatBs(item.total_spent), item.owner_name && `Atiende ${item.owner_name}`].filter(Boolean).join(' · ')}</small>
                      </button>
                      {isDue(item.follow_up_at, today) && <span className="crm-follow-state is-late" title={item.follow_up_note || undefined}>{shortDay(item.follow_up_at)}</span>}
                      {onUseCustomer && <button type="button" className="crm-second-btn" onClick={() => openDetail(item.id)}>Ficha</button>}
                    </div>
                  ))}
            </div>
          </div>
        )}
      </div>
      {losing && <LostReasonDialog name={customer?.name || ''} onCancel={() => setLosing(false)} onPick={(picked) => { setLosing(false); patchCustomer({ pipeline_stage: 'perdido', lost_reason: picked }); }} />}
    </div>
  );
}
