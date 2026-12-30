// Lo que se dibuja de verdad: el modal de promos de la compra nueva
// (PromoSheet) y el cartel y calendario de la compra anterior (HolidayTop),
// antes y después de que termina la oferta de Navidad (20 al 23).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getCampaign, getEndedOffer, getEndedOffers } from './cyberMonday';
import { getHolidays, giftPromoTitle } from './holidays';
import { boardCalendar, promoBoard } from './siteShop';
import { PromoSheet } from './shop/ShopParts';
import { HolidayTop } from './HolidayHome';

const GIFT = { min_total: 500, mode: 'unico', gifts: [{ sku: 'G1', name: 'Juego de ganchos', qty: 1, remaining: null, image_url: '' }] };
const CONTENT = { holidays: { weeks: [{ title: 'Regalo de la semana 1' }, {}, {}, {}] } };
const OFFER = '15% off en todos los productos';
const NAVIDAD = '20 al 23 de diciembre';
const WEEK = '21 al 27 de diciembre';

// Lo mismo que arma LandingPage para una fecha.
const stateAt = (iso, withGift) => {
  const now = Date.parse(iso);
  const campaign = getCampaign(now, '');
  const holiday = getHolidays(now, { override: '' });
  const offer = campaign.live && campaign.title ? campaign : null;
  const endedOffer = offer ? null : getEndedOffer(now, '');
  const pastOffers = getEndedOffers(now, '');
  const gift = offer?.replacesGift || !withGift ? null : GIFT;
  const title = offer ? offer.title : giftPromoTitle(gift);
  return {
    holiday, gift,
    board: promoBoard({ holiday, offer, endedOffer, pastOffers, title, detail: gift ? 'Hasta agotar.' : '' }),
    calendar: boardCalendar(holiday, { offer, endedOffer, pastOffers })
  };
};
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// Casillas dibujadas: [estado, texto].
const cards = (html, cls) => [...html.matchAll(new RegExp(`<li class="${cls} is-(\\w+)">(.*?)</li>`, 'g'))].map((m) => [m[1], text(m[2])]);
const modal = (iso, withGift) => {
  const { board, gift } = stateAt(iso, withGift);
  return board ? cards(renderToStaticMarkup(<PromoSheet board={board} gift={gift} content={CONTENT} onClose={() => {}} />), 'shop-cal-week') : null;
};
const oldTop = (iso, withGift) => {
  const { board, gift, holiday, calendar } = stateAt(iso, withGift);
  const html = renderToStaticMarkup(<HolidayTop holiday={holiday} content={CONTENT} preview assistedUrl="" gift={gift} offer={board?.offer ? board : null} calendar={calendar} />);
  const panel = text(html.match(/<div class="lp-fx-promo-text">(.*?)<div class="lp-fx-progress"/)[1]);
  const until = text(html.match(/<p class="lp-fx-promo-until">(.*?)<\/p>/)[1]);
  return { panel, until, cards: cards(html, 'lp-fx-week'), all: text(html) };
};

const DURING = ['2026-12-20T00:00:00-04:00', '2026-12-21T10:00:00-04:00', '2026-12-23T23:59:59-04:00'];
// El 26 empieza la oferta de Año Nuevo.
const AFTER = ['2026-12-24T00:00:00-04:00', '2026-12-25T12:00:00-04:00', '2026-12-25T23:59:59-04:00'];
const ANIO = ['next', 'Año Nuevo 28 de diciembre al 3 de enero Se anuncia el lunes 28'];
const REYES = ['next', 'Reyes 4 al 10 de enero Se anuncia el lunes 4'];
const SEMANA1 = ['past', 'Semana 1 14 al 20 de diciembre Regalo de la semana 1 · Terminó'];
const NAVIDAD_ENDED = ['past', `Navidad ${NAVIDAD} ${OFFER} · Terminó`];
const ANIO_ENDED = ['past', 'Año Nuevo 26 al 30 de diciembre 20% off armando tu pedido aquí · Terminó'];
const OFFER20 = ['2026-12-26T00:00:00-04:00', '2026-12-28T10:00:00-04:00', '2026-12-30T23:59:59-04:00'];

