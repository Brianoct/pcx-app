import { useEffect, useState } from 'react';
import { apiRequest } from '../apiClient';
import { LOGIN_VIEWS, loginView } from './adminRules';

const PAGE = 30;
const shortId = (id) => (id ? id.slice(0, 8) : '');
const when = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('es-BO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
};

// La señal que importa: un mismo teléfono entrando a varias cuentas suele ser
// alguien vendiendo con la cuenta de un compañero.
export default function LoginAuditAdmin({ token }) {
  const [days, setDays] = useState(30);
  const [userId, setUserId] = useState('');
  const [view, setView] = useState('todos');
  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ days: String(days) });
    if (userId) params.set('user_id', userId);
    apiRequest(`/api/admin/login-history?${params}`, { token })
      .then((res) => { if (active) { setData(res); setError(''); } })
      .catch((err) => { if (active) setError(err.message || 'No se pudo cargar'); });
    return () => { active = false; };
  }, [token, days, userId]);

  if (error) return <p className="stk-empty">{error}</p>;
  if (!data) return <p className="ad-loading">Cargando accesos…</p>;
  const shared = data.shared_devices || [];
  const rows = loginView(data.logins, view);

  return (
    <>
      <div className="ad-toolbar">
        <select value={userId} onChange={(event) => { setUserId(event.target.value); setLimit(PAGE); }} aria-label="Persona">
          <option value="">Todo el equipo</option>
          {(data.users || []).map((user) => <option key={user.id} value={user.id}>{user.display_name}</option>)}
        </select>
        <select value={days} onChange={(event) => { setDays(Number(event.target.value)); setLimit(PAGE); }} aria-label="Período">
          <option value={7}>7 días</option>
          <option value={30}>30 días</option>
          <option value={90}>90 días</option>
        </select>
        <div className="seg" role="group" aria-label="Mostrar">
          {LOGIN_VIEWS.map((option) => (
            <button key={option.key} type="button" aria-pressed={view === option.key} onClick={() => { setView(option.key); setLimit(PAGE); }}>
              {option.label}{option.key === 'fallidos' && data.failed_attempts > 0 ? ` ${data.failed_attempts}` : ''}
            </button>
          ))}
        </div>
      </div>
      {shared.length > 0 ? (
        <section className="ad-card is-alert">
          <h3>{shared.length === 1 ? 'Un dispositivo entró' : `${shared.length} dispositivos entraron`} a más de una cuenta</h3>
          {shared.map((device) => (
            <p key={device.device_id}>
              <strong>{device.device_label || 'Dispositivo'}</strong> entró a {device.emails.join(', ')}. <small>{device.login_count} accesos, el último {when(device.last_seen)}. Dispositivo {shortId(device.device_id)}.</small>
            </p>
          ))}
        </section>
      ) : <p className="ad-note is-ok">Ningún dispositivo entró a más de una cuenta en estos días.</p>}
      <ul className="ad-list">
        {rows.slice(0, limit).map((login) => (
          <li key={login.id}>
            <div className="ad-row ad-row-login">
              <span className="ad-name"><strong>{login.display_name}</strong><small>{login.role}</small></span>
              <span>{login.device_label || 'Dispositivo sin nombre'}<small title="Dispositivo e IP">{[shortId(login.device_id), login.ip].filter(Boolean).join(' · ')}</small></span>
              <span className="ad-soft">{when(login.created_at)}</span>
              <span className="ad-tags">
                {!login.success && !login.user_id && <em>No es del equipo</em>}
                {!login.success && login.user_id && <em className="is-bad">Fallido</em>}
                {login.is_shared_device && <em className="is-bad">Compartido</em>}
                {login.is_new_device && <em className="is-warn">Nuevo</em>}
              </span>
            </div>
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="stk-empty">Nada que mostrar con estos filtros.</p>}
      {rows.length > limit && <button type="button" className="crm-second-btn ad-more" onClick={() => setLimit(limit + 100)}>Ver más ({rows.length - limit})</button>}
    </>
  );
}
