// Admin → Metas y funciones: metas de ventas y qué partes de la app están encendidas.
import { useEffect, useState } from 'react';
import { apiRequest } from '../apiClient';
import { useToast } from '../ui/toastContext';
import { Switch } from './AdminSheet';

const FEATURES = [
  { title: 'Clientes nuevos', rows: [
    { key: 'site_quote_auto_assign', label: 'Repartir las cotizaciones del sitio', detail: 'Cada una llega ya con vendedor: quien atiende a ese cliente o, si es nuevo, el vendedor con menos clientes esta semana. Apagado, las asigna Admin en Historial.' },
    { key: 'whatsapp_auto_assign', label: 'Repartir las conversaciones de WhatsApp', detail: 'Igual que el sitio y con la misma cuenta de turnos. Apagado, entran sin asignar. Las ya asignadas no cambian.' }
  ] },
  { title: 'WhatsApp en la app', rows: [
    { key: 'whatsapp_inbox_ventas', label: 'Los vendedores usan la bandeja', detail: 'Cada uno ve y responde solo lo suyo. Incluye a Ventas Líder. Ver todo y reasignar es solo de Admin.' },
    { key: 'whatsapp_inbox_lider', label: 'Solo Ventas Líder usa la bandeja', detail: 'Con el mismo alcance que un vendedor. No hace falta si ya la usan los vendedores.' },
    { key: 'whatsapp_calls', label: 'Llamar desde la bandeja', detail: 'Las llamadas salen y suenan en la app; si nadie atiende el chat, suenan a Admin. Apagado, se abre el WhatsApp del teléfono. Meta debe tener las llamadas activadas en el número.' }
  ] },
  { title: 'Inicio y Clientes', rows: [
    { key: 'panel_ventas', label: 'Ventas', detail: 'Su Inicio muestra metas, embudo y clientes nuevos, y se abre la página Clientes con sus seguimientos.' },
    { key: 'panel_marketing', label: 'Marketing', detail: 'Su Inicio muestra agenda, campañas, cupones y ventas por departamento, y se abre la página Clientes.' }
  ] }
];

const GOAL_FIELDS = [
  { key: 'monthly_target_bs', label: 'Meta mensual (Bs)', step: 100 },
  { key: 'monthly_units_min', label: 'Ventas mínimas / mes', step: 1 },
  { key: 'monthly_units_expected', label: 'Meta esperada / mes', step: 1 },
  { key: 'monthly_units_high', label: 'Sobresaliente (bono)', step: 1 },
  { key: 'monthly_new_customers', label: 'Clientes nuevos / mes', step: 1 },
  { key: 'daily_followups', label: 'Seguimientos diarios', step: 1 }
];

export default function PanelsAdmin({ token }) {
  const toast = useToast();
  const [features, setFeatures] = useState(null);
  const [goals, setGoals] = useState(null);
  const [goalDraft, setGoalDraft] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest('/api/features', { token }),
      apiRequest('/api/admin/sales-goals', { token })
    ])
      .then(([featuresRes, goalsRes]) => {
        if (!active) return;
        setFeatures(featuresRes?.features || {});
        setGoals(goalsRes?.goals || null);
        setGoalDraft(goalsRes?.goals || {});
      })
      .catch((err) => { if (active) toast.error(err.message || 'No se pudo cargar la configuración'); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const toggle = async (panel) => {
    if (busy) return;
    setBusy(true);
    try {
      const data = await apiRequest('/api/admin/features', {
        method: 'PATCH',
        token,
        body: { key: panel.key, enabled: !features[panel.key] }
      });
      setFeatures(data?.features || {});
      toast.success(data?.message || 'Actualizado');
      toast.info?.('Recarga la página para ver el cambio en el menú.');
    } catch (err) {
      toast.error(err.message || 'No se pudo actualizar');
    } finally {
      setBusy(false);
    }
  };

  const saveGoals = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const body = {};
      for (const field of GOAL_FIELDS) {
        const value = Number(goalDraft[field.key]);
        if (Number.isFinite(value)) body[field.key] = value;
      }
      const data = await apiRequest('/api/admin/sales-goals', { method: 'PATCH', token, body });
      setGoals(data?.goals || null);
      setGoalDraft(data?.goals || {});
      toast.success('Metas guardadas');
    } catch (err) {
      toast.error(err.message || 'No se pudieron guardar las metas');
    } finally {
      setBusy(false);
    }
  };

  if (!features) return <p className="ad-loading">Cargando…</p>;
  const dirty = goals && GOAL_FIELDS.some((field) => String(goalDraft[field.key] ?? '') !== String(goals[field.key] ?? ''));

  return (
    <>
      {goals && (
        <form className="ad-card" onSubmit={(event) => { event.preventDefault(); saveGoals(); }}>
          <h3>Metas de cada mes</h3>
          <div className="ad-fields is-three">
            {GOAL_FIELDS.map((field) => (
              <label key={field.key} className="ad-field">
                <span>{field.label}</span>
                <input type="number" min="0" step={field.step} value={goalDraft[field.key] ?? ''} onChange={(event) => setGoalDraft({ ...goalDraft, [field.key]: event.target.value })} />
              </label>
            ))}
          </div>
          {dirty && <button type="submit" className="btn btn-primary ad-add" disabled={busy}>Guardar metas</button>}
        </form>
      )}
      {FEATURES.map((group) => (
        <section key={group.title} className="ad-card">
          <h3>{group.title}</h3>
          {group.rows.map((feature) => (
            <div key={feature.key} className="ad-setting">
              <span>{feature.label}<small>{feature.detail}</small></span>
              <Switch on={Boolean(features[feature.key])} label={feature.label} disabled={busy} onChange={() => toggle(feature)} />
            </div>
          ))}
        </section>
      ))}
    </>
  );
}
