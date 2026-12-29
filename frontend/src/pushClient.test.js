import { describe, expect, it, vi } from 'vitest';
import { keyToBytes, withTimeout } from './pushClient';

describe('avisos: utilidades del navegador', () => {
  it('convierte la llave pública del servidor a bytes', () => {
    expect(Array.from(keyToBytes('AQID'))).toEqual([1, 2, 3]);
    expect(Array.from(keyToBytes('-_8'))).toEqual([251, 255]);
  });
  it('corta la espera si el navegador no responde', async () => {
    vi.useFakeTimers();
    const stuck = withTimeout(new Promise(() => {}), 20000, 'sin respuesta');
    const check = expect(stuck).rejects.toThrow('sin respuesta');
    await vi.advanceTimersByTimeAsync(20000);
    await check;
    vi.useRealTimers();
    await expect(withTimeout(Promise.resolve('ok'), 1000, 'x')).resolves.toBe('ok');
  });
});
