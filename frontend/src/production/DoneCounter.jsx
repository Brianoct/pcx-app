import { useEffect, useRef, useState } from 'react';

// «Hechas»: se escribe el número o se suma de a uno. Guarda solo, un momento
// después del último toque.
export default function DoneCounter({ label, swatch, qty, done, onSave }) {
  const [draft, setDraft] = useState(null);
  const pending = useRef({ timer: null, value: null });
  const save = useRef(onSave);
  useEffect(() => { save.current = onSave; });
  const flush = async () => {
    const { timer, value } = pending.current;
    clearTimeout(timer);
    if (value === null) return;
    pending.current = { timer: null, value: null };
    await save.current(value);
    if (pending.current.value === null) setDraft(null);
  };
  useEffect(() => () => { clearTimeout(pending.current.timer); if (pending.current.value !== null) save.current(pending.current.value); }, []);

  const change = (next) => {
    const value = Math.min(qty, Math.max(0, Number.parseInt(next, 10) || 0));
    setDraft(next === '' ? '' : value);
    clearTimeout(pending.current.timer);
    if (next === '') { pending.current = { timer: null, value: null }; return; }
    pending.current = { value, timer: setTimeout(flush, 700) };
  };
  const shown = draft ?? done;
  const current = Number(shown) || 0;
  return (
    <div className="pr-done">
      <span className="pr-done-name">{swatch && <i className="pr-swatch" style={{ background: swatch }} />}{label}</span>
      <button type="button" onClick={() => change(current - 1)} disabled={current <= 0} aria-label={`Una menos: ${label}`}>−</button>
      <input type="number" inputMode="numeric" min="0" max={qty} value={shown} onFocus={(event) => event.target.select()} onChange={(event) => change(event.target.value)} onBlur={() => { if (draft === '') setDraft(null); else flush(); }} aria-label={`Hechas: ${label}`} />
      <button type="button" onClick={() => change(current + 1)} disabled={current >= qty} aria-label={`Una más: ${label}`}>+</button>
      <span className="pr-done-of">de {qty}</span>
      <button type="button" className="pr-done-all" onClick={() => change(qty)} disabled={current >= qty}>Todas</button>
    </div>
  );
}
