import { describe, expect, it } from 'vitest';
import {
  LOCAL_QUOTE_CAMPAIGNS, activeQuoteCampaign, campaignPricing, campaignStampOf, couponBeatsCampaign,
  campaignApplied, campaignPricing as pricingOf, discountLabelFor, discountedLine, promoReplacedByCampaign, readCachedCampaigns, readServerCampaigns, saveCachedCampaigns, stampFor, syncCampaignStamp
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
    // Descuento mayor negociado: el sello queda como «vigente, no aplicada».
    expect(discountLabelFor([stampFor(NAV, false)], 20)).toBe('Descuento');
    // Cotización anterior a la oferta con 15% negociado: sigue diciendo «Descuento».
    expect(discountLabelFor([], 15)).toBe('Descuento');
    expect(discountLabelFor(null, 15)).toBe('Descuento');
  });
});

// ── Oferta "vigente" no es lo mismo que oferta "aplicada" ──
describe('atribución: solo cuenta como Navidad si fue el descuento aplicado', () => {
  const applied = stampFor(NAV, true);
  const eligible = stampFor(NAV, false);
  const sorteo = { tool: 'sorteo', code: 'PCX-ABCDE' };

  it('negociado 15.01–15.49%: no se rotula Navidad aunque redondee a 15', () => {
    for (const percent of [15.01, 15.3, 15.49]) {
      const manualAmount = 1000 * percent / 100;
      const pricing = pricingOf({ subtotal: 1000, campaign: NAV, manualAmount });
      expect(pricing.source).toBe('manual');
      const promos = [stampFor(NAV, pricing.source === 'campaign')];
      expect(discountLabelFor(promos, Math.round(percent))).toBe('Descuento');
      expect(discountLabelFor(promos, percent)).toBe('Descuento');
      expect(campaignApplied(promos)).toBe(false);
    }
    // Justo la campaña (o un centavo de redondeo): sí.
    expect(pricingOf({ subtotal: 1000, campaign: NAV, manualAmount: 150 }).source).toBe('campaign');
    expect(pricingOf({ subtotal: 1000, campaign: NAV, manualAmount: 0 }).source).toBe('campaign');
  });

  it('el rótulo sale del sello, no del porcentaje', () => {
    expect(discountLabelFor([applied], 15)).toBe('Navidad');
    expect(discountLabelFor([eligible], 15)).toBe('Descuento');
    expect(discountLabelFor([eligible], 20)).toBe('Descuento');
    // Sello sin `leads`: no se sabe si se aplicó; no se atribuye.
    const { leads: _leads, ...unknown } = applied;
    expect(discountLabelFor([unknown], 15)).toBe('Descuento');
    expect(campaignApplied([unknown])).toBe(false);
    // Cotizaciones de antes de la oferta: sin sello, tengan el descuento que tengan.
    expect(discountLabelFor([sorteo], 15)).toBe('Descuento');
    expect(campaignApplied([sorteo])).toBe(false);
    expect(campaignApplied(null)).toBe(false);
    expect(campaignApplied([applied, sorteo])).toBe(true);
  });

  it('20% negociado editado después a 15%: sigue siendo descuento negociado', () => {
    const edited = syncCampaignStamp([eligible, sorteo], { subtotal: 1000, total: 850 });
    expect(edited).toEqual([eligible, sorteo]);
    expect(discountLabelFor(edited, 15)).toBe('Descuento');
    expect(campaignApplied(edited)).toBe(false);
  });

  it('de campaña subida a 20% y vuelta a 15%: deja de contar y no vuelve', () => {
    const raised = syncCampaignStamp([applied], { subtotal: 1000, total: 800 });
    expect(raised).toEqual([eligible]);
    const back = syncCampaignStamp(raised, { subtotal: 1000, total: 850 });
    expect(campaignApplied(back)).toBe(false);
    expect(discountLabelFor(back, 15)).toBe('Descuento');
  });

  it('editar sin tocar el descuento conserva la atribución; bajarlo quita el sello', () => {
    expect(syncCampaignStamp([applied, sorteo], { subtotal: 2000, total: 1700 })).toEqual([applied, sorteo]);
    expect(syncCampaignStamp([applied], { subtotal: 1000, total: 875, deliveryFee: 25 })).toEqual([applied]);
    expect(syncCampaignStamp([applied, sorteo], { subtotal: 1000, total: 900 })).toEqual([sorteo]);
    expect(syncCampaignStamp([eligible, sorteo], { subtotal: 1000, total: 900 })).toEqual([sorteo]);
    // Sin sello no se toca nada (cotización anterior a la oferta).
    const old = [sorteo];
    expect(syncCampaignStamp(old, { subtotal: 1000, total: 850 })).toBe(old);
  });
});

describe('sin conexión', () => {
  const store = () => { const data = {}; return { getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value; } }; };
  const row = { key: 'camp-9', name: 'Semana del taller', percent: 12, starts_at: bo('2027-03-01T00:00'), ends_at: bo('2027-03-08T00:00') };
  it('usa la última campaña que mandó el servidor', () => {
    const storage = store();
    saveCachedCampaigns({ now: bo('2027-02-20T10:00'), quote_campaigns: [row] }, storage);
    const campaigns = readCachedCampaigns(storage);
    expect(activeQuoteCampaign(bo('2027-03-07T23:59'), campaigns)).toMatchObject({ key: 'camp-9', percent: 12 });
    expect(activeQuoteCampaign(bo('2027-03-08T00:00'), campaigns)).toBe(null);
  });
  it('sin nada guardado, o si está roto, no inventa', () => {
    expect(readCachedCampaigns(store())).toBe(null);
    expect(readCachedCampaigns({ getItem: () => '{' })).toBe(null);
  });
});
