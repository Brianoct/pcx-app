import { describe, expect, it } from 'vitest';
import { applyPercent, campaignFromServer, cyberPhase, getCampaign } from './cyberMonday';

const at = (iso) => Date.parse(iso);

describe('cyberPhase', () => {
  it('empieza el lunes 30 a medianoche de Bolivia', () => {
    expect(cyberPhase(at('2026-11-30T03:59:59Z'), '')).toBe('before');
    expect(cyberPhase(at('2026-11-30T04:00:00Z'), '')).toBe('live');
  });
  it('vale todo el jueves 3 y termina a medianoche', () => {
    expect(cyberPhase(at('2026-12-04T03:59:59Z'), '')).toBe('live');
    expect(cyberPhase(at('2026-12-04T04:00:00Z'), '')).toBe('after');
  });
  it('se puede forzar para revisar la página', () => {
    expect(cyberPhase(at('2026-11-25T12:00:00Z'), 'live')).toBe('live');
    expect(getCampaign(at('2026-11-25T12:00:00Z'), '').live).toBe(false);
  });
});

describe('franja de anuncio', () => {
  it('no aparece antes del domingo 29 y sí desde ese día', () => {
    expect(getCampaign(at('2026-11-25T15:00:00Z'), '').teaser).toBe(false);
    expect(getCampaign(at('2026-11-29T03:59:59Z'), '').teaser).toBe(false);
    expect(getCampaign(at('2026-11-29T04:00:00Z'), '').key).toBe('bf');
    expect(getCampaign(at('2026-11-30T04:00:00Z'), '').teaser).toBe(false);
    expect(getCampaign(at('2026-11-26T15:00:00Z'), 'before').teaser).toBe(true);
  });
});

describe('Black Friday', () => {
  it('va del jueves 26 al domingo 29 con 15% parejo', () => {
    const bf = getCampaign(at('2026-11-26T15:00:00Z'), '');
    expect([bf.key, bf.live, bf.selfPercent, bf.assistedPercent]).toEqual(['bf', true, 15, 15]);
    expect(getCampaign(at('2026-11-30T03:59:59Z'), '').key).toBe('bf');
    expect(getCampaign(at('2026-11-26T03:59:59Z'), '').key).toBe('cm');
  });
  it('el lunes 30 pasa a Cyber Monday', () => {
    const cm = getCampaign(at('2026-11-30T04:00:00Z'), '');
    expect([cm.key, cm.live, cm.selfPercent, cm.assistedPercent]).toEqual(['cm', true, 20, 15]);
  });
});

describe('applyPercent', () => {
  it('descuenta y redondea a centavos', () => {
    expect(applyPercent(330, 20)).toBe(264);
    expect(applyPercent(84, 15)).toBe(71.4);
    expect(applyPercent(105, 20)).toBe(84);
  });
});

describe('tema del PDF de cotización', () => {
  it('Black Friday hasta el domingo 29 a medianoche de Bolivia', async () => {
    const { getPdfCampaign } = await import('./cyberMonday');
    expect(getPdfCampaign(Date.parse('2026-11-29T23:59:00-04:00'))).toBe('bf');
    expect(getPdfCampaign(Date.parse('2026-11-30T00:00:00-04:00'))).toBe('cm');
  });
  it('Cyber Monday hasta el jueves 3 a medianoche, luego sin tema', async () => {
    const { getPdfCampaign } = await import('./cyberMonday');
    expect(getPdfCampaign(Date.parse('2026-12-03T23:59:00-04:00'))).toBe('cm');
    expect(getPdfCampaign(Date.parse('2026-12-04T00:00:00-04:00'))).toBe(null);
    expect(getPdfCampaign(Date.parse('2026-11-25T12:00:00-04:00'))).toBe(null);
  });
});

