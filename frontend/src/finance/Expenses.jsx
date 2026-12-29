import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import { boliviaToday } from '../campaignShared';
import { normalizeRole } from '../roleAccess';
import AdminSheet, { Field, Search } from '../admin/AdminSheet';
import useAdminSave from '../admin/useAdminSave';
import { monthName } from '../stats/statsRules';
import MonthBar from './MonthBar';
import { CATEGORIES, DEPARTMENTS, PERIODS, bs, dayTitle, departmentName, expenseView, repeatDate, validMonth } from './financeRules';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import '../marketing/marketing.css';
import './finance.css';

const money = (row) => (row.currency === 'BS' ? bs(row.amount) : `${row.amount.toLocaleString('es-BO')} ${row.currency}`);

function ExpenseSheet({ row = null, base = null, isAdmin, today, date, token, onClose, onSaved }) {
  const { save, saving } = useAdminSave(token);
  const [dirty, setDirty] = useState(false);
  const from = row || base || {};
  const [form, setForm] = useState({
    concept: from.concept || '', amount: from.amount ? String(from.amount) : '', expense_date: row?.expense_date || date, category: from.category || 'Operativo',
    department: departmentName(from.department || 'Administración'), vendor: from.vendor || '', notes: row?.notes || '', period: from.is_recurring ? from.recurrence_period || 'monthly' : ''
  });
  const set = (field) => (event) => { setDirty(true); setForm((prev) => ({ ...prev, [field]: event.target.value })); };
  const submit = async () => {
    const { period, department, ...fields } = form;
    const body = { ...fields, amount: Number(form.amount), is_recurring: Boolean(period), recurrence_period: period || null, ...(isAdmin ? { department } : {}) };
    const res = await save({ path: row ? `/api/expenses/${row.id}` : '/api/expenses', method: row ? 'PATCH' : 'POST', body, label: `Gasto: ${form.concept}`, done: 'Gasto guardado' });
    if (res) onSaved();
  };
  const remove = async () => {
    if (!window.confirm(`¿Eliminar "${row.concept}" de ${money(row)}?`)) return;
    if (await save({ path: `/api/expenses/${row.id}`, method: 'DELETE', queue: false, done: 'Gasto eliminado' })) onSaved();
  };
  const options = (list, value) => [...new Set([...list, value].filter(Boolean))].map((name) => <option key={name}>{name}</option>);
  return (
    <AdminSheet title={row ? 'Editar gasto' : base ? base.concept : 'Registrar gasto'} subtitle={base && !row ? 'Con el último monto. Corrígelo si cambió.' : null} dirty={dirty} onClose={onClose} onSubmit={submit}
      footer={<>{row && <button type="button" className="crm-second-btn is-danger" disabled={saving} onClick={remove}>Eliminar</button>}<button type="submit" className="btn btn-primary crm-main-btn" disabled={saving || !form.concept.trim() || !(Number(form.amount) > 0) || !form.expense_date}>{saving ? 'Guardando…' : 'Guardar'}</button></>}>
      <div className="ad-fields">
        <Field label="Qué se pagó" wide><input value={form.concept} maxLength={140} onChange={set('concept')} placeholder="Internet de la oficina" /></Field>
        <Field label={`Monto (${row && row.currency !== 'BS' ? row.currency : 'Bs'})`}><input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')} /></Field>
        <Field label="Fecha"><input type="date" value={form.expense_date} max={today} onChange={set('expense_date')} /></Field>
        <Field label="Categoría"><select value={form.category} onChange={set('category')}>{options(CATEGORIES, form.category)}</select></Field>
        {isAdmin && <Field label="Área"><select value={form.department} onChange={set('department')}>{options(DEPARTMENTS, form.department)}</select></Field>}
        <Field label="Se repite" hint={form.period ? 'La próxima vez te lo recuerda aquí.' : null}><select value={form.period} onChange={set('period')}><option value="">No, una sola vez</option>{Object.entries(PERIODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field label="A quién (opcional)"><input value={form.vendor} maxLength={140} onChange={set('vendor')} /></Field>
        <Field label="Notas (opcional)" wide><textarea rows={2} value={form.notes} maxLength={600} onChange={set('notes')} /></Field>
      </div>
      {['Material'].includes(form.category) && <p className="ad-note is-warn">El material de los productos ya se resta en Finanzas al venderlos. Anota aquí solo lo que no va dentro de un producto.</p>}
    </AdminSheet>
  );
}

// Gastos del mes: cuánto va, en qué, qué falta anotar y la lista por día.
export default function Expenses({ token, role }) {
  const isAdmin = normalizeRole(role) === 'admin';
  const [params, setParams] = useSearchParams();
  const today = boliviaToday();
  const current = today.slice(0, 7);
  const asked = params.get('mes');
  const month = validMonth(asked, current);
  const [state, setState] = useState({ key: '', rows: [], pending: [], error: '' });
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [sheet, setSheet] = useState(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    Promise.all([apiRequest(`/api/expenses?month=${Number(month.slice(5))}&year=${month.slice(0, 4)}`, { token }), apiRequest(`/api/expenses/pending?month=${month}`, { token }).catch(() => [])])
      .then(([rows, pending]) => active && setState({ key: month, rows, pending, error: '' }))
      .catch((err) => active && setState({ key: month, rows: [], pending: [], error: err.message || 'No se pudo cargar' }));
    return () => { active = false; };
  }, [month, token, version]);
  const view = expenseView(state.rows, { query, category });
  const date = month === current ? today : `${month}-01`;
  const ready = state.key === month;
  return (
    <div className="mk-page">
      <MonthBar month={month} current={current} onChange={(next) => { setCategory(''); setParams(next === current ? {} : { mes: next }); }}>
        <button type="button" className="btn btn-primary ad-add" onClick={() => setSheet({})}>Registrar gasto</button>
      </MonthBar>
      {!ready ? <p className="ad-loading">Cargando gastos…</p> : (
        <>
          {state.error && <p className="ad-note is-warn">{state.error}</p>}
          <div className="mk-cols">
            <div>
              <section className="mk-card">
                <div className="fi-total"><h3>Total de {monthName(month).split(' ')[0]}</h3><strong>{bs(view.total)}</strong></div>
                <div className="fi-cats">{view.groups.map((group) => <button key={group.label} type="button" style={{ '--share': group.amount / view.groups[0].amount }} aria-pressed={category === group.label} onClick={() => setCategory(category === group.label ? '' : group.label)}><span>{group.label}</span><b>{bs(group.amount)}</b></button>)}</div>
              </section>
              {state.pending.length > 0 && (
                <section className="mk-card">
                  <h3>Falta anotar este mes</h3>
                  <div className="fi-pending">{state.pending.map((row) => <button key={row.id} type="button" onClick={() => setSheet({ base: row })}><span>{row.concept}</span><small>la última vez {money(row)}</small></button>)}</div>
                </section>
              )}
            </div>
            <div>
              {state.rows.length > 5 && <div className="fi-find"><Search value={query} onChange={setQuery} placeholder="Buscar un gasto" /></div>}
              {category && <p className="mk-muted">Solo {category}. <button type="button" className="stk-link" onClick={() => setCategory('')}>Ver todo</button></p>}
              {view.shown === 0 && <p className="mk-muted">{state.rows.length === 0 ? 'Todavía no hay gastos este mes.' : 'Nada coincide.'}</p>}
              {view.days.map((day) => (
                <div key={day.date}>
                  <p className="fi-day">{dayTitle(day.date, today)}</p>
                  <ul className="ad-list">{day.rows.map((row) => {
                    const up = row.previous_amount !== null && Math.abs(row.amount - row.previous_amount) >= 1;
                    return (
                      <li key={row.id}><button type="button" className="ad-row fi-row" onClick={() => setSheet({ row })}>
                        <span className="ad-name"><strong>{row.concept}</strong><small>{[row.category, isAdmin && departmentName(row.department), row.vendor].filter(Boolean).join(' · ')}</small></span>
                        <span className="ad-amount">{money(row)}{up && <small className={row.amount > row.previous_amount ? 'is-up' : ''}>antes {bs(row.previous_amount)}</small>}</span>
                      </button></li>
                    );
                  })}</ul>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      {sheet && <ExpenseSheet row={sheet.row} base={sheet.base} isAdmin={isAdmin} today={today} date={sheet.base ? repeatDate(sheet.base.expense_date, month, today) : date} token={token} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); setVersion((n) => n + 1); }} />}
    </div>
  );
}
