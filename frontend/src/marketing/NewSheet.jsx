import { useState } from 'react';
import AdminSheet, { Field } from '../admin/AdminSheet';
import useAdminSave from '../admin/useAdminSave';
import { addDays, longDate, rangeText } from './marketingRules';

const TYPES = [['campana', 'Campaña'], ['live', 'Live'], ['evento', 'Evento']];

// Planear algo nuevo: una campaña, un live o un evento de Marketing.
// También abre un evento ya anotado para corregirlo.
export default function NewSheet({ start = {}, token, canEdit = true, today, campaigns = [], onClose, onSaved }) {
  const event = start.event || null;
  const { save, saving } = useAdminSave(token);
  const [type, setType] = useState(start.type || 'campana');
  const [dirty, setDirty] = useState(false);
  const first = start.start_date ? (start.before && addDays(start.start_date, -start.before) >= today ? addDays(start.start_date, -start.before) : start.start_date) : addDays(today, 21);
  const [form, setForm] = useState({
    name: event?.title || start.name || '', objective: '', note: event?.note || '',
    start_date: event?.event_date || first, end_date: start.before ? start.start_date : addDays(first, 6),
    time: event ? event.event_time || '' : '20:00', plan: true, parent_id: start.parent_id ? String(start.parent_id) : ''
  });
  const set = (field) => (e) => { setDirty(true); setForm((prev) => ({ ...prev, [field]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })); };
  const setStart = (e) => {
    setDirty(true);
    const value = e.target.value;
    setForm((prev) => ({ ...prev, start_date: value, end_date: value && prev.end_date < value ? addDays(value, 6) : prev.end_date }));
  };
  const submit = async () => {
    if (!canEdit) return;
    if (type === 'evento') {
      const res = await save({ path: event ? `/api/marketing-events/${event.id}` : '/api/marketing-events', method: event ? 'PUT' : 'POST', queue: false, done: 'Evento guardado', body: { title: form.name, event_date: form.start_date, event_time: form.time, note: form.note } });
      if (res) onSaved();
      return;
    }
    const live = type === 'live';
    const res = await save({ path: '/api/campaigns', method: 'POST', queue: false, done: live ? 'Live anotado' : 'Campaña creada', body: {
      name: form.name, objective: form.objective, kind: type, start_date: form.start_date, end_date: live ? form.start_date : form.end_date,
      live_time: live ? form.time : null, parent_id: live && form.parent_id ? Number(form.parent_id) : null, suggest_tasks: form.plan
    } });
    if (res) onSaved(start.parent_id ? null : res.id);
  };
  const remove = async () => {
    if (!window.confirm(`¿Quitar "${event.title}" de la agenda?`)) return;
    if (await save({ path: `/api/marketing-events/${event.id}`, method: 'DELETE', queue: false, done: 'Evento quitado' })) onSaved();
  };
  const near = type === 'campana' && form.start_date && form.start_date <= addDays(today, 13);
  const parents = campaigns.filter((c) => c.kind !== 'live' && c.phase !== 'terminada');
  const title = event ? (canEdit ? 'Editar evento' : event.title) : type === 'live' ? 'Nuevo live' : type === 'evento' ? 'Nuevo evento' : 'Nueva campaña';

  return (
    <AdminSheet title={title} subtitle={event && !canEdit ? longDate(event.event_date) : null} dirty={dirty} onClose={onClose} onSubmit={submit}
      footer={canEdit && (
        <>
          {event && <button type="button" className="crm-second-btn is-danger" disabled={saving} onClick={remove}>Quitar</button>}
          <button type="submit" className="btn btn-primary crm-main-btn" disabled={saving || !form.name.trim() || !form.start_date}>{saving ? 'Guardando…' : event ? 'Guardar' : type === 'campana' ? 'Crear y seguir' : 'Guardar'}</button>
        </>
      )}>
      {!event && !start.parent_id && <div className="seg mk-types" role="group" aria-label="Tipo">{TYPES.map(([key, label]) => <button key={key} type="button" className={type === key ? 'is-active' : ''} aria-pressed={type === key} onClick={() => setType(key)}>{label}</button>)}</div>}
      {event && !canEdit ? <p className="mk-muted">{[event.event_time, event.note || 'Sin detalles.'].filter(Boolean).join(' · ')}</p> : (
        <div className="ad-fields">
          <Field label="Nombre" wide hint={type === 'campana' ? 'El vendedor y el cliente ven este nombre.' : null}><input value={form.name} maxLength={type === 'evento' ? 160 : 120} onChange={set('name')} placeholder={type === 'campana' ? 'Vuelta al taller' : type === 'live' ? 'Live: arma tu tablero' : 'Sesión de fotos'} /></Field>
          {type === 'campana' ? (
            <>
              <Field label="Empieza"><input type="date" value={form.start_date} min={today} onChange={setStart} /></Field>
              <Field label="Termina"><input type="date" value={form.end_date} min={form.start_date || today} onChange={set('end_date')} /></Field>
              <Field label="Qué quieres lograr" wide><textarea rows={2} value={form.objective} maxLength={1000} onChange={set('objective')} placeholder="Vender los tableros grandes antes de que llegue el lote nuevo" /></Field>
            </>
          ) : (
            <>
              <Field label="Fecha"><input type="date" value={form.start_date} onChange={setStart} /></Field>
              <Field label={type === 'evento' ? 'Hora (opcional)' : 'Hora'}><input type="time" value={form.time} onChange={set('time')} /></Field>
              {type === 'evento' && <Field label="Detalles" wide><textarea rows={2} value={form.note} maxLength={1000} onChange={set('note')} /></Field>}
              {type === 'live' && !start.parent_id && parents.length > 0 && <Field label="Parte de una campaña" wide><select value={form.parent_id} onChange={set('parent_id')}><option value="">No, va solo</option>{parents.map((c) => <option key={c.id} value={c.id}>{c.name} ({rangeText(c.start_date, c.end_date)})</option>)}</select></Field>}
            </>
          )}
        </div>
      )}
      {!event && type !== 'evento' && (
        <label className="mk-task" style={{ marginTop: 10 }}><input type="checkbox" checked={form.plan} onChange={set('plan')} /><span>Agregar el plan de tareas sugerido<small>Cada área recibe lo suyo con fecha, contando hacia atrás desde el inicio.</small></span></label>
      )}
      {near && <p className="ad-note is-warn">Empieza en menos de dos semanas. El equipo tendrá poco tiempo para preparar fotos, artes y stock.</p>}
    </AdminSheet>
  );
}
