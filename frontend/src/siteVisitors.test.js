import { describe, expect, it } from 'vitest';
import { looksAutomated } from './siteVisitors';

describe('visitantes del sitio: etiqueta de tráfico automático', () => {
  it('marca un país con muchos visitantes sin origen, en computadora y sin avance', () => {
    expect(looksAutomated({ visitors: 40, direct: 40, desktop: 40, engaged: 0 })).toBe(true);
    expect(looksAutomated({ visitors: 40, direct: 34, desktop: 36, engaged: 2 })).toBe(true);
  });
  it('no marca clientes reales de otro país ni países con muy pocos visitantes', () => {
    expect(looksAutomated({ visitors: 6, direct: 0, desktop: 0, engaged: 2 })).toBe(false);
    expect(looksAutomated({ visitors: 40, direct: 40, desktop: 40, engaged: 6 })).toBe(false);
    expect(looksAutomated({ visitors: 40, direct: 40, desktop: 10, engaged: 0 })).toBe(false);
    expect(looksAutomated({ visitors: 3, direct: 3, desktop: 3, engaged: 0 })).toBe(false);
    expect(looksAutomated({})).toBe(false);
  });
});
