import { useEffect, useState } from 'react';
import { apiRequest } from '../apiClient';
import { AREA_LABELS, CAMPAIGN_AREAS } from '../campaignShared';
import AdminSheet, { Field } from '../admin/AdminSheet';
import useAdminSave from '../admin/useAdminSave';
import NewSheet from './NewSheet';
import PromoSheet from './PromoSheet';
import { SCOPES, addDays, daysBetween, draftMessage, draftScript, money, rangeText } from './marketingRules';

const str = (value) => (value === null || value === undefined ? '' : String(value));

// Las hojas de la ficha: cada una edita una sola cosa de la campaña.
export default function CampaignSheets({ sheet, data, token, onClose, onSaved }) {
  const { save, saving } = useAdminSave(token);
  const { type, task } = sheet;
  const live = data.kind === 'live';
  const [dirty, setDirty] = useState(false);
  const [combos, setCombos] = useState(null);
  const [form, setForm] = useState({
    name: data.name, objective: data.objective || '', start_date: data.start_date, end_date: data.end_date, live_time: data.live_time || '', expected_return: str(data.expected_return),
    discount_percent: str(data.discount_percent), discount_scope: data.discount_scope || 'todos', seller_note: data.seller_note || '', customer_message: data.customer_message || '',
    title: task?.title || '', area: task?.area || 'marketing', due_date: task?.due_date || (type === 'tarea' && !task && data.start_date > data.today ? addDays(data.start_date, -3) < data.today ? data.today : addDays(data.start_date, -3) : ''),
    concept: '', amount: '', again: data.end_date >= data.today ? addDays(data.end_date, 28) : addDays(data.today, 21)
  });
  const set = (field) => (event) => { setDirty(true); setForm((prev) => ({ ...prev, [field]: event.target.value })); };
  useEffect(() => {
    if (type === 'combo') apiRequest('/api/combos', { token }).then((rows) => setCombos(Array.isArray(rows) ? rows : [])).catch(() => setCombos([]));
  }, [type, token]);

  if (type === 'promo') return <PromoSheet promo={sheet.promo} campaign={data} token={token} onClose={onClose} onSaved={() => onSaved()} />;
  if (type === 'live') return <NewSheet start={{ type: 'live', parent_id: data.id, start_date: data.start_date }} token={token} today={data.today} onClose={onClose} onSaved={() => onSaved()} />;

  const send = async (options) => { const res = await save({ queue: false, ...options }); if (res) onSaved(type === 'repetir' ? res.id : null); };
  const put = (body, done) => send({ path: `/api/campaigns/${data.id}`, method: 'PUT', body, done });
  const footer = (label, disabled = false, extra = null) => <>{extra}<button type="submit" className="btn btn-primary crm-main-btn" disabled={saving || disabled}>{saving ? 'Guardando…' : label}</button></>;
  const common = { subtitle: data.name, dirty, onClose };

  if (type === 'datos') {
    const moved = form.start_date !== data.start_date;
    return (
      <AdminSheet {...common} title="Datos" footer={footer('Guardar', !form.name.trim() || !form.start_date)} onSubmit={() => put({ name: form.name, objective: form.objective, start_date: form.start_date, end_date: live ? form.start_date : form.end_date, live_time: live ? form.live_time : null, expected_return: form.expected_return }, 'Guardado')}>
        <div className="ad-fields">
          <Field label="Nombre" wide><input value={form.name} maxLength={120} onChange={set('name')} /></Field>
          <Field label={live ? 'Fecha' : 'Empieza'}><input type="date" value={form.start_date} onChange={set('start_date')} /></Field>
          {live ? <Field label="Hora"><input type="time" value={form.live_time} onChange={set('live_time')} /></Field> : <Field label="Termina"><input type="date" value={form.end_date} min={form.start_date} onChange={set('end_date')} /></Field>}
          <Field label="Qué quieres lograr" wide><textarea rows={3} value={form.objective} maxLength={1000} onChange={set('objective')} /></Field>
          <Field label="Meta de ventas (Bs)" hint="Lo que esperas vender en total en esas fechas."><input type="number" min="0" inputMode="numeric" value={form.expected_return} onChange={set('expected_return')} /></Field>
        </div>
        {moved && <p className="ad-note">Las promos cambian de fecha con la campaña, y las tareas pendientes se mueven los mismos días.</p>}
      </AdminSheet>
    );
  }
  if (type === 'descuento') {
    return (
      <AdminSheet {...common} title="Descuento en todos los productos" onSubmit={() => put({ discount_percent: form.discount_percent, discount_scope: form.discount_scope }, 'Descuento guardado')}
        footer={footer('Guardar', !form.discount_percent, data.discount_percent > 0 && <button type="button" className="crm-second-btn is-danger" disabled={saving} onClick={() => put({ discount_percent: null }, 'Descuento quitado')}>Quitar</button>)}>
        <div className="ad-fields">
          <Field label="Descuento (%)" hint="De 1 a 50."><input type="number" min="1" max="50" inputMode="numeric" value={form.discount_percent} onChange={set('discount_percent')} /></Field>
          <Field label="Dónde vale"><select value={form.discount_scope} onChange={set('discount_scope')}>{Object.entries(SCOPES).map(([key, scope]) => <option key={key} value={key}>{scope.label}</option>)}</select></Field>
        </div>
        <p className="ad-note">{SCOPES[form.discount_scope].detail} No se suma con el regalo ni con el descuento en accesorios.</p>
        {!data.can.publish && <p className="ad-note is-warn">Un descuento en todos los productos solo lo programa Admin. Déjala lista y pide la revisión.</p>}
      </AdminSheet>
    );
  }
  if (type === 'guion') {
    const fill = (field, text) => { setDirty(true); setForm((prev) => ({ ...prev, [field]: text })); };
    return (
      <AdminSheet {...common} title="Lo que usa el vendedor" footer={footer('Guardar')} onSubmit={() => put({ seller_note: form.seller_note, customer_message: form.customer_message }, 'Guion guardado')}>
        <div className="ad-fields">
          <Field label="Guion para vendedores" hint="Sale en Cotizar. Qué preguntar, qué ofrecer y qué aclarar." wide><textarea rows={7} value={form.seller_note} maxLength={1500} onChange={set('seller_note')} /></Field>
          <button type="button" className="mk-field-link ad-field is-wide" onClick={() => fill('seller_note', draftScript(data))}>Escribir un borrador con la oferta</button>
          <Field label="Mensaje para el cliente" hint="El vendedor lo copia y lo manda por WhatsApp." wide><textarea rows={7} value={form.customer_message} maxLength={1500} onChange={set('customer_message')} /></Field>
          <button type="button" className="mk-field-link ad-field is-wide" onClick={() => fill('customer_message', draftMessage(data))}>Escribir un borrador con la oferta</button>
        </div>
      </AdminSheet>
    );
  }
  if (type === 'tarea') {
    return (
      <AdminSheet {...common} title={task ? 'Editar tarea' : 'Nueva tarea'} onSubmit={() => send({ path: task ? `/api/campaigns/tasks/${task.id}` : `/api/campaigns/${data.id}/tasks`, method: task ? 'PATCH' : 'POST', body: { title: form.title, area: form.area, due_date: form.due_date }, done: 'Tarea guardada' })}
        footer={footer('Guardar', !form.title.trim(), task && <button type="button" className="crm-second-btn is-danger" disabled={saving} onClick={() => send({ path: `/api/campaigns/tasks/${task.id}`, method: 'DELETE', done: 'Tarea quitada' })}>Quitar</button>)}>
        <div className="ad-fields">
          <Field label="Qué hay que hacer" wide><textarea rows={2} value={form.title} maxLength={300} onChange={set('title')} /></Field>
          <Field label="Área"><select value={form.area} onChange={set('area')}>{CAMPAIGN_AREAS.map((key) => <option key={key} value={key}>{AREA_LABELS[key]}</option>)}</select></Field>
          <Field label="Para cuándo"><input type="date" value={form.due_date} onChange={set('due_date')} /></Field>
        </div>
      </AdminSheet>
    );
  }
  if (type === 'costo') {
    return (
      <AdminSheet {...common} title="Agregar costo" footer={footer('Agregar', !form.concept.trim() || form.amount === '')} onSubmit={() => send({ path: `/api/campaigns/${data.id}/costs`, method: 'POST', body: { concept: form.concept, amount: form.amount }, done: 'Costo agregado' })}>
        <div className="ad-fields">
          <Field label="Concepto" wide><input value={form.concept} maxLength={160} onChange={set('concept')} placeholder="Anuncios en Facebook" /></Field>
          <Field label="Monto (Bs)"><input type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')} /></Field>
        </div>
        <p className="ad-note">Este costo ya entra en el resultado del mes. No lo repitas en Gastos.</p>
      </AdminSheet>
    );
  }
  if (type === 'repetir') {
    const end = form.again ? addDays(form.again, daysBetween(data.start_date, data.end_date)) : '';
    return (
      <AdminSheet {...common} title="Repetir en otra fecha" footer={footer('Crear copia', !form.again || !form.name.trim())} onSubmit={() => send({ path: `/api/campaigns/${data.id}/duplicate`, method: 'POST', body: { name: form.name, start_date: form.again }, done: 'Copia lista para preparar' })}>
        <div className="ad-fields">
          <Field label="Nombre" wide><input value={form.name} maxLength={120} onChange={set('name')} /></Field>
          <Field label="Empieza"><input type="date" value={form.again} min={data.today} onChange={set('again')} /></Field>
        </div>
        <p className="ad-note">{end ? `Irá del ${rangeText(form.again, end)}. ` : ''}Copia el descuento, las promos, el guion y las tareas. Los combos se agregan aparte.</p>
      </AdminSheet>
    );
  }
  const free = (combos || []).filter((combo) => !combo.campaign_id);
  return (
    <AdminSheet title="Agregar combo" subtitle={data.name} onClose={onClose}>
      <p className="mk-muted" style={{ margin: '0 0 10px' }}>Un combo de campaña solo se vende en sus fechas, en Cotizar y en el sitio.</p>
      <div className="mk-tools">
        {!combos ? <p className="mk-muted">Cargando…</p> : free.length === 0 ? <p className="mk-muted">No hay combos libres. Crea uno en Combos.</p> : free.map((combo) => (
          <button key={combo.id} type="button" disabled={saving} style={{ gridTemplateColumns: '1fr' }} onClick={() => (data.start_date <= data.today || window.confirm(`"${combo.name}" dejará de venderse hasta el inicio de la campaña. ¿Agregarlo?`)) && send({ path: `/api/campaigns/${data.id}/combos/${combo.id}`, method: 'PUT', done: 'Combo agregado' })}><span>{combo.name}<small>{money(combo.sf_price)} sin factura, {combo.items.length} productos</small></span></button>
        ))}
      </div>
    </AdminSheet>
  );
}
