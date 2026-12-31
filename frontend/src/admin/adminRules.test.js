import { describe, expect, it } from 'vitest';
import { ADMIN_GROUPS, ADMIN_TABS, adminView, commissionRows, commissionSource, equipmentCost, equipmentPayload, accessWithSales, hasOwnAccess, jobLabel, secondRoleBody, secondRoleForm, turnRows, loginView, matchesText, materialPayload, nextToPay, productForm, productPayload } from './adminRules';

describe('secciones de Admin', () => {
  it('cada pestaña abre en su grupo, una sola vez', () => {
    expect(new Set(ADMIN_TABS.map((tab) => tab.key)).size).toBe(ADMIN_TABS.length);
    for (const group of ADMIN_GROUPS) {
      expect(adminView(group.key, '').tab).toBe(group.tabs[0]);
      for (const tab of group.tabs) expect(adminView(group.key, `?tab=${tab.key}`).tab).toBe(tab);
    }
  });
  it('los enlaces de antes llevan a su página y conservan lo demás', () => {
    expect(adminView(undefined, '').redirect).toBe('/admin/equipo?tab=usuarios');
    expect(adminView(undefined, '?tab=estructura&sku=T6195N').redirect).toBe('/admin/catalogo?tab=estructura&sku=T6195N');
    expect(adminView(undefined, '?tab=roles').redirect).toBe('/admin/equipo?tab=permisos');
    expect(adminView(undefined, '?tab=ventas_ia').redirect).toBe('/crm?ver=embudo');
    for (const old of ['pagos', 'incentivos']) expect(adminView(undefined, `?tab=${old}`).redirect).toBe('/admin/comisiones?tab=comisiones');
    // Una pestaña de otro grupo, o inventada, no deja la página en blanco.
    expect(adminView('equipo', '?tab=productos').redirect).toBe('/admin/catalogo?tab=productos');
    const fixed = adminView('ajustes', '?tab=inventada').redirect;
    expect(fixed).toBe('/admin/ajustes?tab=paneles');
    expect(adminView('ajustes', fixed.split('?')[1]).redirect).toBeUndefined();
  });
  it('comisiones: todos en una lista, de mayor a menor, también quien ya no está', () => {
    const data = { users: [
      { user_id: 1, display_name: 'Ana', commission: 300, base: 3000, percent: 10, base_label: 'sus ventas' },
      { user_id: 2, email: 'beto@x.com', commission: 0, source: 'Compensación por contrato' },
      { user_id: 9, display_name: 'Ex', commission: 450.5, source: 'Asesor de ventas (8%)' }
    ] };
    const rows = commissionRows(data, { users: [{ user_id: 1, commission: 120 }] }, [{ id: 1, payment_qr_url: '/qr.png' }, { id: 2 }]);
    expect(rows.map((row) => [row.name, row.amount, row.before])).toEqual([['Ex', 450.5, 0], ['Ana', 300, 120], ['beto', 0, 0]]);
    expect(rows[1].qr).toBe('/qr.png');
    expect(commissionSource(rows[1], (n) => `${n} Bs`)).toBe('10% de sus ventas (3000 Bs)');
    expect(commissionSource(rows[0], String)).toBe('Asesor de ventas (8%)');
    expect(commissionRows(null, null, null)).toEqual([]);
  });
  it('segundo puesto: dos partes en la comisión, permisos que suman y formulario', () => {
    const row = { base: 2000, percent: 5, base_label: 'envíos de Santa Cruz', second: { base: 1000, percent: 5, base_label: 'sus ventas' } };
    expect(commissionSource(row, (n) => `${n} Bs`)).toBe('5% de envíos de Santa Cruz (2000 Bs) + 5% de sus ventas (1000 Bs)');
    expect(jobLabel({ role: 'Almacen', second_role: 'Ventas' })).toBe('Almacén y Ventas');
    const main = { a: true, b: false, c: false };
    const both = accessWithSales(main, { a: true, b: true });
    expect(both).toEqual({ a: true, b: true, c: false });
    expect(accessWithSales(both, { a: true, b: true }, false, main)).toEqual(main);
    expect(secondRoleBody(secondRoleForm({}, '2027-01-10'))).toEqual({ second_role: null });
    expect(secondRoleBody({ ...secondRoleForm({}, '2027-01-10'), second: true })).toEqual({ second_role: 'Ventas', second_role_percent: 5, second_role_since: '2027-01-10' });
  });
  it('turnos: primero a quien le toca y luego quien lleva menos', () => {
    const turns = { next_user_id: 2, rows: [{ user_id: 1, customers: 4 }, { user_id: 2, customers: 1 }, { user_id: 3, customers: 1 }] };
    expect(turnRows(turns, [{ id: 1, display_name: 'Ana' }, { id: 2, display_name: 'Beto' }, { id: 3, email: 'caro@x.com' }]).map((row) => [row.name, row.customers, row.next]))
      .toEqual([['Beto', 1, true], ['caro', 1, false], ['Ana', 4, false]]);
    expect(turnRows(null, null)).toEqual([]);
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
