// Campañas programadas desde la app: qué ofrecen, desde cuándo y qué falta
// para que salgan bien. Una campaña junta el descuento en todos los productos,
// las promos, los combos y las tareas; se prepara semanas antes y empieza y
// termina sola con sus fechas (hora de Bolivia).
const { pool } = require('../db');
const { ROLE_KEYS, normalizeRole } = require('./rbac');

const DAY = 86400000;
const BOLIVIA_OFFSET = 4 * 3600000;
const TODAY_BO = "(NOW() AT TIME ZONE 'America/La_Paz')::date";
const SCOPES = ['todos', 'sitio', 'equipo'];
const MAX_DISCOUNT = 50;
// Promos que no viajan con un descuento en todo (mismas de quoteCampaign.js).
const NOT_WITH_DISCOUNT = ['regalo', 'descuento_accesorios'];
const PROMO_LABELS = {
  envio_gratis: 'Envío gratis', sorteo: 'Sorteo', cupon: 'Cupón para la próxima compra', regalo: 'Regalo', descuento_accesorios: 'Descuento en accesorios'
};

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const partsOf = (date) => { const [y, m, d] = String(date).slice(0, 10).split('-').map(Number); return { y, m, d }; };
// «del 5 al 12 de enero», «del 28 de enero al 3 de febrero», «el 14 de febrero»
const datesLabel = (start, end) => {
  const a = partsOf(start);
  const b = partsOf(end);
  if (start === end) return `el ${a.d} de ${MONTHS[a.m - 1]}`;
  if (a.m === b.m && a.y === b.y) return `del ${a.d} al ${b.d} de ${MONTHS[b.m - 1]}`;
  return `del ${a.d} de ${MONTHS[a.m - 1]} al ${b.d} de ${MONTHS[b.m - 1]}`;
};

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const boliviaDate = (now = Date.now()) => new Date(now - BOLIVIA_OFFSET).toISOString().slice(0, 10);

// Momento de la campaña. Termina sola al pasar su último día.
const phaseOf = (campaign, today) => {
  if (campaign.status === 'finalizada' || String(campaign.end_date) < today) return 'terminada';
  if (campaign.status !== 'anunciada') return 'preparacion';
  return String(campaign.start_date) > today ? 'programada' : 'en_curso';
};

// Fila de la base → la misma forma que usan el sitio y Cotizar.
const toDiscountCampaign = (row) => ({
  key: `c${row.id}`,
  id: Number(row.id),
  name: row.name,
  percent: Number(row.discount_percent),
  startsAt: Date.parse(`${row.start_date}T00:00:00Z`) + BOLIVIA_OFFSET,
  endsAt: Date.parse(`${row.end_date}T00:00:00Z`) + DAY + BOLIVIA_OFFSET,
  datesLabel: datesLabel(row.start_date, row.end_date),
  replacesGift: true,
  selfServeOnly: row.discount_scope === 'sitio',
  teamOnly: row.discount_scope === 'equipo'
});

// Descuentos programados que siguen o están por empezar.
const loadPlannedDiscounts = async (db = pool) => {
  const res = await db.query(
    `SELECT id, name, start_date::text AS start_date, end_date::text AS end_date, discount_percent, discount_scope
     FROM marketing_campaigns
     WHERE status = 'anunciada' AND discount_percent IS NOT NULL AND end_date >= ${TODAY_BO}
     ORDER BY start_date, id`
  );
  return res.rows.map(toDiscountCampaign);
};

// Un combo de campaña solo se vende mientras ella dura. `alias` es el de combos.
const comboOnSale = (alias = 'c') => `(${alias}.campaign_id IS NULL OR EXISTS (
  SELECT 1 FROM marketing_campaigns mc WHERE mc.id = ${alias}.campaign_id AND mc.status = 'anunciada'
    AND ${TODAY_BO} BETWEEN mc.start_date AND mc.end_date))`;

