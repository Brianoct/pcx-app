import { describe, expect, it } from 'vitest';
import { checkNewPassword, firstName, loginError, parseAccounts, passwordMessage, withAccount, withoutAccount } from './loginRules';

describe('cuentas recordadas', () => {
  it('ignora lo dañado y nunca guarda más que nombre y correo', () => {
    expect(parseAccounts('no es json')).toEqual([]);
    expect(parseAccounts('{"a":1}')).toEqual([]);
    expect(parseAccounts('[{"email":" ANA@x.com ","name":"Ana","password":"1"},{"email":"sin arroba"},null]')).toEqual([{ email: 'ana@x.com', name: 'Ana' }]);
  });
  it('el último que entró va primero, sin repetir, hasta cinco', () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((n) => ({ email: `${n}@x.com`, name: n }));
    expect(withAccount(five, { email: 'C@x.com', display_name: 'Cata' }).map((r) => r.email)).toEqual(['c@x.com', 'a@x.com', 'b@x.com', 'd@x.com', 'e@x.com']);
    expect(withAccount(five, { email: 'f@x.com' })).toHaveLength(5);
    expect(withoutAccount(five, 'A@x.com')).toHaveLength(4);
  });
  it('saluda por el primer nombre o por el correo', () => {
    expect([firstName({ name: 'Ana María', email: 'z@x.com' }), firstName({ name: '', email: 'pedro@x.com' })]).toEqual(['Ana', 'pedro']);
  });
});

describe('mensajes', () => {
  it('distingue sin internet, servidor caído, lento y clave mala', () => {
    expect(loginError({ status: 401, message: 'Correo o contraseña incorrectos' })).toBe('Correo o contraseña incorrectos');
    expect(loginError({ status: 503, message: 'x' })).toMatch(/no responde/);
    expect(loginError({ code: 'TIMEOUT' })).toMatch(/tardó/);
    expect(loginError(new TypeError('Failed to fetch'))).toMatch(/conectar/);
    expect(loginError({ status: 401 }, false)).toMatch(/internet/);
  });
  it('la contraseña nueva no puede ser corta ni la temporal', () => {
    expect(checkNewPassword('12345', 'x')).toMatch(/6/);
    expect(checkNewPassword('Pcx12345', 'Pcx12345')).toMatch(/distinta/);
    expect(checkNewPassword('miclave9', 'Pcx12345')).toBe('');
  });
  it('arma el mensaje con el nombre y la contraseña', () => {
    expect(passwordMessage('Ana Pérez', 'Pcx10001')).toMatch(/^Hola Ana\. .*Pcx10001/);
  });
});
