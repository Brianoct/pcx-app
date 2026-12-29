import { describe, expect, it } from 'vitest';
import { ageText, rowUrgency, whatsappLink } from './historyRow';

const now = new Date('2026-12-29T12:00:00Z').getTime();
const ago = (hours) => new Date(now - hours * 3600000).toISOString();

describe('rowUrgency', () => {
  const at = (hours, opts = {}) => rowUrgency({ created_at: ago(hours) }, { pending: true, now, ...opts });
  it('nuevo hasta 24 h, atrasado hasta que vence', () => {
    expect(at(1)).toBe('new');
    expect(at(23.9)).toBe('new');
    expect(at(24)).toBe('late');
    expect(at(167)).toBe('late');
    expect(at(168)).toBe('');
  });
  it('sin vendedor sigue atrasado aunque haya vencido', () => {
    expect(at(400, { unassigned: true })).toBe('late');
  });
  it('sin color si no espera respuesta; la marca de revisión manda', () => {
    expect(at(48, { pending: false })).toBe('');
    expect(rowUrgency({ created_at: ago(48), review_flag_at: ago(1) }, { pending: true, now })).toBe('review');
    expect(rowUrgency({ created_at: null }, { pending: true, now: NaN })).toBe('');
  });
});

describe('ageText', () => {
  it('elige la unidad que se lee mejor', () => {
    expect([0, 0.5, 38, 72, 24 * 90].map((h) => ageText(ago(h), now))).toEqual(['recién llegó', 'hace 30 min', 'hace 38 h', 'hace 3 días', 'hace 3 meses']);
    expect(ageText(null, now)).toBe('');
    expect(ageText(ago(-2), now)).toBe('');
  });
});

describe('whatsappLink', () => {
  it('agrega 591 solo a números locales', () => {
    expect(whatsappLink('7172 6346')).toBe('https://wa.me/59171726346');
    expect(whatsappLink('59171726346')).toBe('https://wa.me/59171726346');
    expect(whatsappLink('+54 9 11 2345 6789')).toBe('https://wa.me/5491123456789');
    expect(whatsappLink('')).toBe(null);
  });
});
