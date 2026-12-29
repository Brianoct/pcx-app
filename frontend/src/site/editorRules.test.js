import { describe, expect, it } from 'vitest';
import { HOLIDAYS_END } from '../holidays';
import { DEFAULT_HOME } from '../siteDefaults';
import { PARTS, changedParts, partStatus, publishProblem, sectionOf, setPath, setSection, visibleParts } from './editorRules';

const keys = (parts) => parts.map((part) => part.key);
const base = JSON.parse(JSON.stringify(DEFAULT_HOME));

describe('editor de Sitio web', () => {
  it('las fiestas se retiran solas cuando terminan', () => {
    expect(keys(visibleParts(HOLIDAYS_END - 1))).toContain('holidays');
    expect(keys(visibleParts(HOLIDAYS_END))).not.toContain('holidays');
  });
  it('dice qué partes cambiaron y no toca las demás', () => {
    const now = HOLIDAYS_END - 1;
    expect(changedParts(base, base, now)).toEqual([]);
    const draft = setPath(setSection(base, 'gallery', ['title'], 'Otro'), ['info', 0, 'a'], 'Sí');
    expect(keys(changedParts(draft, base, now))).toEqual(['gallery', 'info']);
    expect(sectionOf(base, 'gallery').title).not.toBe('Otro');
    // Tiendas vive dentro de otra sección y el horario aparte: es una sola parte.
    expect(keys(changedParts(setSection(base, 'facts', ['stores', 'items', 0, 'city'], 'Oruro'), base, now))).toEqual(['stores']);
    expect(keys(changedParts(setPath(base, ['holidays', 'acero_image'], '/x.jpg'), base, now))).toEqual(['quote']);
  });
  it('el orden de las claves de la base no cuenta como cambio, ni lo que el sitio ya no muestra', () => {
    const flip = (value) => (Array.isArray(value) ? value.map(flip) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, flip(item)])) : value);
    expect(changedParts(flip(base), base)).toEqual([]);
    expect(changedParts(setSection(base, 'hero', ['title'], 'Portada vieja'), base)).toEqual([]);
  });
  it('cada parte dice si el cliente la ve', () => {
    for (const part of PARTS) expect(partStatus(base, part.key).text).not.toBe('');
    const on = setSection(base, 'video', ['enabled'], true);
    expect(partStatus(on, 'video')).toMatchObject({ off: true, text: 'No se ve: falta el enlace' });
    expect(partStatus(setSection(on, 'video', ['url'], 'https://www.youtube.com/watch?v=abcdefghijk'), 'video').off).toBeUndefined();
    expect(partStatus(setSection(base, 'testimonials', ['enabled'], false), 'testimonials').text).toBe('Oculta');
  });
  it('no deja publicar un sitio al que no se puede escribir', () => {
    expect(publishProblem(base)).toBeNull();
    expect(publishProblem(setPath(base, ['whatsapp', 'number'], '70000000')).key).toBe('whatsapp');
    expect(publishProblem(setSection(base, 'facts', ['stores', 'items', 0, 'address'], ' ')).key).toBe('stores');
    expect(publishProblem(setSection(setSection(base, 'video', ['enabled'], true), 'video', ['url'], 'https://x.com/1')).key).toBe('video');
  });
});
