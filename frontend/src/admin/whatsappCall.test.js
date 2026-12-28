import { describe, expect, it, vi } from 'vitest';
import { callClock, callPhaseLabel, parseCallLaunch, reduceCallEvent, waitForIce } from './whatsappCall';

describe('llamadas de WhatsApp: avisos del canal en vivo', () => {
  const ringing = { phase: 'incoming', callId: 7, conversationId: 3, name: 'Marco' };
  it('una llamada entrante suena solo si no hay otra en pantalla', () => {
    expect(reduceCallEvent(null, 'incoming', { call_id: 7, conversation_id: 3, name: 'Marco' })).toEqual({ do: 'ring', call: ringing });
    expect(reduceCallEvent(ringing, 'incoming', { call_id: 8 })).toEqual({ do: 'ignore' });
  });
  it('deja de sonar cuando otra persona la toma, pero no corta la que yo contesté', () => {
    expect(reduceCallEvent(ringing, 'claimed', { call_id: 7 })).toEqual({ do: 'dismiss' });
    expect(reduceCallEvent({ ...ringing, phase: 'connecting' }, 'claimed', { call_id: 7 })).toEqual({ do: 'ignore' });
    expect(reduceCallEvent(ringing, 'claimed', { call_id: 9 })).toEqual({ do: 'ignore' });
  });
  it('llamada que hice: respuesta de Meta, aceptada, rechazada y sin contestar', () => {
    const calling = { phase: 'calling', callId: 5 };
    expect(reduceCallEvent(calling, 'answer', { call_id: 5, sdp: 'v=0' })).toEqual({ do: 'apply_answer', callId: 5, sdp: 'v=0' });
    expect(reduceCallEvent(calling, 'status', { call_id: 5, status: 'accepted' })).toEqual({ do: 'activate' });
    expect(reduceCallEvent(calling, 'status', { call_id: 5, status: 'ringing' })).toEqual({ do: 'ignore' });
    expect(reduceCallEvent(calling, 'status', { call_id: 5, status: 'rejected' })).toEqual({ do: 'finish', note: 'El cliente rechazó la llamada.' });
    expect(reduceCallEvent(calling, 'ended', { call_id: 5, status: 'missed' })).toEqual({ do: 'finish', note: 'El cliente no contestó.' });
    expect(reduceCallEvent({ phase: 'active', callId: 5 }, 'ended', { call_id: 5, status: 'ended' })).toEqual({ do: 'finish', note: '' });
    expect(reduceCallEvent(calling, 'ended', { call_id: 6, status: 'ended' })).toEqual({ do: 'ignore' });
  });
  it('textos de la barra', () => {
    expect(callClock(151)).toBe('2:31');
    expect([callPhaseLabel('incoming'), callPhaseLabel('calling'), callPhaseLabel('active', 65)]).toEqual(['Llamada entrante', 'Llamando…', '1:05']);
  });
  it('espera a que el navegador reúna los datos de conexión, con tope', async () => {
    vi.useFakeTimers();
    const listeners = new Set();
    const pc = { iceGatheringState: 'gathering', addEventListener: (_n, fn) => listeners.add(fn), removeEventListener: (_n, fn) => listeners.delete(fn) };
    let done = false;
    waitForIce(pc, 2500).then(() => { done = true; });
    pc.iceGatheringState = 'complete'; listeners.forEach((fn) => fn());
    await vi.advanceTimersByTimeAsync(0);
    expect([done, listeners.size]).toEqual([true, 0]);
    let capped = false;
    waitForIce({ ...pc, iceGatheringState: 'gathering' }, 2500).then(() => { capped = true; });
    await vi.advanceTimersByTimeAsync(2500);
    expect(capped).toBe(true);
    vi.useRealTimers();
  });
  it('abrir la bandeja desde el aviso de una llamada', () => {
    expect(parseCallLaunch('#/whatsapp?call=7&answer=1')).toEqual({ callId: 7, answer: true });
    expect(parseCallLaunch('#/whatsapp?call=7')).toEqual({ callId: 7, answer: false });
    expect(parseCallLaunch('#/whatsapp')).toBeNull();
    expect(parseCallLaunch('#/whatsapp?call=abc&answer=1')).toBeNull();
    expect(parseCallLaunch('')).toBeNull();
  });
});
