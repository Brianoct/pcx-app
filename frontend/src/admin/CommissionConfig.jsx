import { useEffect, useState } from 'react';
import { apiRequest } from '../apiClient';
import useAdminSave from './useAdminSave';

const GROUPS = [
  { title: 'Sobre sus propias ventas', rows: [
    { key: 'ventas_top_percent', label: 'Mejor vendedor del mes' },
    { key: 'ventas_regular_percent', label: 'Demás vendedores' }
  ] },
  { title: 'Sobre las ventas de su almacén', rows: [{ key: 'almacen_percent', label: 'Almacén' }] },
  { title: 'Sobre todas las ventas del mes', rows: [
    { key: 'ventas_lider_percent', label: 'Ventas Líder' },
    { key: 'marketing_lider_percent', label: 'Marketing Líder' },
    { key: 'almacen_lider_percent', label: 'Almacén Líder' },
    { key: 'produccion_percent', label: 'Producción' },
    { key: 'admin_percent', label: 'Admin' }
  ] }
];
const KEYS = GROUPS.flatMap((group) => group.rows.map((row) => row.key));
const pick = (data) => Object.fromEntries(KEYS.map((key) => [key, Number(data?.[key] ?? 0)]));

export default function CommissionConfig({ token }) {
  const { save, saving, toast } = useAdminSave(token);
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState({});

  useEffect(() => {
    let active = true;
    apiRequest('/api/commission/settings', { token })
      .then((data) => { if (active) { setSaved(pick(data)); setDraft(pick(data)); } })
      .catch((err) => { if (active) toast.error(err.message || 'No se pudieron cargar las comisiones'); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!saved) return <p className="ad-loading">Cargando comisiones…</p>;
  const invalid = KEYS.some((key) => draft[key] === '' || !(Number(draft[key]) >= 0 && Number(draft[key]) <= 100));
  const dirty = KEYS.some((key) => String(draft[key]) !== String(saved[key]));

  const submit = async () => {
    const res = await save({ path: '/api/commission/settings', body: { settings: pick(draft) }, label: 'Comisiones', done: 'Comisiones guardadas' });
    if (!res) return;
    const next = res.settings ? pick(res.settings) : pick(draft);
    setSaved(next);
    setDraft(next);
  };

  return (
    <>
      {GROUPS.map((group) => (
        <section key={group.title} className="ad-card">
          <h3>{group.title}</h3>
          {group.rows.map((row) => (
            <label key={row.key} className="ad-setting">
              <span>{row.label}</span>
              <span className="ad-unit"><input type="number" min="0" max="100" step="0.1" value={draft[row.key]} onChange={(event) => setDraft((prev) => ({ ...prev, [row.key]: event.target.value }))} />%</span>
            </label>
          ))}
        </section>
      ))}
      <p className="ad-note">Marketing cobra por contrato. Los meses ya cerrados en Pagos no cambian; los abiertos se recalculan al guardar.</p>
      {dirty && (
        <div className="ad-savebar">
          <span>{invalid ? 'Cada porcentaje va de 0 a 100.' : 'Hay cambios sin guardar.'}</span>
          <button type="button" className="crm-second-btn" onClick={() => setDraft(saved)}>Descartar</button>
          <button type="button" className="btn btn-primary ad-add" disabled={saving || invalid} onClick={submit}>{saving ? 'Guardando…' : 'Guardar'}</button>
        </div>
      )}
    </>
  );
}