describe('Navidad y Año Nuevo', () => {
  it('semana activa por fecha, hora de Bolivia', async () => {
    const { getHolidays } = await import('./holidays');
    const at = (iso) => getHolidays(Date.parse(iso), { override: '' });
    expect(at('2026-12-13T23:59:00-04:00')).toBe(null);
    expect(at('2026-12-14T00:00:00-04:00').index).toBe(0);
    expect(at('2026-12-20T23:59:00-04:00').index).toBe(0);
    expect(at('2026-12-21T00:00:00-04:00').index).toBe(1);
    expect(at('2026-12-31T12:00:00-04:00').index).toBe(2);
    expect(at('2027-01-10T23:59:00-04:00').index).toBe(3);
    expect(at('2027-01-11T00:00:00-04:00')).toBe(null);
  });
  it('los gráficos navideños se quedan hasta el 25', async () => {
    const { getHolidays } = await import('./holidays');
    expect(getHolidays(Date.parse('2026-12-25T23:00:00-04:00'), { override: '' }).christmas).toBe(true);
    expect(getHolidays(Date.parse('2026-12-26T00:00:00-04:00'), { override: '' }).christmas).toBe(false);
  });
  it('el PDF usa el tema de fiestas en esas fechas', async () => {
    const { getPdfCampaign } = await import('./cyberMonday');
    expect(getPdfCampaign(Date.parse('2026-12-13T23:59:00-04:00'))).toBe(null);
    expect(getPdfCampaign(Date.parse('2026-12-14T00:00:00-04:00'))).toBe('fiestas');
    expect(getPdfCampaign(Date.parse('2026-12-25T23:59:00-04:00'))).toBe('fiestas');
    // Del 26 al 30 la franja anuncia el 20 % de Año Nuevo.
    expect(getPdfCampaign(Date.parse('2026-12-26T00:00:00-04:00'))).toBe('anio20');
    expect(getPdfCampaign(Date.parse('2026-12-30T23:59:00-04:00'))).toBe('anio20');
    expect(getPdfCampaign(Date.parse('2026-12-31T00:00:00-04:00'))).toBe('anio');
    expect(getPdfCampaign(Date.parse('2027-01-10T23:59:00-04:00'))).toBe('anio');
    expect(getPdfCampaign(Date.parse('2027-01-11T00:00:00-04:00'))).toBe(null);
  });
});

describe('Navidad: 15% en todos los productos', () => {
  const nav = (iso) => getCampaign(Date.parse(iso), '');
  it('vale del domingo 20 al miércoles 23 inclusive, hora de Bolivia', () => {
    expect(nav('2026-12-19T23:59:59-04:00').live).toBe(false);
    expect(nav('2026-12-20T00:00:00-04:00').key).toBe('nav');
    expect(nav('2026-12-23T23:59:59-04:00').key).toBe('nav');
    expect(nav('2026-12-24T00:00:00-04:00').live).toBe(false);
  });
  it('15% parejo, aplicado por el servidor, y reemplaza al regalo', () => {
    const c = nav('2026-12-21T10:00:00-04:00');
    expect([c.live, c.selfPercent, c.assistedPercent, c.applied, c.replacesGift]).toEqual([true, 15, 15, true, true]);
    expect([c.title, c.datesLabel, c.until]).toEqual(['15% off en todos los productos', 'del 20 al 23 de diciembre', 'miércoles 23']);
  });
  it('se puede revisar fuera de fecha (?cyber=nav) y apagar (?cyber=off)', () => {
    expect(getCampaign(Date.parse('2026-11-01T12:00:00-04:00'), 'nav').key).toBe('nav');
    expect(getCampaign(Date.parse('2026-12-21T10:00:00-04:00'), 'off').live).toBe(false);
  });
  it('las mismas fechas que aplica el servidor', async () => {
    const { NAVIDAD } = await import('./cyberMonday');
    const { SITE_CAMPAIGNS } = await import('../../backend/lib/siteCampaign.js');
    const server = SITE_CAMPAIGNS.find((c) => c.key === 'nav');
    expect([server.startsAt, server.endsAt, server.percent]).toEqual([NAVIDAD.startsAt, NAVIDAD.endsAt, NAVIDAD.percent]);
  });
});