describe('modal de promos (compra nueva)', () => {
  it('del 20 al 23: el 15% es la casilla vigente de Navidad, con sus fechas, con o sin regalo cargado', () => {
    for (const iso of DURING) for (const withGift of [true, false]) {
      expect(modal(iso, withGift)).toEqual([
        SEMANA1,
        ['now', `Ahora · Navidad ${NAVIDAD} ${OFFER} Del ${NAVIDAD}. Con o sin asesor, sin compra mínima.`],
        ANIO, REYES
      ]);
    }
  });
  it('del 24 al 25 con regalo: Navidad terminada con sus fechas reales y el regalo aparte', () => {
    for (const iso of AFTER) {
      expect(modal(iso, true)).toEqual([
        SEMANA1, NAVIDAD_ENDED,
        ['now', 'Ahora Hasta el domingo 27 Regalo con tu compra desde 500 Bs Hasta agotar.'],
        ANIO, REYES
      ]);
    }
  });
  it('del 24 al 25 sin regalo: Navidad terminada y ninguna promo vigente', () => {
    for (const iso of AFTER) expect(modal(iso, false)).toEqual([SEMANA1, NAVIDAD_ENDED, ANIO, REYES]);
  });
  it('después de terminar, nada dice que el 15% sigue ni vuelve la casilla del 21 al 27', () => {
    for (const iso of AFTER) for (const withGift of [true, false]) {
      const rows = modal(iso, withGift);
      expect(rows.filter(([, t]) => t.includes(OFFER))).toEqual([NAVIDAD_ENDED]);
      expect(rows.some(([, t]) => t.includes(WEEK))).toBe(false);
      expect(rows.filter(([state]) => state === 'now')).toHaveLength(withGift ? 1 : 0);
    }
  });
  it('del 26 al 30: el 20% de Año Nuevo es la casilla vigente y Navidad sigue terminada', () => {
    for (const iso of OFFER20) for (const withGift of [true, false]) {
      expect(modal(iso, withGift)).toEqual([
        SEMANA1, NAVIDAD_ENDED,
        ['now', 'Ahora · Año Nuevo 26 al 30 de diciembre 20% off armando tu pedido aquí Del 26 al 30 de diciembre. Arma tu pedido aquí y envíalo. Sin compra mínima.'],
        REYES
      ]);
    }
  });
  it('desde el 31, las dos ofertas figuran terminadas y el regalo va aparte', () => {
    expect(modal('2026-12-31T00:00:00-04:00', true)).toEqual([
      SEMANA1, NAVIDAD_ENDED, ANIO_ENDED,
      ['now', 'Ahora Hasta el domingo 3 de enero Regalo con tu compra desde 500 Bs Hasta agotar.'],
      REYES
    ]);
    expect(modal('2026-12-31T00:00:00-04:00', false)).toEqual([SEMANA1, NAVIDAD_ENDED, ANIO_ENDED, REYES]);
    expect(modal('2027-01-05T10:00:00-04:00', true)).toEqual([
      SEMANA1, NAVIDAD_ENDED, ANIO_ENDED,
      ['now', 'Ahora · Reyes 4 al 10 de enero Regalo con tu compra desde 500 Bs Hasta agotar.']
    ]);
  });
});

