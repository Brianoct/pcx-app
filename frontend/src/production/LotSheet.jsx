import { useEffect, useRef } from 'react';
import { boliviaToday } from '../campaignShared';
import NavIcon from '../NavIcon';
import { useToast } from '../ui/toastContext';
import DoneCounter from './DoneCounter';
import Measurements from './Measurements';
import { dayText, lotBreakdown, lotCode, lotStatus, nextStage, prevStage, spanText, stageName } from './prodRules';
import { formatLoad, formatWhen, moveItem } from './productionLine';
import { formatShortDate, printLotTicket } from './productionShared';

const printTicket = (entry, today) => {
  const { lot, steps } = entry;
  const { sedes, rows } = lotBreakdown(lot.members);
  const status = lotStatus(entry, today);
  const known = steps.filter((step) => step.known);
  return printLotTicket({
    title: lot.display_name,
    sku: lot.display_sku,
    qty: lot.total_qty,
    stageLabel: stageName(lot.stage),
    startDate: formatShortDate(lot.planned_date),
    dueDate: formatShortDate(lot.due_date),
    dueLabel: ['bad', 'warn'].includes(status.tone) ? status.text.toUpperCase() : '',
    colors: lot.is_variant_group ? rows.map((row) => ({ label: row.label, qty: row.qty })) : [],
    sedes: sedes.map((sede) => ({ sede, qty: rows.reduce((sum, row) => sum + (row.bySede[sede] || 0), 0) })),
    nextStages: lot.route.slice(lot.route.indexOf(lot.stage) + 1).filter((stage) => stage !== 'recepcion').map(stageName),
    lotId: lotCode(lot),
    stageEstimate: steps[0]?.known && steps[0].stage === lot.stage ? formatLoad(steps[0].minutes) : null,
    totalEstimate: known.length > 0 ? formatLoad(known.reduce((sum, step) => sum + step.minutes, 0)) : null
  });
};

