// Marca «Para revisar» de una cotización. La pone quien la ve en su Historial
// (la suya, o cualquiera si tiene historial global) o en Pedidos (las de su
// almacén, `storeCity`). La quita Admin o quien
// la puso. No cambia nada más de la cotización.
const { createHttpError } = require('./util');

const NOTE_MAX = 200;
const cleanNote = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX) || null;

const setReviewFlag = async (db, { quoteId, userId, isAdmin = false, canSeeAll = false, storeCity = null, note = '', clear = false } = {}) => {
  const id = Number(quoteId);
  if (!Number.isInteger(id) || id <= 0) throw createHttpError(400, 'Cotización inválida');
  const found = await db.query('SELECT id, user_id, store_location, review_flag_at, review_flag_by FROM quotes WHERE id = $1', [id]);
  const quote = found.rows[0];
  if (!quote) throw createHttpError(404, 'Cotización no encontrada');
  const inStore = Boolean(storeCity) && quote.store_location === storeCity;
  if (!isAdmin && !canSeeAll && !inStore && Number(quote.user_id) !== Number(userId)) throw createHttpError(403, 'Solo puedes marcar tus propias cotizaciones');

  if (clear) {
    if (!quote.review_flag_at) throw createHttpError(409, 'Esta cotización no está marcada para revisar');
    if (!isAdmin && Number(quote.review_flag_by) !== Number(userId)) throw createHttpError(403, 'Solo Admin o quien la marcó puede quitar la marca');
    await db.query('UPDATE quotes SET review_flag_at = NULL, review_flag_by = NULL, review_flag_note = NULL WHERE id = $1', [id]);
    return { id, review_flag_at: null, review_flag_note: null, review_flag_by: null };
  }
  const saved = await db.query(
    'UPDATE quotes SET review_flag_at = NOW(), review_flag_by = $2, review_flag_note = $3 WHERE id = $1 RETURNING review_flag_at, review_flag_note',
    [id, userId, cleanNote(note)]
  );
  return { id, review_flag_at: saved.rows[0].review_flag_at, review_flag_note: saved.rows[0].review_flag_note, review_flag_by: Number(userId) };
};

module.exports = { NOTE_MAX, cleanNote, setReviewFlag };
