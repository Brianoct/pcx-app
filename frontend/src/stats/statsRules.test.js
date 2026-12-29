import { describe, expect, it } from 'vitest';
import { compareText, cumulative, daysInMonth, marginTone, monthName, monthOptions, periodText, productView, readParams, shiftMonth, unitChange } from './statsRules';

describe('periodo', () => {
  it('lee la dirección y no acepta meses futuros ni inventados', () => {
    expect(readParams(new URLSearchParams('mes=2026-04&periodo=3'), '2026-05')).toEqual({ month: '2026-04', months: 3 });
    expect(readParams(new URLSearchParams('mes=2026-09&periodo=5'), '2026-05')).toEqual({ month: '2026-05', months: 1 });
    expect(readParams(new URLSearchParams('mes=2026-13'), '2026-05').month).toBe('2026-05');
  });
  it('pasa de año y nombra los meses', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(monthName('2025-12')).toBe('diciembre 2025');
    expect(monthName('2025-12', true)).toBe('dic');
    expect(monthOptions('2024-02')).toEqual(['2024-02', '2024-01']);
    expect(daysInMonth('2026-02-01')).toBe(28);
  });
  it('dice con qué compara', () => {
    const now = { months: 1, in_progress: true, until: '2026-05-15', prev_from: '2026-04-01', prev_until: '2026-04-15' };
    expect(compareText(now)).toBe('abril a esta altura');
    expect(periodText(now)).toBe('Hasta hoy, 15 de mayo. Comparado con el 1 de abril al 15 de abril.');
    expect(periodText({ ...now, months: 12, prev_from: '2025-01-01', prev_until: '2025-05-15' })).toMatch('al 15 de mayo de 2025.');
    expect(periodText({ ...now, in_progress: false })).toBe('Comparado con abril.');
  });
  it('la curva se corta hoy', () => {
    expect(cumulative([{ day: '2026-05-01', sales: 10 }, { day: '2026-05-03', sales: 5 }], '2026-05-01', 31, '2026-05-03')).toEqual([10, 10, 15]);
  });
});

describe('productos', () => {
  const rows = [
    { name: 'B', units: 5, revenue: 100, profit: 10, margin_pct: 10, direct_cost: 1 },
    { name: 'A', units: 9, revenue: 50, profit: null, margin_pct: null, direct_cost: null },
    { name: 'C', units: 0, revenue: 0, profit: null, margin_pct: null, direct_cost: 4 }
  ];
  const names = (view) => productView(rows, view).map((row) => row.name).join('');
  it('cada vista muestra lo suyo', () => {
    expect([names('ganancia'), names('vendidos'), names('margen'), names('sincosto'), names('catalogo')]).toEqual(['B', 'AB', 'B', 'A', 'ABC']);
  });
  it('tono y cambio', () => {
    expect([marginTone(null), marginTone(5), marginTone(30), marginTone(45)]).toEqual(['', 'is-low', '', 'is-good']);
    expect([unitChange(5, 2), unitChange(2, 5), unitChange(3, 3)]).toEqual(['+3', '−3', '']);
  });
});
