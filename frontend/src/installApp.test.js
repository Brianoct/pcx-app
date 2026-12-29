import { describe, expect, it } from 'vitest';
import { INSTALL_STEPS, installKind } from './installApp';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130 Mobile';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari';

describe('instalar la app', () => {
  it('ofrece según el equipo', () => {
    expect([installKind({ userAgent: ANDROID }), installKind({ userAgent: IPHONE }), installKind({ userAgent: 'Macintosh', touchMac: true })]).toEqual(['android', 'iphone', 'iphone']);
    expect([installKind({ userAgent: 'Windows' }), installKind({ userAgent: 'Windows', canPrompt: true })]).toEqual(['', 'other']);
    expect(INSTALL_STEPS.other).toBeUndefined();
  });
  it('calla si ya está instalada, salvo que el navegador la vuelva a ofrecer', () => {
    expect([installKind({ userAgent: ANDROID, standalone: true }), installKind({ userAgent: ANDROID, installed: true }), installKind({ userAgent: ANDROID, installed: true, canPrompt: true })]).toEqual(['', '', 'android']);
  });
});
