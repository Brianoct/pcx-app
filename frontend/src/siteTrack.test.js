import { describe, expect, it } from 'vitest';
import { createHumanGate, detectSource, isAutomated } from './siteTrack';

const fakeTarget = () => {
  const listeners = new Map();
  return {
    listeners,
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name) => listeners.delete(name),
    fire: (name) => listeners.get(name)?.()
  };
};

describe('visitas del sitio: filtro suave de tráfico automático', () => {
  it('no cuenta un navegador que se declara automático', () => {
    expect(isAutomated({ webdriver: true })).toBe(true);
    expect(isAutomated({ webdriver: false })).toBe(false);
    expect(isAutomated({})).toBe(false);
  });

  it('la visita espera una señal de persona: un toque la confirma al instante', () => {
    const target = fakeTarget(); const doc = Object.assign(fakeTarget(), { visibilityState: 'visible' });
    const gate = createHumanGate({ target, doc, setTimer: () => {} });
    const counted = [];
    gate.whenHuman(() => counted.push('visit'));
    expect(counted).toEqual([]);
    target.fire('scroll');
    expect(counted).toEqual(['visit']);
    expect(target.listeners.size).toBe(0); // deja de escuchar
    gate.whenHuman(() => counted.push('otra'));
    expect(counted).toEqual(['visit', 'otra']);
  });

  it('quien solo lee también cuenta, pasados unos segundos con la página a la vista', () => {
    const target = fakeTarget(); const doc = Object.assign(fakeTarget(), { visibilityState: 'visible' });
    let timer = null;
    const gate = createHumanGate({ target, doc, setTimer: (fn) => { timer = fn; } });
    const counted = [];
    gate.whenHuman(() => counted.push('visit'));
    expect(gate.isHuman()).toBe(false);
    timer();
    expect(counted).toEqual(['visit']);
  });

  it('una página abierta en segundo plano no cuenta hasta que la miren', () => {
    const target = fakeTarget(); const doc = Object.assign(fakeTarget(), { visibilityState: 'hidden' });
    let timer = null;
    const gate = createHumanGate({ target, doc, setTimer: (fn) => { timer = fn; } });
    const counted = [];
    gate.whenHuman(() => counted.push('visit'));
    doc.fire('visibilitychange'); // antes del tiempo: todavía no
    timer();
    expect(counted).toEqual([]);
    doc.visibilityState = 'visible'; doc.fire('visibilitychange');
    expect(counted).toEqual(['visit']);
  });

  it('el origen se sigue detectando igual', () => {
    expect(detectSource('?ttclid=1', '')).toBe('tiktok');
    expect(detectSource('', '')).toBe('directo');
  });
});
