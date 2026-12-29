import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import NavIcon from '../NavIcon';
import { minuteLabel, splitTeam } from '../dayPlanRules';
import { DayComposer, DoneButton, PendingLine, SubtaskList } from '../day/DayParts';
import { useClock, useDayPlan } from '../day/useDayPlan';

// «Mi día» en Inicio: el plan propio de hoy, para marcar y agregar sin salir.
export default function MyDay({ token, user }) {
  const navigate = useNavigate();
  const now = useClock();
  const userId = Number(user?.id);
  const plan = useDayPlan({ token, userId, date: now.date });
  const [open, setOpen] = useState(null);
  const [slot, setSlot] = useState(null);
  const { mine } = plan;
  const team = splitTeam(plan.team, plan.tasks, userId);

  return (
    <div className="hm-list hm-day">
      <h3>
        <NavIcon name="plan" /> Mi día
        {mine.length > 0 && <span className="stage-tab-count">{mine.filter((t) => t.is_done).length} de {mine.length}</span>}
        <button type="button" className="stk-link" onClick={() => navigate('/calendario')}>Ver el plan</button>
      </h3>
      <PendingLine plan={plan} />
      {!plan.ready ? (
        <p className="hm-empty">{plan.failed ? <>No se pudo cargar. <button type="button" className="stk-link" onClick={plan.load}>Reintentar</button></> : 'Cargando…'}</p>
      ) : (
        <>
          {mine.length === 0 && <p className="hm-empty">Sin tareas para hoy. Escribe la primera.</p>}
          <ul className="hm-tasks">
            {mine.map((task) => {
              const subs = task.subtasks || [];
              const showSubs = open === task.id && subs.length > 0;
              const late = !task.is_done && task.end_minute <= now.minute;
              return (
                <li key={task.id} className={task.is_done ? 'is-done' : ''}>
                  <div className="hm-task">
                    <DoneButton task={task} onToggle={() => (subs.length > 0 ? setOpen(showSubs ? null : task.id) : plan.patch(task, { is_done: !task.is_done }))} />
                    <time className={late ? 'is-late' : ''}>{minuteLabel(task.start_minute)}</time>
                    <span>{task.title}</span>
                    {subs.length > 0 && (
                      <button type="button" className="stk-link" onClick={() => setOpen(showSubs ? null : task.id)} aria-expanded={showSubs}>{subs.filter((s) => s.is_done).length} de {subs.length}</button>
                    )}
                  </div>
                  {showSubs && <SubtaskList task={task} plan={plan} />}
                </li>
              );
            })}
          </ul>
          <DayComposer plan={plan} fromMinute={now.minute} slot={slot} onSlot={setSlot} small />
          {plan.team.length > 1 && (
            <p className="hm-team">Equipo: {team.planned} de {plan.team.length} con plan · {plan.tasks.filter((t) => t.is_done).length} de {plan.tasks.length} tareas hechas</p>
          )}
        </>
      )}
    </div>
  );
}
