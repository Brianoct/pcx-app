import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../apiClient';
import AdminSheet, { Field, Search } from '../admin/AdminSheet';
import useAdminSave from '../admin/useAdminSave';
import RowMenu from '../RowMenu';
import { bs, quantity } from './financeRules';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import '../marketing/marketing.css';
import './finance.css';

const TABS = [['pending', 'Por comprar'], ['purchased', 'En camino'], ['received', 'Recibido']];
const EMPTY = { pending: 'Nada por comprar. Al escanear el QR de un insumo aparece aquí.', purchased: 'Nada en camino.', received: 'Nada recibido en los últimos dos meses.' };
const PRIORITIES = { normal: 'Normal', urgent: 'Urgente', low: 'Puede esperar' };
// Las horas llegan en UTC sin zona.
const when = (value) => (value ? new Date(/Z|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}Z`).toLocaleDateString('es-BO', { day: 'numeric', month: 'short', timeZone: 'America/La_Paz' }) : '');

function BoughtSheet({ row, token, onClose, onSaved }) {
  const { save, saving } = useAdminSave(token);
  const [form, setForm] = useState({ quantity: String(row.quantity), price: Number(row.current_unit_cost) > 0 ? String(row.current_unit_cost) : '' });
  const [dirty, setDirty] = useState(false);
  const set = (field) => (event) => { setDirty(true); setForm((prev) => ({ ...prev, [field]: event.target.value })); };
  const total = Number(form.quantity) * Number(form.price);
  const submit = async () => {
    const body = { status: 'purchased', quantity: Number(form.quantity), ...(form.price ? { unit_price_bs: Number(form.price) } : {}) };
    if (await save({ path: `/api/procurement/requests/${row.id}`, method: 'PATCH', body, queue: false, done: 'Anotado como comprado' })) onSaved();
  };
  return (
    <AdminSheet title={row.material_name} subtitle="¿Cuánto se compró y a qué precio?" dirty={dirty} onClose={onClose} onSubmit={submit}
      footer={<button type="submit" className="btn btn-primary crm-main-btn" disabled={saving || !(Number(form.quantity) > 0)}>{saving ? 'Guardando…' : 'Ya se compró'}</button>}>
      <div className="ad-fields">
        <Field label={`Cantidad (${row.unit_measure || 'unidades'})`}><input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.quantity} onChange={set('quantity')} /></Field>
        <Field label={`Precio por ${row.unit_measure || 'unidad'} (Bs)`} hint="Actualiza el costo del material. Vacío: no cambia."><input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.price} onChange={set('price')} /></Field>
      </div>
      {total > 0 && <p className="ad-note">Total: {bs(total)}.</p>}
    </AdminSheet>
  );
}

function EditSheet({ row, token, onClose, onSaved }) {
  const { save, saving } = useAdminSave(token);
  const [form, setForm] = useState({ quantity: String(row.quantity), priority: row.priority || 'normal', note: row.note || '' });
  const [dirty, setDirty] = useState(false);
  const set = (field) => (event) => { setDirty(true); setForm((prev) => ({ ...prev, [field]: event.target.value })); };
  const submit = async () => { if (await save({ path: `/api/procurement/requests/${row.id}`, method: 'PATCH', body: { ...form, quantity: Number(form.quantity) }, queue: false, done: 'Pedido actualizado' })) onSaved(); };
  return (
    <AdminSheet title={row.material_name} subtitle={row.material_code} dirty={dirty} onClose={onClose} onSubmit={submit}
      footer={<button type="submit" className="btn btn-primary crm-main-btn" disabled={saving || !(Number(form.quantity) > 0)}>{saving ? 'Guardando…' : 'Guardar'}</button>}>
      <div className="ad-fields">
        <Field label={`Cantidad (${row.unit_measure || 'unidades'})`}><input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.quantity} onChange={set('quantity')} /></Field>
        <Field label="Prioridad"><select value={form.priority} onChange={set('priority')}>{Object.entries(PRIORITIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field label="Nota" wide><textarea rows={2} maxLength={1000} value={form.note} onChange={set('note')} /></Field>
      </div>
    </AdminSheet>
  );
}

function AddSheet({ materials, open, token, onClose, onSaved }) {
  const { save, saving } = useAdminSave(token);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(null);
  const [amount, setAmount] = useState('');
  const [priority, setPriority] = useState('normal');
  const pick = (row) => { setPicked(row); setAmount(row.reorder_qty > 0 ? String(row.reorder_qty) : '1'); };
  const words = query.trim().toLowerCase();
  const shown = materials.filter((row) => !words || `${row.name} ${row.code} ${row.supplier || ''}`.toLowerCase().includes(words));
  const current = picked && open.find((row) => row.material_id === picked.id);
  const submit = async () => { if (picked && await save({ path: '/api/procurement/scan', method: 'POST', body: { material_id: picked.id, quantity: Number(amount), priority }, queue: false, done: 'Material agregado' })) onSaved(); };
  return (
    <AdminSheet title={picked ? picked.name : 'Agregar material'} subtitle={picked ? [picked.code, picked.supplier].filter(Boolean).join(' · ') : 'Lo que haya que comprar y no se escaneó'} dirty={Boolean(picked)} onClose={onClose} onSubmit={submit}
      footer={picked && <><button type="button" className="crm-second-btn" onClick={() => setPicked(null)}>Otro material</button><button type="submit" className="btn btn-primary crm-main-btn" disabled={saving || !(Number(amount) > 0)}>{saving ? 'Agregando…' : 'Agregar'}</button></>}>
      {picked ? (
        <>
          {current && <p className="ad-note is-warn">Ya hay {quantity(current.quantity, current.unit_measure)} en la lista. Esto se suma.</p>}
          <div className="ad-fields">
            <Field label={`Cantidad (${picked.unit_measure || 'unidades'})`}><input type="number" min="0.01" step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
            <Field label="Prioridad"><select value={priority} onChange={(event) => setPriority(event.target.value)}>{Object.entries(PRIORITIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
          </div>
        </>
      ) : (
        <>
          <Search value={query} onChange={setQuery} placeholder="Buscar material" />
          <ul className="ad-list">{shown.slice(0, 60).map((row) => <li key={row.id}><button type="button" className="ad-row fi-row" onClick={() => pick(row)}><span className="ad-name"><strong>{row.name}</strong><small>{[row.code, row.supplier].filter(Boolean).join(' · ')}</small></span></button></li>)}</ul>
          {shown.length === 0 && <p className="mk-muted">{materials.length === 0 ? 'Todavía no hay materiales cargados en Producción.' : 'Nada coincide.'}</p>}
        </>
      )}
    </AdminSheet>
  );
}

function ResaleSheet({ products, token, onClose, onSaved }) {
  const { save, saving } = useAdminSave(token);
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase();
  const marked = products.filter((row) => row.is_resale);
  const shown = words ? products.filter((row) => `${row.name} ${row.sku}`.toLowerCase().includes(words)).slice(0, 40) : marked;
  const toggle = async (row) => {
    const ask = row.is_resale ? `¿"${row.name}" vuelve a fabricarse? Regresa al tablero de Producción.` : `¿"${row.name}" se compra hecho? Sale del tablero de Producción.`;
    if (window.confirm(ask) && await save({ path: `/api/procurement/resale/${encodeURIComponent(row.sku)}`, method: 'POST', body: { resale: !row.is_resale }, queue: false, done: 'Guardado' })) onSaved();
  };
  return (
    <AdminSheet title="Productos que se compran hechos" subtitle="No se fabrican. Avisan cuando una tienda baja del mínimo." onClose={onClose}>
      <Search value={query} onChange={setQuery} placeholder="Buscar un producto para marcarlo" />
      <ul className="ad-list">{shown.map((row) => <li key={row.sku} className="fi-buy"><div><strong>{row.name}</strong><small>{row.sku}</small></div><button type="button" className="crm-second-btn" disabled={saving} onClick={() => toggle(row)}>{row.is_resale ? 'Quitar' : 'Marcar'}</button></li>)}</ul>
      {shown.length === 0 && <p className="mk-muted">{words ? 'Nada coincide.' : 'Ninguno por ahora.'}</p>}
    </AdminSheet>
  );
}

// Compras: qué falta comprar, qué está en camino y qué ya llegó.
export default function Purchases({ token }) {
  const { save, saving } = useAdminSave(token);
  const [state, setState] = useState({ ready: false, rows: [], materials: [], products: null, error: '' });
  const [tab, setTab] = useState('pending');
  const [sheet, setSheet] = useState(null);
  const load = useCallback(() => Promise.all([
    apiRequest('/api/procurement/requests', { token }),
    apiRequest('/api/procurement/materials', { token }).catch(() => []),
    apiRequest('/api/procurement/product-suggestions', { token }).catch(() => null)
  ]).then(([rows, materials, products]) => setState({ ready: true, rows: rows || [], materials: materials || [], products, error: '' }))
    .catch((err) => setState((prev) => ({ ...prev, ready: true, error: err.message || 'No se pudo cargar' }))), [token]);
  useEffect(() => { load(); }, [load]);
  const done = () => { setSheet(null); load(); };
  const patch = async (row, body, text) => { if (await save({ path: `/api/procurement/requests/${row.id}`, method: 'PATCH', body, queue: false, done: text })) load(); };
  const remove = async (row) => { if (window.confirm(`¿Quitar "${row.material_name}" de la lista?`) && await save({ path: `/api/procurement/requests/${row.id}`, method: 'DELETE', queue: false, done: 'Quitado de la lista' })) load(); };
  if (!state.ready) return <p className="ad-loading">Cargando compras…</p>;

  const rows = state.rows.filter((row) => row.status === tab);
  const known = rows.reduce((sum, row) => sum + Number(row.quantity) * Number(tab === 'pending' ? row.current_unit_cost || 0 : row.unit_price_bs || 0), 0);
  const missing = rows.filter((row) => !(Number(tab === 'pending' ? row.current_unit_cost : row.unit_price_bs) > 0)).length;
  const suggestions = state.products?.suggestions || [];
  const detail = (row) => [row.supplier, tab === 'pending' ? `pedido el ${when(row.created_at)}` : tab === 'purchased' ? `comprado el ${when(row.purchased_at)}` : `llegó el ${when(row.received_at)}`].filter(Boolean).join(', ');
  const menu = (row) => [
    tab === 'pending' && { key: 'edit', label: 'Cambiar cantidad o prioridad', onClick: () => setSheet({ type: 'edit', row }) },
    tab === 'purchased' && { key: 'undo', label: 'Todavía no se compró', onClick: () => patch(row, { status: 'pending' }, 'Vuelve a la lista') },
    tab !== 'received' && { key: 'remove', label: 'Quitar de la lista', danger: true, onClick: () => remove(row) }
  ].filter(Boolean);
  return (
    <div className="mk-page">
      <div className="mk-top fi-top">
        <p>Lo que se acaba en el taller y hay que reponer.</p>
        <button type="button" className="btn btn-primary ad-add" onClick={() => setSheet({ type: 'add' })}>Agregar material</button>
      </div>
      {state.error && <p className="ad-note is-warn">{state.error}</p>}
      <div className="seg fi-tabs" role="group" aria-label="Estado de la compra">{TABS.map(([key, label]) => { const count = state.rows.filter((row) => row.status === key).length; return <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>{label}{count > 0 && key !== 'received' ? ` ${count}` : ''}</button>; })}</div>
      {rows.length === 0 ? <p className="mk-muted">{EMPTY[tab]}</p> : (
        <ul className="ad-list">
          {rows.map((row) => (
            <li key={row.id} className="fi-buy">
              <div>
                <strong>{row.material_name}</strong>{row.priority === 'urgent' && tab !== 'received' && <> <span className="mk-phase is-urgent">Urgente</span></>}
                <small><b>{quantity(row.quantity, row.unit_measure)}</b>{Number(row.unit_price_bs) > 0 && tab !== 'pending' ? `, ${bs(row.quantity * row.unit_price_bs)}` : ''}</small>
                <small>{detail(row)}</small>
                {row.note && <small>{row.note}</small>}
              </div>
              {tab === 'pending' && <button type="button" className="crm-second-btn" disabled={saving} onClick={() => setSheet({ type: 'bought', row })}>Comprado</button>}
              {tab === 'purchased' && <button type="button" className="crm-second-btn" disabled={saving} onClick={() => patch(row, { status: 'received' }, 'Anotado como recibido')}>Llegó</button>}
              {menu(row).length > 0 && <RowMenu label={`Más de ${row.material_name}`} items={menu(row)} />}
            </li>
          ))}
        </ul>
      )}
      {known > 0 && <p className="mk-muted">{tab === 'pending' ? 'Comprar todo costaría cerca de' : 'Suman'} {bs(known)}{missing > 0 ? `, sin contar ${missing} sin precio` : ''}.</p>}

      {state.products && (suggestions.length > 0 || state.products.all_products) && (
        <section className="mk-card fi-resale">
          <div className="mk-card-head"><h3>Productos que se compran hechos</h3>{state.products.all_products && <button type="button" className="mk-link" onClick={() => setSheet({ type: 'resale' })}>Elegir cuáles</button>}</div>
          {suggestions.length === 0 ? <p className="mk-muted">{state.products.resale_products?.length > 0 ? 'Todos están sobre su mínimo.' : 'Ninguno marcado por ahora.'}</p>
            : <ul className="mk-costs">{suggestions.map((row) => <li key={`${row.sku}-${row.store_location}`}><span>{row.name}<small className="fi-soft">{row.store_location}: quedan {row.stock}, mínimo {row.min_stock}</small></span><b>Comprar {row.suggested_qty}</b></li>)}</ul>}
        </section>
      )}
      {sheet?.type === 'bought' && <BoughtSheet row={sheet.row} token={token} onClose={() => setSheet(null)} onSaved={done} />}
      {sheet?.type === 'edit' && <EditSheet row={sheet.row} token={token} onClose={() => setSheet(null)} onSaved={done} />}
      {sheet?.type === 'add' && <AddSheet materials={state.materials} open={state.rows.filter((row) => row.status !== 'received')} token={token} onClose={() => setSheet(null)} onSaved={done} />}
      {sheet?.type === 'resale' && <ResaleSheet products={state.products.all_products} token={token} onClose={() => setSheet(null)} onSaved={done} />}
    </div>
  );
}
