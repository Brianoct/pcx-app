import { describe, expect, it } from 'vitest';
import { ADMIN_TABS, adminTab, equipmentCost, equipmentPayload, hasOwnAccess, loginView, matchesText, materialPayload, movedTab, nextToPay, productForm, productPayload } from './adminRules';

describe('secciones de Admin', () => {
  it('los enlaces de antes siguen abriendo su sección', () => {
    expect(adminTab('')).toBe('usuarios');
    expect(adminTab('?tab=roles')).toBe('permisos');
    expect(adminTab('?tab=inventada')).toBe('usuarios');
    ['comisiones', 'pagos', 'productos', 'equipos', 'materiales', 'estructura', 'destinos', 'programas', 'paneles', 'accesos']
      .forEach((key) => expect(adminTab(`?tab=${key}`)).toBe(key));
    expect(movedTab('?tab=ventas_ia')).toBe('/crm?ver=embudo');
    expect(movedTab('?tab=productos')).toBeNull();
    expect(new Set(ADMIN_TABS.map((tab) => tab.key)).size).toBe(14);
  });
  it('busca sin tildes y por varias palabras', () => {
    const row = { name: 'Tablero Líder', sku: 'T1' };
    expect(matchesText(row, 'lider t1', ['name', 'sku'])).toBe(true);
    expect(matchesText(row, 'gancho', ['name', 'sku'])).toBe(false);
    expect(matchesText(row, '', ['name'])).toBe(true);
  });
  it('permisos propios: solo si difieren de los del puesto', () => {
    expect(hasOwnAccess({ a: true, b: false }, { a: true, b: false })).toBe(false);
    expect(hasOwnAccess({ a: true }, { a: true, b: true })).toBe(true);
  });
  it('accesos y pagos', () => {
    const logins = [{ success: true }, { success: false }, { success: true, is_new_device: true }];
    expect([loginView(logins, 'todos').length, loginView(logins, 'fallidos').length, loginView(logins, 'alerta').length]).toEqual([3, 1, 1]);
    const rows = [{ id: 1, amount: 9, qr: 'x' }, { id: 2, amount: 5, qr: '' }, { id: 3, amount: 2, qr: 'x' }, { id: 4, amount: 0, qr: 'x' }];
    expect(nextToPay(rows, 1).id).toBe(3);
    expect(nextToPay(rows, 3)).toBeNull();
  });
});

describe('catálogo', () => {
  it('equipo: costo por hora, y sin horas no hay costo', () => {
    expect(equipmentCost({ replacement_cost_bs: 1200, useful_life_months: 12, monthly_extra_cost_bs: 60, monthly_capacity_units: 160 }).perHour).toBe(1);
    expect(equipmentCost({ replacement_cost_bs: 1200 }).perHour).toBeNull();
    expect(equipmentPayload({ code: 'l1', name: 'Láser' })).toMatchObject({ code: 'L1', useful_life_months: null, monthly_capacity_units: null, usage_unit: 'horas' });
    expect(() => equipmentPayload({ code: 'L1', name: 'Láser', useful_life_months: '1.5' })).toThrow('meses enteros');
  });
  it('material: unidad obligatoria y merma hasta 100', () => {
    expect(() => materialPayload({ code: 'P', name: 'Plancha' })).toThrow('unidad');
    expect(() => materialPayload({ code: 'P', name: 'Plancha', unit_measure: 'kg', waste_pct: 120 })).toThrow('merma');
  });
  it('producto: abrir y guardar sin tocar nada no cambia los datos', () => {
    const row = { sku: 'A1', name: 'Gancho', description: null, sf: 54, cf: 63, product_line: null, product_type: 'accesorio', material: null };
    expect(productPayload(productForm(row))).toEqual({ name: 'Gancho', description: '', sf: 54, cf: 63, product_line: null, product_type: 'accesorio', material: null });
    expect(productForm()).toMatchObject({ product_line: 'acero', material: 'metal' });
  });
});
