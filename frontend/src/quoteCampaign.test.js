import { describe, expect, it } from 'vitest';
import {
  LOCAL_QUOTE_CAMPAIGNS, activeQuoteCampaign, campaignPricing, campaignStampOf, couponBeatsCampaign,
  discountLabelFor, discountedLine, promoReplacedByCampaign, readServerCampaigns, stampFor
} from './quoteCampaign';
import { NAVIDAD } from './cyberMonday';

const bo = (text) => Date.parse(`${text}-04:00`);
const NAV = LOCAL_QUOTE_CAMPAIGNS[0];

describe('fechas de la campaña al cotizar', () => {
  it('son las mismas del sitio', () => {
    expect([NAV.startsAt, NAV.endsAt, NAV.percent]).toEqual([NAVIDAD.startsAt, NAVIDAD.endsAt, 15]);
  });
  it('vale del 20 a las 00:00 al 23 a las 23:59:59, hora de Bolivia', () => {
    expect(activeQuoteCampaign(bo('2026-12-19T23:59:59'))).toBe(null);
    expect(activeQuoteCampaign(bo('2026-12-20T00:00:00'))?.key).toBe('nav');
    expect(activeQuoteCampaign(bo('2026-12-23T23:59:59'))?.key).toBe('nav');
    expect(activeQuoteCampaign(bo('2026-12-24T00:00:00'))).toBe(null);
    expect(activeQuoteCampaign(bo('2026-11-27T12:00:00'))).toBe(null);
  });
  it('usa la hora del servidor, no la del teléfono', () => {
    const data = {
      server_now: bo('2026-12-23T23:59:00'),
      quote_campaigns: [{ key: 'nav', name: 'Navidad', percent: 15, starts_at: NAV.startsAt, ends_at: NAV.endsAt, dates_label: 'del 20 al 23 de diciembre', replaced_tools: ['regalo'] }]
    };
    // El teléfono va 10 minutos adelantado: cree que ya es 24.
    const phoneNow = bo('2026-12-24T00:09:00');
    const { campaigns, offset } = readServerCampaigns(data, phoneNow);
    expect(activeQuoteCampaign(phoneNow, campaigns)).toBe(null);
    expect(activeQuoteCampaign(phoneNow + offset, campaigns)?.key).toBe('nav');
    // Un minuto después, también para el servidor terminó.
    expect(activeQuoteCampaign(phoneNow + 60000 + offset, campaigns)).toBe(null);
    expect(campaigns[0].replacedTools).toEqual(['regalo']);
  });
  it('sin datos del servidor devuelve null (quedan las fechas locales)', () => {
    expect(readServerCampaigns({ promos: [] })).toBe(null);
    expect(readServerCampaigns(null)).toBe(null);
    // Servidor sin campañas: lista vacía, nada se aplica.
    expect(readServerCampaigns({ server_now: 1, quote_campaigns: [] }, 1)).toEqual({ campaigns: [], offset: 0 });
  });
});

describe('precio con campaña', () => {
  it('fuera de campaña no cambia nada', () => {
    expect(campaignPricing({ subtotal: 1000 })).toMatchObject({ source: 'none', discountAmount: 0, total: 1000, discountPercent: 0 });
    expect(campaignPricing({ subtotal: 1000, manualAmount: 100 })).toMatchObject({ source: 'manual', discountAmount: 100, total: 900 });
  });
  it('en campaña aplica el 15% solo', () => {
    expect(campaignPricing({ subtotal: 1000, campaign: NAV })).toMatchObject({ source: 'campaign', discountAmount: 150, total: 850, discountPercent: 15 });
  });
  it('redondea a centavos igual que el sitio', () => {
    const p = campaignPricing({ subtotal: 82.33, campaign: NAV });
    expect(p.total).toBeCloseTo(69.98, 5);
    expect(p.discountAmount).toBe(12.35);
  });
  it('no se suma con el descuento negociado: vale el mayor', () => {
    // 10% negociado: manda la campaña, no 25%.
    expect(campaignPricing({ subtotal: 1000, campaign: NAV, manualAmount: 100 })).toMatchObject({ source: 'campaign', total: 850 });
    // El mismo 15% (por ejemplo un cupón del 15%): sigue mandando la campaña.
    expect(campaignPricing({ subtotal: 1000, campaign: NAV, manualAmount: 150 })).toMatchObject({ source: 'campaign', total: 850 });
    // 20% negociado: reemplaza a la campaña, no 35%.
    expect(campaignPricing({ subtotal: 1000, campaign: NAV, manualAmount: 200 })).toMatchObject({ source: 'manual', total: 800, discountPercent: 20 });
  });
  it('sin productos no hay descuento', () => {
    expect(campaignPricing({ subtotal: 0, campaign: NAV })).toMatchObject({ source: 'none', discountAmount: 0, total: 0 });
  });
  it('precio final por línea', () => {
    expect(discountedLine(450, 15)).toBe(382.5);
    expect(discountedLine(82.33, 15)).toBe(69.98);
  });
});

describe('otras promos y cupones', () => {
  it('la campaña reemplaza al regalo y al descuento en accesorios, no al resto', () => {
    expect(promoReplacedByCampaign({ tool: 'regalo' }, NAV)).toBe(true);
    expect(promoReplacedByCampaign({ tool: 'descuento_accesorios' }, NAV)).toBe(true);
    expect(promoReplacedByCampaign({ tool: 'envio_gratis' }, NAV)).toBe(false);
    expect(promoReplacedByCampaign({ tool: 'sorteo' }, NAV)).toBe(false);
    expect(promoReplacedByCampaign({ tool: 'regalo' }, null)).toBe(false);
  });
  it('el cupón solo se canjea si supera a la campaña', () => {
    expect(couponBeatsCampaign(10, NAV)).toBe(false);
    expect(couponBeatsCampaign(15, NAV)).toBe(false);
    expect(couponBeatsCampaign(20, NAV)).toBe(true);
    expect(couponBeatsCampaign(10, null)).toBe(true);
  });
});

describe('sello en la cotización guardada', () => {
  const stamp = stampFor(NAV);
  it('se reconoce en quotes.promos', () => {
    expect(stamp).toMatchObject({ tool: 'campana', key: 'nav', name: 'Navidad', discount_percent: 15 });
    expect(campaignStampOf([{ tool: 'sorteo' }, stamp])).toBe(stamp);
    expect(campaignStampOf([{ tool: 'sorteo' }])).toBe(null);
    expect(campaignStampOf(null)).toBe(null);
    expect(stampFor(null)).toBe(null);
  });
  it('la línea de descuento lleva el nombre de la campaña solo si manda ella', () => {
    expect(discountLabelFor([stamp], 15)).toBe('Navidad');
    expect(discountLabelFor([stamp], 20)).toBe('Descuento');
    // Cotización anterior a la oferta con 15% negociado: sigue diciendo «Descuento».
    expect(discountLabelFor([], 15)).toBe('Descuento');
    expect(discountLabelFor(null, 15)).toBe('Descuento');
  });
});