describe('cartel y calendario de fiestas (compra anterior)', () => {
  const OLD_ANIO = ['next', 'Año Nuevo 28 de diciembre al 3 de enero Se revela el lunes 28'];
  const OLD_REYES = ['next', 'Reyes 4 al 10 de enero Se revela el lunes 4'];
  it('del 20 al 23: Navidad con sus fechas, no la semana de lunes a domingo', () => {
    for (const iso of DURING) {
      const top = oldTop(iso, true);
      expect(top.panel).toBe(`Navidad · ${NAVIDAD} ${OFFER} Del ${NAVIDAD}. Con o sin asesor, sin compra mínima.`);
      expect(top.until).toBe('Vale hasta el miércoles 23.');
      expect(top.cards).toEqual([SEMANA1, ['now', `Ahora · Navidad ${NAVIDAD} ${OFFER}`], OLD_ANIO, OLD_REYES]);
      expect(top.all.includes(WEEK)).toBe(false);
    }
  });
  it('del 24 al 25 con regalo: el regalo es lo vigente y Navidad figura terminada', () => {
    for (const iso of AFTER) {
      const top = oldTop(iso, true);
      expect(top.panel).toBe('Ahora · hasta el domingo 27 Regalo con tu compra desde 500 Bs Hasta agotar.');
      expect(top.cards).toEqual([SEMANA1, NAVIDAD_ENDED, ['now', 'Ahora Hasta el domingo 27 Regalo con tu compra desde 500 Bs'], OLD_ANIO, OLD_REYES]);
      expect(top.all.includes(WEEK)).toBe(false);
    }
  });
  it('del 24 al 25 sin regalo: el cartel dice que el 15% terminó, sin «promo de la semana» genérica', () => {
    for (const iso of AFTER) {
      const top = oldTop(iso, false);
      expect(top.panel).toBe(`Navidad · ${NAVIDAD} ${OFFER} Terminó.`);
      expect(top.until).toBe('El lunes 28 llega la promo de Año Nuevo.');
      expect(top.cards).toEqual([SEMANA1, NAVIDAD_ENDED, OLD_ANIO, OLD_REYES]);
      expect(top.all.includes(WEEK)).toBe(false);
      expect(top.all.includes('Promo de la semana')).toBe(false);
      expect(top.all.includes('Vale hasta')).toBe(false);
    }
  });
  it('fuera de la oferta, la semana 1 y Año Nuevo se dibujan como siempre', () => {
    const before = oldTop('2026-12-19T23:59:59-04:00', true);
    expect(before.panel).toBe('Semana 1 de 4 · 14 al 20 de diciembre Regalo de la semana 1');
    expect(before.cards.slice(0, 2)).toEqual([['now', 'Esta semana 14 al 20 de diciembre Regalo de la semana 1'], ['next', `Navidad ${WEEK} Se revela el lunes 21`]]);
    const after = oldTop('2027-01-05T10:00:00-04:00', true);
    expect(after.panel).toBe('Semana 4 de 4 · 4 al 10 de enero Regalo con tu compra desde 500 Bs Hasta agotar.');
    expect(after.cards).toEqual([SEMANA1, NAVIDAD_ENDED, ANIO_ENDED, ['now', 'Esta semana 4 al 10 de enero Regalo con tu compra desde 500 Bs']]);
  });
  it('del 26 al 30: el cartel anuncia el 20% de Año Nuevo hasta el miércoles 30', () => {
    for (const iso of OFFER20) {
      const top = oldTop(iso, true);
      expect(top.panel).toBe('Año Nuevo · 26 al 30 de diciembre 20% off armando tu pedido aquí Del 26 al 30 de diciembre. Arma tu pedido aquí y envíalo. Sin compra mínima.');
      expect(top.until).toBe('Vale hasta el miércoles 30.');
      expect(top.cards).toEqual([SEMANA1, NAVIDAD_ENDED, ['now', 'Ahora · Año Nuevo 26 al 30 de diciembre 20% off armando tu pedido aquí'], OLD_REYES]);
    }
  });
  it('el 31 sin regalo: el cartel dice que el 20% terminó', () => {
    const top = oldTop('2026-12-31T00:00:00-04:00', false);
    expect(top.panel).toBe('Año Nuevo · 26 al 30 de diciembre 20% off armando tu pedido aquí Terminó.');
    expect(top.cards).toEqual([SEMANA1, NAVIDAD_ENDED, ANIO_ENDED, OLD_REYES]);
  });
});
