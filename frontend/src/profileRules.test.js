import { describe, expect, it } from 'vitest';
import { birthParts, birthText, birthValue, initials, listText, missingData } from './profileRules';

describe('perfil', () => {
  it('fecha de nacimiento: completa, vacía o a medias', () => {
    expect(birthValue({ d: '5', m: '3', y: '1990' })).toBe('1990-03-05');
    expect(birthValue({ d: '31', m: '2', y: '1990' })).toBe('1990-02-28');
    expect(birthValue({ d: '', m: '', y: '' })).toBeNull();
    expect(birthValue({ d: '5', m: '3', y: '' })).toBeUndefined();
    expect(birthValue(birthParts('1990-03-05'))).toBe('1990-03-05');
    expect(birthText('1990-03-05')).toBe('5 de marzo de 1990');
    expect(birthText(null)).toBe('');
  });
  it('avisa lo que falta', () => {
    expect(listText(missingData({}))).toBe('tu QR de pago, tu celular, tu carnet y un contacto de emergencia');
    expect(missingData({ payment_qr_url: 'x', phone: '7', national_id: '1', emergency_contact_name: 'Ana', emergency_contact_phone: '7' })).toEqual([]);
  });
  it('iniciales', () => {
    expect([initials('Ana María Rojas'), initials('Ana'), initials('', 'luz@x.com'), initials()]).toEqual(['AR', 'AN', 'LU', '?']);
  });
});
