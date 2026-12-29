import { useEffect, useState } from 'react';
import { apiRequest } from '../apiClient';
import AccessGrid from './AccessGrid';
import useAdminSave from './useAdminSave';
import { hasOwnAccess, roleLabel } from './adminRules';

export default function RoleConfiguration({ token }) {
  const { save, saving, toast } = useAdminSave(token);
  const [saved, setSaved] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [role, setRole] = useState('Ventas');
  const [apply, setApply] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest('/api/roles/access-defaults', { token })
      .then((rows) => { if (active) setSaved(rows); })
      .catch((err) => { if (active) { toast.error(err.message || 'No se pudieron cargar los permisos'); setSaved([]); } });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!saved) return <p className="ad-loading">Cargando permisos…</p>;
  const base = saved.find((row) => row.role === role)?.panel_access;
  if (!base) return <p className="stk-empty">No se pudieron cargar los permisos. Recarga la página.</p>;
  const access = drafts[role] || base;
  const changed = (name) => Boolean(drafts[name]) && hasOwnAccess(drafts[name], saved.find((row) => row.role === name)?.panel_access);
  const dirty = changed(role);

  const submit = async () => {
    const res = await save({
      path: `/api/roles/access-defaults/${encodeURIComponent(role)}`, body: { panel_access: access, apply_to_users: apply }, label: `Permisos de ${roleLabel(role)}`
    });
    if (!res) return;
    if (!res.queued) toast.success(apply ? `Guardado y aplicado a ${Number(res.updated_users || 0)} persona(s)` : 'Guardado para usuarios nuevos');
    setSaved((prev) => prev.map((row) => (row.role === role ? { ...row, panel_access: access } : row)));
    setDrafts((prev) => ({ ...prev, [role]: undefined }));
  };

  return (
    <>
      <div className="seg ad-roles" role="group" aria-label="Puesto">
        {saved.map((row) => (
          <button key={row.role} type="button" aria-pressed={row.role === role} onClick={() => setRole(row.role)}>{roleLabel(row.role)}{changed(row.role) ? ' •' : ''}</button>
        ))}
      </div>
      <AccessGrid access={access} onToggle={(key) => setDrafts((prev) => ({ ...prev, [role]: { ...access, [key]: !access[key] } }))} />
      {dirty && (
        <div className="ad-savebar">
          <label><input type="checkbox" checked={apply} onChange={(event) => setApply(event.target.checked)} />Aplicar ya a quienes son {roleLabel(role)}<small>Reemplaza sus permisos propios</small></label>
          <button type="button" className="crm-second-btn" onClick={() => setDrafts((prev) => ({ ...prev, [role]: undefined }))}>Descartar</button>
          <button type="button" className="btn btn-primary ad-add" disabled={saving} onClick={submit}>{saving ? 'Guardando…' : `Guardar ${roleLabel(role)}`}</button>
        </div>
      )}
    </>
  );
}
