import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE, apiRequest } from '../apiClient';
import NavIcon from '../NavIcon';
import AdminSheet, { Field } from '../admin/AdminSheet';
import useAdminSave from '../admin/useAdminSave';
import { sortProductsByCatalogOrder } from '../productCatalog';
import { comboTotals, money, rangeText } from './marketingRules';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import './marketing.css';

// La foto se achica en el navegador antes de subirla.
const downscaleImage = (file, { maxDim = 800, quality = 0.82 } = {}) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    resolve(canvas.toDataURL('image/jpeg', quality));
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen')); };
  img.src = url;
});
const imageUrl = (raw) => (!raw ? '' : /^(https?:|data:)/i.test(raw) ? raw : `${String(API_BASE || '').replace(/\/+$/, '')}${raw}`);
const saleText = (combo) => {
  if (!combo.campaign_id) return null;
  if (combo.on_sale) return { text: 'A la venta', className: 'is-en_curso' };
  return { text: 'No está a la venta', className: 'is-preparacion' };
};

function ComboSheet({ combo, products, token, onClose, onSaved }) {
  const { save, saving, toast } = useAdminSave(token);
  const [dirty, setDirty] = useState(false);
  const [photo, setPhoto] = useState(combo?.image_url || '');
  const [form, setForm] = useState({
    name: combo?.name || '', product_line: combo?.product_line === 'armonia' ? 'armonia' : 'acero',
    items: (combo?.items || []).map((item) => ({ sku: String(item.sku).toUpperCase(), quantity: Number(item.quantity) || 1 })),
    sf: combo ? String(Number(combo.sf_price)) : '', cf: combo ? String(Number(combo.cf_price)) : ''
  });
  const change = (next) => { setDirty(true); setForm((prev) => ({ ...prev, ...next })); };
  const nameOf = (sku) => products.find((p) => p.sku === sku)?.name || sku;
  const base = comboTotals(form.items, products);
  // Los precios siguen a los productos conservando la misma rebaja en Bs.
  const setItems = (items) => {
    const next = comboTotals(items, products);
    const cut = form.sf === '' ? 0 : Math.max(0, base.sf - Number(form.sf));
    const cutCf = form.cf === '' ? cut : Math.max(0, base.cf - Number(form.cf));
    change({ items, sf: String(Math.max(0, Math.round((next.sf - cut) * 100) / 100)), cf: String(Math.max(0, Math.round((next.cf - cutCf) * 100) / 100)) });
  };
  // Misma rebaja en Bs con y sin factura, como siempre.
  const setPercent = (percent) => { const cut = (base.sf * percent) / 100; change({ sf: String(Math.round((base.sf - cut) * 100) / 100), cf: String(Math.round((base.cf - cut) * 100) / 100) }); };
  const pickPhoto = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try { setPhoto(await downscaleImage(file)); setDirty(true); } catch (err) { toast.error(err.message); }
  };
  const submit = async () => {
    const res = await save({ path: combo ? `/api/combos/${combo.id}` : '/api/combos', method: combo ? 'PUT' : 'POST', queue: photo === (combo?.image_url || ''), label: `Combo ${form.name}`, done: 'Combo guardado',
      body: { name: form.name, sf: Number(form.sf), cf: Number(form.cf), product_line: form.product_line, products: form.items } });
    if (!res) return;
    const id = combo?.id || res.id;
    if (!res.queued && id && photo !== (combo?.image_url || '')) {
      try { await apiRequest(`/api/combos/${id}/image`, photo ? { method: 'POST', token, body: { data_url: photo }, timeoutMs: 20000 } : { method: 'DELETE', token }); } catch { toast.error('El combo se guardó, pero la foto no se pudo cambiar.'); }
    }
    onSaved();
  };
  const remove = async () => {
    if (!window.confirm(`¿Eliminar "${combo.name}"? Ya no se podrá cotizar.`)) return;
    if (await save({ path: `/api/combos/${combo.id}`, method: 'DELETE', queue: false, done: 'Combo eliminado' })) onSaved();
  };
  const saving_bs = base.sf - Number(form.sf || 0);
  return (
    <AdminSheet title={combo ? combo.name : 'Nuevo combo'} dirty={dirty} onClose={onClose} onSubmit={submit}
      footer={<>{combo && <button type="button" className="crm-second-btn is-danger" disabled={saving} onClick={remove}>Eliminar</button>}<button type="submit" className="btn btn-primary crm-main-btn" disabled={saving || !form.name.trim() || form.items.length === 0 || form.sf === '' || form.cf === ''}>{saving ? 'Guardando…' : 'Guardar'}</button></>}>
      <div className="ad-fields">
        <Field label="Nombre" wide><input value={form.name} maxLength={120} onChange={(event) => change({ name: event.target.value })} /></Field>
        <Field label="Agregar producto" wide>
          <select value="" onChange={(event) => event.target.value && setItems([...form.items, { sku: event.target.value, quantity: 1 }])}>
            <option value="">Elige un producto</option>
            {products.filter((p) => !form.items.some((item) => item.sku === p.sku)).map((p) => <option key={p.sku} value={p.sku}>{p.name} ({p.sku})</option>)}
          </select>
        </Field>
        {form.items.length > 0 && (
          <ul className="mk-gifts ad-field is-wide">{form.items.map((item) => (
            <li key={item.sku}><span>{nameOf(item.sku)}</span>
              <input type="number" min="1" inputMode="numeric" aria-label={`Cantidad de ${nameOf(item.sku)}`} value={item.quantity} onChange={(event) => setItems(form.items.map((row) => (row.sku === item.sku ? { ...row, quantity: Math.max(1, Number.parseInt(event.target.value, 10) || 1) } : row)))} />
              <button type="button" className="mk-icon" aria-label={`Quitar ${nameOf(item.sku)}`} onClick={() => setItems(form.items.filter((row) => row.sku !== item.sku))}><NavIcon name="close" size={16} /></button></li>
          ))}</ul>
        )}
        <Field label="Precio sin factura (Bs)"><input type="number" min="0" step="0.01" inputMode="decimal" value={form.sf} onChange={(event) => change({ sf: event.target.value })} /></Field>
        <Field label="Precio con factura (Bs)"><input type="number" min="0" step="0.01" inputMode="decimal" value={form.cf} onChange={(event) => change({ cf: event.target.value })} /></Field>
        {form.items.length > 0 && <div className="ad-field is-wide"><small>Por separado suma {money(base.sf)} sin factura.{saving_bs > 0.5 ? ` El cliente ahorra ${money(saving_bs)}.` : ''} Aplicar rebaja:</small><div className="crm-pills">{[5, 10, 15, 20].map((percent) => <button key={percent} type="button" onClick={() => setPercent(percent)}>{percent}%</button>)}</div></div>}
        <Field label="Línea"><select value={form.product_line} onChange={(event) => change({ product_line: event.target.value })}><option value="acero">Acero</option><option value="armonia">Armonía</option></select></Field>
        <Field label={photo ? 'Cambiar foto' : 'Foto'}><input type="file" accept="image/*" onChange={pickPhoto} /></Field>
        {photo && <div className="ad-field is-wide"><img src={imageUrl(photo)} alt="" style={{ width: 120, borderRadius: 10 }} /><button type="button" className="mk-field-link" onClick={() => { setPhoto(''); setDirty(true); }}>Quitar foto</button></div>}
      </div>
    </AdminSheet>
  );
}

