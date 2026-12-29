import { useEffect, useRef, useState } from 'react';
import { followUpInfo, followUpPresets, shortDay } from '../crmRules';
import NavIcon from '../NavIcon';

// Próximo seguimiento: dos toques para agendar (abrir y elegir cuándo).
export default function FollowUpPicker({ value, note, name, onChange }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const root = useRef(null);
  const button = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  const toggle = () => {
    const rect = button.current?.getBoundingClientRect();
    setUp(Boolean(rect) && rect.bottom + 300 > window.innerHeight && rect.top > 300);
    setOpen((prev) => !prev);
  };
  const pick = (day) => { setOpen(false); onChange(day); };
  const info = followUpInfo(value);
  return (
    <div className="cu-follow" ref={root}>
      <button type="button" ref={button} className={`cu-follow-btn is-${info.kind}`} onClick={toggle} aria-expanded={open} aria-label={`Seguimiento de ${name}: ${info.label}`} title={note || 'Próximo seguimiento'}>
        <NavIcon name="plan" size={15} />{info.label}
      </button>
      {open && (
        <div className={`cu-follow-menu ${up ? 'is-up' : ''}`}>
          {value && <button type="button" className="is-done" onClick={() => pick('')}><NavIcon name="check" size={15} />Ya lo contacté, quitar</button>}
          {followUpPresets().map((preset) => (
            <button key={preset.key} type="button" onClick={() => pick(preset.day)}>{preset.label}<small>{shortDay(preset.day)}</small></button>
          ))}
          <label>Otra fecha<input type="date" value={value || ''} onChange={(event) => { if (event.target.value) pick(event.target.value); }} /></label>
        </div>
      )}
    </div>
  );
}
