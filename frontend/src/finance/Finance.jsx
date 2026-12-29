import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import { boliviaToday } from '../campaignShared';
import NavIcon from '../NavIcon';
import AdminSheet, { Field } from '../admin/AdminSheet';
import useAdminSave from '../admin/useAdminSave';
import { shortDate } from '../marketing/marketingRules';
import { monthName } from '../stats/statsRules';
import { Lines, Trend } from './Board';
import MonthBar from './MonthBar';
import Present from './Present';
import { INCOME_CATEGORIES, bs, statement, validMonth } from './financeRules';
import '../crm.css';
import '../admin/admin.css';
import '../marketing/marketing.css';
import './finance.css';

function IncomeSheet({ row, month, today, token, onClose, onSaved }) {
  const { save, saving } = useAdminSave(token);
  const [dirty, setDirty] = useState(false);
  const [form, setForm] = useState({ concept: row?.concept || '', category: row?.category || 'Otros', amount: row ? String(row.amount) : '', income_date: row?.income_date || (today.startsWith(month) ? today : `${month}-01`), notes: row?.notes || '' });
  const set = (field) => (event) => { setDirty(true); setForm((prev) => ({ ...prev, [field]: event.target.value })); };
  const send = async (method, done) => { if (await save({ path: `/api/finance/income${row ? `/${row.id}` : ''}`, method, body: method === 'DELETE' ? undefined : form, queue: false, done })) onSaved(); };
  return (
    <AdminSheet title={row ? 'Editar ingreso' : 'Otro ingreso'} subtitle="Dinero que entró y no es una venta" dirty={dirty} onClose={onClose} onSubmit={() => send(row ? 'PUT' : 'POST', 'Ingreso guardado')}
      footer={<>{row && <button type="button" className="crm-second-btn is-danger" disabled={saving} onClick={() => window.confirm(`¿Quitar "${row.concept}"?`) && send('DELETE', 'Ingreso quitado')}>Quitar</button>}<button type="submit" className="btn btn-primary crm-main-btn" disabled={saving || !form.concept.trim() || !form.amount}>{saving ? 'Guardando…' : 'Guardar'}</button></>}>
      <div className="ad-fields">
        <Field label="De qué es" wide><input value={form.concept} maxLength={140} onChange={set('concept')} placeholder="Venta de retazos" /></Field>
        <Field label="Monto (Bs)"><input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')} /></Field>
        <Field label="Fecha"><input type="date" value={form.income_date} max={today} onChange={set('income_date')} /></Field>
        <Field label="Tipo"><select value={form.category} onChange={set('category')}>{[...new Set([...INCOME_CATEGORIES, form.category])].map((name) => <option key={name}>{name}</option>)}</select></Field>
        <Field label="Notas" wide><textarea rows={2} value={form.notes} maxLength={600} onChange={set('notes')} /></Field>
      </div>
      {['Préstamo', 'Aporte'].includes(form.category) && <p className="ad-note is-warn">Un préstamo o un aporte entra a la caja pero no es ganancia. Va a subir el resultado del mes.</p>}
    </AdminSheet>
  );
}

function Notes({ data, token, onSaved }) {
  const { save, saving } = useAdminSave(token);
  const [text, setText] = useState(data.notes);
  const [saved, setSaved] = useState(data.notes);
  const submit = async () => { if (await save({ path: '/api/finance/notes', method: 'PUT', body: { month: data.month, notes: text }, queue: false, done: 'Notas guardadas' })) { setSaved(text); onSaved(text.trim()); } };
  return (
    <section className="mk-card">
      <div className="mk-card-head"><h3>Notas para la reunión</h3>{text !== saved && <button type="button" className="mk-link" disabled={saving} onClick={submit}>Guardar</button>}</div>
      <label className="ad-field"><span className="sr-only">Notas del mes</span><textarea rows={4} maxLength={3000} value={text} onChange={(event) => setText(event.target.value)} placeholder="Qué pasó este mes y qué toca decidir" /></label>
    </section>
  );
}

