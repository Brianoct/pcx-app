import { describe, expect, it } from 'vitest';
import { activeFilterChips, boliviaDay, inDateRange, matchesOrigin, matchesQuoteSearch, phoneDigits, rankQuoteSearch } from './quoteSearch';

const quotes = [
  { id: 1780, customer_name: 'Gustavo Alvestegui', customer_phone: '78881664', created_at: '2026-12-29T11:57:00Z', origen_detalle: 'sitio web · tiktok' },
  { id: 1500, customer_name: 'José Morales', customer_phone: '+591 717-80123', created_at: '2026-12-20T03:30:00Z', origen_detalle: 'tienda' },
  { id: 17, customer_name: 'Ana 1780 SRL', customer_phone: '60017801', created_at: '2026-12-01T15:00:00Z' }
];
const ids = (term, scope) => quotes.filter((q) => matchesQuoteSearch(q, term, scope)).map((q) => q.id);

describe('búsqueda de cotizaciones', () => {
  it('«N.º» encuentra solo la cotización con ese número exacto', () => {
    expect(ids('1780', 'id')).toEqual([1780]);
    expect(ids('#17', 'id')).toEqual([17]);
    expect(ids('178', 'id')).toEqual([]);
    expect(ids('gustavo', 'id')).toEqual([]);
  });
  it('«Teléfono» busca solo en el celular, con o sin 591, espacios o guiones', () => {
    expect(ids('1780', 'phone')).toEqual([1500, 17]);
    expect(ids('+591 71780123', 'phone')).toEqual([1500]);
    expect(ids('717 80-123', 'phone')).toEqual([1500]);
    expect(ids('ana', 'phone')).toEqual([]);
  });
  it('«Cliente» busca solo en el nombre, sin importar tildes', () => {
    expect(ids('jose', 'name')).toEqual([1500]);
    expect(ids('1780', 'name')).toEqual([17]);
  });
  it('«Todo» busca en los tres y «#» pide el número exacto', () => {
    expect(ids('1780', 'all')).toEqual([1780, 1500, 17]);
    expect(ids('#1780', 'all')).toEqual([1780]);
    expect(ids('n.º 1780')).toEqual([1780]);
    expect(ids('')).toEqual([1780, 1500, 17]);
  });
  it('en «Todo» la del número exacto va primero', () => {
    const found = [quotes[1], quotes[2], quotes[0]];
    expect(rankQuoteSearch(found, '1780', 'all').map((q) => q.id)).toEqual([1780, 1500, 17]);
    expect(rankQuoteSearch(found, 'ana', 'all')).toBe(found);
    expect(rankQuoteSearch(found, '1780', 'phone')).toBe(found);
  });
  it('quita el 591 solo cuando es prefijo de país', () => {
    expect(phoneDigits('+591 70000041')).toBe('70000041');
    expect(phoneDigits('59112345')).toBe('59112345');
  });
});

describe('filtros de fecha y origen', () => {
  it('usa el día de Bolivia', () => {
    expect(boliviaDay('2026-12-20T03:30:00Z')).toBe('2026-12-19');
    expect(inDateRange(quotes[1], '2026-12-19', '2026-12-19')).toBe(true);
    expect(inDateRange(quotes[1], '2026-12-20', '')).toBe(false);
    expect(inDateRange(quotes[0], '', '2026-12-28')).toBe(false);
    expect(inDateRange(quotes[0])).toBe(true);
  });
  it('separa sitio web de lo hecho por el equipo', () => {
    expect(quotes.filter((q) => matchesOrigin(q, 'sitio')).map((q) => q.id)).toEqual([1780]);
    expect(quotes.filter((q) => matchesOrigin(q, 'equipo')).map((q) => q.id)).toEqual([1500, 17]);
    expect(quotes.filter((q) => matchesOrigin(q, '')).length).toBe(3);
  });
  it('arma las etiquetas de los filtros en uso', () => {
    expect(activeFilterChips({})).toEqual([]);
    expect(activeFilterChips({ search: ' 1780 ', scope: 'id', vendor: 'Rocio', status: 'Pagado', origin: 'sitio', from: '2026-12-01', to: '2026-12-29', review: true }).map((c) => c.label))
      .toEqual(['N.º: 1780', 'Vendedor: Rocio', 'Estado: Pagado', 'Origen: Sitio web', 'Fechas: 01/12/26 a 29/12/26', 'Para revisar']);
    expect(activeFilterChips({ search: 'ana', from: '2026-12-05' }).map((c) => c.label)).toEqual(['Buscar: ana', 'Desde 05/12/26']);
  });
});
