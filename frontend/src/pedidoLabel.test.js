import { describe, expect, it } from 'vitest';
import { labelData, labelPdf, labelPrintHtml, labelSvg, layoutLabel } from './pedidoLabel';

const quote = (patch = {}) => ({ id: 1234, customer_name: 'Cliente Prueba', customer_phone: '70000000', ciudad: 'Santa Cruz de la Sierra', department: 'Santa Cruz', store_location: 'Santa Cruz', ...patch });
const texts = (q, options) => layoutLabel(labelData(q, 'https://pcxind.com'), options).ops.filter((op) => op.type === 'text');
const inside = (op) => {
  const left = { left: op.x, center: op.x - op.width / 2, right: op.x - op.width }[op.align];
  return left >= 2 && left + op.width <= 68;
};

describe('etiqueta de envío', () => {
  it('la ciudad larga sale completa, con el departamento aparte', () => {
    const all = texts(quote());
    expect(all.map((op) => op.text)).toEqual(['#1234', 'Cliente Prueba', '70000000', 'SANTA CRUZ DE LA SIERRA', 'SANTA CRUZ', 'BULTO 1/1', 'Remite: PCX Santa Cruz - 69618264']);
    expect(all.every(inside)).toBe(true);
  });
  it('ningún municipio largo se corta ni se sale', () => {
    for (const ciudad of ['San Ignacio de Velasco', 'Villa Libertad Licoma', 'San Antonio de Esmoruco', 'Santiago de Huari', 'Concepción de Yotala Mayor']) {
      const { cut, ops } = layoutLabel(labelData(quote({ ciudad })));
      expect(cut).toEqual([]);
      expect(ops.filter((op) => op.type === 'text').every(inside)).toBe(true);
    }
  });
  it('ciudad y departamento iguales salen una vez; el destinatario alternativo manda', () => {
    const all = texts(quote({ ciudad: 'Cochabamba', department: 'Cochabamba', alternative_name: 'Luz Vera', alternative_phone: '70000001' })).map((op) => op.text);
    expect(all.filter((t) => t === 'COCHABAMBA')).toHaveLength(1);
    expect(all).toContain('Luz Vera');
    expect(all).not.toContain('Cliente Prueba');
  });
  it('entrega solo si se sabe; bulto grande; nota en dos líneas', () => {
    const all = texts(quote({ ciudad: 'Uyuni', department: 'Potosí', shipping_notes: 'Frágil. Llamar al llegar y dejar con la portera del edificio.' }), { copy: 2, total: 3 });
    const list = all.map((op) => op.text);
    expect(list).toContain('ENVÍO');
    expect(list).toContain('BULTO 2/3');
    expect(list.filter((t) => 'Frágil. Llamar al llegar y dejar con la portera del edificio.'.includes(t))).toHaveLength(2);
    expect(all.every(inside)).toBe(true);
  });
  it('avisa cuando la nota no entra', () => {
    expect(layoutLabel(labelData(quote({ shipping_notes: 'palabra '.repeat(30) }))).cut).toEqual(['La nota']);
    expect(layoutLabel(labelData(quote({ shipping_notes: 'x'.repeat(200) }))).cut).toEqual(['La nota']);
  });
  it('una página por bulto y texto seguro', () => {
    const data = labelData(quote({ customer_name: '<b>Ana</b> 😀 & Co “SRL”' }), 'https://pcxind.com');
    expect(data.name).toBe('<b>Ana</b> & Co "SRL"');
    expect(labelSvg(layoutLabel(data).ops)).toContain('&lt;b&gt;Ana&lt;/b&gt; &amp; Co &quot;SRL&quot;');
    expect(labelPrintHtml(data, 3, null).match(/<svg/g)).toHaveLength(3);
    expect(labelPdf(data, 3, null).getNumberOfPages()).toBe(3);
  });
});
