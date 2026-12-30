import { describe, expect, it } from 'vitest';
import { PAGE_NAV, SITE_NAV, applyMessage, mapUrl, phoneText, requirementLines } from './siteNav';

describe('páginas públicas', () => {
  it('desde cualquier página hay camino a la compra, a Contacto y a Trabaja con nosotros', () => {
    for (const nav of [SITE_NAV, PAGE_NAV]) expect(nav.map((link) => link.target || link.to)).toEqual(expect.arrayContaining(['cotizar', 'accesorios', '/contacto', '/carreras']));
    expect(PAGE_NAV.some((link) => link.target === 'testimonios')).toBe(false);
  });
  it('la postulación nombra el puesto y deja los datos listos para llenar', () => {
    expect(applyMessage({ title: 'Soldador', location: 'Cochabamba' })).toBe('Hola PCX, quiero postular al puesto de Soldador (Cochabamba).\n\nNombre: \nCiudad: \nExperiencia: ');
    expect(applyMessage()).toMatch(/^Hola PCX, quiero dejar mis datos/);
  });
  it('requisitos, teléfono y mapa', () => {
    expect(requirementLines('- Puntual\n\n• Con experiencia')).toEqual(['Puntual', 'Con experiencia']);
    expect(phoneText('59170000001')).toBe('+591 700 00001');
    expect(mapUrl({ maps: 'https://maps.example/x' })).toBe('https://maps.example/x');
    expect(mapUrl({ address: 'Calle 1', city: 'Cochabamba' })).toContain('Calle%201%2C%20Cochabamba');
  });
});
