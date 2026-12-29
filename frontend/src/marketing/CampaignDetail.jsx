import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../apiClient';
import NavIcon from '../NavIcon';
import RowMenu from '../RowMenu';
import { CAMPAIGN_AREAS, areaForRole } from '../campaignShared';
import useAdminSave from '../admin/useAdminSave';
import CampaignSheets from './CampaignSheets';
import { TasksByArea } from './Tasks';
import { PHASES, PROMO_TOOLS, SCOPES, countdown, money, promoDetail, rangeText, shortDate, taskProgress } from './marketingRules';

const copyText = (text, toast) => navigator.clipboard.writeText(text).then(() => toast.success('Mensaje copiado'), () => toast.error('No se pudo copiar'));

function Money({ data, onAdd, onRemove }) {
  const { results, costs, expected_return: goal, can } = data;
  const spent = costs.reduce((sum, cost) => sum + cost.amount, 0);
  const progress = goal > 0 && results ? Math.round((results.window_sales / goal) * 100) : null;
  return (
    <section className="mk-card">
      <div className="mk-card-head"><h3>Inversión y resultados</h3>{can.edit && <button type="button" className="mk-link" onClick={onAdd}>Agregar costo</button>}</div>
      {results ? (
        <>
          <dl className="mk-money">
            <div><dt>Ventas en esas fechas</dt><dd>{money(results.window_sales)}<small>{results.window_orders} {results.window_orders === 1 ? 'venta' : 'ventas'}</small></dd></div>
            <div><dt>Con la oferta</dt><dd>{money(results.offer_sales)}<small>{results.offer_orders} {results.offer_orders === 1 ? 'venta' : 'ventas'}</small></dd></div>
            <div><dt>Contra un ritmo normal</dt><dd className={results.extra_sales >= 0 ? 'is-good' : 'is-bad'}>{results.extra_sales >= 0 ? '+' : '−'}{money(Math.abs(results.extra_sales))}<small>lo normal: {money(results.baseline_sales)}</small></dd></div>
          </dl>
          {progress !== null && <><div className="mk-meter"><i style={{ width: `${Math.min(100, progress)}%` }} /></div><p className="mk-muted">{progress}% de la meta de {money(goal)}</p></>}
          {results.multiple !== null && <p className="mk-muted">Cada Bs invertido trajo {results.multiple.toLocaleString('es-BO')} Bs de ventas por encima de lo normal.</p>}
        </>
      ) : <p className="mk-muted">{goal ? `Meta: ${money(goal)} en ventas. ` : ''}Los resultados aparecen aquí desde el primer día.</p>}
      {costs.length > 0 && (
        <ul className="mk-costs">
          {costs.map((cost) => <li key={cost.id}><span>{cost.concept}</span><b>{money(cost.amount)}</b>{can.edit && <button type="button" className="mk-icon" aria-label={`Quitar ${cost.concept}`} onClick={() => onRemove(cost)}><NavIcon name="close" size={16} /></button>}</li>)}
          <li><span>Total invertido</span><b>{money(spent)}</b></li>
        </ul>
      )}
    </section>
  );
}

