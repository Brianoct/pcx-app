import { useEffect, useRef, useState } from 'react';
import NavIcon from '../NavIcon';
import { DAY_END, DAY_START, TASK_TYPES, longDate, minuteLabel, shiftDate, timeOptions } from '../dayPlanRules';
import { PeoplePicker, SubtaskList } from './DayParts';

// Un bloque abierto al costado. Cada cambio se guarda al momento.
export default function BlockSheet({ task, plan, date, canEdit, onClose, onMoved }) {
  const [title, setTitle] = useState(task.title);
  const [item, setItem] = useState('');
  const [who, setWho] = useState('');
  const sheet = useRef(null);
  const owner = plan.team.find((m) => m.id === task.user_id);
  const group = [{ id: task.user_id, name: owner?.name || 'Quien lo creó' }, ...(task.participants || [])];
  const people = plan.team.filter((m) => m.id !== task.user_id);
  const subs = task.subtasks || [];

  const saveTitle = () => {
    const text = title.trim();
    if (!text) setTitle(task.title);
    else if (canEdit && text !== task.title) plan.patch(task, { title: text });
  };
  const close = () => { saveTitle(); onClose(); };
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });
  useEffect(() => {
    const before = document.activeElement;
    sheet.current?.focus();
    const onKey = (event) => { if (event.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, []);

  const addItem = async (event) => {
    event.preventDefault();
    if (!item.trim()) return;
    if (await plan.addSubtask(task, { title: item.trim(), assignee_user_id: who ? Number(who) : null })) setItem('');
  };
  const move = async (target) => { if (target && target !== date && await plan.moveTo(task, target)) onMoved(target); };
  const remove = async () => { if (window.confirm(`¿Eliminar «${task.title}»?`) && await plan.remove(task)) onClose(); };
  const setStart = (value) => plan.patch(task, { start_minute: value, end_minute: Math.min(24 * 60, Math.max(value + 15, value + task.end_minute - task.start_minute)) });

  return (
    <div className="crm-overlay" onClick={close}>
      <div className="crm-sheet dp-sheet" role="dialog" aria-modal="true" aria-label={task.title} tabIndex={-1} ref={sheet} onClick={(event) => event.stopPropagation()}>
        <div className="crm-head">
          <div className="crm-head-title">
            <h3>{canEdit ? 'Tarea' : task.title}</h3>
            <p>{owner?.name}{group.length > 1 ? ` con ${group.slice(1).map((p) => p.name).join(', ')}` : ''} · {longDate(date)}</p>
          </div>
          <button type="button" className="crm-round" onClick={close} aria-label="Cerrar"><NavIcon name="close" size={18} /></button>
        </div>
        <div className="crm-body">
          {subs.length === 0 && (
            <button type="button" className={`crm-second-btn dp-done-btn ${task.is_done ? 'is-done' : ''}`} onClick={() => plan.patch(task, { is_done: !task.is_done })}>
              <NavIcon name="check" size={17} />{task.is_done ? 'Hecha. Tocar para reabrir' : 'Marcar hecha'}
            </button>
          )}
          {canEdit ? (
            <>
              <input
                type="text" className="crm-input" maxLength={120} value={title} aria-label="Tarea" onChange={(event) => setTitle(event.target.value)}
                onBlur={saveTitle} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
              />
              <div className="dp-sheet-row">
                <span className="dp-times">
                  <select value={task.start_minute} onChange={(event) => setStart(Number(event.target.value))} aria-label="Desde">
                    {timeOptions(DAY_START, DAY_END - 30, task.start_minute).map((m) => <option key={m} value={m}>{minuteLabel(m)}</option>)}
                  </select>
                  <span>a</span>
                  <select value={task.end_minute} onChange={(event) => plan.patch(task, { start_minute: task.start_minute, end_minute: Number(event.target.value) })} aria-label="Hasta">
                    {timeOptions(task.start_minute + 15, Math.max(DAY_END, task.end_minute), task.end_minute).map((m) => <option key={m} value={m}>{minuteLabel(m)}</option>)}
                  </select>
                </span>
                <div className="seg" role="group" aria-label="Tipo de tarea">
                  {TASK_TYPES.map((type) => (
                    <button key={type.key} type="button" aria-pressed={task.task_type === type.key} onClick={() => task.task_type !== type.key && plan.patch(task, { task_type: type.key })}>{type.label}</button>
                  ))}
                </div>
                {people.length > 0 && (
                  <PeoplePicker people={people} selected={(task.participants || []).map((p) => p.id)} onChange={(ids) => plan.patch(task, { participant_ids: ids })} />
                )}
              </div>
            </>
          ) : <p className="crm-text">{minuteLabel(task.start_minute)} a {minuteLabel(task.end_minute)}. Puedes marcar lo que te toca; el resto lo cambia {owner?.name || 'quien lo creó'}.</p>}

          <section className="crm-section">
            <h4>Lista {subs.length > 0 && <span className="stage-tab-count">{subs.filter((s) => s.is_done).length} de {subs.length}</span>}</h4>
            {subs.length === 0 && <p className="crm-text">{canEdit ? 'Divide la tarea en puntos. Se marca hecha sola al completar todos.' : 'Sin puntos.'}</p>}
            <SubtaskList task={task} plan={plan}>
              {canEdit ? (sub) => (
                <>
                  {group.length > 1 && (
                    <select value={sub.assignee_user_id || ''} onChange={(event) => plan.patchSubtask(task, sub, { assignee_user_id: event.target.value ? Number(event.target.value) : null })} aria-label={`Quién hace ${sub.title}`}>
                      <option value="">Cualquiera</option>
                      {group.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  )}
                  <button type="button" className="crm-round" onClick={() => plan.removeSubtask(task, sub)} aria-label={`Quitar ${sub.title}`} title="Quitar"><NavIcon name="close" size={15} /></button>
                </>
              ) : null}
            </SubtaskList>
            {canEdit && (
              <form className="dp-sub-add" onSubmit={addItem}>
                <input type="text" className="crm-input" maxLength={120} value={item} onChange={(event) => setItem(event.target.value)} placeholder="Agregar un punto" aria-label="Punto nuevo" enterKeyHint="done" />
                {group.length > 1 && (
                  <select value={who} onChange={(event) => setWho(event.target.value)} aria-label="Quién lo hace">
                    <option value="">Cualquiera</option>
                    {group.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                )}
                <button type="submit" className="crm-second-btn" disabled={!item.trim()}>Agregar</button>
              </form>
            )}
          </section>

          {canEdit && (
            <section className="crm-section">
              <h4>Pasar a otro día</h4>
              <div className="crm-pills">
                <button type="button" onClick={() => move(shiftDate(date, 1))}>Día siguiente</button>
                <button type="button" onClick={() => move(shiftDate(date, 7))}>En 1 semana</button>
                <input type="date" value="" onChange={(event) => move(event.target.value)} aria-label="Otra fecha" />
              </div>
              <button type="button" className="stk-link dp-remove" onClick={remove}>Eliminar la tarea</button>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
