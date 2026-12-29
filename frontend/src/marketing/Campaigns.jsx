import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import NavIcon from '../NavIcon';
import { areaForRole, boliviaToday, canEditCampaigns } from '../campaignShared';
import useAdminSave from '../admin/useAdminSave';
import CampaignDetail from './CampaignDetail';
import NewSheet from './NewSheet';
import { TaskRow } from './Tasks';
import { PHASES, buildAgenda, countdown, dueTasks, offerChips, rangeText, shortDate, taskProgress } from './marketingRules';
import '../stock.css';
import '../crm.css';
import '../admin/admin.css';
import './marketing.css';

const ICONS = { campana: 'megaphone', live: 'bolt', evento: 'plan', fecha: 'flag' };
export const Phase = ({ phase }) => <span className={`mk-phase is-${phase}`}>{PHASES[phase]}</span>;
export const Chips = ({ campaign }) => {
  const chips = offerChips(campaign);
  return chips.length === 0 ? null : <span className="mk-chips">{chips.map((chip) => <span key={chip.key}><NavIcon name={chip.icon} size={14} />{chip.text}</span>)}</span>;
};
const itemNote = (campaign, today) => {
  const { total, done, late } = taskProgress(campaign.tasks, today);
  return [
    campaign.kind === 'live' ? `${shortDate(campaign.start_date)}${campaign.live_time ? `, ${campaign.live_time}` : ''}` : rangeText(campaign.start_date, campaign.end_date),
    campaign.kind !== 'live' && offerChips(campaign).map((chip) => chip.text).join(', '),
    total > 0 && (late > 0 ? `${late} ${late === 1 ? 'tarea atrasada' : 'tareas atrasadas'}` : `${done} de ${total} tareas`)
  ].filter(Boolean).join(' · ');
};

function Agenda({ rows, today, canEdit, onOpen, onNew, onEvent }) {
  return (
    <ol className="mk-weeks">
      {rows.map((row) => (
        <li key={row.start} className="mk-week">
          <span><b>{row.start <= today ? 'Esta semana' : row.weeks > 1 ? `${row.weeks} semanas` : 'Semana'}</b> {rangeText(row.start < today ? today : row.start, row.end)}</span>
          <div className="mk-week-items">
            {row.items.map((item) => {
              const { campaign, event } = item;
              const key = `${item.type}-${campaign?.id || event?.id || item.name}`;
              if (item.type === 'fecha') {
                const body = <><NavIcon name="flag" size={17} /><span><strong>{item.name}</strong><small>{shortDate(item.date)}</small></span></>;
                if (item.covered) return <div key={key} className="mk-item is-date">{body}<em className="is-quiet">Con campaña</em></div>;
                return canEdit
                  ? <button key={key} type="button" className="mk-item is-date" onClick={() => onNew({ name: item.name, start_date: item.date, before: 6 })}>{body}<em>Planear</em></button>
                  : <div key={key} className="mk-item is-date">{body}</div>;
              }
              if (event) {
                return <button key={key} type="button" className="mk-item" onClick={() => onEvent(event)}><NavIcon name={ICONS.evento} size={18} /><span><strong>{event.title}</strong><small>{[shortDate(event.event_date), event.event_time, event.note].filter(Boolean).join(' · ')}</small></span></button>;
              }
              return (
                <button key={key} type="button" className="mk-item" onClick={() => onOpen(campaign.id)}>
                  <NavIcon name={ICONS[item.type]} size={18} />
                  <span><strong>{campaign.name}</strong><small>{itemNote(campaign, today)}</small></span>
                  <Phase phase={campaign.phase} />
                </button>
              );
            })}
            {row.empty && (canEdit
              ? <button type="button" className="mk-free" onClick={() => onNew({ start_date: row.start < today ? today : row.start })}>{row.running ? `Sigue ${row.running}.` : 'Sin nada planeado.'}<b>Planear</b></button>
              : <span className="mk-free">{row.running ? `Sigue ${row.running}.` : 'Sin nada planeado.'}</span>)}
          </div>
        </li>
      ))}
    </ol>
  );
}

