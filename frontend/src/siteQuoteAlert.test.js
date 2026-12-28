import { describe, expect, it } from 'vitest';
import { alertText, freshQuotes, loadSeen, saveSeen, unseenQuotes } from './siteQuoteAlert';

const memory = () => { const data = {}; return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } }; };

describe('aviso de cotizaciones del sitio', () => {
  it('avisa solo de las que el vendedor no vio', () => {
    const pending = [{ id: 5, customer_name: 'Ana' }, { id: 6, customer_name: 'Luis' }];
    expect(unseenQuotes(pending, [5]).map((q) => q.id)).toEqual([6]);
    expect(unseenQuotes(pending, []).length).toBe(2);
    expect(unseenQuotes(null, [5])).toEqual([]);
  });
  it('suena solo por las que llegaron desde la consulta anterior', () => {
    expect(freshQuotes([{ id: 5 }, { id: 6 }], [5]).map((q) => q.id)).toEqual([6]);
    expect(freshQuotes([{ id: 5 }], [5])).toEqual([]);
  });
  it('recuerda las vistas por usuario y aguanta datos rotos', () => {
    const storage = memory();
    saveSeen(7, [1, 2, 2], storage);
    expect(loadSeen(7, storage)).toEqual([1, 2]);
    expect(loadSeen(8, storage)).toEqual([]);
    storage.setItem('site_quote_alert_seen_7', '{roto');
    expect(loadSeen(7, storage)).toEqual([]);
  });
  it('redacta el aviso para una o varias', () => {
    expect(alertText([{ id: 1, customer_name: 'Ana' }])).toBe('Ana hizo una cotización en el sitio y te fue asignada.');
    expect(alertText([{ id: 1 }, { id: 2 }])).toBe('2 cotizaciones del sitio te fueron asignadas y esperan respuesta.');
    expect(alertText([])).toBe('');
  });
});
