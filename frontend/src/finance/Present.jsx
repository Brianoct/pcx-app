import { useEffect, useRef, useState } from 'react';
import NavIcon from '../NavIcon';
import Board from './Board';
import { SHARE_PARTS, defaultParts, monthTitle } from './financeRules';

// Pantalla completa para la reunión: se elige qué se muestra antes de proyectar.
export default function Present({ data, trend, onClose }) {
  const [parts, setParts] = useState(defaultParts);
  const [busy, setBusy] = useState(false);
  const root = useRef(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const node = root.current;
    const before = document.activeElement;
    node?.focus();
    const onKey = (event) => { if (event.key === 'Escape') close.current(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); before?.focus?.(); };
  }, []);
  const pdf = async () => {
    setBusy(true);
    try { const { sharePdf } = await import('./financePdf'); await sharePdf(data, trend, parts); } finally { setBusy(false); }
  };
  return (
    <div className="fi-present" role="dialog" aria-modal="true" aria-label={`Resumen de ${monthTitle(data.month)}`} tabIndex={-1} ref={root}>
      <header>
        <div><small>PCX, resumen del mes</small><h2>{monthTitle(data.month)}{data.in_progress ? ' (en curso)' : ''}</h2></div>
        <div className="fi-present-tools">
          <button type="button" className="crm-second-btn" disabled={busy} onClick={pdf}><NavIcon name="share" size={17} />PDF</button>
          {document.fullscreenEnabled && <button type="button" className="crm-second-btn fi-full" onClick={() => root.current?.requestFullscreen().catch(() => {})}>Pantalla completa</button>}
          <button type="button" className="crm-round" aria-label="Cerrar" onClick={onClose}><NavIcon name="close" size={18} /></button>
        </div>
      </header>
      <div className="fi-parts" role="group" aria-label="Qué mostrar">{SHARE_PARTS.map((part) => <button key={part.key} type="button" aria-pressed={parts[part.key]} onClick={() => setParts((prev) => ({ ...prev, [part.key]: !prev[part.key] }))}>{parts[part.key] && <NavIcon name="check" size={14} />}{part.label}</button>)}</div>
      <Board data={data} trend={trend} parts={parts} />
    </div>
  );
}
