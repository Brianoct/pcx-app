import { useEffect, useRef, useState } from 'react';
import NavIcon from '../NavIcon';
import { DAY_END, DAY_START, TASK_TYPES, minuteLabel, missingTypes, nextSlot, timeOptions } from '../dayPlanRules';

// Círculo para marcar hecha. Con lista adentro se marca sola: abre la lista.
export function DoneButton({ task, disabled = false, onToggle }) {
  return (
    <button
      type="button" className={`dp-check ${task.is_done ? 'is-done' : ''}`} disabled={disabled}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => { event.stopPropagation(); onToggle(); }}
      aria-pressed={task.is_done} aria-label={`${task.is_done ? 'Marcar pendiente' : 'Marcar hecha'}: ${task.title}`}
      title={task.is_done ? 'Marcar pendiente' : 'Marcar hecha'}
    >
      {task.is_done && <NavIcon name="check" size={13} />}
    </button>
  );
}

export function PendingLine({ plan }) {
  const { pending, saving, bringPending, hidePending } = plan;
  if (pending.length === 0) return null;
  return (
    <div className="dp-pending">
      <span title={pending.map((t) => t.title).join('\n')}>
        <NavIcon name="repeat" size={16} />{' '}
        {pending.length === 1 ? <>Quedó sin hacer: <b>{pending[0].title}</b></> : <>Quedaron <b>{pending.length} sin hacer</b> de días anteriores</>}
      </span>
      <button type="button" className="stk-link" onClick={bringPending} disabled={saving}>Pasar a hoy</button>
      <button type="button" className="stk-link is-soft" onClick={hidePending} disabled={saving}>Ocultar</button>
    </div>
  );
}

export function PeoplePicker({ people, selected, onChange }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => { if (!box.current?.contains(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', onKey, true); };
  }, [open]);
  const names = people.filter((p) => selected.includes(p.id)).map((p) => p.name.split(' ')[0]);
  return (
    <div className="dp-people" ref={box}>
      <button type="button" className={`dp-field ${names.length > 0 ? 'is-on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="true">
        <NavIcon name="users" size={16} />
        <span>{names.length === 0 ? 'Con…' : names.length <= 2 ? `Con ${names.join(' y ')}` : `Con ${names.length} personas`}</span>
      </button>
      {open && (
        <div className="dp-people-menu">
          {people.map((person) => (
            <label key={person.id}>
              <input
                type="checkbox" checked={selected.includes(person.id)}
                onChange={() => onChange(selected.includes(person.id) ? selected.filter((id) => id !== person.id) : [...selected, person.id])}
              />
              {person.name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

// Agregar una tarea: escribir y Enter. La hora viene puesta en el primer hueco
// libre. `small` (Inicio) deja solo la hora de inicio.
export function DayComposer({ plan, people = [], fromMinute, slot, onSlot, inputRef, small = false, onActive }) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState('tarea');
  const [withIds, setWithIds] = useState([]);
  const [opened, setOpened] = useState(false); // en celular, la hora y el tipo salen al empezar a escribir
  const auto = nextSlot(plan.mine, fromMinute);
  const { start, end } = slot || auto;
  const missing = small ? [] : missingTypes(plan.mine);
  const field = useRef(null);
  const ref = inputRef || field;

  const setStart = (value) => onSlot({ start: value, end: Math.min(DAY_END, value + (end - start)) });
  const submit = async (event) => {
    event.preventDefault();
    if (!title.trim() || plan.saving) return;
    const ok = await plan.add({ title: title.trim(), start_minute: start, end_minute: end, task_type: type, participant_ids: withIds });
    if (!ok) return;
    setTitle('');
    setType('tarea');
    setWithIds([]);
    onSlot(null);
    onActive?.(false);
    ref.current?.focus();
  };

  return (
    <form className={`dp-add ${small ? 'is-small' : ''} ${opened ? 'is-open' : ''}`} onSubmit={submit}>
      <input
        ref={ref} type="text" maxLength={120} value={title} enterKeyHint="done" onFocus={() => setOpened(true)}
        onChange={(event) => { setTitle(event.target.value); onActive?.(Boolean(event.target.value.trim())); }}
        placeholder="¿Qué vas a hacer?" aria-label="Tarea nueva"
      />
      <div className="dp-add-more">
        <span className="dp-times">
          <select value={start} onChange={(event) => setStart(Number(event.target.value))} aria-label="Desde">
            {timeOptions(DAY_START, DAY_END - 30, start).map((m) => <option key={m} value={m}>{minuteLabel(m)}</option>)}
          </select>
          {!small && (
            <>
              <span>a</span>
              <select value={end} onChange={(event) => onSlot({ start, end: Number(event.target.value) })} aria-label="Hasta">
                {timeOptions(start + 15, DAY_END, end).map((m) => <option key={m} value={m}>{minuteLabel(m)}</option>)}
              </select>
            </>
          )}
        </span>
        {!small && people.length > 0 && <PeoplePicker people={people} selected={withIds} onChange={setWithIds} />}
        {!small && (
          <div className="seg" role="group" aria-label="Tipo de tarea">
            {TASK_TYPES.map((item) => (
              <button
                key={item.key} type="button" aria-pressed={type === item.key} onClick={() => { setType(item.key); ref.current?.focus(); }}
                title={missing.some((m) => m.key === item.key) ? `Todavía no tienes tu ${item.label} de este día` : undefined}
              >
                {item.label}{missing.some((m) => m.key === item.key) && <i className="dp-dot" aria-label="falta" />}
              </button>
            ))}
          </div>
        )}
        <button type="submit" className="dp-add-btn" disabled={!title.trim() || plan.saving}>Agregar</button>
      </div>
    </form>
  );
}

// Lista de un bloque: tildar cada punto.
export function SubtaskList({ task, plan, children }) {
  return (
    <ul className="dp-subs">
      {(task.subtasks || []).map((sub) => (
        <li key={sub.id} className={sub.is_done ? 'is-done' : ''}>
          <label><input type="checkbox" checked={sub.is_done} onChange={() => plan.patchSubtask(task, sub, { is_done: !sub.is_done })} /><span>{sub.title}</span></label>
          {children ? children(sub) : sub.assignee_name && <small>{sub.assignee_name}</small>}
        </li>
      ))}
    </ul>
  );
}
