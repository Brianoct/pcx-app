import { describe, expect, it } from 'vitest';
import { changeText, nextCampaign, productionOf, todayCards } from './homeRules';

describe('inicio', () => {
  it('muestra solo lo que el servidor manda', () => {
    expect(todayCards({ summary: null })).toEqual([]);
    const cards = todayCards({ summary: { orders: null, web: { count: 0 }, stock: null, whatsapp: null, followups: { count: 3, late: 1 } } });
    expect(cards.map((c) => [c.key, c.urgent, c.detail])).toEqual([['followups', true, '1 atrasado'], ['web', false, 'al día']]);
  });

  it('por cerrar: el líder ve las de todos y el vendedor las suyas', () => {
    const sales = { sales: { pending_count: 2, pending_stale: 0, pending_bs: 1500 }, team: { pending_count: 9, pending_stale: 4, pending_bs: 9000 } };
    const card = (scope) => todayCards({ summary: {}, sales: { ...sales, scope } })[0];
    expect([card('own').value, card('own').detail]).toEqual([2, '1.500 Bs']);
    expect([card('team').value, card('team').detail]).toEqual([9, '4 con 3 días o más']);
  });

  it('compara con el mes anterior solo si hubo ventas', () => {
    expect(changeText(150, 100, 'nov')).toBe('50% más que nov');
    expect(changeText(50, 100, 'nov')).toBe('50% menos que nov');
    expect(changeText(100, 100, 'nov')).toBe('igual que nov');
    expect(changeText(100, 0, 'nov')).toBe('');
  });

  it('producción por etapa en el orden de la planta', () => {
    const out = productionOf({ production: { active_cards: 4, por_recibir: 1 }, production_stages: [{ stage: 'recepcion', count: 1, stuck: 0 }, { stage: 'corte_laser', count: 3, stuck: 2 }] });
    expect(out.stages.map((s) => s.label)).toEqual(['Corte láser', 'Recepción']);
    expect(out.stuck).toBe(2);
    expect(productionOf({ production: null })).toBeNull();
  });

  it('el live de hoy va antes que una campaña en curso', () => {
    const list = [
      { id: 1, kind: 'campana', status: 'anunciada', start_date: '2026-12-01', end_date: '2027-01-05' },
      { id: 2, kind: 'live', status: 'anunciada', start_date: '2026-12-29', end_date: '2026-12-29' },
      { id: 3, kind: 'live', status: 'borrador', start_date: '2026-12-29', end_date: '2026-12-29' }
    ];
    expect(nextCampaign(list, '2026-12-29').id).toBe(2);
    expect(nextCampaign(list, '2026-12-30').id).toBe(1);
    expect(nextCampaign(list, '2027-02-01')).toBeNull();
  });
});

it('por recibir: lleva a Recepción a quien recibe, y a la planta a quien fabrica', () => {
  const card = (data) => todayCards(data).find((c) => c.key === 'receive');
  expect(card({ summary: { reception: { count: 2 } } })).toMatchObject({ value: 2, to: '/recepcion' });
  expect(card({ summary: { reception: { count: 0 } } })).toBeUndefined();
  expect(card({ summary: { reception: null }, production: { active: 3, receive: 1, stuck: 0 } })).toMatchObject({ value: 1, to: '/produccion-linea' });
});