describe('Año Nuevo: 20 % en todo del 26 al 30 de diciembre', () => {
  const at = (iso) => getCampaign(Date.parse(iso), '');
  it('empieza el 26 a medianoche y termina al acabar el 30 (hora de Bolivia)', () => {
    expect(at('2026-12-25T23:59:59-04:00').live).toBe(false);
    expect(at('2026-12-26T00:00:00-04:00').key).toBe('anio');
    expect(at('2026-12-30T23:59:59-04:00').key).toBe('anio');
    expect(at('2026-12-31T00:00:00-04:00').live).toBe(false);
  });
  it('20 % solo armando el pedido en línea (con asesor, nada), aplicado por el servidor y sin regalo', () => {
    const c = at('2026-12-28T10:00:00-04:00');
    expect([c.live, c.selfPercent, c.assistedPercent, c.selfServeOnly, c.applied, c.replacesGift]).toEqual([true, 20, 0, true, true, true]);
    expect(c.detail).toBe('Del 26 al 30 de diciembre. Arma tu pedido aquí y envíalo. Sin compra mínima.');
    expect([c.title, c.datesLabel, c.until, c.weekTag]).toEqual(['20% off armando tu pedido aquí', 'del 26 al 30 de diciembre', 'miércoles 30', 'Año Nuevo']);
  });
  it('se puede revisar fuera de fecha (?cyber=anio)', () => {
    expect(getCampaign(Date.parse('2026-11-01T12:00:00-04:00'), 'anio').key).toBe('anio');
  });
  it('las mismas fechas que aplica el servidor', async () => {
    const { ANIO_NUEVO } = await import('./cyberMonday');
    const { SITE_CAMPAIGNS } = await import('../../backend/lib/siteCampaign.js');
    const server = SITE_CAMPAIGNS.find((c) => c.key === 'anio');
    expect([server.startsAt, server.endsAt, server.percent]).toEqual([ANIO_NUEVO.startsAt, ANIO_NUEVO.endsAt, 20]);
    expect(server.selfServeOnly).toBe(true);
  });
  it('Cotizar no la aplica: no está entre las campañas del equipo', async () => {
    const { LOCAL_QUOTE_CAMPAIGNS, activeQuoteCampaign } = await import('./quoteCampaign');
    expect(activeQuoteCampaign(Date.parse('2026-12-28T10:00:00-04:00'), LOCAL_QUOTE_CAMPAIGNS)).toBe(null);
  });
  it('al terminar, las dos ofertas quedan en el calendario', async () => {
    const { getEndedOffers, getEndedOffer } = await import('./cyberMonday');
    expect(getEndedOffers(Date.parse('2026-12-27T10:00:00-04:00'), '').map((o) => o.weekTag)).toEqual(['Navidad']);
    expect(getEndedOffers(Date.parse('2026-12-31T00:00:00-04:00'), '').map((o) => o.weekTag)).toEqual(['Navidad', 'Año Nuevo']);
    expect(getEndedOffer(Date.parse('2026-12-31T00:00:00-04:00'), '').dates).toBe('26 al 30 de diciembre');
  });
});

describe('campaña creada en la app, para el sitio', () => {
  const data = { key: 'camp-9', name: 'Semana del taller', percent: 12, starts_at: at('2027-03-01T04:00:00Z'), ends_at: at('2027-03-08T04:00:00Z'), dates_label: 'del 1 al 7 de marzo' };
  it('dice hasta el último día completo, no el siguiente', () => {
    const campaign = campaignFromServer(data);
    expect(campaign).toMatchObject({ live: true, selfPercent: 12, assistedPercent: 12, until: 'domingo 7', endsLabel: 'hasta el domingo 7 de marzo' });
    expect(campaign.title).toBe('12% off en todos los productos');
  });
  it('solo del sitio: no promete el descuento con asesor', () => {
    expect(campaignFromServer({ ...data, self_serve_only: true })).toMatchObject({ selfServeOnly: true, assistedPercent: 0, title: '12% off armando tu pedido aquí' });
  });
  it('sin campaña o con datos rotos no muestra nada', () => {
    for (const bad of [null, {}, { ...data, percent: 0 }, { ...data, ends_at: 'x' }]) expect(campaignFromServer(bad)).toBe(null);
  });
});