const reaches = (scope, side) => scope === 'todos' || scope === side;
// ¿Los dos descuentos podrían tocar la misma venta el mismo día?
const discountsCollide = (a, b) => {
  const sameSide = ['sitio', 'equipo'].some((side) => reaches(a.scope, side) && reaches(b.scope, side));
  return sameSide && a.start_date <= b.end_date && b.start_date <= a.end_date;
};
const asPlan = (c) => ({
  name: c.name, percent: c.percent, scope: c.selfServeOnly ? 'sitio' : c.teamOnly ? 'equipo' : 'todos',
  start_date: boliviaDate(c.startsAt), end_date: boliviaDate(c.endsAt - 1), dates_label: c.datesLabel
});

// Un descuento en todo lo programa solo Admin; el resto, también el líder.
const canPublish = (role, campaign) => {
  const own = normalizeRole(role || '');
  return own === ROLE_KEYS.admin || (own === ROLE_KEYS.marketingLider && !campaign?.discount_percent);
};

// Qué falta. `block`: no se puede programar así. `warn`: conviene resolverlo.
//   others      otros descuentos ya programados (asPlan)
//   loosePromos promos sueltas activas que caen en estas fechas
//   losing      nombres de productos que quedarían a pérdida con el descuento
//   stock       { SKU: unidades } de los regalos y combos
const campaignChecks = (campaign, { promos = [], combos = [], tasks = [], others = [], loosePromos = [], losing = null, stock = {}, today }) => {
  const out = [];
  const add = (level, key, text) => out.push({ level, key, text });
  const live = campaign.kind === 'live';
  const discount = Number(campaign.discount_percent) || 0;
  const team = discount > 0 && reaches(campaign.discount_scope, 'equipo');

  if (campaign.end_date < today) add('block', 'fechas', 'Las fechas ya pasaron.');
  if (discount > 0) {
    for (const other of others) {
      if (discountsCollide({ scope: campaign.discount_scope, start_date: campaign.start_date, end_date: campaign.end_date }, other)) {
        add('block', 'cruce', `Se cruza con «${other.name}» (${other.percent}% ${other.dates_label}). Cambia las fechas de una de las dos.`);
      }
    }
  }
  if (team) {
    for (const promo of promos.filter((p) => NOT_WITH_DISCOUNT.includes(p.tool))) {
      add('block', 'no-suma', `«${promo.name}» no se suma con el descuento en todos los productos. Quita uno de los dos.`);
    }
    for (const promo of loosePromos.filter((p) => NOT_WITH_DISCOUNT.includes(p.tool))) {
      add('warn', 'pausa', `La promo suelta «${promo.name}» queda en pausa mientras dure el descuento.`);
    }
  }
  for (const promo of promos) {
    const twin = loosePromos.find((p) => p.tool === promo.tool);
    if (twin && !(team && NOT_WITH_DISCOUNT.includes(promo.tool))) add('warn', 'repetida', `Ya hay otra promo de ${PROMO_LABELS[promo.tool].toLowerCase()} en esas fechas: «${twin.name}».`);
  }
  if (losing && losing.length > 0) {
    add('warn', 'perdida', `Con ${discount}% de descuento ${losing.length === 1 ? 'queda' : 'quedan'} a pérdida: ${losing.slice(0, 4).join(', ')}${losing.length > 4 ? ` y ${losing.length - 4} más` : ''}.`);
  }
  for (const promo of promos.filter((p) => p.tool === 'regalo')) {
    const wanted = Number(promo.config?.gift_limit) || 10;
    for (const item of promo.config?.gift_items || []) {
      const units = stock[String(item.sku).toUpperCase()];
      if (units !== undefined && units < wanted * (Number(item.qty) || 1)) add('warn', `regalo-${item.sku}`, `Del regalo ${item.name || item.sku} hay ${units} en stock.`);
    }
  }
  for (const combo of combos) {
    const sets = Math.min(...(combo.items || []).map((item) => Math.floor((stock[String(item.sku).toUpperCase()] ?? 0) / Math.max(1, Number(item.quantity) || 1))));
    if (Number.isFinite(sets) && sets < 5) add('warn', `combo-${combo.id}`, `Del combo «${combo.name}» alcanza para ${Math.max(0, sets)}.`);
  }
  if (!live) {
    if (!discount && promos.length === 0 && combos.length === 0) add('warn', 'oferta', 'Todavía no ofrece nada: agrega un descuento, una promo o un combo.');
    if (!String(campaign.seller_note || '').trim()) add('warn', 'guion', 'Falta el guion para los vendedores.');
  }
  const late = tasks.filter((t) => !t.done && t.due_date && t.due_date < today).length;
  if (late > 0) add('warn', 'atrasadas', late === 1 ? 'Hay 1 tarea atrasada.' : `Hay ${late} tareas atrasadas.`);
  if (tasks.length === 0) add('warn', 'tareas', 'Nadie tiene tareas asignadas.');
  return out;
};

