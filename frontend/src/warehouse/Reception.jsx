import { useEffect, useState } from 'react';
import { apiRequest } from '../apiClient';
import { boliviaToday } from '../campaignShared';
import { useNavSummary } from '../navSummaryContext';
import { arrivals, checkCount, count, onTheWay, stageName, waitText } from '../production/prodRules';
import { formatWhen } from '../production/productionLine';
import useProduction from '../production/useProduction';
import { useToast } from '../ui/toastContext';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import '../production/production.css';

// Lo que llega de la planta. Si llegó completo es un clic; si no, se anota la
// diferencia. Solo lo intacto entra al stock: lo que falta para el mínimo
// vuelve solo a Planificación.
const CITIES = ['Cochabamba', 'Santa Cruz'];

export default function ProductionReception({ token, city, onlyOwn }) {
  const api = useProduction(token);
  const toast = useToast();
  const { refresh } = useNavSummary();
  const [view, setView] = useState(onlyOwn && CITIES.includes(city) ? city : '');
  const [form, setForm] = useState(null); // { id, intact, damaged }
  const [history, setHistory] = useState([]);
  const received = api.cards.filter((card) => card.stage === 'recepcion').length;

  useEffect(() => {
    let active = true;
    apiRequest('/api/production/receptions', { token }).then((res) => { if (active) setHistory(res?.receptions || []); }).catch(() => {});
    return () => { active = false; };
  }, [token, received]);

  const cards = arrivals(api.cards, view);
  const coming = onTheWay(api.line, view);
  const past = history.filter((row) => !view || row.store_location === view);
  const pieces = cards.reduce((sum, card) => sum + Number(card.required_qty || 0), 0);

  const receive = async (card, intact, damaged = 0) => {
    const res = await api.run(`/api/production/kanban/cards/${card.id}/receive`, { method: 'POST', body: { intact, damaged } });
    if (!res) return false;
    setForm(null);
    refresh({ force: true });
    toast.success(`${card.product_name}: ${intact} al stock de ${card.store_location}${damaged > 0 ? `, ${damaged} dañadas` : ''}`);
    return true;
  };
  const receiveAll = async () => {
    if (!window.confirm(`¿Llegaron completos los ${cards.length} lotes?\n\n${cards.map((card) => `${card.required_qty} × ${card.product_name}${view ? '' : ` (${card.store_location})`}`).join('\n')}\n\nEntran ${pieces} piezas al stock.`)) return;
    for (const card of cards) if (!(await receive(card, Number(card.required_qty)))) return;
  };
  const submit = (event, card) => {
    event.preventDefault();
    const result = checkCount(form, Number(card.required_qty));
    if (result.error) { toast.error(result.error); return; }
    if (result.extra > 0 && !window.confirm(`Venían ${card.required_qty} y anotaste ${result.intact + result.damaged}. ¿Está bien?`)) return;
    receive(card, result.intact, result.damaged);
  };

  return (
    <div className="pr-page">
      <header className="pr-head">
        <div><h2>Recepción</h2><p>{cards.length > 0 ? `${count(cards.length, 'lote')} por recibir, ${pieces} piezas` : 'Nada por recibir'}</p></div>
        <div className="seg" role="group" aria-label="Almacén">{['', ...CITIES].map((name) => <button key={name} type="button" aria-pressed={view === name} onClick={() => setView(name)}>{name || 'Todos'}</button>)}</div>
        {cards.length > 1 && <button type="button" className="crm-second-btn" disabled={api.busy} onClick={receiveAll}>Llegó todo completo</button>}
      </header>
      {api.failed && <div className="ad-note is-warn" role="alert">{api.failed} <button type="button" className="stk-link" onClick={() => api.reload()}>Reintentar</button></div>}
      {api.loading ? <p className="ad-loading">Cargando…</p> : (
        <>
          {cards.length === 0 ? <p className="pr-empty">Cuando la planta termine un lote, aparece aquí para contarlo.</p> : (
            <ul className="ad-list">
              {cards.map((card) => {
                const editing = form?.id === card.id;
                const result = editing ? checkCount(form, Number(card.required_qty)) : null;
                return (
                  <li key={card.id} className="pr-arrival">
                    <div className="pr-arrival-name"><strong>{card.product_name}</strong><small>{card.sku}{view ? '' : ` · ${card.store_location}`} · salió {waitText(card.last_moved_at || card.created_at, api.now)}</small></div>
                    <span className="pr-qty"><b>{card.required_qty}</b> piezas</span>
                    {editing ? (
                      <form onSubmit={(event) => submit(event, card)}>
                        <label className="ad-field"><span>Intactas</span><input type="number" min="0" inputMode="numeric" autoFocus value={form.intact} onFocus={(event) => event.target.select()} onChange={(event) => setForm({ ...form, intact: event.target.value })} /></label>
                        <label className="ad-field"><span>Dañadas</span><input type="number" min="0" inputMode="numeric" value={form.damaged} onFocus={(event) => event.target.select()} onChange={(event) => setForm({ ...form, damaged: event.target.value })} /></label>
                        <button type="submit" className="btn btn-primary ad-add" disabled={api.busy}>Guardar</button>
                        <button type="button" className="crm-second-btn" onClick={() => setForm(null)}>Cancelar</button>
                        <small className="pr-soft">{result.error || (result.missing > 0 ? `${result.missing === 1 ? 'Falta 1: no entra' : `Faltan ${result.missing}: no entran`} al stock.` : result.extra > 0 ? `${result.extra} más de las que venían.` : 'Cuadra con lo que venía.')}</small>
                      </form>
                    ) : (
                      <div className="pr-arrival-actions">
                        <button type="button" className="crm-second-btn" disabled={api.busy} onClick={() => setForm({ id: card.id, intact: String(card.required_qty), damaged: '0' })}>Hay diferencia</button>
                        <button type="button" className="btn btn-primary ad-add" disabled={api.busy} onClick={() => receive(card, Number(card.required_qty))}>Llegó completo</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="pr-two">
            {coming.length > 0 && (
              <section>
                <div className="pr-section-head"><h3>Por llegar de la planta</h3></div>
                <ul className="ad-list">{coming.map(({ entry, qty }) => <li key={entry.lot.key} className="pr-coming"><span><strong>{entry.lot.display_name}</strong><small>{qty} piezas · en {stageName(entry.lot.stage)}</small></span><span>{entry.unknown === 0 ? formatWhen(entry.finishAt, api.now) : ''}</span></li>)}</ul>
              </section>
            )}
            {past.length > 0 && (
              <section>
                <div className="pr-section-head"><h3>Recibido en 7 días</h3></div>
                <ul className="ad-list">{past.map((row) => <li key={`${row.card_id}-${row.moved_at}`} className="pr-coming"><span><strong>{row.name}</strong><small>{row.store_location} · {dayOf(row.moved_at)}{row.received_by ? ` · ${row.received_by}` : ''}</small></span><span>{row.intact}{row.damaged > 0 && <em className="pr-pill is-bad">{row.damaged} dañadas</em>}</span></li>)}</ul>
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const dayOf = (value) => {
  const day = new Date(new Date(value).getTime() - 4 * 3600000).toISOString().slice(0, 10);
  return day === boliviaToday() ? 'hoy' : new Date(value).toLocaleDateString('es-BO', { day: 'numeric', month: 'short' });
};
