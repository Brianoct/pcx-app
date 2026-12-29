import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../apiClient';
import { ROLE_OPTIONS, buildAccessForUser } from '../roleAccess';
import AdminSheet, { Field, Search } from './AdminSheet';
import AccessGrid from './AccessGrid';
import useAdminSave from './useAdminSave';
import { hasOwnAccess, matchesText, roleLabel } from './adminRules';

const EMPTY = { email: '', password: '', display_name: '', role: 'Ventas', city: 'Santa Cruz', phone: '' };
// Contraseña fácil de dictar por WhatsApp, por ejemplo Pcx48213.
const easyPassword = () => `Pcx${Math.floor(10000 + Math.random() * 90000)}`;
const nameOf = (user) => user.display_name || String(user.email || '').split('@')[0] || 'Sin nombre';
const sells = (user) => ['ventas', 'ventas lider'].includes(String(user.role || '').trim().toLowerCase());

function UserSheet({ user, roleAccess, token, onClose, onSaved }) {
  const { save, saving, toast } = useAdminSave(token);
  const isNew = !user.id;
  const [form, setForm] = useState({ ...EMPTY, ...user, display_name: user.display_name || '', city: user.city || (isNew ? EMPTY.city : ''), phone: user.phone || '' });
  const [access, setAccess] = useState(null); // null: sin tocar
  const [password, setPassword] = useState('');
  const [setTo, setSetTo] = useState('');
  const [dirty, setDirty] = useState(false);

  const roleChanged = !isNew && form.role !== user.role;
  const fromRole = roleAccess(form.role);
  const current = access || (isNew || roleChanged ? fromRole : buildAccessForUser(user.role, user.panel_access));
  const custom = hasOwnAccess(current, fromRole);
  const change = (patch) => { setForm((prev) => ({ ...prev, ...patch })); setDirty(true); };

  const submit = async () => {
    if (form.phone && !/^\d{8}$/.test(form.phone)) { toast.error('El teléfono debe tener 8 dígitos.'); return; }
    const body = { role: form.role, city: form.city, phone: form.phone, display_name: form.display_name.trim() || null };
    if (access) body.panel_access = access; // si no se tocó, el servidor usa la plantilla del puesto
    if (isNew) Object.assign(body, { email: form.email.trim(), password: form.password });
    const res = await save({
      path: isNew ? '/api/users' : `/api/users/${user.id}`, method: isNew ? 'POST' : 'PATCH', body, queue: false,
      done: isNew ? 'Usuario agregado' : 'Usuario guardado'
    });
    if (res) { await onSaved(); onClose(); }
  };

  const resetPassword = async () => {
    const value = password.trim();
    if (value.length < 6) { toast.error('Mínimo 6 caracteres.'); return; }
    const res = await save({ path: `/api/users/${user.id}/password`, method: 'POST', body: { new_password: value }, queue: false, done: 'Contraseña cambiada' });
    if (res) { setSetTo(value); setPassword(''); }
  };

  const setActive = async (active) => {
    if (!active && !window.confirm(`¿Desactivar a ${nameOf(user)}? No podrá entrar; su historial se conserva.`)) return;
    const res = await save({ path: `/api/users/${user.id}/activation`, body: { is_active: active }, queue: false, done: active ? 'Usuario reactivado' : 'Usuario desactivado' });
    if (res) { await onSaved(); onClose(); }
  };

  return (
    <AdminSheet
      title={isNew ? 'Nuevo usuario' : nameOf(user)} subtitle={isNew ? 'Nace con los permisos de su puesto' : user.email}
      dirty={dirty} onClose={onClose} onSubmit={submit}
      footer={<>
        <button type="submit" className="btn btn-primary crm-main-btn" disabled={saving}>{saving ? 'Guardando…' : isNew ? 'Agregar usuario' : 'Guardar'}</button>
        {!isNew && user.is_active && <button type="button" className="crm-second-btn is-danger" disabled={saving} onClick={() => setActive(false)}>Desactivar</button>}
        {!isNew && !user.is_active && <button type="button" className="crm-second-btn" disabled={saving} onClick={() => setActive(true)}>Reactivar</button>}
      </>}
    >
      <div className="ad-fields">
        <Field label="Nombre" wide><input type="text" value={form.display_name} placeholder="Ej: Wendy" onChange={(event) => change({ display_name: event.target.value })} /></Field>
        {isNew && <Field label="Correo" wide><input type="email" required value={form.email} onChange={(event) => change({ email: event.target.value })} /></Field>}
        {isNew && (
          <Field label="Contraseña" wide>
            <span className="ad-join">
              <input type="text" required minLength={6} autoComplete="off" value={form.password} onChange={(event) => change({ password: event.target.value })} />
              <button type="button" className="crm-second-btn" onClick={() => change({ password: easyPassword() })}>Generar</button>
            </span>
          </Field>
        )}
        <Field label="Puesto">
          <select value={form.role} onChange={(event) => { change({ role: event.target.value }); setAccess(null); }}>
            {ROLE_OPTIONS.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
          </select>
        </Field>
        <Field label="Ciudad"><input type="text" value={form.city} onChange={(event) => change({ city: event.target.value })} /></Field>
        <Field label="Celular (8 dígitos)"><input type="tel" inputMode="numeric" value={form.phone} onChange={(event) => change({ phone: event.target.value.replace(/\D/g, '').slice(0, 8) })} /></Field>
      </div>
      {roleChanged && !access && <p className="ad-note">Al guardar, sus permisos pasan a ser los de {roleLabel(form.role)}.</p>}

      <details className="ad-fold">
        <summary>Permisos <em>{custom ? 'Con excepciones propias' : `Los de ${roleLabel(form.role)}`}</em></summary>
        {custom && <button type="button" className="stk-link" onClick={() => { setAccess(fromRole); setDirty(true); }}>Volver a los de {roleLabel(form.role)}</button>}
        <AccessGrid access={current} onToggle={(key) => { setAccess({ ...current, [key]: !current[key] }); setDirty(true); }} />
      </details>

      {!isNew && user.is_active && (
        <details className="ad-fold">
          <summary>Cambiar contraseña</summary>
          <span className="ad-join">
            <input
              type="text" autoComplete="off" value={password} placeholder="Nueva, mínimo 6" aria-label="Nueva contraseña" onChange={(event) => setPassword(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); resetPassword(); } }}
            />
            <button type="button" className="crm-second-btn" onClick={() => setPassword(easyPassword())}>Generar</button>
            <button type="button" className="crm-second-btn" disabled={saving || password.trim().length < 6} onClick={resetPassword}>Cambiar</button>
          </span>
          {setTo && <p className="ad-note is-ok">Su contraseña ahora es <strong>{setTo}</strong>. Pídele que la cambie en Perfil.</p>}
        </details>
      )}
    </AdminSheet>
  );
}

