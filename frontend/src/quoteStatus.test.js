import { describe, expect, it } from 'vitest';
import { QUOTE_STATUS_OPTIONS, statusFilterOptions, statusOptionsFor, historyStatusOptions } from './quoteStatus';

describe('estados de cotización', () => {
  it('Confirmado no se ofrece', () => {
    expect(QUOTE_STATUS_OPTIONS).toEqual(['Cotizado', 'Pagado', 'Embalado', 'Enviado']);
    expect(statusOptionsFor('Pagado')).toEqual(QUOTE_STATUS_OPTIONS);
    expect(statusFilterOptions([{ status: 'Pagado' }])).toEqual(QUOTE_STATUS_OPTIONS);
  });
  it('una cotización antigua en Confirmado se ve y se puede filtrar', () => {
    expect(statusOptionsFor('Confirmado')).toEqual(['Confirmado', ...QUOTE_STATUS_OPTIONS]);
    expect(statusFilterOptions([{ status: 'Confirmado' }])).toContain('Confirmado');
  });
});

describe('historyStatusOptions', () => {
  it('embalar y enviar solo para quien puede saltar la lista o si ya está embalado', () => {
    expect(historyStatusOptions('Pagado', false)).toEqual(['Cotizado', 'Pagado']);
    expect(historyStatusOptions('Embalado', false)).toEqual(['Cotizado', 'Pagado', 'Embalado', 'Enviado']);
    expect(historyStatusOptions('Pagado', true)).toContain('Enviado');
  });
});
