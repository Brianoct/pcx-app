import { useEffect, useRef } from 'react';
import { LOST_REASONS } from '../crmRules';

// «¿Por qué se perdió?»: un toque en el motivo y queda guardado.
export default function LostReasonDialog({ name, onPick, onCancel }) {
  const first = useRef(null);
  useEffect(() => {
    first.current?.focus();
    const onKey = (event) => { if (event.key === 'Escape') { event.stopPropagation(); onCancel(); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onCancel]);
  return (
    <div className="cu-dialog-back" onClick={(event) => { event.stopPropagation(); onCancel(); }}>
      <div className="cu-dialog" role="dialog" aria-modal="true" aria-label={`Por qué se perdió ${name}`} onClick={(event) => event.stopPropagation()}>
        <strong>¿Por qué se perdió?</strong>
        <span>{name}</span>
        <div className="cu-dialog-options">
          {LOST_REASONS.map((reason, index) => <button key={reason} ref={index === 0 ? first : null} type="button" onClick={() => onPick(reason)}>{reason}</button>)}
        </div>
        <button type="button" className="cu-dialog-cancel" onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}