// Una campaña de punta a punta: qué ofrece, qué usa el vendedor, quién hace
// qué, cuánto cuesta y cómo salió. Los live usan la misma ficha, más corta.
export default function CampaignDetail({ id, token, role, onBack, onOpen }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(null);
  const { save, saving, toast } = useAdminSave(token);
  const load = useCallback(() => apiRequest(`/api/campaigns/${id}`, { token }).then((res) => { setData(res); setError(''); }).catch((err) => setError(err.message || 'No se pudo cargar')), [id, token]);
  useEffect(() => { load(); }, [load]);

  const back = <button type="button" className="mk-link is-plain" onClick={onBack}><span className="crm-back-arrow"><NavIcon name="chevron" size={16} /></span>Campañas</button>;
  if (!data) return <div className="mk-page"><div className="mk-head">{back}</div><p className="ad-loading">{error || 'Cargando campaña…'}</p></div>;

  const { can, phase, today } = data;
  const live = data.kind === 'live';
  const over = phase === 'terminada';
  const area = areaForRole(role);
  const progress = taskProgress(data.tasks, today);
  const blocks = data.checks.filter((check) => check.level === 'block');
  const offered = Boolean(data.discount_percent) || data.promos.length > 0 || data.combos.length > 0;
  const act = async (options) => { const res = await save({ queue: false, ...options }); if (res) await load(); return res; };
  const setStatus = (status, question) => {
    if (question && !window.confirm(question)) return;
    act({ path: `/api/campaigns/${id}/status`, body: { status }, done: { anunciada: live ? 'Live programado' : `Programada. Empieza sola el ${shortDate(data.start_date)}.`, borrador: 'Volvió a preparación', finalizada: 'Campaña terminada' }[status] });
  };
  const toggle = async (task) => {
    const done = !task.done;
    const mark = (value) => setData((prev) => ({ ...prev, tasks: prev.tasks.map((t) => (t.id === task.id ? { ...t, done: value } : t)) }));
    mark(done);
    const res = await save({ path: `/api/campaigns/tasks/${task.id}/done`, body: { done }, label: `Tarea: ${task.title}` });
    if (!res) mark(!done); else if (!res.queued) load();
  };
  const remove = async () => {
    if (!window.confirm(`¿Eliminar "${data.name}" con sus tareas y promos?`)) return;
    if (await save({ path: `/api/campaigns/${id}`, method: 'DELETE', queue: false, done: 'Campaña eliminada' })) onBack();
  };
  const removePromo = (promo) => window.confirm(`¿Quitar "${promo.name}" de la campaña?`) && act({ path: `/api/promos/${promo.id}`, method: 'DELETE', done: 'Promo quitada' });
  const removeCombo = (combo) => window.confirm(`"${combo.name}" volverá a venderse siempre. ¿Quitarlo de la campaña?`) && act({ path: `/api/campaigns/${id}/combos/${combo.id}`, method: 'DELETE', done: 'Combo quitado' });
  const removeCost = (cost) => window.confirm(`¿Quitar "${cost.concept}"?`) && act({ path: `/api/campaigns/costs/${cost.id}`, method: 'DELETE', done: 'Costo quitado' });

  const menu = [
    { key: 'edit', label: 'Nombre, fechas y meta', onClick: () => setSheet({ type: 'datos' }) },
    !live && { key: 'again', label: 'Repetir en otra fecha', onClick: () => setSheet({ type: 'repetir' }) },
    can.publish && phase === 'programada' && { key: 'back', label: 'Volver a preparación', onClick: () => setStatus('borrador', 'Dejará de estar programada y el equipo no verá su oferta. ¿Seguir?') },
    can.publish && phase === 'en_curso' && !live && { key: 'end', label: 'Terminar hoy', danger: true, onClick: () => setStatus('finalizada', 'El descuento, las promos y los combos se apagan ahora mismo. ¿Terminar la campaña?') },
    { key: 'delete', label: 'Eliminar', danger: true, onClick: remove }
  ].filter(Boolean);

  return (
    <div className="mk-page">
      <header className="mk-head">
        <div className="mk-head-top">{back}{can.edit && <RowMenu items={menu} label="Más opciones" />}</div>
        <h2>{data.name}</h2>
        <div className="mk-head-line">
          <span className={`mk-phase is-${phase}`}>{PHASES[phase]}</span>
          <span>{live ? `${shortDate(data.start_date)}${data.live_time ? `, ${data.live_time}` : ''}` : rangeText(data.start_date, data.end_date)}</span>
          <span>{countdown(data, today)}</span>
        </div>
        {data.objective && <p className="mk-muted">{data.objective}</p>}
        {can.edit && (phase === 'preparacion' || (over && !live)) && (
          <div className="mk-actions">
            {phase === 'preparacion' && (can.publish
              ? <button type="button" className="btn btn-primary crm-main-btn" disabled={saving || blocks.length > 0} onClick={() => setStatus('anunciada')}>{live ? 'Programar live' : 'Programar campaña'}</button>
              : <button type="button" className="btn btn-primary crm-main-btn" disabled={saving || Boolean(data.review_requested_at)} onClick={() => act({ path: `/api/campaigns/${id}/review`, method: 'POST', done: 'Admin ya la ve en sus avisos' })}>{data.review_requested_at ? 'Esperando a Admin' : 'Pedir revisión'}</button>)}
            {over && !live && <button type="button" className="btn btn-primary crm-main-btn" onClick={() => setSheet({ type: 'repetir' })}>Repetir</button>}
          </div>
        )}
      </header>

      {error && <p className="ad-note is-warn">{error}</p>}
      <div className="mk-cols">
        <div>
          {can.edit && !over && (phase === 'preparacion' || data.checks.length > 0) && (
            <section className="mk-card">
              <div className="mk-card-head"><h3>{phase === 'preparacion' ? 'Antes de programar' : 'Revisión'}</h3></div>
              <ul className="mk-checks">
                {data.checks.length === 0 && <li className="is-ok"><NavIcon name="check" size={18} /><span>Todo listo para programarla.</span></li>}
                {data.checks.map((check) => <li key={check.key} className={`is-${check.level}`}><NavIcon name="alert" size={18} /><span>{check.level === 'block' && <b>Hay que corregirlo. </b>}{check.text}</span></li>)}
              </ul>
              {phase === 'preparacion' && <p className="mk-muted">Al programarla, el equipo la ve en Cotizar una semana antes y todo se enciende y se apaga solo en sus fechas.</p>}
            </section>
          )}

          {data.offer_hidden ? <p className="ad-note">La oferta se verá aquí cuando la campaña esté programada.</p> : !live && (
            <section className="mk-card">
              <div className="mk-card-head"><h3>Qué ofrece</h3></div>
              {!offered && <p className="mk-muted">Todavía nada. Agrega un descuento, una promo o un combo.</p>}
              <ul className="mk-offers">
                {data.discount_percent > 0 && (
                  <li className="mk-offer"><NavIcon name="percent" size={20} /><span><strong>{data.discount_percent}% en todos los productos</strong><small>{SCOPES[data.discount_scope]?.detail}</small></span>{can.edit && !over && <button type="button" className="mk-icon" aria-label="Editar descuento" onClick={() => setSheet({ type: 'descuento' })}><NavIcon name="pencil" size={17} /></button>}</li>
                )}
                {data.promos.map((promo) => (
                  <li key={promo.id} className="mk-offer"><NavIcon name={PROMO_TOOLS[promo.tool]?.icon || 'tag'} size={20} /><span><strong>{promo.name}</strong><small>{promoDetail(promo)}{!promo.follows_campaign ? '. Usa fechas propias' : ''}</small></span>
                    {can.edit && !over && (can.offers || phase === 'preparacion') && <RowMenu label={`Opciones de ${promo.name}`} items={[{ key: 'edit', label: 'Editar', onClick: () => setSheet({ type: 'promo', promo }) }, { key: 'del', label: 'Quitar', danger: true, onClick: () => removePromo(promo) }]} />}</li>
                ))}
                {data.combos.map((combo) => (
                  <li key={combo.id} className="mk-offer"><NavIcon name="package" size={20} /><span><strong>{combo.name}</strong><small>{money(combo.sf_price)} sin factura, {money(combo.cf_price)} con factura. Solo a la venta en estas fechas</small></span>
                    {can.offers && !over && <button type="button" className="mk-icon" aria-label={`Quitar ${combo.name}`} onClick={() => removeCombo(combo)}><NavIcon name="close" size={16} /></button>}</li>
                ))}
              </ul>
              {can.edit && !over && (
                <div className="mk-offer-buttons">
                  {!data.discount_percent && <button type="button" className="mk-link" onClick={() => setSheet({ type: 'descuento' })}><NavIcon name="percent" size={16} />Descuento</button>}
                  {(can.offers || phase === 'preparacion') && <button type="button" className="mk-link" onClick={() => setSheet({ type: 'promo' })}><NavIcon name="gift" size={16} />Promo</button>}
                  {can.offers && <button type="button" className="mk-link" onClick={() => setSheet({ type: 'combo' })}><NavIcon name="package" size={16} />Combo</button>}
                </div>
              )}
            </section>
          )}

          {!live && !data.offer_hidden && (
            <section className="mk-card">
              <div className="mk-card-head"><h3>Lo que usa el vendedor</h3>{can.edit && !over && <button type="button" className="mk-link" onClick={() => setSheet({ type: 'guion' })}>{data.seller_note || data.customer_message ? 'Editar' : 'Escribir'}</button>}</div>
              {!data.seller_note && !data.customer_message && <p className="mk-muted">Un guion corto para ofrecerla y un mensaje listo para mandar por WhatsApp. Los dos salen en Cotizar.</p>}
              {data.seller_note && <><p className="mk-script-head">Guion</p><p className="mk-script">{data.seller_note}</p></>}
              {data.customer_message && <><div className="mk-script-head"><span>Mensaje para el cliente</span><button type="button" className="mk-link" onClick={() => copyText(data.customer_message, toast)}>Copiar</button></div><p className="mk-script">{data.customer_message}</p></>}
            </section>
          )}
        </div>

        <div>
          <section className="mk-card">
            <div className="mk-card-head"><h3>Tareas {progress.total > 0 && <small>{progress.done} de {progress.total}</small>}</h3>{can.edit && !over && <button type="button" className="mk-link" onClick={() => setSheet({ type: 'tarea' })}>Agregar</button>}</div>
            {progress.total === 0 && <p className="mk-muted">Sin tareas todavía.</p>}
            <TasksByArea tasks={data.tasks} order={CAMPAIGN_AREAS} today={today} busy={saving} canTick={(task) => can.edit || task.area === area} onToggle={toggle} onEdit={can.edit && !over ? (task) => setSheet({ type: 'tarea', task }) : null} />
            {can.edit && !over && progress.total < 5 && <button type="button" className="mk-link" style={{ marginTop: 10 }} disabled={saving} onClick={() => act({ path: `/api/campaigns/${id}/plan`, method: 'POST', done: 'Plan agregado' })}>Agregar el plan sugerido</button>}
          </section>

          {!live && (data.lives.length > 0 || (can.edit && !over)) && (
            <section className="mk-card">
              <div className="mk-card-head"><h3>Lives</h3>{can.edit && !over && <button type="button" className="mk-link" onClick={() => setSheet({ type: 'live' })}>Agregar</button>}</div>
              {data.lives.length === 0 ? <p className="mk-muted">Un live dentro de las fechas ayuda a mover la oferta.</p> : data.lives.map((item) => (
                <button key={item.id} type="button" className="mk-item" style={{ marginTop: 6 }} onClick={() => onOpen(item.id)}><NavIcon name="bolt" size={18} /><span><strong>{item.name}</strong><small>{shortDate(item.start_date)}{item.live_time ? `, ${item.live_time}` : ''}</small></span><span className={`mk-phase is-${item.phase}`}>{PHASES[item.phase]}</span></button>
              ))}
            </section>
          )}
          {live && data.parent_id && <button type="button" className="mk-item" style={{ marginBottom: 14 }} onClick={() => onOpen(data.parent_id)}><NavIcon name="megaphone" size={18} /><span><strong>Parte de una campaña</strong><small>Ver qué se ofrece</small></span><em>Abrir</em></button>}
          {can.edit && <Money data={data} onAdd={() => setSheet({ type: 'costo' })} onRemove={removeCost} />}
        </div>
      </div>
      {sheet && <CampaignSheets sheet={sheet} data={data} token={token} onClose={() => setSheet(null)} onSaved={(copyId) => { setSheet(null); if (copyId) onOpen(copyId); else load(); }} />}
    </div>
  );
}
