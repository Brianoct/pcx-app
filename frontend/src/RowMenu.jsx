import { useEffect, useRef, useState } from 'react';

// Menú «⋯» de una fila. `items`: [{ key, icon, label, onClick, disabled, danger }].
// Se cierra al elegir, con Escape o al tocar fuera; se abre hacia arriba si
// abajo no entra.
export default function RowMenu({ label, items }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const root = useRef(null);
  const button = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!items.length) return null;

  const toggle = () => {
    const rect = button.current?.getBoundingClientRect();
    const height = items.length * 44 + 16;
    setUp(Boolean(rect) && rect.bottom + height > window.innerHeight && rect.top > height);
    setOpen((prev) => !prev);
  };

  return (
    <div className="row-menu" ref={root}>
      <button type="button" ref={button} className="row-menu-btn" aria-label={label} title="Más acciones" aria-expanded={open} onClick={toggle}>
        <span aria-hidden="true">⋯</span>
      </button>
      {open && (
        <div className={`row-menu-list ${up ? 'is-up' : ''}`}>
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`row-menu-item ${item.danger ? 'is-danger' : ''}`}
              disabled={item.disabled}
              onClick={() => { setOpen(false); item.onClick(); }}
            >
              <span aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
