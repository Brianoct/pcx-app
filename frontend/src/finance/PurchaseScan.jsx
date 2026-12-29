import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import NavIcon from '../NavIcon';
import { Field } from '../admin/AdminSheet';
import useAdminSave from '../admin/useAdminSave';
import { quantity } from './financeRules';
import '../crm.css';
import '../admin/admin.css';
import '../marketing/marketing.css';
import './finance.css';

// Se abre al escanear el QR de un insumo: un toque y queda en Compras.
export default function PurchaseScan({ token }) {
  const { token: code } = useParams();
  const navigate = useNavigate();
  const { save, saving } = useAdminSave(token);
  const [state, setState] = useState({ material: null, open: null, error: '' });
  const [form, setForm] = useState({ quantity: '1', priority: 'normal', note: '' });
  const [done, setDone] = useState(null);
  useEffect(() => {
    let active = true;
    apiRequest(`/api/procurement/materials/${encodeURIComponent(code)}`, { token })
      .then((data) => { if (!active) return; setState({ material: data.material, open: data.open_request || null, error: '' }); setForm((prev) => ({ ...prev, quantity: String(Number(data.material?.reorder_qty) > 0 ? data.material.reorder_qty : 1) })); })
      .catch((err) => active && setState({ material: null, open: null, error: err.message || 'No se pudo cargar el material' }));
    return () => { active = false; };
  }, [code, token]);
  const set = (field) => (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    const res = await save({ path: '/api/procurement/scan', method: 'POST', body: { token: code, priority: form.priority, quantity: Number(form.quantity), note: form.note.trim() || undefined }, queue: false, done: 'Agregado a Compras' });
    if (res?.request) setDone(res.request);
  };
  const { material, open, error } = state;
  if (error) return <div className="mk-page fi-scan"><p className="ad-note is-warn">{error}</p><button type="button" className="crm-second-btn" onClick={() => navigate('/')}>Ir al inicio</button></div>;
  if (!material) return <p className="ad-loading">Buscando el material…</p>;
  const unit = material.unit_measure || 'unidades';
  return (
    <div className="mk-page fi-scan">
      <section className="mk-card">
        <h2>{material.name}</h2>
        <p className="mk-muted">{[material.code, material.supplier].filter(Boolean).join(' · ')}</p>
        {done ? (
          <>
            <p className="ad-note is-ok"><NavIcon name="check" size={18} />Quedó en Compras: {quantity(done.quantity, material.unit_measure)} en total.</p>
            <button type="button" className="crm-second-btn" onClick={() => navigate('/')}>Listo</button>
          </>
        ) : (
          <form onSubmit={submit}>
            {open && <p className="ad-note is-warn">Ya hay {quantity(open.quantity, material.unit_measure)} en la lista. Esto se suma.</p>}
            <div className="ad-fields">
              <Field label={`Cuánto falta (${unit})`}><input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.quantity} onChange={set('quantity')} /></Field>
              <Field label="Prioridad"><select value={form.priority} onChange={set('priority')}><option value="normal">Normal</option><option value="urgent">Urgente</option><option value="low">Puede esperar</option></select></Field>
              <Field label="Nota (opcional)" wide><input value={form.note} maxLength={1000} onChange={set('note')} /></Field>
            </div>
            <button type="submit" className="btn btn-primary crm-main-btn" disabled={saving || !(Number(form.quantity) > 0)}>{saving ? 'Agregando…' : 'Agregar a Compras'}</button>
          </form>
        )}
      </section>
    </div>
  );
}