// Plan de trabajo sugerido, contado hacia atrás desde el inicio. Lo que ya
// quedó en el pasado vence hoy.
const suggestedTasks = ({ campaign, promos = [], combos = [], today }) => {
  const start = campaign.start_date;
  const rows = [];
  const add = (days, area, title) => {
    const due = addDays(start, days);
    rows.push({ area, title, due_date: due < today ? today : due });
  };
  if (campaign.kind === 'live') {
    add(-3, 'marketing', 'Publicar el anuncio del live');
    add(-2, 'marketing', 'Definir productos y precios que se van a mostrar');
    add(-1, 'almacen', 'Separar los productos que salen en el live');
    add(0, 'marketing', 'Probar luz, audio y conexión');
    add(0, 'ventas', 'Responder mensajes durante el live');
    add(1, 'ventas', 'Dar seguimiento a los interesados');
    return rows;
  }
  const discount = Number(campaign.discount_percent) || 0;
  const things = promos.some((p) => p.tool === 'regalo') || combos.length > 0;
  add(-21, 'marketing', 'Cerrar la oferta: qué se ofrece y a quién');
  add(-18, 'almacen', things ? 'Confirmar stock de regalos y combos' : 'Confirmar stock de los productos más vendidos');
  add(-14, 'produccion', 'Producir lo que falte para la campaña');
  add(-10, 'marketing', 'Tener listas las piezas: fotos, videos y textos');
  add(-7, 'marketing', 'Escribir el guion y el mensaje para clientes');
  add(-5, 'marketing', 'Dejar programadas las publicaciones y la pauta');
  add(-3, 'ventas', 'Repasar el guion y avisar a clientes con cotización abierta');
  add(-1, 'marketing', discount > 0 && campaign.discount_scope !== 'equipo' ? 'Revisar cómo se verá la oferta en el sitio' : 'Repasar que todo esté listo');
  add(0, 'ventas', 'Ofrecer la campaña en cada conversación');
  if (daysBetween(start, campaign.end_date) >= 4) add(daysBetween(start, campaign.end_date) - 1, 'ventas', 'Avisar que quedan los últimos días');
  add(daysBetween(start, campaign.end_date) + 3, 'admin', 'Revisar resultados y decidir qué se repite');
  return rows;
};

// Las promos de la campaña usan sus fechas y se encienden solo si está
// programada. Así todo lo que ya lee promo_tools sigue igual.
const syncCampaignPromos = (db, campaignId) => db.query(
  `UPDATE promo_tools t
   SET active = (c.status = 'anunciada'), starts_on = c.start_date, ends_on = c.end_date, updated_at = NOW()
   FROM marketing_campaigns c
   WHERE c.id = $1 AND t.campaign_id = c.id AND t.follows_campaign = TRUE`,
  [campaignId]
);

module.exports = {
  MAX_DISCOUNT, NOT_WITH_DISCOUNT, PROMO_LABELS, SCOPES, TODAY_BO,
  addDays, asPlan, boliviaDate, campaignChecks, canPublish, comboOnSale, datesLabel, daysBetween,
  discountsCollide, loadPlannedDiscounts, phaseOf, reaches, suggestedTasks, syncCampaignPromos, toDiscountCampaign
};
