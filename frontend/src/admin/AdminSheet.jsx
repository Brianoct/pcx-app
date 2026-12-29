import { useEffect, useRef } from 'react';
import NavIcon from '../NavIcon';

// Panel lateral para agregar o editar. Con cambios sin guardar, pregunta antes de cerrar.
// `onSubmit` recibe el envío; `footer` queda siempre a la vista abajo.
export default function AdminSheet({ title, subtitle, dirty = false, onClose, onSubmit, footer, children }) {
  const sheet = useRef(null);
  const close = () => {
    if (dirty && !window.confirm('Hay cambios sin guardar. ¿Cerrar igual?')) return;
    onClose();
  };
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });
  useEffect(() => {
    const before = document.activeElement;
    sheet.current?.focus();
    const onKey = (event) => { if (event.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, []);
  const submit = (event) => { event.preventDefault(); onSubmit?.(); };

  return (
    <div className="crm-overlay" onClick={close}>
      <div className="crm-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={sheet} onClick={(event) => event.stopPropagation()}>
        <div className="crm-head">
          <div className="crm-head-title"><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>
          <button type="button" className="crm-round" onClick={close} aria-label="Cerrar"><NavIcon name="close" size={18} /></button>
        </div>
        <form className="crm-body ad-form" onSubmit={submit}>
          {children}
          {footer && <div className="crm-savebar">{footer}</div>}
        </form>
      </div>
    </div>
  );
}

export const Field = ({ label, hint, wide = false, children }) => (
  <label className={`ad-field ${wide ? 'is-wide' : ''}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
);

export function Switch({ on, label, disabled, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`ad-switch ${on ? 'is-on' : ''}`} disabled={disabled} onClick={onChange}><span /></button>
  );
}

export const Search = ({ value, onChange, placeholder }) => (
  <label className="stk-search ad-search">
    <NavIcon name="search" size={18} />
    <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder} />
  </label>
);
