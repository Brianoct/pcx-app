import { CHRISTMAS_END, HOLIDAY_WEEKS, HOLIDAYS_END } from './holidays';

// Cyber Monday 2026 en el inicio público.
//   · Pedido armado por el cliente, sin asesor: 20 % de descuento.
//   · Pedido con ayuda de un asesor por WhatsApp: 15 %.
// Vale del lunes 30 de noviembre al jueves 3 de diciembre, hora de Bolivia
// (UTC−4). Fuera de esas fechas la página sigue ofreciendo las dos formas de
// comprar, sin descuento. El descuento lo aplica Ventas al cotizar: el mensaje
// de WhatsApp dice cuál corresponde.
export const CYBER_MONDAY = {
  // La franja de anuncio aparece sola el domingo 29, un día antes.
  teaserAt: Date.parse('2026-11-29T04:00:00Z'),
  startsAt: Date.parse('2026-11-30T04:00:00Z'),
  endsAt: Date.parse('2026-12-04T04:00:00Z'),
  selfPercent: 20,
  assistedPercent: 15,
  datesLabel: 'del lunes 30 de noviembre al jueves 3 de diciembre'
};

// Black Friday 2026: 15 % en todos los productos, con o sin asesor, del jueves
// 26 al domingo 29 de noviembre (hora de Bolivia). Mientras dura, manda sobre
// el anuncio de Cyber Monday; el lunes 30 empieza Cyber Monday.
export const BLACK_FRIDAY = {
  startsAt: Date.parse('2026-11-26T04:00:00Z'),
  endsAt: Date.parse('2026-11-30T04:00:00Z'),
  percent: 15
};

// Navidad 2026: 15 % en todos los productos, con o sin asesor, del domingo 20
// al miércoles 23 de diciembre inclusive (hora de Bolivia). Mientras dura:
//   · reemplaza en el sitio a la promo de regalo y a la promo escrita de la
//     semana (no se suman);
//   · el servidor guarda la cotización del sitio con el 15 % ya aplicado
//     (backend/lib/siteCampaign.js usa estas mismas fechas);
//   · el inicio usa la paleta roja y dorada de Navidad (.lp.is-navidad);
//   · en el calendario de promos ocupa la casilla «Navidad» (`weekTag`) con
//     sus fechas reales (`calendarDates`), no las de la semana de lunes a
//     domingo: es la promo de Navidad, también el domingo 20.
export const NAVIDAD = {
  startsAt: Date.parse('2026-12-20T04:00:00Z'),
  endsAt: Date.parse('2026-12-24T04:00:00Z'),
  percent: 15,
  title: '15% off en todos los productos',
  datesLabel: 'del 20 al 23 de diciembre',
  until: 'miércoles 23',
  weekTag: 'Navidad',
  calendarDates: '20 al 23 de diciembre'
};

// Para revisar la página fuera de fecha: ?cyber=live, ?cyber=before,
// ?cyber=after, ?cyber=bf (Black Friday), ?cyber=nav (Navidad) u ?cyber=off
// (sin campaña) en la dirección.
const readOverride = () => {
  if (typeof window === 'undefined') return '';
  const text = `${window.location.search || ''}&${String(window.location.hash || '').split('?')[1] || ''}`;
  const match = text.match(/(?:^|[?&])cyber=(live|before|after|bf|nav|off)\b/);
  return match ? match[1] : '';
};

export const cyberPhase = (now = Date.now(), override = readOverride()) => {
  if (override === 'nav' || override === 'off') return 'after';
  if (override) return override;
  if (now < CYBER_MONDAY.startsAt) return 'before';
  if (now < CYBER_MONDAY.endsAt) return 'live';
  return 'after';
};

export const getCampaign = (now = Date.now(), override = readOverride()) => {
  if (override === 'bf' || (!override && now >= BLACK_FRIDAY.startsAt && now < BLACK_FRIDAY.endsAt)) {
    return {
      key: 'bf', name: 'Black Friday', phase: 'live', live: true, teaser: false,
      selfPercent: BLACK_FRIDAY.percent, assistedPercent: BLACK_FRIDAY.percent,
      datesLabel: 'hasta el domingo 29 de noviembre', endsLabel: 'hasta el domingo 29 de noviembre'
    };
  }
  if (override === 'nav' || (!override && now >= NAVIDAD.startsAt && now < NAVIDAD.endsAt)) {
    return {
      key: 'nav', name: 'Navidad', phase: 'live', live: true, teaser: false,
      selfPercent: NAVIDAD.percent, assistedPercent: NAVIDAD.percent,
      title: NAVIDAD.title, until: NAVIDAD.until,
      weekTag: NAVIDAD.weekTag, calendarDates: NAVIDAD.calendarDates,
      datesLabel: NAVIDAD.datesLabel, endsLabel: 'hasta el miércoles 23 de diciembre',
      // El servidor aplica el descuento al guardar; el regalo no se ofrece.
      applied: true, replacesGift: true
    };
  }
  const phase = cyberPhase(now, override);
  // Antes del domingo no se anuncia nada (salvo al revisar con ?cyber=before).
  const teaser = phase === 'before' && (override === 'before' || now >= CYBER_MONDAY.teaserAt);
  return { ...CYBER_MONDAY, key: 'cm', name: 'Cyber Monday', endsLabel: 'hasta el jueves 3 de diciembre', phase, live: phase === 'live', teaser };
};

// Oferta de campaña que ya terminó y dejó su casilla en el calendario de
// promos: desde el jueves 24 la casilla «Navidad» sigue diciendo qué fue (15 %
// del 20 al 23) y que terminó, en vez de volver a la semana del 21 al 27 como
// si hubiera otra promo de Navidad vigente. Solo es lo que se muestra.
export const getEndedOffer = (now = Date.now(), override = readOverride()) => {
  if (override || now < NAVIDAD.endsAt) return null;
  return { weekTag: NAVIDAD.weekTag, dates: NAVIDAD.calendarDates, title: NAVIDAD.title };
};

// Tema de los PDF de cotización: Black Friday hasta el domingo 29 a medianoche
// y Cyber Monday desde ahí hasta que termina la oferta. Del 14 de diciembre al
// 10 de enero, Navidad y Año Nuevo. Fuera de fechas, nada.
export const getPdfCampaign = (now = Date.now()) => {
  if (now >= BLACK_FRIDAY.startsAt && now < BLACK_FRIDAY.endsAt) return 'bf';
  if (now >= CYBER_MONDAY.startsAt && now < CYBER_MONDAY.endsAt) return 'cm';
  // Navidad hasta el 25; después, Año Nuevo hasta el fin de la campaña.
  if (now >= HOLIDAY_WEEKS[0].startsAt && now < CHRISTMAS_END) return 'fiestas';
  if (now >= CHRISTMAS_END && now < HOLIDAYS_END) return 'anio';
  return null;
};

export const applyPercent = (amount, percent) => Math.round(Number(amount || 0) * (100 - percent)) / 100;
