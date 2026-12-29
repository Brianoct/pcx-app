import { describe, expect, it } from 'vitest';
import { phoneCheck, readablePhone, sitePhoneTag } from './sitePhone';

describe('celular de los pedidos del sitio', () => {
  it('etiqueta de Historial según el estado del número', () => {
    expect(sitePhoneTag({ phone_status: 'equivocado', status: 'Cotizado' }).text).toBe('Número equivocado');
    expect(sitePhoneTag({ phone_status: 'confirmado', status: 'Pagado' }).text).toBe('WhatsApp confirmado');
    expect(sitePhoneTag({ phone_status: 'sin_confirmar', status: 'Cotizado' }).text).toBe('WhatsApp sin confirmar');
    expect(sitePhoneTag({ phone_status: 'sin_confirmar', status: 'Pagado' })).toBe(null); // ya pagó: no hace falta
    expect(sitePhoneTag({ phone_status: null, status: 'Cotizado' })).toBe(null); // pedidos anteriores
    expect(sitePhoneTag({ phone_status: 'equivocado' }, false)).toBe(null);
  });
  it('muestra el número de forma legible', () => {
    expect(readablePhone('70000041')).toBe('7000 0041');
    expect(readablePhone('+591 700-00041')).toBe('7000 0041');
    expect(readablePhone('+54 9 11 5555 1234')).toBe('+54 9 11 5555 1234');
  });
  it('revisa el número sin bloquear', () => {
    expect(phoneCheck('7000')).toBe(null);
    expect(phoneCheck('70000041')).toMatchObject({ ok: true });
    expect(phoneCheck('+59160000041')).toMatchObject({ ok: true });
    expect(phoneCheck('7000004')).toMatchObject({ ok: false });
    expect(phoneCheck('40000041')).toMatchObject({ ok: false });
  });
});
