import { describe, expect, it } from 'vitest';
import { applyEdit, buildWrites, matchesSearch, matchesView, missingMins, stockLevel, STORES, storeOfCity } from './inventoryRules';

const product = {
  sku: 'X1', name: 'Tablero 61×95 Prueba',
  stock_cochabamba: 3, min_stock_cochabamba: 5, max_stock_cochabamba: 20,
  stock_santacruz: 30, min_stock_santacruz: 5, max_stock_santacruz: 20
};
const [cbba, scz] = STORES;

describe('inventoryRules', () => {
  it('nivel por almacén, con y sin cambios', () => {
    expect(stockLevel(product, cbba)).toBe('low');
    expect(stockLevel(product, scz)).toBe('over');
    expect(stockLevel(product, cbba, { X1: { stock_cochabamba: 0 } })).toBe('critical');
    expect(stockLevel({ ...product, min_stock_cochabamba: 0 }, cbba)).toBe('nomin');
  });

  it('las vistas cuentan lo guardado y solo los almacenes a la vista', () => {
    expect(matchesView(product, STORES, 'bajo')).toBe(true);
    expect(matchesView(product, [scz], 'bajo')).toBe(false);
    expect(matchesView(product, [scz], 'sobre')).toBe(true);
    // Sin stock y sin mínimo: está en las dos vistas.
    const blank = { sku: 'X2', stock_cochabamba: 0, min_stock_cochabamba: 0 };
    expect(matchesView(blank, [cbba], 'bajo')).toBe(true);
    expect(matchesView(blank, [cbba], 'sinmin')).toBe(true);
  });

  it('busca por código o nombre, sin importar tildes ni la ×', () => {
    expect(matchesSearch(product, '61x95 prue')).toBe(true);
    expect(matchesSearch(product, 'x1')).toBe(true);
    expect(matchesSearch(product, 'gancho')).toBe(false);
  });

  it('volver al valor guardado quita el cambio', () => {
    const once = applyEdit({}, product, 'stock_cochabamba', 9);
    expect(once).toEqual({ X1: { stock_cochabamba: 9 } });
    expect(applyEdit(once, product, 'stock_cochabamba', 3)).toEqual({});
  });

  it('el stock se guarda solo donde cambió; el mín/máx viaja completo', () => {
    const edits = { X1: { stock_santacruz: 12, min_stock_cochabamba: 6 } };
    const writes = buildWrites([product], edits, STORES);
    expect(writes.map((w) => w.path)).toEqual(['/api/products/X1/stock', '/api/products/X1/min-stock']);
    expect(writes[0].body).toEqual({ store_location: 'Santa Cruz', new_stock: 12 });
    expect(writes[1].body).toEqual({ min_stock_cochabamba: 6, max_stock_cochabamba: 20, min_stock_santacruz: 5, max_stock_santacruz: 20 });
    expect(buildWrites([product], edits, [cbba])).toHaveLength(1);
  });

  it('pide el mínimo que falta solo si se tocó el mín/máx', () => {
    const noMin = { ...product, min_stock_santacruz: 0 };
    expect(missingMins([noMin], { X1: { stock_cochabamba: 9 } }, STORES)).toEqual([]);
    expect(missingMins([noMin], { X1: { min_stock_cochabamba: 9 } }, STORES)).toMatchObject([{ sku: 'X1', field: 'min_stock_santacruz' }]);
  });

  it('ciudad del usuario', () => {
    expect(storeOfCity(' Santa Cruz ')).toBe(scz);
    expect(storeOfCity('La Paz')).toBeNull();
  });
});
