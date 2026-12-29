import { describe, expect, it } from 'vitest';
import { buildAgenda, countdown, draftMessage, draftScript, dueTasks, dueText, keyDates, mondayOf, offerChips, promoConfig, promoDetail, promoForm, rangeText } from './marketingRules';

const today = '2027-01-13'; // miércoles
const c = (extra) => ({ id: 1, name: 'Orden en casa', kind: 'campana', phase: 'preparacion', start_date: '2027-02-08', end_date: '2027-02-14', tasks: [], promos: [], combos: [], ...extra });

describe('fechas', () => {
  it('calcula las fechas móviles', () => {
    const names = Object.fromEntries(keyDates('2027-01-01', '2027-12-31').map((k) => [k.name, k.date]));
    expect(names.Carnaval).toBe('2027-02-08');
    expect(names['Black Friday']).toBe('2027-11-26');
    expect(names['Cyber Monday']).toBe('2027-11-29');
    expect(keyDates('2026-11-01', '2026-12-01').map((k) => k.date)).toEqual(['2026-11-27', '2026-11-30']);
  });
  it('escribe rangos y cuenta regresiva', () => {
    expect(rangeText('2027-02-08', '2027-02-14')).toBe('8 al 14 feb');
    expect(rangeText('2027-01-28', '2027-02-03')).toBe('28 ene al 3 feb');
    expect(mondayOf(today)).toBe('2027-01-11');
    expect(countdown(c({}), today)).toBe('Empieza en 26 días');
    expect(countdown(c({ phase: 'en_curso', start_date: '2027-01-10', end_date: today }), today)).toBe('Último día');
    expect(countdown(c({ start_date: '2027-01-10', end_date: '2027-01-20' }), today)).toBe('Debía empezar el 10 ene');
  });
});

describe('agenda', () => {
  it('junta las semanas libres y marca la fecha ya cubierta', () => {
    const agenda = buildAgenda({ campaigns: [c({})], events: [{ id: 9, title: 'Fotos', event_date: '2027-01-15' }], today, weeks: 6 });
    expect(agenda.map((row) => [row.start, row.weeks, row.items.length])).toEqual([['2027-01-11', 1, 1], ['2027-01-18', 3, 0], ['2027-02-08', 1, 3], ['2027-02-15', 1, 0]]);
    const week = agenda[2].items;
    expect(week.filter((i) => i.type === 'fecha').every((i) => i.covered)).toBe(true);
  });
  it('lo que está en curso no se repite en la agenda', () => {
    const agenda = buildAgenda({ campaigns: [c({ phase: 'en_curso', start_date: '2027-01-10', end_date: '2027-01-24' })], today, weeks: 3 });
    expect(agenda.flatMap((row) => row.items)).toEqual([]);
    expect(agenda.map((row) => row.running)).toEqual(['Orden en casa', '']);
  });
  it('ordena las tareas que tocan ahora', () => {
    const list = [c({ tasks: [{ id: 1, area: 'ventas', due_date: '2027-01-20' }, { id: 2, area: 'ventas', due_date: '2027-01-10' }, { id: 3, area: 'almacen', due_date: today }, { id: 4, area: 'ventas', due_date: '2027-01-11', done: true }] })];
    expect(dueTasks(list, { area: 'ventas', today }).map((t) => t.id)).toEqual([2, 1]);
    expect(dueTasks(list, { today }).length).toBe(3);
    expect(dueText({ due_date: '2027-01-10' }, today)).toBe('Atrasada 3 días');
  });
});

describe('oferta', () => {
  const gift = { id: 4, tool: 'regalo', name: 'Kit', config: { gift_mode: 'eleccion', gift_items: [{ sku: 'a', name: 'Gancho', qty: 3 }, { sku: 'b', name: 'Repisa', qty: 1 }], min_total: 800, gift_limit: 20 } };
  it('va y vuelve del formulario sin perder nada', () => {
    const form = promoForm(gift);
    expect(form.gift_items).toEqual([{ sku: 'A', qty: 3 }, { sku: 'B', qty: 1 }]);
    expect(promoConfig(form)).toEqual({ min_total: 800, gift_mode: 'eleccion', gift_items: [{ sku: 'A', qty: 1 }, { sku: 'B', qty: 1 }], gift_limit: 20 });
    expect(promoConfig({ ...promoForm(), tool: 'cupon', discount_percent: '15' })).toEqual({ discount_percent: 15, validity_days: 30 });
  });
  it('la resume y la escribe para el vendedor y el cliente', () => {
    const full = c({ discount_percent: 15, discount_scope: 'todos', promos: [{ id: 2, tool: 'envio_gratis', name: 'Envío gratis', config: { min_total: 500 } }], combos: [{ id: 1, name: 'Taller', sf_price: 900 }] });
    expect(offerChips(full).map((chip) => chip.text)).toEqual(['15% en todo', 'Envío gratis', '1 combo']);
    expect(promoDetail(gift)).toBe('Uno a elegir: 3 × Gancho, Repisa, desde 800 Bs. Hay 20 de cada uno');
    expect(draftScript(full)).toContain('• 15% de descuento en todos los productos.');
    expect(draftScript(full)).toContain('ya sale aplicado');
    expect(draftMessage(full)).toContain('del 8 feb al domingo 14 de febrero');
  });
});
