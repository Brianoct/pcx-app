// Plan del día: la jornada del equipo de un vistazo. Cada persona anota lo
// suyo en la reunión de la mañana; el tablero muestra a todos lado a lado.
import { useEffect, useMemo, useRef, useState } from 'react';
import NavIcon from './NavIcon';
import BlockSheet from './day/BlockSheet';
import { DayComposer, DoneButton, PendingLine } from './day/DayParts';
import { useClock, useDayPlan } from './day/useDayPlan';
import { DAY_END, assignLanes, boardRange, isMine, longDate, minuteLabel, missingTypes, nextSlot, shiftDate, splitTeam, tasksOf } from './dayPlanRules';
import { useToast } from './ui/toastContext';
import './day/dayplan.css';

const HOUR_PX = 60;
const PHONE = '(max-width: 767px)';
const TYPE_TAG = { '3s': '3S', mejora: 'Mejora' };

const usePhone = () => {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches);
  useEffect(() => {
    const query = window.matchMedia(PHONE);
    const update = () => setPhone(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return phone;
};

const blockKind = (task) => (task.planning_task_id ? 'plan' : task.task_type);
const blockNote = (task, team) => {
  const subs = task.subtasks || [];
  const people = task.participants || [];
  const names = [team.find((m) => m.id === task.user_id), ...people].filter(Boolean).map((p) => p.name.split(' ')[0]);
  return [
    task.planning_task_id ? 'Programa' : TYPE_TAG[task.task_type],
    subs.length > 0 && `${subs.filter((s) => s.is_done).length} de ${subs.length}`,
    people.length > 0 && names.join(', ')
  ].filter(Boolean).join(' · ');
};

function PersonHead({ member, tasks, mine }) {
  const missing = missingTypes(tasks).map((type) => type.label);
  return (
    <div className="dp-person">
      <strong title={member.name}>{mine ? 'Yo' : member.name}</strong>
      <span className="stage-tab-count" title="Tareas hechas">{tasks.filter((t) => t.is_done).length} de {tasks.length}</span>
      <small title="Una de cada una por persona, cada día">{missing.length > 0 ? `Falta ${missing.join(' y ')}` : '3S y Mejora anotadas'}</small>
    </div>
  );
}

export default function Calendar({ token, user }) {
  const toast = useToast();
  const now = useClock();
  const phone = usePhone();
  const userId = Number(user?.id);
  const isAdmin = String(user?.role || '').trim().toLowerCase() === 'admin';
  // null = hoy: si la pantalla queda abierta de un día para otro, avanza sola.
  const [picked, setPicked] = useState(null);
  const date = picked || now.date;
  const isToday = date === now.date;
  const plan = useDayPlan({ token, userId, date });
  const { tasks, team, mine } = plan;
  const [who, setWho] = useState('yo');
  const [openId, setOpenId] = useState(null);
  const [slot, setSlot] = useState(null);
  const [writing, setWriting] = useState(false);
  const [drag, setDrag] = useState(null); // { id, start, end } mientras se mueve
  const inputRef = useRef(null);
  const boardRef = useRef(null);
  const justDragged = useRef(false);
  const stopDrag = useRef(null);

  const { columns, missing, planned } = useMemo(() => splitTeam(team, tasks, userId), [team, tasks, userId]);
  const range = useMemo(() => boardRange(tasks), [tasks]);
  const openTask = tasks.find((t) => t.id === openId);
  const others = useMemo(() => team.filter((m) => m.id !== userId), [team, userId]);
  const fromMinute = isToday ? now.minute : undefined;
  const ghost = slot || (writing ? nextSlot(mine, fromMinute) : null);
  const y = (minute) => ((minute - range.from) / 60) * HOUR_PX;
  const hours = [];
  for (let m = range.from; m <= range.to; m += 60) hours.push(m);

  const goTo = (target) => { setPicked(target === now.date ? null : target); setSlot(null); setOpenId(null); };
  const canEdit = (task) => task.user_id === userId || isAdmin;
  const canOpen = (task) => canEdit(task) || isMine(task, userId);
  const toggle = (task) => ((task.subtasks || []).length > 0 ? setOpenId(task.id) : plan.patch(task, { is_done: !task.is_done }));

  // Al abrir el día de hoy, el tablero empieza cerca de la hora actual.
  useEffect(() => {
    if (!plan.ready || !isToday || !boardRef.current) return;
    boardRef.current.scrollTop = Math.max(0, y(now.minute) - 120);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.ready, date]);
  useEffect(() => () => stopDrag.current?.(), []);

  // Tocar un hueco de mi columna deja la hora puesta y el cursor en el texto.
  const pickSlot = (event) => {
    if (event.target !== event.currentTarget || justDragged.current) return;
    const minute = range.from + Math.floor(((event.clientY - event.currentTarget.getBoundingClientRect().top) / HOUR_PX) * 2) * 30;
    const start = Math.max(range.from, Math.min(minute, DAY_END - 30));
    setSlot({ start, end: Math.min(start + 60, DAY_END) });
    inputRef.current?.focus({ preventScroll: true });
  };

  // Arrastrar con el mouse: mueve el bloque, o lo estira desde abajo.
  const beginDrag = (event, task, mode) => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    const startY = event.clientY;
    const length = task.end_minute - task.start_minute;
    let next = null;
    const onMove = (e) => {
      if (!next && Math.abs(e.clientY - startY) < 5) return;
      plan.paused.current = true;
      const delta = Math.round(((e.clientY - startY) / HOUR_PX) * 4) * 15;
      const start = mode === 'move' ? Math.max(range.from, Math.min(task.start_minute + delta, range.to - length)) : task.start_minute;
      const end = mode === 'move' ? start + length : Math.max(task.start_minute + 15, Math.min(task.end_minute + delta, range.to));
      next = { id: task.id, start, end };
      setDrag(next);
    };
    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', stop);
      plan.paused.current = false;
      stopDrag.current = null;
      setDrag(null);
    };
    const onUp = () => {
      stop();
      if (!next) return;
      // El navegador manda un clic al soltar: no abre la ficha.
      justDragged.current = true;
      setTimeout(() => { justDragged.current = false; }, 150);
      if (next.start !== task.start_minute || next.end !== task.end_minute) plan.patch(task, { start_minute: next.start, end_minute: next.end });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', stop);
    stopDrag.current = stop;
  };

  const renderBlock = (task) => {
    const start = drag?.id === task.id ? drag.start : task.start_minute;
    const end = drag?.id === task.id ? drag.end : task.end_minute;
    const height = Math.max(24, y(end) - y(start) - 3);
    const note = blockNote(task, team);
    const time = `${minuteLabel(start)} a ${minuteLabel(end)}`;
    const width = 100 / task.laneCount;
    // Solo renglones enteros: el texto no queda cortado a la mitad.
    const lines = Math.max(1, Math.floor((height - 9) / 17));
    return (
      <div
        key={task.id} className={`dp-block is-${blockKind(task)} ${task.is_done ? 'is-done' : ''} ${drag?.id === task.id ? 'is-dragging' : ''} ${canEdit(task) ? 'can-edit' : ''} ${height < 40 ? 'is-short' : ''}`}
        style={{ top: y(start), height, left: `${task.lane * width}%`, width: `calc(${width}% - 4px)` }}
        title={`${time} · ${task.title}${note ? ` · ${note}` : ''}`}
        onPointerDown={canEdit(task) ? (event) => beginDrag(event, task, 'move') : undefined}
        onClick={canOpen(task) ? () => { if (!justDragged.current) setOpenId(task.id); } : undefined}
      >
        {canOpen(task) ? <DoneButton task={task} onToggle={() => toggle(task)} /> : <span className="dp-check is-still">{task.is_done && <NavIcon name="check" size={13} />}</span>}
        <span className="dp-block-text" style={{ maxHeight: lines * 17 }}>
          {canOpen(task)
            ? <button type="button" className="dp-block-title" onClick={(event) => { event.stopPropagation(); if (!justDragged.current) setOpenId(task.id); }}>{task.title}</button>
            : <span className="dp-block-title">{task.title}</span>}
          <small>{drag?.id === task.id ? time : note}</small>
        </span>
        {canEdit(task) && <span className="dp-stretch" title="Arrastra para cambiar la hora de fin" onPointerDown={(event) => { event.stopPropagation(); beginDrag(event, task, 'stretch'); }} onClick={(event) => event.stopPropagation()} />}
      </div>
    );
  };

  const renderList = (member) => {
    const list = tasksOf(tasks, member.id);
    return (
      <section key={member.id} className="dp-card">
        <PersonHead member={member} tasks={list} mine={member.id === userId} />
        {list.map((task) => {
          const note = blockNote(task, team);
          return (
            <div key={task.id} className={`dp-line is-${blockKind(task)} ${task.is_done ? 'is-done' : ''}`}>
              {canOpen(task) ? <DoneButton task={task} onToggle={() => toggle(task)} /> : <span className="dp-check is-still">{task.is_done && <NavIcon name="check" size={13} />}</span>}
              <button type="button" disabled={!canOpen(task)} onClick={() => setOpenId(task.id)}>
                <strong>{task.title}</strong>
                <small>{minuteLabel(task.start_minute)} a {minuteLabel(task.end_minute)}{note && ` · ${note}`}</small>
              </button>
            </div>
          );
        })}
      </section>
    );
  };
  const listed = phone && who === 'yo' ? columns.filter((m) => m.id === userId) : columns;

  return (
    <div className="stk-page dp-page">
      <div className="dp-bar">
        <div className="dp-day">
          <button type="button" className="dp-round" onClick={() => goTo(shiftDate(date, -1))} aria-label="Día anterior"><NavIcon name="chevron" size={18} /></button>
          <label className="dp-date">
            <strong>{longDate(date)}</strong>
            <input type="date" value={date} onChange={(event) => event.target.value && goTo(event.target.value)} aria-label="Elegir otro día" onClick={(event) => event.currentTarget.showPicker?.()} />
          </label>
          <button type="button" className="dp-round is-next" onClick={() => goTo(shiftDate(date, 1))} aria-label="Día siguiente"><NavIcon name="chevron" size={18} /></button>
          {!isToday && <button type="button" className="dp-field" onClick={() => goTo(now.date)}>Volver a hoy</button>}
        </div>
        {phone && (
          <div className="seg" role="group" aria-label="Qué ver">
            <button type="button" aria-pressed={who === 'yo'} onClick={() => setWho('yo')}>Mi día</button>
            <button type="button" aria-pressed={who === 'equipo'} onClick={() => setWho('equipo')}>Equipo</button>
          </div>
        )}
        {plan.ready && <p className="dp-count"><b>{planned}</b> de {team.length} con plan · <b>{tasks.filter((t) => t.is_done).length}</b> de {tasks.length} tareas hechas</p>}
      </div>

      {plan.ready && <PendingLine plan={plan} />}
      <DayComposer
        key={date} plan={plan} people={others} fromMinute={fromMinute} slot={slot} onSlot={setSlot} inputRef={inputRef}
        onActive={setWriting}
      />

      {!plan.ready ? (
        <p className={`stk-empty ${plan.failed ? 'is-error' : ''}`}>
          {plan.failed ? <>No se pudo cargar el plan. <button type="button" className="stk-link" onClick={plan.load}>Reintentar</button></> : 'Cargando el plan…'}
        </p>
      ) : phone ? (
        <div className="dp-cards">{listed.map(renderList)}</div>
      ) : (
        <div className="dp-board" ref={boardRef}>
          <div className="dp-hours" style={{ height: y(range.to) }}>
            <div className="dp-corner" />
            {hours.slice(0, -1).map((m) => <span key={m} style={{ top: y(m) }}>{minuteLabel(m)}</span>)}
          </div>
          {columns.map((member) => {
            const list = tasksOf(tasks, member.id);
            const isMe = member.id === userId;
            const blocks = assignLanes(list);
            const lanes = Math.max(1, ...blocks.map((b) => b.laneCount));
            return (
              <div key={member.id} className={`dp-col ${isMe ? 'is-me' : ''}`} style={{ '--lanes': lanes }}>
                <PersonHead member={member} tasks={list} mine={isMe} />
                <div className="dp-col-body" style={{ height: y(range.to), backgroundSize: `100% ${HOUR_PX}px` }} onClick={isMe ? pickSlot : undefined}>
                  {isToday && now.minute >= range.from && now.minute <= range.to && <i className="dp-now" style={{ top: y(now.minute) }} />}
                  {isMe && ghost && <div className="dp-ghost" style={{ top: y(ghost.start), height: y(ghost.end) - y(ghost.start) - 3 }}>{minuteLabel(ghost.start)} a {minuteLabel(ghost.end)}</div>}
                  {blocks.map(renderBlock)}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {plan.ready && missing.length > 0 && (!phone || who === 'equipo') && (
        <p className="dp-missing">Sin plan todavía: {missing.map((m) => m.name).join(', ')}</p>
      )}

      {openTask && (
        <BlockSheet
          key={openTask.id} task={openTask} plan={plan} date={date} canEdit={canEdit(openTask)} onClose={() => setOpenId(null)}
          onMoved={(target) => { setOpenId(null); toast.success(`Pasó al ${longDate(target).toLowerCase()}`); }}
        />
      )}
    </div>
  );
}
