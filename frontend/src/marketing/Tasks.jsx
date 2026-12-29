import NavIcon from '../NavIcon';
import { AREA_LABELS } from '../campaignShared';
import { dueText } from './marketingRules';

// Una tarea con su casilla. Solo la marca su área (o Marketing y Admin).
export function TaskRow({ task, today, canTick, showArea = false, campaign, busy, onToggle, onEdit }) {
  const late = !task.done && task.due_date && task.due_date < today;
  return (
    <li>
      <label className={`mk-task ${task.done ? 'is-done' : ''} ${canTick ? '' : 'is-locked'}`}>
        <input type="checkbox" checked={task.done} disabled={!canTick || busy} onChange={() => onToggle(task)} />
        <span>
          {task.title}
          <small className={late ? 'is-late' : ''}>{[dueText(task, today), showArea && AREA_LABELS[task.area], campaign].filter(Boolean).join(' · ')}</small>
        </span>
      </label>
      {onEdit && <button type="button" className="mk-icon" aria-label={`Editar: ${task.title}`} onClick={() => onEdit(task)}><NavIcon name="pencil" size={17} /></button>}
    </li>
  );
}

// Las tareas de una campaña, agrupadas por área.
export function TasksByArea({ tasks, order, ...rest }) {
  return order.filter((area) => tasks.some((task) => task.area === area)).map((area) => (
    <div key={area}>
      <p className="mk-area">{AREA_LABELS[area]}</p>
      <ul className="mk-tasks">{tasks.filter((task) => task.area === area).map((task) => <TaskRow key={task.id} task={task} {...rest} canTick={rest.canTick(task)} />)}</ul>
    </div>
  ));
}
