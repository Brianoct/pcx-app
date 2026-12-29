import { useEffect, useState } from 'react';
import { apiRequest } from '../apiClient';
import NavIcon from '../NavIcon';
import AdminSheet, { Field } from '../admin/AdminSheet';
import useAdminSave from '../admin/useAdminSave';
import { PROMO_TOOLS, promoConfig, promoDetail, promoForm } from './marketingRules';

const MIN_HINT = { sorteo: 'Para participar. Vacío: cualquier compra.', cupon: 'Para ganar el cupón. Vacío: cualquier compra.' };
const NAMES = { envio_gratis: 'Envío gratis', regalo: 'Regalo por tu compra', descuento_accesorios: 'Descuento en accesorios', cupon: 'Cupón para tu próxima compra', sorteo: 'Sorteo PCX' };

// Crear o corregir una promo. Dentro de una campaña usa sus fechas y se
// enciende y apaga con ella; suelta, lleva fechas propias.
export default function PromoSheet({ promo = null, campaign = null, token, onClose, onSaved }) {
  const { save, saving, toast } = useAdminSave(token);
  const [form, setForm] = useState(() => promoForm(promo));
  const [dirty, setDirty] = useState(false);
  const [products, setProducts] = useState(null);
  const inCampaign = Boolean(campaign || promo?.follows_campaign);
  const tool = PROMO_TOOLS[form.tool];
  const change = (next) => { setDirty(true); setForm((prev) => ({ ...prev, ...next })); };
  const set = (field) => (event) => change({ [field]: event.target.value });

  useEffect(() => {
    if (form.tool !== 'regalo' || products) return;
    apiRequest('/api/product-catalog', { token })
      .then((data) => setProducts((Array.isArray(data) ? data : data?.products || []).map((row) => ({ sku: String(row.sku || '').toUpperCase(), name: row.name || row.sku })).sort((a, b) => a.name.localeCompare(b.name, 'es'))))
      .catch(() => setProducts([]));
  }, [form.tool, products, token]);

  if (!form.tool) {
    return (
      <AdminSheet title="Qué promo quieres" subtitle={campaign?.name} onClose={onClose}>
        <div className="mk-tools">
          {Object.entries(PROMO_TOOLS).map(([key, meta]) => (
            <button key={key} type="button" onClick={() => setForm({ ...form, tool: key, name: NAMES[key] })}><NavIcon name={meta.icon} size={20} /><span>{meta.label}<small>{meta.hint}</small></span></button>
          ))}
        </div>
      </AdminSheet>
    );
  }

  const nameOf = (sku) => products?.find((p) => p.sku === sku)?.name || (promo?.config?.gift_items || []).find((item) => item.sku === sku)?.name || sku;
  const choice = form.gift_mode === 'eleccion';
  const submit = async () => {
    if (form.tool === 'regalo' && form.gift_items.length === 0) { toast.error('Elige al menos un producto de regalo'); return; }
    const body = { name: form.name, config: promoConfig(form) };
    if (campaign && !promo) Object.assign(body, { campaign_id: campaign.id, follows_campaign: true });
    if (!inCampaign) Object.assign(body, { starts_on: form.starts_on || null, ends_on: form.ends_on || null });
    if (!promo) Object.assign(body, { tool: form.tool, active: false });
    const res = await save({ path: promo ? `/api/promos/${promo.id}` : '/api/promos', method: promo ? 'PATCH' : 'POST', body, queue: false, done: promo ? 'Promo guardada' : campaign ? 'Promo agregada a la campaña' : 'Promo creada. Enciéndela cuando quieras usarla.' });
    if (res) onSaved(res.id);
  };
  const preview = promoDetail({ tool: form.tool, config: { ...promoConfig(form), gift_items: form.gift_items.map((item) => ({ ...item, qty: choice ? 1 : item.qty, name: nameOf(item.sku) })) } });

  return (
    <AdminSheet title={promo ? form.name || tool.label : tool.label} subtitle={promo ? tool.label : campaign?.name} dirty={dirty} onClose={onClose} onSubmit={submit}
      footer={<button type="submit" className="btn btn-primary crm-main-btn" disabled={saving || !form.name.trim()}>{saving ? 'Guardando…' : promo ? 'Guardar' : 'Agregar'}</button>}>
      <div className="ad-fields">
        <Field label="Nombre" wide hint="Sale en Cotizar y en la proforma."><input value={form.name} maxLength={120} onChange={set('name')} /></Field>
        {(form.tool === 'cupon' || form.tool === 'descuento_accesorios') && <Field label="Descuento (%)"><input type="number" min="1" max="100" inputMode="numeric" value={form.discount_percent} onChange={set('discount_percent')} /></Field>}
        <Field label="Compra mínima (Bs)" hint={MIN_HINT[form.tool] || 'Vacío: cualquier compra.'}><input type="number" min="0" inputMode="numeric" value={form.min_total} onChange={set('min_total')} /></Field>
        {form.tool === 'cupon' && <Field label="Días para usarlo" hint="Desde que se paga la compra."><input type="number" min="1" max="365" inputMode="numeric" value={form.validity_days} onChange={set('validity_days')} /></Field>}
        {form.tool === 'sorteo' && (
          <>
            <Field label="Bs por ticket" hint="Vacío: 1 ticket por cliente."><input type="number" min="0" inputMode="numeric" value={form.bs_per_ticket} onChange={set('bs_per_ticket')} /></Field>
            <Field label="Máximo de tickets por compra"><input type="number" min="1" max="100" inputMode="numeric" value={form.max_tickets} onChange={set('max_tickets')} /></Field>
          </>
        )}
        {form.tool === 'regalo' && (
          <>
            <Field label="Qué se lleva cada compra" wide><select value={form.gift_mode} onChange={set('gift_mode')}><option value="eleccion">Un regalo, a elegir de la lista</option><option value="paquete">Todos los regalos de la lista</option></select></Field>
            <Field label="Agregar regalo" wide>
              <select value="" onChange={(event) => event.target.value && change({ gift_items: [...form.gift_items, { sku: event.target.value, qty: 1 }] })}>
                <option value="">{products ? 'Elige un producto' : 'Cargando…'}</option>
                {(products || []).filter((p) => !form.gift_items.some((item) => item.sku === p.sku)).map((p) => <option key={p.sku} value={p.sku}>{p.name} ({p.sku})</option>)}
              </select>
            </Field>
            {form.gift_items.length > 0 && (
              <ul className="mk-gifts ad-field is-wide">{form.gift_items.map((item) => (
                <li key={item.sku}>
                  <span>{nameOf(item.sku)}</span>
                  {!choice && <input type="number" min="1" max="100" inputMode="numeric" aria-label={`Unidades de ${nameOf(item.sku)} por compra`} value={item.qty} onChange={(event) => change({ gift_items: form.gift_items.map((row) => (row.sku === item.sku ? { ...row, qty: Math.max(1, Math.min(100, Number.parseInt(event.target.value, 10) || 1)) } : row)) })} />}
                  <button type="button" className="mk-icon" aria-label={`Quitar ${nameOf(item.sku)}`} onClick={() => change({ gift_items: form.gift_items.filter((row) => row.sku !== item.sku) })}><NavIcon name="close" size={16} /></button>
                </li>
              ))}</ul>
            )}
            <Field label="Cuántos hay de cada regalo" hint="El sitio muestra cuántos quedan. Solo descuentan las ventas pagadas. Vacío: sin tope." wide><input type="number" min="1" inputMode="numeric" value={form.gift_limit} onChange={set('gift_limit')} /></Field>
          </>
        )}
        {!inCampaign && (
          <>
            <Field label="Empieza (opcional)"><input type="date" value={form.starts_on} onChange={set('starts_on')} /></Field>
            <Field label="Termina (opcional)"><input type="date" value={form.ends_on} onChange={set('ends_on')} /></Field>
          </>
        )}
      </div>
      <details className="ad-fold">
        <summary>No combinar con otra promo</summary>
        <Field label="Grupo" hint="Dos promos con el mismo grupo no van en la misma venta: el vendedor elige una."><input value={form.exclusion_group} maxLength={40} onChange={set('exclusion_group')} placeholder="ej. descuentos" /></Field>
      </details>
      <p className="ad-note"><strong>Así queda.</strong> {preview}.{inCampaign ? ' Se enciende y se apaga con la campaña.' : ''}</p>
    </AdminSheet>
  );
}
