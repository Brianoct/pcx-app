import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { API_BASE, apiRequest } from '../apiClient';
import { boliviaToday } from '../campaignShared';
import MonthBar from '../finance/MonthBar';
import { validMonth } from '../finance/financeRules';
import { monthName, shiftMonth } from '../stats/statsRules';
import AdminSheet from './AdminSheet';
import useAdminSave from './useAdminSave';
import { commissionRows, commissionSource, nextToPay, roleLabel } from './adminRules';
import '../finance/finance.css';

const assetUrl = (path) => {
  const raw = String(path || '').trim();
  if (!raw || raw.startsWith('http') || raw.startsWith('data:')) return raw;
  return `${String(API_BASE || '').replace(/\/+$/, '')}${raw}`;
};
const money = (value) => `${Number(value || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs`;
const round = (value) => `${Math.round(Number(value) || 0).toLocaleString('es-BO')} Bs`;
const query = (key) => `month=${Number(key.slice(5))}&year=${key.slice(0, 4)}`;

function Row({ row, before, onOpen }) {
  return (
    <li>
      <button type="button" className="ad-row ad-row-pay" onClick={onOpen}>
        <span className="ad-face">{row.avatar ? <img src={assetUrl(row.avatar)} alt="" /> : row.name.slice(0, 1).toUpperCase()}</span>
        <span className="ad-name"><strong>{row.name}</strong><small>{roleLabel(row.role)}{row.is_top_seller ? ' · mejor en ventas' : ''}</small></span>
        <span className="ad-soft ad-pay-from">{commissionSource(row, round)}</span>
        <span className="ad-soft ad-pay-before">{before}: {round(row.before)}</span>
        <span className="ad-amount">{money(row.amount)}{row.amount > 0 && !row.qr && <small className="is-warn">Sin QR</small>}</span>
      </button>
    </li>
  );
}

// Lo que le toca a cada persona este mes, en una sola lista. Al tocar a alguien
// se ve la cuenta y su QR; desde ahí se pasa a la siguiente persona por pagar.
export default function Commissions({ token }) {
  const { save, saving } = useAdminSave(token);
  const [params, setParams] = useSearchParams();
  const current = boliviaToday().slice(0, 7);
  const month = validMonth(params.get('mes'), current);
  const [version, setVersion] = useState(0);
  const [state, setState] = useState({ key: '', data: null, before: null, users: [], error: '' });
  const [openId, setOpenId] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest(`/api/admin/team-commissions?${query(month)}`, { token }),
      apiRequest(`/api/admin/team-commissions?${query(shiftMonth(month, -1))}`, { token }).catch(() => null),
      apiRequest('/api/users', { token }).catch(() => [])
    ])
      .then(([data, before, users]) => active && setState({ key: month, data, before, users, error: '' }))
      .catch((err) => active && setState((prev) => ({ ...prev, error: err.message || 'No se pudieron cargar las comisiones' })));
    return () => { active = false; };
  }, [month, token, version]);

  const { data, users, error } = state;
  const rows = useMemo(() => commissionRows(data, state.before, users), [data, state.before, users]);
  const change = (next) => { setOpenId(null); setParams(next === current ? { tab: 'comisiones' } : { tab: 'comisiones', mes: next }); };
  const ready = data && state.key === month;
  const label = monthName(month);

  const toggleClosure = async () => {
    const closing = !data.closed;
    if (!window.confirm(closing
      ? `¿Cerrar las comisiones de ${label}?\n\nLos montos quedan fijos. Todo lo que se cobre, se revierta o se corrija después se sumará o restará en el siguiente mes abierto.`
      : `¿Reabrir ${label}? El mes volverá a calcularse en vivo. Lo que ya pasó al mes siguiente se queda ahí.`)) return;
    const res = await save({
      path: `/api/admin/commission-closures${closing ? '' : `?${query(month)}`}`, method: closing ? 'POST' : 'DELETE',
      body: closing ? { month: Number(month.slice(5)), year: Number(month.slice(0, 4)) } : undefined, queue: false, done: closing ? 'Mes cerrado' : 'Mes reabierto'
    });
    if (res) setVersion((n) => n + 1);
  };

  const bar = <MonthBar month={month} current={current} onChange={change}>{ready && <button type="button" className="crm-second-btn ad-end" onClick={toggleClosure} disabled={saving}>{data.closed ? 'Reabrir mes' : 'Cerrar mes'}</button>}</MonthBar>;
  if (!ready) return <>{bar}<p className="ad-loading">{error || 'Calculando comisiones…'}</p></>;

  const before = monthName(state.before ? shiftMonth(month, -1) : month, true);
  const earning = rows.filter((row) => row.amount !== 0);
  const rest = rows.filter((row) => row.amount === 0);
  const total = earning.reduce((sum, row) => sum + row.amount, 0);
  const open = rows.find((row) => row.id === openId);
  const next = open ? nextToPay(rows, open.id) : null;
  const status = data.closed
    ? `Cerrado${data.closed_at ? ` el ${new Date(data.closed_at).toLocaleDateString('es-BO')}` : ''}${data.closed_by ? ` por ${data.closed_by}` : ''}`
    : month === current ? 'Hasta hoy. Cambia con cada venta cobrada.' : 'Mes abierto: todavía puede cambiar.';
  return (
    <>
      {bar}
      {error && <p className="ad-note is-warn">{error}</p>}
      <div className="ad-sum">
        <div><small>Comisiones de {label}</small><strong>{money(total)}</strong></div>
        <p>De {round(data.all_sales)} en ventas cobradas. {status}</p>
      </div>
      {earning.length === 0 ? <p className="stk-empty">Todavía no hay comisiones este mes.</p> : (
        <ul className="ad-list">{earning.map((row) => <Row key={row.id} row={row} before={before} onOpen={() => setOpenId(row.id)} />)}</ul>
      )}
      {rest.length > 0 && (
        <details className="ad-zero">
          <summary>{rest.length} sin comisión este mes</summary>
          <ul className="ad-list">{rest.map((row) => <Row key={row.id} row={row} before={before} onOpen={() => setOpenId(row.id)} />)}</ul>
        </details>
      )}
      <p className="ad-hint is-end">Cuenta el día en que se cobró el pedido; Almacén, el día de envío. Lo que se cobre o corrija después del cierre pasa al mes siguiente.</p>

      {open && (
        <AdminSheet
          title={open.name} subtitle={roleLabel(open.role)} onClose={() => setOpenId(null)} onSubmit={() => setOpenId(next?.id || null)}
          footer={next ? <button type="submit" className="btn btn-primary crm-main-btn">Siguiente: {next.name}</button> : null}
        >
          <div className="ad-pay">
            <small>Comisión de {label}</small>
            <strong>{money(open.amount)}</strong>
            <p className="ad-soft">{commissionSource(open, round)}</p>
            {open.qr ? <img src={assetUrl(open.qr)} alt={`QR de ${open.name}`} /> : open.amount > 0 && <p className="ad-note is-warn">Todavía no subió su QR de pago. Se sube desde su Perfil.</p>}
            {open.payment_info && <p>{open.payment_info}</p>}
            <p className="ad-soft">{[open.national_id && `CI ${open.national_id}`, open.phone && `Cel. ${open.phone}`].filter(Boolean).join(' · ')}</p>
          </div>
        </AdminSheet>
      )}
    </>
  );
}