// Piezas por color y por almacén.
export function Breakdown({ lot }) {
  const { sedes, rows } = lotBreakdown(lot.members);
  return (
    <table className="pr-table">
      <thead><tr><th>{lot.is_variant_group ? 'Color' : 'Producto'}</th>{sedes.map((sede) => <th key={sede}>{sede}</th>)}<th>Total</th></tr></thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.sku}>
            <td>{row.swatch && <i className="pr-swatch" style={{ background: row.swatch }} />}{row.label}</td>
            {sedes.map((sede) => <td key={sede}>{row.bySede[sede] || '—'}</td>)}
            <td><b>{row.qty}</b></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Todo lo de un lote en un panel: fechas, recorrido, avance, orden y mover.
// `column`: los lotes de su misma columna, para cambiar el orden.
export default function LotSheet({ token, entry, column = [], api, onClose }) {
  const { lot } = entry;
  const toast = useToast();
  const sheet = useRef(null);
  const today = boliviaToday();
  const planning = lot.stage === 'planificacion';
  const next = nextStage(lot);
  const prev = prevStage(lot);
  const status = lotStatus(entry, today);
  const place = column.findIndex((row) => row.lot.key === lot.key);
  const { rows } = lotBreakdown(lot.members);
  const paint = lot.route.indexOf('pintado');
  const byColor = lot.is_variant_group && paint >= 0 && lot.route.indexOf(lot.stage) >= paint;

  useEffect(() => {
    const before = document.activeElement;
    sheet.current?.focus();
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); before?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = async (stage) => { if (await api.move(lot, stage)) onClose(); };
  const shift = (to) => api.reorder(moveItem(column, place, to));

  return (
    <div className="crm-overlay" onClick={onClose}>
      <div className="crm-sheet" role="dialog" aria-modal="true" aria-label={lot.display_name} tabIndex={-1} ref={sheet} onClick={(event) => event.stopPropagation()}>
        <div className="crm-head">
          <div className="crm-head-title"><h3>{lot.display_name}</h3><p>{lot.total_qty} piezas · {planning ? 'por entrar a planta' : stageName(lot.stage)} · {lotCode(lot)}</p></div>
          <button type="button" className="crm-round" onClick={onClose} aria-label="Cerrar"><NavIcon name="close" size={18} /></button>
        </div>
        <div className="crm-body pr-sheet">
          <p className={`pr-status is-${status.tone}`}>{status.text}{entry.unknown === 0 && entry.finishAt && ` · estaría listo ${formatWhen(entry.finishAt, api.now)}`}</p>

          <div className="ad-fields">
            {planning && (
              <label className="ad-field"><span>Entra a planta</span>
                <input type="date" value={lot.planned_date || ''} min={today} disabled={api.busy} onChange={(event) => api.plan(lot, event.target.value)} />
              </label>
            )}
            <label className="ad-field"><span>Entrega</span>
              <input type="date" value={lot.due_date || ''} min={planning ? lot.planned_date || today : undefined} disabled={api.busy} onChange={(event) => api.setDue(lot, event.target.value)} />
            </label>
            {!planning && lot.planned_date && <p className="pr-entered">Entró a planta<br /><b>{dayText(lot.planned_date, today)}</b></p>}
          </div>

          <Measurements token={token} lot={lot} onResolved={() => api.reload({ silent: true })} />

          {!planning && (
            <section>
              <h4>Hechas en {stageName(lot.stage)}</h4>
              {byColor
                ? rows.map((row) => <DoneCounter key={row.sku} label={row.label} swatch={row.swatch} qty={row.qty} done={row.done} onSave={(value) => api.setDone(row.members, lot.stage, value)} />)
                : <DoneCounter label="Piezas" qty={lot.total_qty} done={lot.processed} onSave={(value) => api.setDone(lot.members, lot.stage, value)} />}
            </section>
          )}

          <section><h4>Colores y destino</h4><Breakdown lot={lot} /></section>

          {entry.steps.length > 0 && (
            <section>
              <h4>Recorrido</h4>
              <table className="pr-table">
                <tbody>
                  {entry.steps.map((step) => (
                    <tr key={step.stage}>
                      <td>{stageName(step.stage)}</td>
                      <td>{step.known ? formatLoad(step.minutes) : 'sin tiempo'}</td>
                      <td>{step.known ? spanText(step, api.now) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {entry.unknown > 0 && <small className="pr-soft">Los pasos sin tiempo cuentan como cero. Los minutos se cargan en Admin, Estructura y costo.</small>}
            </section>
          )}

          <div className="pr-sheet-more">
            {column.length > 1 && place >= 0 && (
              <div className="pr-order"><span>Turno {place + 1} de {column.length}</span>
                <button type="button" className="crm-second-btn" disabled={api.busy || place === 0} onClick={() => shift(0)}>Primero</button>
                <button type="button" className="crm-second-btn" disabled={api.busy || place === 0} onClick={() => shift(place - 1)}>Antes</button>
                <button type="button" className="crm-second-btn" disabled={api.busy || place === column.length - 1} onClick={() => shift(place + 1)}>Después</button>
              </div>
            )}
            {!planning && <button type="button" className="crm-second-btn" onClick={() => { if (!printTicket(entry, today)) toast.error('El navegador bloqueó la impresión. Permite ventanas emergentes para esta página.'); }}>Imprimir etiqueta del lote</button>}
            {prev && <button type="button" className="crm-second-btn" disabled={api.busy} onClick={() => go(prev)}>Devolver a {stageName(prev)}</button>}
          </div>
          {next && (
            <div className="crm-savebar">
              <button type="button" className="btn btn-primary ad-add pr-go" disabled={api.busy} onClick={() => go(next)}>{planning ? `Empezar ahora en ${stageName(next)}` : `Pasar a ${stageName(next)}`}</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
