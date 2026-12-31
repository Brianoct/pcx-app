import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import { ROLE_OPTIONS, buildAccessForUser, canHaveSecondRole, isSeller } from '../roleAccess';
import { boliviaToday } from '../campaignShared';
import { waLink } from '../crmRules';
import { ageText } from '../historyRow';
import { birthText } from '../profileRules';
import { passwordMessage } from '../login/loginRules';
import AdminSheet, { Field, Search } from './AdminSheet';
import AccessGrid from './AccessGrid';
import useAdminSave from './useAdminSave';
import { accessWithSales, hasOwnAccess, jobLabel, matchesText, roleLabel, secondRoleBody, secondRoleForm, turnRows } from './adminRules';

const EMPTY = { email: '', password: '', display_name: '', role: 'Ventas', city: 'Santa Cruz', phone: '' };
// Contraseña fácil de dictar por WhatsApp, por ejemplo Pcx48213.
const easyPassword = () => `Pcx${Math.floor(10000 + Math.random() * 90000)}`;
const nameOf = (user) => user.display_name || String(user.email || '').split('@')[0] || 'Sin nombre';

// La contraseña recién puesta y cómo pasarla. No se vuelve a mostrar.
function SharePassword({ name, phone, password, toast }) {
  const message = passwordMessage(name, password);
  const link = waLink(phone);
  const copy = () => navigator.clipboard.writeText(message).then(() => toast.success('Mensaje copiado'), () => toast.error('No se pudo copiar. Anótala antes de cerrar.'));
  return (
    <div className="ad-note is-ok">
      Contraseña temporal: <strong>{password}</strong>. Al entrar, la app le pide elegir la suya.
      <span className="ad-share">
        {link && <a className="crm-second-btn" href={`${link}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>}
        <button type="button" className="crm-second-btn" onClick={copy}>Copiar mensaje</button>
      </span>
    </div>
  );
}

function UserSheet({ user, roleAccess, token, onClose, onSaved }) {
  const { save, saving, toast } = useAdminSave(token);
  const isNew = !user.id;
  const [form, setForm] = useState({ ...EMPTY, ...user, display_name: user.display_name || '', city: user.city || (isNew ? EMPTY.city : ''), phone: user.phone || '', ...secondRoleForm(user, boliviaToday()) });
  const [access, setAccess] = useState(null); // null: sin tocar
  const [password, setPassword] = useState('');
  const [setTo, setSetTo] = useState('');
  const [created, setCreated] = useState(false);
  const [asksHelp, setAsksHelp] = useState(Boolean(user.password_help_at));
  const [dirty, setDirty] = useState(false);

  const roleChanged = !isNew && form.role !== user.role;
  const canSell = canHaveSecondRole(form.role);
  const second = canSell && form.second;
  const secondChanged = !isNew && !roleChanged && second !== Boolean(user.second_role);
  const main = roleAccess(form.role);
  const sales = roleAccess('Ventas');
  const fromRole = second ? accessWithSales(main, sales) : main;
  const own = isNew || roleChanged ? main : buildAccessForUser(user.role, user.panel_access);
  const current = access || (isNew || roleChanged || secondChanged ? accessWithSales(own, sales, second, main) : own);
  const jobName = jobLabel({ role: form.role, second_role: second ? 'Ventas' : '' });
  const custom = hasOwnAccess(current, fromRole);
  const change = (patch) => { setForm((prev) => ({ ...prev, ...patch })); setDirty(true); };

  const submit = async () => {
    if (form.phone && !/^\d{8}$/.test(form.phone)) { toast.error('El teléfono debe tener 8 dígitos.'); return; }
    const body = { role: form.role, city: form.city, phone: form.phone, display_name: form.display_name.trim() || null, ...secondRoleBody({ ...form, second }) };
    if (access) body.panel_access = access; // si no se tocó, el servidor usa la plantilla del puesto
    if (isNew) Object.assign(body, { email: form.email.trim(), password: form.password });
    const res = await save({
      path: isNew ? '/api/users' : `/api/users/${user.id}`, method: isNew ? 'POST' : 'PATCH', body, queue: false,
      done: isNew ? 'Usuario agregado' : 'Usuario guardado'
    });
    if (!res) return;
    await onSaved();
    if (isNew) { setDirty(false); setCreated(true); } else onClose();
  };

  const dismissHelp = async () => {
    const res = await save({ path: `/api/users/${user.id}/password-help`, method: 'DELETE', queue: false, done: 'Aviso descartado' });
    if (res) { setAsksHelp(false); await onSaved(); }
  };
  const resetPassword = async (typed) => {
    const value = typed.trim();
    if (value.length < 6) { toast.error('Mínimo 6 caracteres.'); return; }
    const res = await save({ path: `/api/users/${user.id}/password`, method: 'POST', body: { new_password: value }, queue: false, done: 'Contraseña cambiada' });
    if (res) { setSetTo(value); setPassword(''); setAsksHelp(false); await onSaved(); }
  };

  const setActive = async (active) => {
    if (!active && !window.confirm(`¿Desactivar a ${nameOf(user)}? No podrá entrar; su historial se conserva.`)) return;
    const res = await save({ path: `/api/users/${user.id}/activation`, body: { is_active: active }, queue: false, done: active ? 'Usuario reactivado' : 'Usuario desactivado' });
    if (res) { await onSaved(); onClose(); }
  };

  if (created) {
    return (
      <AdminSheet title={form.display_name || form.email} subtitle="Usuario agregado" onClose={onClose} onSubmit={onClose} footer={<button type="submit" className="btn btn-primary crm-main-btn">Listo</button>}>
        <SharePassword name={form.display_name || form.email.split('@')[0]} phone={form.phone} password={form.password} toast={toast} />
      </AdminSheet>
    );
  }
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
      {asksHelp && (
        <div className="ad-note is-warn">
          Pidió una contraseña nueva {ageText(user.password_help_at, undefined, 'recién')}. Confirma con la persona antes de dársela.
          <span className="ad-share">
            <button type="button" className="crm-second-btn" disabled={saving} onClick={() => resetPassword(easyPassword())}>Crear contraseña temporal</button>
            <button type="button" className="stk-link" disabled={saving} onClick={dismissHelp}>Descartar</button>
          </span>
        </div>
      )}
      {setTo && <SharePassword name={nameOf(user)} phone={form.phone} password={setTo} toast={toast} />}
      <div className="ad-fields">
        <Field label="Nombre" wide><input type="text" value={form.display_name} placeholder="Ej: Ana" onChange={(event) => change({ display_name: event.target.value })} /></Field>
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
      {canSell && (
        <fieldset className="ad-second">
          <label><input type="checkbox" checked={form.second} onChange={(event) => { change({ second: event.target.checked }); setAccess(null); }} />También vende <small>Segundo puesto</small></label>
          {form.second && <>
            <div className="ad-fields">
              <Field label="% de sus ventas"><input type="number" inputMode="decimal" min="0" max="100" step="0.01" required value={form.second_role_percent} onChange={(event) => change({ second_role_percent: event.target.value })} /></Field>
              <Field label="Cuentan desde"><input type="date" required value={form.second_role_since} onChange={(event) => change({ second_role_since: event.target.value })} /></Field>
            </div>
            <p className="ad-soft">Conserva la comisión de {roleLabel(form.role)} y suma este % de lo que venda. Lleva sus cotizaciones y recibe clientes por turno; los turnos se apagan en la lista. No compite por «mejor en ventas».</p>
          </>}
          {!form.second && user.second_role && <p className="ad-note is-warn">Se quita también su % de este mes. Si ya vendió, cierra el mes antes de guardar.</p>}
        </fieldset>
      )}
      {roleChanged && !access && <p className="ad-note">Al guardar, sus permisos pasan a ser los de {jobName}.</p>}

      <details className="ad-fold">
        <summary>Permisos <em>{custom ? 'Con excepciones propias' : `Los de ${jobName}`}</em></summary>
        {custom && <button type="button" className="stk-link" onClick={() => { setAccess(fromRole); setDirty(true); }}>Volver a los de {jobName}</button>}
        <AccessGrid access={current} onToggle={(key) => { setAccess({ ...current, [key]: !current[key] }); setDirty(true); }} />
      </details>

      {!isNew && (
        <details className="ad-fold">
          <summary>Datos personales</summary>
          <p className="ad-soft">Los llena cada persona en su Perfil.</p>
          <ul className="ad-facts">
            <li><span>Carnet</span>{user.national_id || 'Sin llenar'}</li>
            <li><span>Nacimiento</span>{birthText(user.birth_date) || 'Sin llenar'}</li>
            <li><span>En una emergencia</span>{user.emergency_contact_name || user.emergency_contact_phone ? <div>{user.emergency_contact_name} {user.emergency_contact_phone && <a href={`tel:${user.emergency_contact_phone}`}>{user.emergency_contact_phone}</a>}</div> : 'Sin llenar'}</li>
          </ul>
        </details>
      )}

      {!isNew && user.is_active && (
        <details className="ad-fold">
          <summary>Cambiar contraseña</summary>
          <span className="ad-join">
            <input
              type="text" autoComplete="off" value={password} placeholder="Nueva, mínimo 6" aria-label="Nueva contraseña" onChange={(event) => setPassword(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); resetPassword(password); } }}
            />
            <button type="button" className="crm-second-btn" onClick={() => setPassword(easyPassword())}>Generar</button>
            <button type="button" className="crm-second-btn" disabled={saving || password.trim().length < 6} onClick={() => resetPassword(password)}>Cambiar</button>
          </span>
          <p className="ad-note">Se cierran las sesiones que tenga abiertas y, al entrar, elige la suya.</p>
        </details>
      )}
    </AdminSheet>
  );
}

// Cuántos clientes lleva cada uno esta semana y a quién le toca el próximo.
function TurnBoard({ turns, users }) {
  const rows = turnRows(turns, users);
  if (rows.length === 0) return null;
  return (
    <section className="ad-turns" aria-labelledby="turnos-semana">
      <h3 id="turnos-semana">Turnos de esta semana</h3>
      <ul>
        {rows.map((row) => <li key={row.id} className={row.next ? 'is-next' : ''}><strong>{row.name}</strong> {row.customers} {row.customers === 1 ? 'cliente' : 'clientes'}{row.next && <em>Le toca</em>}</li>)}
      </ul>
      <p className="ad-soft">Cada cliente que cotizan o reciben gasta un turno, en el sitio, WhatsApp o Cotizar. El próximo cliente nuevo va a quien lleva menos. Empieza de cero cada lunes.</p>
    </section>
  );
}

export default function UserManagement({ token }) {
  const { save, saving, toast } = useAdminSave(token);
  const [users, setUsers] = useState(null);
  const [roles, setRoles] = useState([]);
  const [turns, setTurns] = useState(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(true);
  const [open, setOpen] = useState(null);
  const [params, setParams] = useSearchParams();
  const wanted = Number(params.get('usuario')) || 0; // desde la campana

  const load = useCallback(async () => {
    apiRequest('/api/users/turns', { token }).then(setTurns).catch(() => {});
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

  const linked = wanted ? (users || []).find((user) => user.id === wanted) : null;
  const sheetUser = open || linked;
  const close = () => {
    setOpen(null);
    if (wanted) setParams({ tab: 'usuarios' }, { replace: true });
  };

  const roleAccess = useCallback((role) => buildAccessForUser(role, roles.find((row) => row.role === role)?.panel_access), [roles]);
  const rows = useMemo(() => (users || [])
    .filter((user) => Boolean(user.is_active) === active && matchesText({ ...user, role: jobLabel(user) }, query, ['display_name', 'email', 'role', 'city', 'phone']))
    .sort((a, b) => Boolean(b.password_help_at) - Boolean(a.password_help_at) || nameOf(a).localeCompare(nameOf(b), 'es')), [users, active, query]);
  const inactive = (users || []).filter((user) => !user.is_active).length;

  const toggleTurn = async (user) => {
    const res = await save({ path: `/api/users/${user.id}/round-robin`, body: { in_round_robin: !user.in_round_robin }, queue: false, done: user.in_round_robin ? 'Ya no recibe clientes nuevos' : 'Recibe clientes nuevos por turno' });
    if (res) load();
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
      {active && !query && <TurnBoard turns={turns} users={users} />}
      <ul className="ad-list">
        {rows.map((user) => (
          <li key={user.id}>
            <button type="button" className="ad-row ad-row-user" onClick={() => setOpen(user)}>
              <span className="ad-name"><strong>{nameOf(user)}</strong><small>{user.email}</small></span>
              <span>{jobLabel(user)}{user.is_active && hasOwnAccess(buildAccessForUser(user.role, user.panel_access), user.second_role ? accessWithSales(roleAccess(user.role), roleAccess('Ventas')) : roleAccess(user.role)) && <small>Permisos propios</small>}</span>
              <span className="ad-soft">{user.city || 'Sin ciudad'}</span>
              <span className="ad-soft">{user.phone || 'Sin celular'}</span>
            </button>
            {user.password_help_at && <span className="ad-tags"><em className="is-warn">Pide contraseña</em></span>}
            {active && !isSeller(user) && <span className="ad-turn-none" />}
            {active && isSeller(user) && (
              <button
                type="button" className={`ad-turn ${user.in_round_robin !== false ? 'is-on' : ''}`} aria-pressed={user.in_round_robin !== false} disabled={saving} onClick={() => toggleTurn(user)}
                title="Reparto automático de clientes nuevos del sitio y de WhatsApp"
              >{user.in_round_robin !== false ? 'Recibe turnos' : 'Sin turnos'}</button>
            )}
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="stk-empty">Nadie coincide con la búsqueda.</p>}
      {sheetUser && <UserSheet key={sheetUser.id || 'nuevo'} user={sheetUser} roleAccess={roleAccess} token={token} onClose={close} onSaved={load} />}
    </>
  );
}