// Campañas: lo que corre hoy, lo que falta y lo que viene, en una sola agenda.
export default function Campaigns({ token, role }) {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('agenda');
  const [weeks, setWeeks] = useState(12);
  const [sheet, setSheet] = useState(null);
  const { save, saving } = useAdminSave(token);
  const canEdit = canEditCampaigns(role);
  const area = areaForRole(role);
  const today = boliviaToday();
  const openId = Number(params.get('c')) || null;

  const load = useCallback(() => Promise.all([apiRequest('/api/campaigns', { token }), apiRequest('/api/marketing-events', { token })])
    .then(([campaigns, events]) => { setData({ campaigns: campaigns.campaigns || [], events: events.events || [] }); setError(''); })
    .catch((err) => setError(err.message || 'No se pudo cargar')), [token]);
  useEffect(() => { load(); }, [load, openId]);

  const campaigns = useMemo(() => data?.campaigns || [], [data]);
  const agenda = useMemo(() => buildAgenda({ campaigns, events: data?.events, today, weeks }), [campaigns, data, today, weeks]);
  const running = campaigns.filter((c) => c.phase === 'en_curso');
  const past = campaigns.filter((c) => c.phase === 'terminada');
  const waiting = canEdit ? campaigns.filter((c) => c.phase === 'preparacion' && c.review_requested_at) : [];
  const due = dueTasks(campaigns, { area: canEdit ? null : area, today });
  const open = (id) => { setParams({ c: String(id) }); window.scrollTo(0, 0); };
  const toggle = async (task) => {
    const done = !task.done;
    const mark = (value) => setData((prev) => ({ ...prev, campaigns: prev.campaigns.map((c) => ({ ...c, tasks: c.tasks.map((t) => (t.id === task.id ? { ...t, done: value } : t)) })) }));
    mark(done);
    const res = await save({ path: `/api/campaigns/tasks/${task.id}/done`, body: { done }, label: `Tarea: ${task.title}`, done: done ? 'Tarea lista' : null });
    if (!res) mark(!done);
  };

  if (openId) return <CampaignDetail key={openId} id={openId} token={token} role={role} onBack={() => setParams({})} onOpen={open} />;
  if (!data) return <div className="mk-page"><p className="ad-loading">{error || 'Cargando campañas…'}</p></div>;

  return (
    <div className="mk-page">
      <div className="mk-bar">
        <div className="seg" role="group" aria-label="Qué ver">
          <button type="button" className={tab === 'agenda' ? 'is-active' : ''} aria-pressed={tab === 'agenda'} onClick={() => setTab('agenda')}>Agenda</button>
          <button type="button" className={tab === 'past' ? 'is-active' : ''} aria-pressed={tab === 'past'} onClick={() => setTab('past')}>Anteriores</button>
        </div>
        {canEdit && <button type="button" className="btn btn-primary ad-add" onClick={() => setSheet({ type: 'campana' })}>Planear</button>}
      </div>
      {error && <p className="ad-note is-warn">{error}</p>}
      {tab === 'past' ? (
        past.length === 0 ? <p className="mk-muted">Aquí quedan las campañas que ya terminaron, para ver cómo salieron y repetirlas.</p> : (
          <ul className="mk-results">{past.map((c) => (
            <li key={c.id}><button type="button" className="mk-item" onClick={() => open(c.id)}><NavIcon name={ICONS[c.kind]} size={18} /><span><strong>{c.name}</strong><small>{itemNote(c, today)}</small></span></button></li>
          ))}</ul>
        )
      ) : (
        <>
          {running.map((c) => (
            <button key={c.id} type="button" className="mk-now" onClick={() => open(c.id)}>
              <small>En curso. {countdown(c, today)}</small>
              <strong>{c.name}</strong>
              <Chips campaign={c} />
            </button>
          ))}
          {waiting.length > 0 && (
            <div className="mk-card">
              <h3>Esperan revisión</h3>
              {waiting.map((c) => <button key={c.id} type="button" className="mk-item" style={{ marginTop: 8 }} onClick={() => open(c.id)}><NavIcon name="check" size={18} /><span><strong>{c.name}</strong><small>{countdown(c, today)}</small></span><em>Revisar</em></button>)}
            </div>
          )}
          {due.length > 0 && (
            <div className="mk-card">
              <h3>Para esta semana <small>{canEdit ? 'todas las áreas' : 'tu área'}</small></h3>
              <ul className="mk-tasks">{due.map((task) => <TaskRow key={task.id} task={task} today={today} campaign={task.campaign.name} showArea={canEdit} canTick busy={saving} onToggle={toggle} />)}</ul>
            </div>
          )}
          <Agenda rows={agenda} today={today} canEdit={canEdit} onOpen={open} onNew={(start) => setSheet({ type: 'campana', ...start })} onEvent={(event) => setSheet({ type: 'evento', event })} />
          {weeks < 52 && <button type="button" className="crm-second-btn mk-more" onClick={() => setWeeks(weeks + 14)}>Ver más semanas</button>}
        </>
      )}
      {sheet && <NewSheet start={sheet} token={token} canEdit={canEdit} today={today} campaigns={campaigns} onClose={() => setSheet(null)} onSaved={(id) => { setSheet(null); if (id) open(id); else load(); }} />}
    </div>
  );
}
