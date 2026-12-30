import { describe, expect, it } from 'vitest';
import { dayText, partName, partView, statusText, whenText } from './myCommissionRules';

describe('mi comisión', () => {
  const store = { orders: 'envio', percent: 5, base: 20000, base_label: 'envíos de Santa Cruz' };
  const sales = { orders: 'venta', percent: 5, base: 1000, base_label: 'sus ventas' };
  it('explica cada parte en palabras', () => {
    expect(partView(store).title).toBe('5% de los envíos de Santa Cruz');
    expect(partView(sales).title).toBe('5% de tus ventas');
    expect(partView(sales).sum).toMatch(/1[.,]?000,00 Bs × 5%/);
    // Un mes cerrado antes de guardar la cuenta, y un puesto sin comisión.
    expect(partView({ percent: null, source: 'Asesor de ventas (8%)' })).toEqual({ title: 'Asesor de ventas (8%)', sum: '' });
    expect([partName(store), partName(sales)]).toEqual(['Envíos', 'Ventas']);
  });
  it('dice cuándo cuenta solo lo que le toca', () => {
    expect(whenText([store])).toHaveLength(2);
    expect(whenText([store, sales])).toHaveLength(3);
    expect(whenText([{ orders: null, percent: 1, base_label: 'todas las ventas' }])[0]).toMatch(/se cobran/);
    expect(whenText([{ orders: null, percent: null, base_label: '' }])).toEqual([]);
  });
  it('estado del mes y fecha corta', () => {
    expect(statusText({ closed: true, closed_at: '2027-02-01T15:00:00Z' })).toMatch(/cerrado el .*Este monto ya no cambia/);
    expect(statusText({ closed: false }, true)).toMatch(/Hasta hoy/);
    expect(statusText({ closed: false }, false)).toMatch(/abierto/);
    expect([dayText('2027-01-09'), dayText('')]).toEqual(['9/1', '']);
  });
});