export default function UserManagement({ token }) {
  const { save, saving, toast } = useAdminSave(token);
  const [users, setUsers] = useState(null);
  const [roles, setRoles] = useState([]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(true);
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await apiRequest('/api/users', { token });
      setUsers(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(err.message || 'No se pudo cargar el equipo');
      setUsers((prev) => prev || []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  useEffect(() => {
    load();
    apiRequest('/api/roles/access-defaults', { token }).then((rows) => setRoles(Array.isArray(rows) ? rows : [])).catch(() => {});
  }, [load, token]);

  const roleAccess = useCallback((role) => buildAccessForUser(role, roles.find((row) => row.role === role)?.panel_access), [roles]);
  const rows = useMemo(() => (users || [])
    .filter((user) => Boolean(user.is_active) === active && matchesText({ ...user, role: roleLabel(user.role) }, query, ['display_name', 'email', 'role', 'city', 'phone']))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'es')), [users, active, query]);
  const inactive = (users || []).filter((user) => !user.is_active).length;

  const toggleTurn = async (user) => {
    const res = await save({ path: `/api/users/${user.id}/round-robin`, body: { in_round_robin: !user.in_round_robin }, queue: false, done: user.in_round_robin ? 'Ya no recibe clientes nuevos' : 'Recibe clientes nuevos por turno' });
    if (res) setUsers((prev) => prev.map((row) => (row.id === user.id ? { ...row, in_round_robin: res.in_round_robin } : row)));
  };

  if (!users) return <p className="ad-loading">Cargando equipo…</p>;
  return (
    <>
      <div className="ad-toolbar">
        <Search value={query} onChange={setQuery} placeholder="Buscar por nombre, puesto o ciudad" />
        {inactive > 0 && (
          <div className="seg" role="group" aria-label="Estado">
            <button type="button" aria-pressed={active} onClick={() => setActive(true)}>Activos</button>
            <button type="button" aria-pressed={!active} onClick={() => setActive(false)}>Inactivos {inactive}</button>
          </div>
        )}
        <button type="button" className="btn btn-primary ad-add" onClick={() => setOpen({ ...EMPTY })}>Agregar usuario</button>
      </div>
      <ul className="ad-list">
        {rows.map((user) => (
          <li key={user.id}>
            <button type="button" className="ad-row ad-row-user" onClick={() => setOpen(user)}>
              <span className="ad-name"><strong>{nameOf(user)}</strong><small>{user.email}</small></span>
              <span>{roleLabel(user.role)}{user.is_active && hasOwnAccess(buildAccessForUser(user.role, user.panel_access), roleAccess(user.role)) && <small>Permisos propios</small>}</span>
              <span className="ad-soft">{user.city || 'Sin ciudad'}</span>
              <span className="ad-soft">{user.phone || 'Sin celular'}</span>
            </button>
            {active && !sells(user) && <span className="ad-turn-none" />}
            {active && sells(user) && (
              <button
                type="button" className={`ad-turn ${user.in_round_robin !== false ? 'is-on' : ''}`} aria-pressed={user.in_round_robin !== false} disabled={saving} onClick={() => toggleTurn(user)}
                title="Reparto automático de clientes nuevos del sitio y de WhatsApp"
              >{user.in_round_robin !== false ? 'Recibe turnos' : 'Sin turnos'}</button>
            )}
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="stk-empty">Nadie coincide con la búsqueda.</p>}
      {open && <UserSheet key={open.id || 'nuevo'} user={open} roleAccess={roleAccess} token={token} onClose={() => setOpen(null)} onSaved={load} />}
    </>
  );
}
