import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../apiClient';
import AdminSheet, { Field, Search } from './AdminSheet';
import useAdminSave from './useAdminSave';
import { equipmentCost, equipmentPayload, matchesText } from './adminRules';

const EMPTY = { code: '', name: '', replacement_cost_bs: '', useful_life_months: '', monthly_extra_cost_bs: '', monthly_capacity_units: '', notes: '' };
const money = (value) => Number(value || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function EquipmentSheet({ row, token, onClose, onSaved }) {
  const { save, saving, toast } = useAdminSave(token);
  const [form, setForm] = useState({ ...EMPTY, ...Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value ?? ''])) });
  const [dirty, setDirty] = useState(false);
  const isNew = !row.id;
  const cost = equipmentCost(form);
  const set = (key) => (event) => { setForm((prev) => ({ ...prev, [key]: key === 'code' ? event.target.value.toUpperCase() : event.target.value })); setDirty(true); };

  const send = async (active, done) => {
    let body;
    try { body = equipmentPayload(form); } catch (err) { toast.error(err.message); return; }
    const res = await save({
      path: isNew ? '/api/admin/equipos' : `/api/admin/equipos/${row.id}`, method: isNew ? 'POST' : 'PATCH',
      body: isNew ? body : { ...body, is_active: active }, label: `Equipo ${body.code}`, done
    });
    if (res) { onSaved(); onClose(); }
  };
  const deactivate = async () => {
    if (!window.confirm(`¿Desactivar ${row.name}?`)) return;
    const res = await save({ path: `/api/admin/equipos/${row.id}`, method: 'DELETE', label: `Desactivar ${row.code}`, done: 'Equipo desactivado' });
    if (res) { onSaved(); onClose(); }
  };

  return (
    <AdminSheet
      title={isNew ? 'Nuevo equipo' : row.name} subtitle={isNew ? null : row.code} dirty={dirty} onClose={onClose}
      onSubmit={() => send(isNew || row.is_active, 'Equipo guardado')}
      footer={<>
        <button type="submit" className="btn btn-primary crm-main-btn" disabled={saving}>{saving ? 'Guardando…' : isNew ? 'Agregar equipo' : 'Guardar'}</button>
        {!isNew && (row.is_active
          ? <button type="button" className="crm-second-btn is-danger" disabled={saving} onClick={deactivate}>Desactivar</button>
          : <button type="button" className="crm-second-btn" disabled={saving} onClick={() => send(true, 'Equipo reactivado')}>Reactivar</button>)}
      </>}
    >
      <div className="ad-fields">
        <Field label="Nombre" wide><input type="text" required value={form.name} onChange={set('name')} /></Field>
        <Field label="Código"><input type="text" required value={form.code} onChange={set('code')} /></Field>
        <Field label="Costo de reponerlo (Bs)"><input type="number" min="0" step="0.01" value={form.replacement_cost_bs} onChange={set('replacement_cost_bs')} /></Field>
        <Field label="Vida útil (meses)"><input type="number" min="1" step="1" value={form.useful_life_months} onChange={set('useful_life_months')} /></Field>
        <Field label="Gasto mensual (Bs)" hint="Mantenimiento, energía"><input type="number" min="0" step="0.01" value={form.monthly_extra_cost_bs} onChange={set('monthly_extra_cost_bs')} /></Field>
        <Field label="Horas de uso al mes" hint="Una jornada completa son unas 160"><input type="number" min="0.01" step="0.01" value={form.monthly_capacity_units} onChange={set('monthly_capacity_units')} /></Field>
        <Field label="Notas" wide><input type="text" value={form.notes} onChange={set('notes')} /></Field>
      </div>
      <p className={`ad-note ${cost.perHour === null ? 'is-warn' : ''}`}>
        {cost.perHour === null
          ? 'Sin horas de uso, este equipo suma 0 Bs al costo de los productos.'
          : `Cuesta ${money(cost.perHour)} Bs por hora: ${money(cost.monthly)} Bs al mes entre ${cost.hours} horas. Diez minutos de uso suman ${money(cost.perHour / 6)} Bs.`}
      </p>
    </AdminSheet>
  );
}

export default function EquipmentCatalogAdmin({ token }) {
  const { toast } = useAdminSave(token);
  const [rows, setRows] = useState(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(true);
  const [open, setOpen] = useState(null);

  const load = useCallback(() => apiRequest('/api/admin/equipos?include_inactive=1', { token })
    .then((data) => setRows(Array.isArray(data) ? data : []))
    .catch((err) => { toast.error(err.message || 'No se pudieron cargar los equipos'); setRows((prev) => prev || []); }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [token]);
  useEffect(() => { load(); }, [load]);
  const shown = useMemo(() => (rows || []).filter((row) => Boolean(row.is_active) === active && matchesText(row, query, ['code', 'name', 'notes'])), [rows, active, query]);
  const inactive = (rows || []).filter((row) => !row.is_active).length;

  if (!rows) return <p className="ad-loading">Cargando equipos…</p>;
  return (
    <>
      <div className="ad-toolbar">
        <Search value={query} onChange={setQuery} placeholder="Buscar equipo" />
        {inactive > 0 && (
          <div className="seg" role="group" aria-label="Estado">
            <button type="button" aria-pressed={active} onClick={() => setActive(true)}>Activos</button>
            <button type="button" aria-pressed={!active} onClick={() => setActive(false)}>Inactivos {inactive}</button>
          </div>
        )}
        <button type="button" className="btn btn-primary ad-add" onClick={() => setOpen({})}>Agregar equipo</button>
      </div>
      <ul className="ad-list">
        {shown.map((row) => {
          const cost = equipmentCost(row);
          const used = Number(row.routes_using || 0);
          return (
            <li key={row.id}>
              <button type="button" className="ad-row ad-row-equipment" onClick={() => setOpen(row)}>
                <span className="ad-name"><strong>{row.name}</strong><small>{row.code}{used > 0 ? ` · en ${used} ${used === 1 ? 'paso' : 'pasos'} de ruta` : ''}</small></span>
                <span className="ad-soft">{Number(row.monthly_capacity_units || 0) > 0 ? `${Number(row.monthly_capacity_units)} h al mes` : ''}</span>
                {cost.perHour !== null
                  ? <b className="ad-amount">{money(cost.perHour)} Bs/h</b>
                  : <span className="ad-tags"><em className={used > 0 ? 'is-warn' : ''}>{used > 0 ? 'Faltan horas: suma 0' : 'Sin horas'}</em></span>}
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && <p className="stk-empty">{query ? 'Ningún equipo coincide.' : 'Todavía no hay equipos.'}</p>}
      {open && <EquipmentSheet key={open.id || 'nuevo'} row={open} token={token} onClose={() => setOpen(null)} onSaved={load} />}
    </>
  );
}
