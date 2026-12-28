import { useState, useEffect } from 'react';
import { ACCESS_GROUPS, buildAccessForUser, ROLE_OPTIONS } from '../roleAccess';
import { apiRequest } from '../apiClient';
import { useOutbox } from '../OutboxProvider';
import { useToast } from '../ui/toastContext';

const ROLE_SELECT_OPTIONS = ROLE_OPTIONS.map((role) => ({
  value: role,
  label: role === 'Almacen Lider'
    ? 'Almacén Líder'
    : role === 'Almacen'
      ? 'Almacén'
      : role
}));

// User management component
function UserManagement({ token }) {
  const toast = useToast();
  const { enqueueWrite } = useOutbox();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newUser, setNewUser] = useState({
    email: '',
    password: '',
    display_name: '',
    role: 'Ventas',
    city: 'Santa Cruz',
    phone: '',
    panel_access: buildAccessForUser('Ventas')
  });
  const [editModal, setEditModal] = useState(null); // { userId, email, role, city, phone, panel_access }
  const [pwReset, setPwReset] = useState({ value: '', busy: false, done: '' });

  // Clear the password-reset box whenever a different user's modal opens/closes.
  useEffect(() => {
    setPwReset({ value: '', busy: false, done: '' });
  }, [editModal?.userId]);

  // Readable temp password that's easy to dictate over WhatsApp (e.g. "Pcx48213").
  const generateTempPassword = () => `Pcx${Math.floor(10000 + Math.random() * 90000)}`;

  const handleResetPassword = async () => {
    const value = String(pwReset.value || '').trim();
    if (value.length < 6) {
      toast.error('La contraseña temporal debe tener al menos 6 caracteres.');
      return;
    }
    setPwReset((prev) => ({ ...prev, busy: true }));
    try {
      await apiRequest(`/api/users/${editModal.userId}/password`, {
        method: 'POST',
        token,
        body: { new_password: value }
      });
      setPwReset({ value: '', busy: false, done: value });
      toast.success('Contraseña temporal fijada.');
    } catch (err) {
      setPwReset((prev) => ({ ...prev, busy: false }));
      toast.error(err.message || 'No se pudo restablecer la contraseña.');
    }
  };

  const refreshUsers = async () => {
    const data = await apiRequest('/api/users', { token });
    setUsers(Array.isArray(data) ? data : []);
  };

  useEffect(() => {
    const fetchUsers = async () => {
      try {
        await refreshUsers();
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchUsers();
  }, [token]);

  const handleAddUser = async (e) => {
    e.preventDefault();

    if (newUser.phone && !/^\d{8}$/.test(newUser.phone)) {
      toast.error('El teléfono debe tener exactamente 8 dígitos numéricos.');
      return;
    }

    try {
      const payload = { ...newUser };
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueWrite({
          label: `Crear usuario ${payload.email || ''}`.trim(),
          path: '/api/users',
          options: {
            method: 'POST',
            body: payload,
            retries: 0
          },
          meta: { email: payload.email || '', role: payload.role || '' }
        });
        toast.info('Sin conexión: creación de usuario en cola para sincronizar.');
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          token,
          body: payload
        });
      }
      toast.success('Usuario agregado con éxito');
      await refreshUsers();
      setNewUser({
        email: '',
        password: '',
        display_name: '',
        role: 'Ventas',
        city: 'Santa Cruz',
        phone: '',
        panel_access: buildAccessForUser('Ventas')
      });
    } catch (err) {
      toast.error('Error: ' + err.message);
    }
  };

  const handleUpdateRole = async (userId, newRole) => {
    try {
      const payload = {
        role: newRole,
        panel_access: buildAccessForUser(newRole)
      };
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueWrite({
          label: `Actualizar rol usuario #${userId} -> ${newRole}`,
          path: `/api/users/${userId}`,
          options: {
            method: 'PATCH',
            body: payload,
            retries: 0
          },
          meta: { userId, role: newRole }
        });
        setUsers((prev) => prev.map((u) => (
          u.id === userId ? { ...u, role: newRole, panel_access: payload.panel_access } : u
        )));
        toast.info('Sin conexión: cambio de rol en cola para sincronizar.');
        return;
      }
      await apiRequest(`/api/users/${userId}`, {
        method: 'PATCH',
        token,
        body: payload
      });
      toast.success('Rol actualizado');
      await refreshUsers();
    } catch (err) {
      toast.error('Error: ' + err.message);
    }
  };

  const handleDeleteUser = async (userId) => {
    if (!window.confirm('¿Desactivar este usuario? No podrá iniciar sesión ni aparecer en listas activas, pero su historial se conservará.')) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueWrite({
          label: `Desactivar usuario #${userId}`,
          path: `/api/users/${userId}`,
          options: {
            method: 'DELETE',
            retries: 0
          },
          meta: { userId }
        });
        setUsers((prev) => prev.map((u) => (
          u.id === userId ? { ...u, is_active: false } : u
        )));
        toast.info('Sin conexión: desactivación de usuario en cola para sincronizar.');
        return;
      }
      await apiRequest(`/api/users/${userId}`, {
        method: 'DELETE',
        token
      });
      toast.success('Usuario desactivado');
      await refreshUsers();
    } catch (err) {
      toast.error('Error: ' + err.message);
    }
  };

  const handleSetUserActivation = async (userId, isActive) => {
    const actionLabel = isActive ? 'reactivar' : 'desactivar';
    if (!window.confirm(`¿Seguro que deseas ${actionLabel} este usuario?`)) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueWrite({
          label: `${isActive ? 'Reactivar' : 'Desactivar'} usuario #${userId}`,
          path: `/api/users/${userId}/activation`,
          options: {
            method: 'PATCH',
            body: { is_active: isActive },
            retries: 0
          },
          meta: { userId, is_active: isActive }
        });
        setUsers((prev) => prev.map((u) => (
          u.id === userId ? { ...u, is_active: isActive } : u
        )));
        toast.info(`Sin conexión: ${isActive ? 'reactivación' : 'desactivación'} en cola para sincronizar.`);
        return;
      }
      await apiRequest(`/api/users/${userId}/activation`, {
        method: 'PATCH',
        token,
        body: { is_active: isActive }
      });
      toast.success(`Usuario ${isActive ? 'reactivado' : 'desactivado'}`);
      await refreshUsers();
    } catch (err) {
      toast.error('Error: ' + err.message);
    }
  };

  const openEditModal = (user) => {
    setEditModal({
      userId: user.id,
      email: user.email,
      display_name: user.display_name || '',
      originalRole: user.role,
      role: user.role,
      city: user.city || '',
      phone: user.phone || '',
      panel_access: buildAccessForUser(user.role, user.panel_access),
      showPanelOverride: false
    });
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();

    if (editModal.phone && !/^\d{8}$/.test(editModal.phone)) {
      toast.error('El teléfono debe tener exactamente 8 dígitos numéricos.');
      return;
    }

    try {
      const roleChanged = String(editModal.role || '') !== String(editModal.originalRole || '');
      const shouldSendPanelAccess = Boolean(editModal.showPanelOverride) || roleChanged;
      const payload = {
        role: editModal.role,
        city: editModal.city,
        phone: editModal.phone,
        display_name: String(editModal.display_name || '').trim() || null
      };
      if (shouldSendPanelAccess) {
        payload.panel_access = editModal.panel_access;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueWrite({
          label: `Editar usuario #${editModal.userId}`,
          path: `/api/users/${editModal.userId}`,
          options: {
            method: 'PATCH',
            body: payload,
            retries: 0
          },
          meta: { userId: editModal.userId, role: payload.role || '' }
        });
        setUsers((prev) => prev.map((u) => (
          u.id === editModal.userId
            ? {
                ...u,
                role: payload.role,
                city: payload.city,
                phone: payload.phone,
                display_name: payload.display_name,
                panel_access: payload.panel_access || u.panel_access
              }
            : u
        )));
        setEditModal(null);
        toast.info('Sin conexión: edición de usuario en cola para sincronizar.');
        return;
      }
      await apiRequest(`/api/users/${editModal.userId}`, {
        method: 'PATCH',
        token,
        body: payload
      });
      toast.success('Usuario actualizado con éxito');
      await refreshUsers();
      setEditModal(null);
    } catch (err) {
      toast.error('Error: ' + err.message);
    }
  };

  // Reparto de clientes nuevos (sitio y WhatsApp): solo aplica a Ventas y
  // Ventas Líder activos.
  const inSalesRotationRole = (user) => ['ventas', 'ventas lider'].includes(String(user.role || '').trim().toLowerCase());
  const [rotationBusyId, setRotationBusyId] = useState(null);
  const toggleRoundRobin = async (user) => {
    if (rotationBusyId) return;
    setRotationBusyId(user.id);
    try {
      const data = await apiRequest(`/api/users/${user.id}/round-robin`, { method: 'PATCH', token, body: { in_round_robin: !user.in_round_robin } });
      setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, in_round_robin: data.in_round_robin } : u)));
      toast.success(data.in_round_robin ? 'Entra al reparto de clientes nuevos' : 'Queda fuera del reparto');
    } catch (err) {
      toast.error('Error: ' + err.message);
    } finally {
      setRotationBusyId(null);
    }
  };

  // Filter input to only allow digits and max 8
  const handlePhoneChange = (e) => {
    const value = e.target.value.replace(/\D/g, '');
    if (value.length <= 8) {
      setNewUser({ ...newUser, phone: value });
    }
  };

  const handleEditPhoneChange = (e) => {
    const value = e.target.value.replace(/\D/g, '');
    if (value.length <= 8) {
      setEditModal({ ...editModal, phone: value });
    }
  };

  const handleNewRoleChange = (role) => {
    setNewUser({
      ...newUser,
      role,
      panel_access: buildAccessForUser(role)
    });
  };

  const handleNewAccessToggle = (field) => {
    setNewUser((prev) => ({
      ...prev,
      panel_access: {
        ...(prev.panel_access || buildAccessForUser(prev.role)),
        [field]: !(prev.panel_access || buildAccessForUser(prev.role))[field]
      }
    }));
  };

  const handleEditRoleChange = (role) => {
    setEditModal((prev) => ({
      ...prev,
      role,
      panel_access: buildAccessForUser(role)
    }));
  };

  const handleEditAccessToggle = (field) => {
    setEditModal((prev) => ({
      ...prev,
      panel_access: {
        ...(prev.panel_access || buildAccessForUser(prev.role)),
        [field]: !(prev.panel_access || buildAccessForUser(prev.role))[field]
      }
    }));
  };

  const toggleEditPanelOverride = () => {
    setEditModal((prev) => (
      prev
        ? { ...prev, showPanelOverride: !prev.showPanelOverride }
        : prev
    ));
  };

  if (loading) return <div style={{ textAlign: 'center', padding: '50px' }}>Cargando usuarios...</div>;
  if (error) return <div style={{ color: '#dc2626', textAlign: 'center', padding: '50px' }}>Error: {error}</div>;

  return (
    <div>
      {/* Add new user form */}
      <div style={{ background: '#ffffff', padding: '24px', borderRadius: '14px', marginBottom: '28px', border: '1px solid rgba(214, 204, 192, 0.5)' }}>
        <h3 style={{ marginBottom: '16px' }}>Agregar Nuevo Usuario</h3>
        <form onSubmit={handleAddUser}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' }}>
            <div>
              <label className="form-label">Email</label>
              <input
                type="email"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                required
                className="form-input"
              />
            </div>
            <div>
              <label className="form-label">Contraseña</label>
              <input
                type="password"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                required
                className="form-input"
              />
            </div>
            <div>
              <label className="form-label">Nombre visible</label>
              <input
                type="text"
                value={newUser.display_name || ''}
                onChange={(e) => setNewUser({ ...newUser, display_name: e.target.value })}
                placeholder="Ej: Wendy"
                className="form-input"
              />
            </div>
            <div>
              <label className="form-label">Teléfono (8 dígitos)</label>
              <input
                type="tel"
                value={newUser.phone}
                onChange={handlePhoneChange}
                placeholder="Ej: 77778888"
                maxLength={8}
                pattern="\d{8}"
                title="Solo números, exactamente 8 dígitos"
                className="form-input"
              />
            </div>
            <div>
              <label className="form-label">Rol</label>
              <select
                value={newUser.role}
                onChange={(e) => handleNewRoleChange(e.target.value)}
                className="form-select"
              >
                {ROLE_SELECT_OPTIONS.map((roleOption) => (
                  <option key={roleOption.value} value={roleOption.value}>
                    {roleOption.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="form-label">Ciudad</label>
              <input
                type="text"
                value={newUser.city}
                onChange={(e) => setNewUser({ ...newUser, city: e.target.value })}
                className="form-input"
              />
            </div>
          </div>

          <div style={{ marginTop: '18px' }}>
            <h4 style={{ marginBottom: '10px', color: '#292524' }}>Acceso por panel</h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' }}>
              {ACCESS_GROUPS.map((group) => (
                <div key={group.label} style={{ gridColumn: '1 / -1' }}>
                  <div style={{ fontSize: '0.66rem', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#a8a29e', margin: '2px 0 6px' }}>
                    {group.label}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' }}>
                    {group.keys.map((field) => (
                      <label
                        key={field.key}
                        style={{
                          display: 'flex',
                          gap: '9px',
                          alignItems: 'center',
                          color: '#292524',
                          border: '1px solid #e7e0d8',
                          borderRadius: '10px',
                          padding: '10px 12px',
                          background: '#f5f1ec'
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(newUser.panel_access?.[field.key])}
                          onChange={() => handleNewAccessToggle(field.key)}
                        />
                        {field.label}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button type="submit" style={{ width: '100%', padding: '14px', background: '#dc2626', color: 'white', border: 'none', borderRadius: '10px', marginTop: '22px', fontWeight: '700' }}>
            Agregar Usuario
          </button>
        </form>
      </div>

      {/* Users list */}
      <h3 style={{ marginBottom: '20px' }}>Lista de Usuarios</h3>
      {users.length === 0 ? (
        <p>No hay usuarios.</p>
      ) : (
        <div style={{ overflowX: 'auto', border: '1px solid rgba(214, 204, 192, 0.45)', borderRadius: '12px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '1000px' }}>
            <thead>
              <tr style={{ background: '#ffffff' }}>
                <th style={{ padding: '12px' }}>Nombre visible</th>
                <th style={{ padding: '12px' }}>Email</th>
                <th style={{ padding: '12px' }}>Teléfono</th>
                <th style={{ padding: '12px' }}>Rol</th>
                <th style={{ padding: '12px' }}>Estado</th>
                <th style={{ padding: '12px' }}>Ciudad</th>
                <th style={{ padding: '12px' }}>Creado</th>
                <th style={{ padding: '12px' }}>Acción</th>
              </tr>
            </thead>
            <tbody>
              {users.map(user => (
                <tr key={user.id} style={{ borderBottom: '1px solid #e7e0d8' }}>
                  <td style={{ padding: '12px' }}>{user.display_name || String(user.email || '').split('@')[0] || '—'}</td>
                  <td style={{ padding: '12px' }}>{user.email}</td>
                  <td style={{ padding: '12px' }}>
                    {user.phone ? `+591 ${user.phone}` : '—'}
                  </td>
                  <td style={{ padding: '12px' }}>
                    <select
                      value={user.role}
                      onChange={(e) => handleUpdateRole(user.id, e.target.value)}
                      disabled={!user.is_active}
                      style={{ padding: '6px', background: '#ffffff', color: '#292524', border: '1px solid #e7e0d8', borderRadius: '6px' }}
                    >
                      {ROLE_SELECT_OPTIONS.map((roleOption) => (
                        <option key={roleOption.value} value={roleOption.value}>
                          {roleOption.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td style={{ padding: '12px' }}>
                    <span style={{
                      display: 'inline-block',
                      padding: '4px 10px',
                      borderRadius: '999px',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      background: user.is_active ? 'rgba(16,185,129,0.18)' : 'rgba(239,68,68,0.18)',
                      color: user.is_active ? '#047857' : '#dc2626',
                      border: user.is_active ? '1px solid rgba(52,211,153,0.45)' : '1px solid rgba(248,113,113,0.45)'
                    }}>
                      {user.is_active ? 'Activo' : 'Desactivado'}
                    </span>
                    {user.is_active && inSalesRotationRole(user) && (
                      <button
                        type="button"
                        onClick={() => toggleRoundRobin(user)}
                        disabled={rotationBusyId === user.id}
                        title="Reparto automático de clientes nuevos del sitio y de WhatsApp. Toca para cambiar."
                        style={{
                          display: 'block', marginTop: '6px', padding: '4px 10px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer',
                          background: user.in_round_robin !== false ? '#dbeafe' : '#f5f5f4',
                          color: user.in_round_robin !== false ? '#1e40af' : '#57534e',
                          border: user.in_round_robin !== false ? '1px solid #93c5fd' : '1px solid #d6d3d1'
                        }}
                      >
                        {user.in_round_robin !== false ? '🔀 En reparto' : 'Fuera de reparto'}
                      </button>
                    )}
                  </td>
                  <td style={{ padding: '12px' }}>{user.city || '—'}</td>
                  <td style={{ padding: '12px' }}>{new Date(user.created_at).toLocaleString('es-BO', { hour12: false })}</td>
                  <td style={{ padding: '12px' }}>
                    <button
                      onClick={() => openEditModal(user)}
                      disabled={!user.is_active}
                      style={{ padding: '8px 12px', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', marginRight: '8px' }}
                    >
                      Editar
                    </button>
                    {user.is_active ? (
                      <button
                        onClick={() => handleDeleteUser(user.id)}
                        style={{ padding: '8px 12px', background: '#ef4444', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                      >
                        Desactivar
                      </button>
                    ) : (
                      <button
                        onClick={() => handleSetUserActivation(user.id, true)}
                        style={{ padding: '8px 12px', background: '#047857', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                      >
                        Reactivar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Edit User Modal */}
      {editModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.75)',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'center',
          zIndex: 1000,
          overflowY: 'auto',
          padding: '22px 10px'
        }}>
          <div style={{
            background: '#ffffff',
            borderRadius: '12px',
            width: '90%',
            maxWidth: '820px',
            color: '#292524',
            border: '1px solid rgba(214, 204, 192, 0.6)',
            maxHeight: 'calc(100vh - 44px)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}>
            <div style={{ padding: '18px 20px 12px', borderBottom: '1px solid rgba(214, 204, 192, 0.45)' }}>
              <h3 style={{ margin: 0, color: '#e11d48' }}>Editar Usuario</h3>
            </div>

            <form onSubmit={handleEditSubmit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div style={{ display: 'grid', gap: '14px', padding: '16px 20px', overflowY: 'auto', minHeight: 0 }}>
                <div>
                  <label className="form-label">Email (no editable)</label>
                  <input
                    type="email"
                    value={editModal.email}
                    disabled
                    style={{ width: '100%', padding: '12px', borderRadius: '8px', background: '#f5f1ec', color: '#6b7280', border: '1px solid #e7e0d8' }}
                  />
                </div>
                <div>
                  <label className="form-label">Nombre visible</label>
                  <input
                    type="text"
                    value={editModal.display_name || ''}
                    onChange={(e) => setEditModal({ ...editModal, display_name: e.target.value })}
                    placeholder="Ej: Wendy"
                    className="form-input"
                  />
                </div>
                <div>
                  <label className="form-label">Teléfono (8 dígitos)</label>
                  <input
                    type="tel"
                    value={editModal.phone}
                    onChange={handleEditPhoneChange}
                    placeholder="Ej: 77778888"
                    maxLength={8}
                    pattern="\d{8}"
                    title="Solo números, exactamente 8 dígitos"
                    className="form-input"
                  />
                </div>
                <div>
                  <label className="form-label">Rol</label>
                  <select
                    value={editModal.role}
                    onChange={(e) => handleEditRoleChange(e.target.value)}
                    className="form-select"
                  >
                    {ROLE_SELECT_OPTIONS.map((roleOption) => (
                      <option key={roleOption.value} value={roleOption.value}>
                        {roleOption.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="form-label">Ciudad</label>
                  <input
                    type="text"
                    value={editModal.city}
                    onChange={(e) => setEditModal({ ...editModal, city: e.target.value })}
                    className="form-input"
                  />
                </div>
                <div>
                  <div style={{ border: '1px solid #fde68a', borderRadius: '10px', padding: '12px', background: '#fffbeb' }}>
                    <div style={{ fontWeight: 700, color: '#92400e', marginBottom: '4px' }}>Restablecer contraseña</div>
                    <div style={{ color: '#78716c', fontSize: '0.88rem', marginBottom: '10px' }}>
                      Asigna una contraseña temporal y compártela con <strong>{editModal.email}</strong>. Al ingresar,
                      pídele que la cambie en <strong>Perfil</strong>.
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        type="text"
                        value={pwReset.value}
                        onChange={(e) => setPwReset((prev) => ({ ...prev, value: e.target.value, done: '' }))}
                        placeholder="Contraseña temporal (mín. 6)"
                        className="form-input"
                        style={{ flex: '1 1 200px' }}
                      />
                      <button
                        type="button"
                        onClick={() => setPwReset((prev) => ({ ...prev, value: generateTempPassword(), done: '' }))}
                        style={{ padding: '10px 14px', background: '#3b82f6', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 700 }}
                      >
                        Generar
                      </button>
                      <button
                        type="button"
                        disabled={pwReset.busy || String(pwReset.value).trim().length < 6}
                        onClick={handleResetPassword}
                        style={{
                          padding: '10px 14px',
                          background: pwReset.busy || String(pwReset.value).trim().length < 6 ? '#d6d3d1' : '#b45309',
                          color: '#fff', border: 'none', borderRadius: '8px',
                          cursor: pwReset.busy || String(pwReset.value).trim().length < 6 ? 'default' : 'pointer',
                          fontWeight: 700
                        }}
                      >
                        {pwReset.busy ? 'Guardando…' : 'Restablecer'}
                      </button>
                    </div>
                    {pwReset.done && (
                      <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '8px', background: '#ecfdf5', border: '1px solid #6ee7b7', color: '#065f46' }}>
                        ✓ Contraseña temporal fijada: <strong style={{ fontSize: '1.1rem', letterSpacing: '0.02em' }}>{pwReset.done}</strong>
                        <div style={{ fontSize: '0.86rem', marginTop: '2px' }}>Compártela con el usuario y pídele que la cambie en su Perfil al ingresar.</div>
                      </div>
                    )}
                  </div>
                </div>
                <div>
                  <div style={{ border: '1px solid #e7e0d8', borderRadius: '10px', padding: '12px', background: '#f5f1ec' }}>
                    <div style={{ color: '#78716c', marginBottom: '8px', fontSize: '0.92rem' }}>
                      El acceso principal se administra en <strong>Configuración de Roles</strong>.
                      Personaliza aquí solo si este usuario necesita una excepción.
                    </div>
                    <button
                      type="button"
                      onClick={toggleEditPanelOverride}
                      style={{
                        padding: '8px 12px',
                        background: editModal.showPanelOverride ? '#f59e0b' : '#3b82f6',
                        color: 'white',
                        border: 'none',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        fontWeight: 700,
                        marginBottom: editModal.showPanelOverride ? '10px' : 0
                      }}
                    >
                      {editModal.showPanelOverride ? 'Ocultar personalización' : 'Personalizar acceso por panel'}
                    </button>
                    {editModal.showPanelOverride && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' }}>
                        {ACCESS_GROUPS.map((group) => (
                <div key={group.label} style={{ gridColumn: '1 / -1' }}>
                  <div style={{ fontSize: '0.66rem', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#a8a29e', margin: '2px 0 6px' }}>
                    {group.label}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' }}>
                    {group.keys.map((field) => (
                      <label
                        key={field.key}
                        style={{
                          display: 'flex',
                          gap: '9px',
                          alignItems: 'center',
                          color: '#292524',
                          border: '1px solid #e7e0d8',
                          borderRadius: '10px',
                          padding: '10px 12px',
                          background: '#ffffff'
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(editModal.panel_access?.[field.key])}
                          onChange={() => handleEditAccessToggle(field.key)}
                        />
                        {field.label}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div style={{
                display: 'flex',
                gap: '10px',
                padding: '12px 20px 16px',
                justifyContent: 'flex-end',
                borderTop: '1px solid rgba(214, 204, 192, 0.45)',
                background: '#ffffff'
              }}>
                <button
                  type="button"
                  onClick={() => setEditModal(null)}
                  style={{
                    padding: '10px 18px',
                    background: '#a8a29e',
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontSize: '0.95rem'
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  style={{
                    padding: '10px 18px',
                    background: '#047857',
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontSize: '0.95rem',
                    fontWeight: 700
                  }}
                >
                  Guardar Cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default UserManagement;
