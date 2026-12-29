import { describe, expect, it } from 'vitest';
import {
  addDays, agoLabel, customerParams, filterChips, followUpInfo, followUpPresets, isDue, localPhone, NO_FILTERS,
  setFilter, setView, sortCustomers, viewsFor, waLink
} from './crmRules';

const summary = { total: 30, acero: 12, armonia: 5, reactivar: 4, segmento_sugeridos: 0 };
const TODAY = '2026-12-29';

describe('crmRules', () => {
  it('vista y filtros se juntan en la consulta', () => {
    const filters = { ...NO_FILTERS, stage: 'cotizado', city: ' Tarija ' };
    expect(customerParams({ view: 'acero', filters, search: ' ana ' })).toEqual({ search: 'ana', stage: 'cotizado', city: 'Tarija', line: 'acero' });
    expect(customerParams({ view: 'hoy' })).toEqual({ due: '1' });
  });

  it('un filtro que contradice la vista la reemplaza, y al revés', () => {
    const state = { view: 'acero', filters: NO_FILTERS };
    expect(setFilter(state, 'line', 'both')).toMatchObject({ view: 'todos', filters: { line: 'both' } });
    expect(setFilter(state, 'city', 'Oruro').view).toBe('acero');
    expect(setView({ view: 'todos', filters: { ...NO_FILTERS, line: 'both', city: 'Oruro' } }, 'acero').filters).toMatchObject({ line: '', city: 'Oruro' });
  });

  it('solo lectura no ve las vistas de trabajo; «por confirmar» solo si hay', () => {
    const keys = (options) => viewsFor({ summary, due: 3, ...options }).map((v) => v.key);
    expect(keys()).toEqual(['todos', 'hoy', 'reactivar', 'acero', 'armonia']);
    expect(keys({ readOnly: true })).toEqual(['todos', 'reactivar', 'acero', 'armonia']);
    expect(keys({ current: 'sugerido' })).toContain('sugerido');
    expect(viewsFor({ summary, due: 3 })[1].count).toBe(3);
  });

  it('cada filtro en uso tiene su etiqueta', () => {
    expect(filterChips(NO_FILTERS)).toEqual([]);
    expect(filterChips({ ...NO_FILTERS, line: 'none', segmento: 'hogar', origen: 'none' }).map((c) => c.label))
      .toEqual(['Compró: Todavía no compró', 'Casa o garaje', 'Origen sin dato']);
  });

  it('seguimiento: atrasado, hoy, mañana y fechas rápidas', () => {
    expect(followUpInfo(null, TODAY).kind).toBe('none');
    expect(followUpInfo('2026-12-27', TODAY)).toMatchObject({ kind: 'late' });
    expect(followUpInfo(TODAY, TODAY).label).toBe('Hoy');
    expect(followUpInfo('2026-12-30', TODAY).label).toBe('Mañana');
    expect(followUpPresets(TODAY).map((p) => p.day)).toEqual(['2026-12-30', '2027-01-01', '2027-01-05', '2027-01-28']);
    expect([isDue(TODAY, TODAY), isDue('2026-12-30', TODAY), isDue(null, TODAY)]).toEqual([true, false, false]);
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });

  it('«hoy» y «ayer» van con el día de Bolivia', () => {
    expect(agoLabel('2026-12-30T02:00:00Z', TODAY)).toBe('hoy');
    expect(agoLabel('2026-12-29T02:00:00Z', TODAY)).toBe('ayer');
  });

  it('el enlace de WhatsApp lleva el código de Bolivia y Cotizar no', () => {
    expect(waLink('700 00041')).toBe('https://wa.me/59170000041');
    expect(waLink('+591 70000041')).toBe('https://wa.me/59170000041');
    expect(waLink('')).toBe('');
    expect(localPhone('59170000041')).toBe('70000041');
  });

  it('ordena sin tocar la lista original', () => {
    const list = [{ name: 'B', total_spent: 5, follow_up_at: null }, { name: 'A', total_spent: 9, follow_up_at: '2026-12-01' }];
    expect(sortCustomers(list, 'gasto')[0].name).toBe('A');
    expect(sortCustomers(list, 'seguimiento')[0].name).toBe('A');
    expect(list[0].name).toBe('B');
  });
});
