import { useEffect, useMemo, useState } from 'react';
import { API_BASE, apiRequest } from '../apiClient';
import AdminSheet from './AdminSheet';
import { nextToPay, roleLabel } from './adminRules';

const assetUrl = (path) => {
  const raw = String(path || '').trim();
  if (!raw) return '';
  if (raw.startsWith('http') || raw.startsWith('data:')) return raw;
  return `${String(API_BASE || '').replace(/\/+$/, '')}${raw}`;
};

const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const money = (value) => `${Number(value || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs`;
const nameOf = (user) => user.display_name || user.email || 'Sin nombre';
const pay = (row) => ({ amount: Number(row?.commission || 0), source: row?.source || '', top: Boolean(row?.is_top_seller) });

// Cierre de mes: a quién se le paga, cuánto y con qué QR. Primero quien tiene más
// por cobrar; desde el QR se pasa a la siguiente persona sin volver a la lista.
function PayrollPanel({ token }) {
  const [users, setUsers] = useState([]);
  const [commissions, setCommissions] = useState(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(null);
  const now = new Date();
  const [period, setPeriod] = useState({ month: now.getMonth() + 1, year: now.getFullYear() });
  // Cierre de mes: { closed, closed_at, closed_by } del periodo elegido.
  const [closure, setClosure] = useState({ closed: false });
  const [closing, setClosing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const [usersData, commissionsData] = await Promise.all([
          apiRequest('/api/users', { token }),
          apiRequest(`/api/admin/team-commissions?month=${period.month}&year=${period.year}`, { token }).catch(() => null)
        ]);
        if (!active) return;
        setUsers(Array.isArray(usersData) ? usersData : []);
        setCommissions(new Map(
          (commissionsData?.users || []).map((row) => [Number(row.user_id), row])
        ));
        setClosure({ closed: Boolean(commissionsData?.closed), closed_at: commissionsData?.closed_at || null, closed_by: commissionsData?.closed_by || null });
      } catch (err) {
        if (active) setError(err.message || 'No se pudieron cargar los usuarios');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [token, period.month, period.year, reloadKey]);

  const rows = useMemo(() => users
    .filter((u) => u.is_active !== false)
    .map((u) => ({ ...u, qr: assetUrl(u.payment_qr_url), ...pay(commissions.get(Number(u.id))) }))
    .sort((x, y) => y.amount - x.amount || nameOf(x).localeCompare(nameOf(y), 'es')), [users, commissions]);
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  const missing = rows.filter((row) => row.amount > 0 && !row.qr);
  const monthLabel = `${MONTH_NAMES[period.month - 1]} ${period.year}`;

  const shiftPeriod = (delta) => {
    setPeriod((prev) => {
      const d = new Date(prev.year, prev.month - 1 + delta, 1);
      return { month: d.getMonth() + 1, year: d.getFullYear() };
    });
  };

  const isFuture = period.year > now.getFullYear() || (period.year === now.getFullYear() && period.month > now.getMonth() + 1);
  const toggleClosure = async () => {
    const closingNow = !closure.closed;
    const ok = window.confirm(closingNow
      ? `¿Cerrar las comisiones de ${monthLabel}?\n\nLos montos quedan fijos. Todo lo que se cobre, se revierta o se corrija después se sumará o restará en el siguiente mes abierto.`
      : `¿Reabrir ${monthLabel}? El mes volverá a calcularse en vivo. Lo que ya pasó al mes siguiente se queda ahí.`);
    if (!ok) return;
    setClosing(true);
    try {
      if (closingNow) await apiRequest('/api/admin/commission-closures', { method: 'POST', token, body: period });
      else await apiRequest(`/api/admin/commission-closures?month=${period.month}&year=${period.year}`, { method: 'DELETE', token });
      setReloadKey((k) => k + 1);
    } catch (err) {
      window.alert(err.message || 'No se pudo cambiar el cierre');
    } finally {
      setClosing(false);
    }
  };

  if (error) return <p className="stk-empty">{error}</p>;
  const next = zoom ? nextToPay(rows, zoom.id) : null;

  return (
    <>
      <div className="ad-toolbar">
        <div className="ad-period">
          <button type="button" className="crm-round" onClick={() => shiftPeriod(-1)} aria-label="Mes anterior">‹</button>
          <strong>{monthLabel}</strong>
          <button type="button" className="crm-round" onClick={() => shiftPeriod(1)} aria-label="Mes siguiente">›</button>
        </div>
        <span className="ad-total">{money(total)}<small>{closure.closed
          ? `Cerrado${closure.closed_at ? ` el ${new Date(closure.closed_at).toLocaleDateString('es-BO')}` : ''}${closure.closed_by ? ` por ${closure.closed_by}` : ''}`
          : 'Mes abierto: todavía puede cambiar'}</small></span>
        {!isFuture && (
          <button type="button" className={closure.closed ? 'crm-second-btn' : 'btn btn-primary ad-add'} onClick={toggleClosure} disabled={closing || loading}>
            {closing ? 'Guardando…' : closure.closed ? 'Reabrir mes' : 'Cerrar mes'}
          </button>
        )}
      </div>
      {missing.length > 0 && <p className="ad-note is-warn">Sin QR para pagar: {missing.map(nameOf).join(', ')}. Cada quien lo sube en su Perfil.</p>}
      <ul className={`ad-list ${loading ? 'is-loading' : ''}`}>
        {rows.map((row) => (
          <li key={row.id}>
            <button type="button" className="ad-row ad-row-pay" onClick={() => setZoom(row)}>
              <span className="ad-face">{row.avatar_url ? <img src={assetUrl(row.avatar_url)} alt="" /> : nameOf(row).slice(0, 1).toUpperCase()}</span>
              <span className="ad-name"><strong>{nameOf(row)}</strong><small>{roleLabel(row.role)}{row.top ? ' · mejor en ventas del mes' : ''}</small></span>
              <span className="ad-soft">{row.source}</span>
              <b className="ad-amount">{money(row.amount)}</b>
              <span className="ad-tags"><em className={!row.qr && row.amount > 0 ? 'is-warn' : ''}>{row.qr ? 'Ver QR' : 'Sin QR'}</em></span>
            </button>
          </li>
        ))}
      </ul>
      <p className="ad-note">Cuenta la fecha en que se cobró el pedido, no la de la cotización; Almacén cuenta la fecha de envío. Lo que se cobre o corrija después del cierre pasa al mes siguiente.</p>

      {zoom && (
        <AdminSheet
          title={nameOf(zoom)} subtitle={roleLabel(zoom.role)} onClose={() => setZoom(null)} onSubmit={() => setZoom(next)}
          footer={next ? <button type="submit" className="btn btn-primary crm-main-btn">Siguiente: {nameOf(next)}</button> : null}
        >
          <div className="ad-pay">
            <small>Comisión de {monthLabel}</small>
            <strong>{money(zoom.amount)}</strong>
            {zoom.qr ? <img src={zoom.qr} alt={`QR de ${nameOf(zoom)}`} /> : <p className="ad-note is-warn">Todavía no subió su QR de pago.</p>}
            {zoom.payment_info && <p>{zoom.payment_info}</p>}
            <p className="ad-soft">{[zoom.national_id && `CI ${zoom.national_id}`, zoom.phone && `Cel. ${zoom.phone}`].filter(Boolean).join(' · ')}</p>
          </div>
        </AdminSheet>
      )}
    </>
  );
}

export default PayrollPanel;
