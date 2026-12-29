import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import NavIcon from '../NavIcon';
import RowMenu from '../RowMenu';
import AdminSheet, { Switch } from '../admin/AdminSheet';
import useAdminSave from '../admin/useAdminSave';
import { boliviaToday } from '../campaignShared';
import { normalizeRole } from '../roleAccess';
import PromoSheet from './PromoSheet';
import { PROMO_TOOLS, money, promoDetail, rangeText, shortDate } from './marketingRules';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import './marketing.css';

const CODE_STATUS = { valida: 'Pagado', pendiente: 'Falta pagar', canjeada: 'Usado', ganadora: 'Ganador' };
const datesOf = (promo) => {
  const { starts_on: start, ends_on: end } = promo;
  return start && end ? rangeText(start, end) : end ? `hasta el ${shortDate(end)}` : start ? `desde el ${shortDate(start)}` : 'sin fecha de fin';
};

// Clientes con ticket o cupón. En un sorteo, desde aquí se registra al ganador.
function CodesSheet({ promo, token, canManage, onClose, onChanged }) {
  const { save, saving, toast } = useAdminSave(token);
  const [codes, setCodes] = useState(null);
  const raffle = promo.tool === 'sorteo';
  const load = useCallback(() => apiRequest(`/api/promos/${promo.id}/codes`, { token }).then((data) => setCodes(data?.codes || [])).catch((err) => { setCodes([]); toast.error(err.message || 'No se pudo cargar'); }), [promo.id, token, toast]);
  useEffect(() => { load(); }, [load]);
  const winner = async (code) => {
    if (!window.confirm(`Registrar a ${code.customer_name || code.code} como ganador de "${promo.name}". ¿Confirmar?`)) return;
    if (await save({ path: `/api/promos/${promo.id}/winner`, body: { code_id: code.id }, queue: false, done: 'Ganador registrado' })) { load(); onChanged(); }
  };
  const draw = async () => {
    if (!window.confirm(`Se elige un ganador al azar entre los tickets pagados de "${promo.name}". ¿Sortear ahora?`)) return;
    const res = await save({ path: `/api/promos/${promo.id}/draw`, method: 'POST', queue: false });
    if (res) { toast.success(`Ganó ${res.winner?.customer_name || 'el cliente'} (${res.winner?.code})`); load(); onChanged(); }
  };
  const print = async () => {
    const { printSorteoTickets } = await import('./sorteoTickets');
    const printed = printSorteoTickets(promo, codes);
    if (printed) toast.success(`${printed} tickets listos para imprimir`); else toast.info('Aún no hay tickets pagados para imprimir.');
  };
  const paid = (codes || []).reduce((sum, code) => sum + Number(code.tickets || 0), 0);
  return (
    <AdminSheet title={raffle ? 'Tickets del sorteo' : 'Cupones entregados'} subtitle={promo.name} onClose={onClose}
      footer={raffle && canManage && paid > 0 && <><button type="button" className="crm-second-btn" onClick={print}>Imprimir {paid} tickets</button><button type="button" className="btn btn-primary crm-main-btn" disabled={saving} onClick={draw}>Sortear</button></>}>
      {!codes ? <p className="mk-muted">Cargando…</p> : codes.length === 0 ? <p className="mk-muted">Todavía ninguno. Se crean solos cuando una cotización llega a la compra mínima.</p> : (
        <ul className="mk-codes">
          {codes.map((code) => (
            <li key={code.id}>
              <div><strong>{code.customer_name || 'Cliente'}</strong><span className={`mk-phase ${code.status === 'ganadora' || code.status === 'canjeada' ? 'is-en_curso' : ''}`}>{!raffle && code.status === 'valida' ? 'Activo' : CODE_STATUS[code.status] || 'Falta pagar'}</span></div>
              <small>{code.code} · {code.customer_phone}{raffle ? ` · ${code.tickets} ${Number(code.tickets) === 1 ? 'ticket pagado' : 'tickets pagados'}` : ` · ${Number(code.meta?.discount_percent || 0)}%${code.meta?.expires_on ? ` · vence el ${shortDate(code.meta.expires_on)}` : ''}${code.redeemed_quote_id ? ` · usado en #${code.redeemed_quote_id}` : ''}`}</small>
              <small>{(code.quotes || []).map((quote) => `#${quote.quote_id}, ${money(quote.quote_total)}${quote.paid ? '' : ' sin pagar'}`).join(' · ')}</small>
              {raffle && canManage && code.status !== 'ganadora' && Number(code.tickets) > 0 && <button type="button" className="mk-link is-plain" style={{ marginLeft: -10 }} disabled={saving} onClick={() => winner(code)}>Registrar como ganador</button>}
            </li>
          ))}
        </ul>
      )}
    </AdminSheet>
  );
}

// Promos: las sueltas se encienden a mano; las de campaña siguen a su campaña.
export default function Promos({ token, role }) {
  const navigate = useNavigate();
  const canManage = ['admin', 'marketing lider'].includes(normalizeRole(role));
  const { save, saving } = useAdminSave(token);
  const [promos, setPromos] = useState(null);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(null);
  const today = boliviaToday();
  const load = useCallback(() => apiRequest('/api/promos', { token }).then((data) => { setPromos(data?.tools || []); setError(''); }).catch((err) => { setPromos([]); setError(err.message || 'No se pudo cargar'); }), [token]);
  useEffect(() => { load(); }, [load]);
  if (!promos) return <div className="mk-page"><p className="ad-loading">Cargando promos…</p></div>;

  const ended = (p) => Boolean(p.ends_on && p.ends_on < today);
  const loose = promos.filter((p) => !p.follows_campaign && !ended(p));
  const tied = promos.filter((p) => p.follows_campaign && !ended(p) && p.campaign_status !== 'finalizada');
  const old = promos.filter((p) => !loose.includes(p) && !tied.includes(p));
  const toggle = async (promo) => {
    if (await save({ path: `/api/promos/${promo.id}`, body: { active: !promo.active }, queue: false, done: promo.active ? 'Promo apagada' : 'Encendida: ya sale en Cotizar' })) load();
  };
  const remove = async (promo) => {
    if (!window.confirm(`¿Eliminar "${promo.name}"? Se pierden sus tickets o cupones.`)) return;
    if (await save({ path: `/api/promos/${promo.id}`, method: 'DELETE', queue: false, done: 'Promo eliminada' })) load();
  };
  const hasCodes = (promo) => ['sorteo', 'cupon'].includes(promo.tool);
  const card = (promo, kind) => {
    const items = [
      canManage && !(promo.follows_campaign && kind !== 'tied') && { key: 'edit', label: 'Editar', onClick: () => setSheet({ type: 'form', promo }) },
      hasCodes(promo) && { key: 'codes', label: promo.tool === 'sorteo' ? 'Ver tickets' : 'Ver cupones', onClick: () => setSheet({ type: 'codes', promo }) },
      promo.campaign_id && { key: 'campaign', label: 'Abrir la campaña', onClick: () => navigate(`/campanas?c=${promo.campaign_id}`) },
      canManage && !promo.follows_campaign && { key: 'del', label: 'Eliminar', danger: true, onClick: () => remove(promo) }
    ].filter(Boolean);
    const soon = promo.starts_on && promo.starts_on > today;
    return (
      <article key={promo.id} className="mk-card mk-promo">
        <div className="mk-promo-top">
          <NavIcon name={PROMO_TOOLS[promo.tool]?.icon || 'tag'} size={22} />
          <div>
            <strong>{promo.name}</strong>
            <p>{promoDetail(promo)}</p>
            <p>{[promo.campaign_name, datesOf(promo), `${promo.quotes_count || 0} ${promo.quotes_count === 1 ? 'cotización' : 'cotizaciones'}`, promo.tool === 'sorteo' && `${promo.valid_tickets || 0} tickets pagados`, promo.winner_name && `ganó ${promo.winner_name}`].filter(Boolean).join(' · ')}</p>
          </div>
          {kind === 'loose' && canManage ? <Switch on={promo.active} disabled={saving} label={`${promo.active ? 'Apagar' : 'Encender'} ${promo.name}`} onChange={() => toggle(promo)} />
            : kind !== 'old' && <span className={`mk-phase ${promo.active && !soon ? 'is-en_curso' : promo.active ? 'is-programada' : 'is-preparacion'}`}>{promo.active && !soon ? 'Encendida' : promo.active ? 'Programada' : kind === 'tied' ? 'En preparación' : 'Apagada'}</span>}
          <RowMenu label={`Opciones de ${promo.name}`} items={items} />
        </div>
      </article>
    );
  };

  return (
    <div className="mk-page">
      <div className="mk-bar is-line"><p className="mk-muted" style={{ margin: 0 }}>Lo que el vendedor puede sumar a una cotización.</p>{canManage && <button type="button" className="btn btn-primary ad-add" onClick={() => setSheet({ type: 'form' })}>Nueva promo</button>}</div>
      {error && <p className="ad-note is-warn">{error}</p>}
      {tied.length > 0 && <><h3 style={{ marginBottom: 8 }}>De campañas <small>se encienden y se apagan solas</small></h3>{tied.map((promo) => card(promo, 'tied'))}</>}
      <h3 style={{ margin: '18px 0 8px' }}>Sueltas <small>las enciendes tú</small></h3>
      {loose.length === 0 && <p className="mk-muted">Ninguna. Úsalas para algo que corre siempre. Para una fecha, mejor créala dentro de una campaña.</p>}
      {loose.map((promo) => card(promo, 'loose'))}
      {old.length > 0 && <details className="ad-fold"><summary>Terminadas <em>{old.length}</em></summary>{old.map((promo) => card(promo, 'old'))}</details>}
      {sheet?.type === 'form' && <PromoSheet promo={sheet.promo} token={token} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); load(); }} />}
      {sheet?.type === 'codes' && <CodesSheet promo={sheet.promo} token={token} canManage={canManage} onClose={() => setSheet(null)} onChanged={load} />}
    </div>
  );
}
