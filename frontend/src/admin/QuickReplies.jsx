import { useState } from 'react';
import { apiRequest } from '../apiClient';
import NavIcon from '../NavIcon';
import { fillQuickReply } from './whatsappInboxView';

const IDEAS = ['Cómo pagar', 'Dirección y horario', 'Tiempo de envío', 'Garantía'];

// Respuestas rápidas sobre el cuadro de texto: tocar una la escribe, el avión
// la envía directo. Las crea y edita Admin; las usa todo el equipo.
export default function QuickReplies({ token, list, items, index, search, onSearch, clientName, canEdit, sending, draft, onPick, onSend, onChanged, onClose }) {
  const [form, setForm] = useState(null); // { id, title, body }
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const write = async (path, method, body) => {
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/api/whatsapp/inbox/shortcuts${path}`, { method, token, body, retries: 0 });
      setForm(null);
      await onChanged();
    } catch (err) {
      setError(err?.message || 'No se pudo guardar.');
    } finally {
      setSaving(false);
    }
  };
  const save = (event) => {
    event.preventDefault();
    const body = { title: form.title.trim(), body_text: form.body.trim() };
    if (!body.title || !body.body_text || saving) return;
    if (form.id) write(`/${form.id}`, 'PATCH', body); else write('', 'POST', { ...body, reply_type: 'text' });
  };
  const remove = () => {
    if (window.confirm(`¿Quitar «${form.title}» de las respuestas rápidas de todo el equipo?`)) write(`/${form.id}`, 'PATCH', { is_active: false });
  };
  const start = (title = '') => { setError(''); setForm({ id: null, title, body: draft }); };

  return (
    <div className="wa-quick" role="dialog" aria-label="Respuestas rápidas" onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); if (form) setForm(null); else onClose(); } }}>
      <div className="wa-quick-head">
        <strong>{form ? (form.id ? 'Editar respuesta' : 'Respuesta nueva') : 'Respuestas rápidas'}</strong>
        {!form && canEdit && <button type="button" className="wa-pill" onClick={() => start()}>Nueva</button>}
        <button type="button" className="wa-icon-btn" onClick={() => (form ? setForm(null) : onClose())} aria-label={form ? 'Volver a la lista' : 'Cerrar'}><NavIcon name="close" size={17} /></button>
      </div>
      {error && <p className="wa-quick-error" role="alert">{error}</p>}
      {form ? (
        <form className="wa-quick-form" onSubmit={save}>
          <label>Título<input type="text" maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} autoFocus={!form.title} /></label>
          <label>Mensaje<textarea rows={4} maxLength={2000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} autoFocus={Boolean(form.title)} /></label>
          <small>Escribe {'{nombre}'} donde quieras el nombre del cliente. Sale así: «{fillQuickReply(form.body || 'Hola {nombre}', clientName)}»</small>
          <div className="wa-quick-actions">
            {form.id && <button type="button" className="wa-pill is-danger" onClick={remove} disabled={saving}>Quitar</button>}
            <button type="submit" className="wa-pill wa-quote" disabled={saving || !form.title.trim() || !form.body.trim()}>{saving ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </form>
      ) : (
        <>
          {list?.length > 6 && <label className="wa-search wa-quick-search"><NavIcon name="search" size={17} /><input type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Buscar respuesta" aria-label="Buscar respuesta rápida" /></label>}
          <div className="wa-quick-list">
            {list === null && <p className="wa-quick-empty">Cargando…</p>}
            {list?.length === 0 && (
              <div className="wa-quick-empty">
                <p>{canEdit ? 'Todavía no hay ninguna. Escribe la primera, por ejemplo:' : 'Todavía no hay ninguna. Admin las escribe para todo el equipo.'}</p>
                {canEdit && <div className="wa-quick-ideas">{IDEAS.map((idea) => <button key={idea} type="button" className="wa-pill" onClick={() => start(idea)}>{idea}</button>)}</div>}
              </div>
            )}
            {list?.length > 0 && items.length === 0 && <p className="wa-quick-empty">Ninguna coincide.</p>}
            {items.map((item, i) => (
              <div key={item.id} className={`wa-quick-row ${i === index ? 'is-on' : ''}`}>
                <button type="button" className="wa-quick-pick" onClick={() => onPick(item)} title="Ponerla en el mensaje para revisarla">
                  <strong>{item.title}</strong><span>{fillQuickReply(item.body_text, clientName)}</span>
                </button>
                {canEdit && <button type="button" className="wa-icon-btn" onClick={() => { setError(''); setForm({ id: item.id, title: item.title, body: item.body_text }); }} title="Editar" aria-label={`Editar ${item.title}`}><NavIcon name="pencil" size={16} /></button>}
                <button type="button" className="wa-icon-btn wa-quick-send" onClick={() => onSend(item)} disabled={sending} title="Enviar ahora" aria-label={`Enviar ahora ${item.title}`}><NavIcon name="send" size={18} /></button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