// Finanzas: qué entró, qué salió y qué quedó en el mes, listo para mostrar.
export default function Finance({ token }) {
  const [params, setParams] = useSearchParams();
  const today = boliviaToday();
  const current = today.slice(0, 7);
  const asked = params.get('mes');
  const month = validMonth(asked, current);
  const [state, setState] = useState({ key: '', data: null, trend: null, error: '' });
  const [sheet, setSheet] = useState(null);
  const [presenting, setPresenting] = useState(false);
  const load = useCallback(() => {
    apiRequest(`/api/finance/summary?month=${month}`, { token })
      .then((data) => {
        setState((prev) => ({ key: month, data, trend: prev.key === month ? prev.trend : null, error: '' }));
        return apiRequest(`/api/finance/trend?month=${month}`, { token }).then((res) => setState((prev) => (prev.key === month ? { ...prev, trend: res.months || [] } : prev)));
      })
      .catch((err) => setState((prev) => ({ ...prev, error: err.message || 'No se pudo cargar' })));
  }, [month, token]);
  useEffect(() => { load(); }, [load]);
  const { data, trend, error } = state;
  const ready = data && state.key === month;
  const bar = <MonthBar month={month} current={current} onChange={(next) => setParams(next === current ? {} : { mes: next })}>{ready && <button type="button" className="btn btn-primary ad-add" onClick={() => setPresenting(true)}>Presentar</button>}</MonthBar>;
  if (!ready) return <div className="mk-page">{bar}<p className="ad-loading">{error || 'Calculando el mes…'}</p></div>;

  const before = monthName(data.before.month, true);
  const { income, costs } = statement(data);
  return (
    <div className="mk-page">
      {bar}
      {error && <p className="ad-note is-warn">{error}</p>}
      <section className="fi-result">
        <small>{data.in_progress ? 'Va quedando' : 'Quedó'}</small>
        <strong className={data.total < 0 ? 'is-low' : ''}>{bs(data.total)}</strong>
        <p>Entró {bs(data.income)} y salió {bs(data.costs)}.{data.margin_pct !== null ? ` Queda ${data.margin_pct.toLocaleString('es-BO')} de cada 100 Bs.` : ''}</p>
      </section>
      {data.warnings.length > 0 && (
        <section className="mk-card">
          <h3>Antes de mostrarlo</h3>
          <ul className="mk-checks">{data.warnings.map((row) => <li key={row.key}><NavIcon name="alert" size={18} /><span>{row.text} <Link to={row.to}>{row.action}</Link></span></li>)}</ul>
        </section>
      )}
      <div className="mk-cols">
        <div>
          <section className="mk-card">
            <div className="mk-card-head"><h3>Lo que entró</h3><button type="button" className="mk-link" onClick={() => setSheet({})}>Agregar otro ingreso</button></div>
            <Lines rows={income} total={[data.income, data.before.income]} totalLabel="Total" before={before} />
            {data.income_rows.length > 0 && <ul className="mk-costs">{data.income_rows.map((row) => <li key={row.id}><span>{row.concept}<small className="fi-soft">{shortDate(row.income_date)}, {row.category}</small></span><b>{bs(row.amount)}</b><button type="button" className="mk-icon" aria-label={`Editar ${row.concept}`} onClick={() => setSheet({ row })}><NavIcon name="pencil" size={17} /></button></li>)}</ul>}
          </section>
          <section className="mk-card">
            <div className="mk-card-head"><h3>Lo que salió</h3><Link className="mk-link" to={`/gastos${month === current ? '' : `?mes=${month}`}`}>Ver gastos</Link></div>
            <Lines rows={costs} total={[data.costs, data.before.costs]} totalLabel="Total" before={before} negative />
          </section>
        </div>
        <div>
          <section className="mk-card">
            <h3>Últimos meses</h3>
            {trend ? <Trend key={month} months={trend} series={['income', 'costs']} /> : <p className="mk-muted">Calculando…</p>}
          </section>
          {data.expense_groups.length > 0 && <section className="mk-card"><h3>Gastos por categoría</h3><Lines rows={data.expense_groups} before={before} /></section>}
          <Notes key={month} data={data} token={token} onSaved={(notes) => setState((prev) => ({ ...prev, data: { ...prev.data, notes } }))} />
          {data.purchases.count > 0 && <p className="mk-muted">Se compraron {bs(data.purchases.total)} de material{data.purchases.unpriced > 0 ? `, y ${data.purchases.unpriced} sin precio anotado` : ''}. No se resta aquí: cada producto ya lleva su costo cuando se vende.</p>}
        </div>
      </div>
      {sheet && <IncomeSheet row={sheet.row} month={month} today={today} token={token} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); load(); }} />}
      {presenting && <Present data={data} trend={trend} onClose={() => setPresenting(false)} />}
    </div>
  );
}
