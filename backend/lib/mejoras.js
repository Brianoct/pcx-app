const { pool } = require('../db');
const { areaForRole } = require('./areas');

// Registro de mejoras: la única puerta de entrada es el Plan del día. Un
// bloque de tipo "mejora" que se marca hecho queda registrado; si se reabre
// (o deja de ser mejora) el registro se retira. Así la pestaña Mejoras y el
// resumen de Inicio siempre reflejan lo que el equipo realmente completó.
//
// Mejora en grupo: el bloque tiene participantes etiquetados. Cada persona
// (dueña + participantes) recibe su propio registro, todos con el mismo
// group_key (= id del bloque), así la pestaña los muestra como UNA mejora
// hecha entre varios y cada quien suma la suya.

const areaForUserRole = (role) => areaForRole(role) || 'general';

const loadParticipantIds = async (taskId, client = pool) => {
  const res = await client.query('SELECT user_id FROM day_plan_task_participants WHERE task_id = $1', [taskId]);
  return res.rows.map((row) => Number(row.user_id));
};

const syncMejoraForTask = async (taskRow, client = pool) => {
  if (!taskRow || !taskRow.id) return null;
  const isMejora = String(taskRow.task_type || '') === 'mejora';
  if (isMejora && taskRow.is_done) {
    const participantIds = await loadParticipantIds(taskRow.id, client);
    const memberIds = Array.from(new Set([Number(taskRow.user_id), ...participantIds]));
    const rolesRes = await client.query('SELECT id, role FROM users WHERE id = ANY($1)', [memberIds]);
    const roleById = new Map(rolesRes.rows.map((row) => [Number(row.id), row.role]));
    // Un registro por persona; los que ya no participan salen del grupo.
    await client.query(
      'DELETE FROM mejoras WHERE group_key = $1 AND NOT (user_id = ANY($2))',
      [taskRow.id, memberIds]
    );
    for (const userId of memberIds) {
      await client.query(
        `INSERT INTO mejoras (day_plan_task_id, group_key, user_id, area, title, task_date, completed_at)
         VALUES ($1, $1, $2, $3, $4, $5, NOW())
         ON CONFLICT (group_key, user_id) DO UPDATE
           SET title = EXCLUDED.title,
               task_date = EXCLUDED.task_date,
               day_plan_task_id = EXCLUDED.day_plan_task_id,
               updated_at = NOW()`,
        [taskRow.id, userId, areaForUserRole(roleById.get(userId) || ''), taskRow.title, taskRow.task_date]
      );
    }
    return { registered: true, members: memberIds.length };
  }
  const del = await client.query('DELETE FROM mejoras WHERE group_key = $1', [taskRow.id]);
  return { registered: false, removed: del.rowCount > 0 };
};

module.exports = {
  areaForUserRole,
  loadParticipantIds,
  syncMejoraForTask
};