export default function Combos({ token }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(null);
  const load = useCallback(() => Promise.all([apiRequest('/api/product-catalog', { token }), apiRequest('/api/combos', { token })])
    .then(([products, combos]) => {
      setData({ products: sortProductsByCatalogOrder(Array.isArray(products) ? products : []), combos: Array.isArray(combos) ? combos : [] });
      setError('');
    })
    .catch((err) => setError(err.message || 'No se pudo cargar')), [token]);
  useEffect(() => { load(); }, [load]);
  if (!data) return <div className="mk-page"><p className="ad-loading">{error || 'Cargando combos…'}</p></div>;
  return (
    <div className="mk-page">
      <div className="mk-bar"><p className="mk-muted" style={{ margin: 0 }}>Varios productos a un solo precio.</p><button type="button" className="btn btn-primary ad-add" onClick={() => setSheet({})}>Nuevo combo</button></div>
      {error && <p className="ad-note is-warn">{error}</p>}
      {data.combos.length === 0 && <p className="mk-muted">Todavía no hay combos.</p>}
      <ul className="ad-list">
        {data.combos.map((combo) => {
          const base = comboTotals(combo.items.map((item) => ({ ...item, sku: String(item.sku).toUpperCase() })), data.products);
          const sale = saleText(combo);
          const cut = base.sf - Number(combo.sf_price);
          return (
            <li key={combo.id}>
              <button type="button" className="ad-row ad-row-combo" onClick={() => setSheet({ combo })}>
                {combo.image_url ? <img src={imageUrl(combo.image_url)} alt="" loading="lazy" /> : <span className="ad-nophoto">Sin foto</span>}
                <span className="ad-name"><strong>{combo.name}</strong><small>{combo.items.length} productos{cut > 0.5 ? `, ahorra ${money(cut)}` : ''}</small>{combo.campaign_name && <small>{combo.campaign_name}, {rangeText(combo.campaign_start, combo.campaign_end)}</small>}</span>
                <span className="ad-amount">{money(combo.sf_price)}<small>{money(combo.cf_price)} con factura</small>{sale && <small><span className={`mk-phase ${sale.className}`}>{sale.text}</span></small>}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mk-muted">Para vender un combo solo en unas fechas, agrégalo desde <button type="button" className="stk-link" onClick={() => navigate('/campanas')}>Campañas</button>.</p>
      {sheet && <ComboSheet combo={sheet.combo} products={data.products} token={token} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); load(); }} />}
    </div>
  );
}
