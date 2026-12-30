import { useRef, useState } from 'react';
import { apiRequest } from '../apiClient';
import { Field } from '../admin/AdminSheet';
import RowMenu from '../RowMenu';
import NavIcon from '../NavIcon';
import { shrinkPhoto } from '../photo';
import { imageSrc } from '../siteMedia';
import { useToast } from '../ui/toastContext';

export function Text({ label, hint, value, onChange, multiline = false, ...rest }) {
  const props = { value: value ?? '', onChange: (event) => onChange(event.target.value), ...rest };
  return <Field label={label} hint={hint} wide>{multiline ? <textarea rows={3} {...props} /> : <input type="text" {...props} />}</Field>;
}

export function Photo({ label, hint, value, onChange, token }) {
  const toast = useToast();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const res = await apiRequest('/api/site-assets', { method: 'POST', token, body: { data_url: await shrinkPhoto(file) } });
      onChange(res.url);
    } catch (err) {
      toast.error(err.message || 'No se pudo subir la foto');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const src = imageSrc(value);
  return (
    <div className="ad-field is-wide">
      <span>{label}</span>
      <div className="se-photo">
        <span className="se-thumb">{src ? <img src={src} alt="" /> : 'Sin foto'}</span>
        <button type="button" className="crm-second-btn" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Subiendo…' : src ? 'Cambiar' : 'Subir foto'}</button>
        {src && <button type="button" className="stk-link" disabled={busy} onClick={() => onChange('')}>Quitar</button>}
        <input ref={input} type="file" accept="image/*" hidden aria-label={label} onChange={(event) => upload(event.target.files?.[0])} />
      </div>
      {hint && <small>{hint}</small>}
    </div>
  );
}

// Lista de elementos: se ve el nombre de cada uno y se abre al tocarlo.
// `title(item)` da el nombre; `children(item, set)` dibuja sus campos.
export function Items({ label, hint, items, onChange, blank, add, max = 12, title, children }) {
  const list = Array.isArray(items) ? items : [];
  const [open, setOpen] = useState(-1);
  const move = (from, to) => {
    const next = [...list];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setOpen(-1);
    onChange(next);
  };
  return (
    <div className="se-items">
      <h4>{label}</h4>
      {hint && <p className="ad-hint">{hint}</p>}
      {list.map((item, i) => (
        <div key={i} className={`se-item ${open === i ? 'is-open' : ''}`}>
          <div className="se-item-head">
            <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}><NavIcon name="chevron" size={16} /><span>{title(item) || 'Sin completar'}</span></button>
            <RowMenu label={`Opciones de ${title(item) || `elemento ${i + 1}`}`} items={[
              ...(i > 0 ? [{ key: 'up', icon: '↑', label: 'Subir', onClick: () => move(i, i - 1) }] : []),
              ...(i < list.length - 1 ? [{ key: 'down', icon: '↓', label: 'Bajar', onClick: () => move(i, i + 1) }] : []),
              { key: 'remove', icon: '×', label: 'Quitar', danger: true, onClick: () => { setOpen(-1); onChange(list.filter((_, n) => n !== i)); } }
            ]} />
          </div>
          {open === i && <div className="ad-fields se-item-body">{children(item, (patch) => onChange(list.map((row, n) => (n === i ? { ...row, ...patch } : row))))}</div>}
        </div>
      ))}
      {list.length < max && <button type="button" className="crm-second-btn" onClick={() => { onChange([...list, { ...blank }]); setOpen(list.length); }}>{add}</button>}
    </div>
  );
}
