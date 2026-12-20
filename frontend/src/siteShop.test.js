import { describe, expect, it } from 'vitest';
import {
  buildMessage, cartLine, cartLines, cartTotals, colorOf, deliveryMode, deliveryNote, deliveryReady, deliveryText,
  displayName, emptyCart, giftProgress, groupBoards, loadCart, matchesSearch, newShopEnabled, parseSize, placeName,
  referenceSubtotal, saveCart, sizeLabel
} from './siteShop';

const items = [
  { sku: 'T9495N', name: 'Tablero 94x95 Negro', product_type: 'tablero', product_line: 'acero', price: 450, price_cf: 522 },
  { sku: 'T9495R', name: 'Tablero 94x95 Rojo', product_type: 'tablero', product_line: 'acero', price: 450, price_cf: 522 },
  { sku: 'T6195N', name: 'Tablero 61x95 Negro', product_type: 'tablero', product_line: 'acero', price: 330, price_cf: 383 },
  { sku: 'T4764B', name: 'Tablero 47x64 Blanco', product_type: 'tablero', product_line: 'armonia', price: 220, price_cf: 255 },
  { sku: 'G05C', name: 'Gancho 5cm Inox x12', product_type: 'accesorio', product_line: 'acero', price: 82, price_cf: 95 }
];
const memory = () => {
  const data = {};
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
};

describe('compra nueva del sitio', () => {
  it('lee medida y color del nombre del tablero', () => {
    expect(sizeLabel(parseSize('Tablero 94x95 Negro'))).toBe('94 × 95 cm');
    expect(colorOf('Tablero 61x95 Azul Petroleo')).toBe('Azul Petroleo');
    expect(displayName(items[0])).toBe('Tablero de 94 × 95 cm');
  });

  it('busca por medida escrita de varias formas y por código', () => {
    expect(matchesSearch(items[0], '94 × 95 cm')).toBe(true);
    expect(matchesSearch(items[0], '94x95')).toBe(true);
    expect(matchesSearch(items[0], 't9495n')).toBe(true);
    expect(matchesSearch(items[2], '94x95')).toBe(false);
  });

  it('agrupa los tableros por medida, del más grande al más chico, con sus colores', () => {
    const groups = groupBoards(items, 'acero');
    expect(groups).toHaveLength(2);
    expect(groups[0].variants.map((v) => v.sku)).toEqual(['T9495N', 'T9495R']);
    expect(groups[1].variants[0].sku).toBe('T6195N');
  });

  it('suma los dos totales y conoce la línea del pedido', () => {
    const lines = cartLines({ qty: { T9495N: 2, G05C: 1, YA_NO_EXISTE: 3 } }, items);
    expect(cartTotals(lines)).toEqual({ units: 3, sf: 982, cf: 1139 });
    expect(cartLine(lines)).toBe('acero');
  });

  it('guarda el pedido y lo descarta a los 7 días', () => {
    const storage = memory();
    const now = 1_800_000_000_000;
    saveCart(storage, { ...emptyCart(), qty: { T9495N: 2 }, invoice: 'cf' }, now);
    expect(loadCart(storage, now + 86400000)).toMatchObject({ qty: { T9495N: 2 }, invoice: 'cf' });
    expect(loadCart(storage, now + 8 * 86400000)).toEqual(emptyCart());
  });

  it('el mensaje de WhatsApp lleva códigos, factura y total', () => {
    const lines = cartLines({ qty: { T9495N: 1, G05C: 1 } }, items);
    const text = buildMessage({ lines, invoice: 'cf', promoNote: 'Regalo desde 800 Bs' });
    expect(text).toContain('Pedido CON factura');
    expect(text).toContain('(T9495N)');
    expect(text).toContain('Bs 617');
    expect(text).toContain('Regalo desde 800 Bs');
  });

  it('el mensaje lleva varios productos con su cantidad, la entrega y el subtotal sin envío', () => {
    const lines = cartLines({ qty: { T9495N: 2, G05C: 3 } }, items);
    const text = buildMessage({ lines, invoice: 'sf', city: 'La Paz', delivery: 'entrega' });
    expect(text).toContain('Pedido SIN factura');
    expect(text).toContain('• 2 × Tablero 94x95 Negro (T9495N): Bs 900');
    expect(text).toContain('• 3 × Gancho 5cm Inox x12 (G05C): Bs 246');
    expect(text).toContain('Entrega: envío a La Paz');
    expect(text).toContain('Subtotal referencial: Bs 1.146 (sin envío)');
    expect(text).toContain('¿Me confirman disponibilidad, el costo de envío y el total?');
    // Es un pedido de cotización: no afirma una compra ni un costo de envío.
    expect(text).not.toMatch(/confirmad|comprad|pagad|Bs (30|40|60|65)\b/i);
  });

  it('con recojo en tienda el mensaje no habla de envío', () => {
    const lines = cartLines({ qty: { T9495N: 1 } }, items);
    const text = buildMessage({ lines, invoice: 'cf', city: 'Cochabamba', delivery: 'recojo' });
    expect(text).toContain('Entrega: recojo en tienda en Cochabamba');
    expect(text).toContain('Subtotal referencial: Bs 522\n');
    expect(text).not.toContain('envío');
    expect(text).toContain('cuándo puedo recoger');
  });

  it('la entrega está completa con tienda de recojo o con ciudad de envío', () => {
    expect(deliveryReady({})).toBe(false);
    expect(deliveryReady({ delivery: 'recojo' })).toBe(false);
    expect(deliveryReady({ delivery: 'recojo', city: 'La Paz' })).toBe(false);
    expect(deliveryReady({ delivery: 'recojo', city: 'Santa Cruz' })).toBe(true);
    expect(deliveryReady({ delivery: 'entrega' })).toBe(false);
    expect(deliveryReady({ delivery: 'entrega', city: 'Cochabamba' })).toBe(true);
    // Un pedido guardado antes: ciudad con tienda sin forma de entrega no basta.
    expect(deliveryReady({ city: 'Cochabamba' })).toBe(false);
    expect(deliveryMode({ city: 'Oruro' })).toBe('entrega');
    expect(deliveryReady({ city: 'Oruro' })).toBe(true);
    expect(deliveryText({ city: 'Otra ciudad', delivery: 'entrega', place: ' Uyuni ' })).toBe('envío a Uyuni');
    expect(deliveryText({ city: 'Otra ciudad', delivery: 'entrega' })).toBe('envío a otra ciudad');
  });

  it('con «Otra ciudad» la entrega no está completa hasta nombrar el destino', () => {
    const other = { city: 'Otra ciudad', delivery: 'entrega' };
    expect(deliveryReady(other)).toBe(false);
    expect(deliveryReady({ ...other, place: '' })).toBe(false);
    expect(deliveryReady({ ...other, place: '   ' })).toBe(false);
    expect(deliveryReady({ ...other, place: ' \t\n ' })).toBe(false);
    // Un signo, un número o una sola letra no nombran un lugar.
    expect(deliveryReady({ ...other, place: '?' })).toBe(false);
    expect(deliveryReady({ ...other, place: '123' })).toBe(false);
    expect(deliveryReady({ ...other, place: 'x' })).toBe(false);
    // Un pedido guardado antes, sin forma de entrega, tampoco pasa sin nombre.
    expect(deliveryReady({ city: 'Otra ciudad' })).toBe(false);
    expect(deliveryReady({ ...other, place: 'Uyuni' })).toBe(true);
    expect(deliveryReady({ ...other, place: '  Villa   Tunari ' })).toBe(true);
    expect(deliveryReady({ city: 'Otra ciudad', place: 'Uyuni' })).toBe(true);
    expect(placeName('  Villa   Tunari ')).toBe('Villa Tunari');
    expect(placeName('Ñuflo de Chávez')).toBe('Ñuflo de Chávez');
    expect(placeName('   ')).toBe('');
  });

  it('el mensaje nombra el destino escrito y nunca queda en «otra ciudad» al enviarse', () => {
    const lines = cartLines({ qty: { T9495N: 1 } }, items);
    const text = buildMessage({ lines, invoice: 'sf', city: 'Otra ciudad', delivery: 'entrega', place: '  Villa   Tunari ' });
    expect(text).toContain('Entrega: envío a Villa Tunari\n');
    expect(text).not.toContain('otra ciudad');
    expect(text).toContain('Subtotal referencial: Bs 450 (sin envío)');
    // Las ciudades de la lista no dependen del nombre escrito.
    expect(deliveryReady({ city: 'La Paz', delivery: 'entrega', place: '' })).toBe(true);
    expect(buildMessage({ lines, invoice: 'sf', city: 'La Paz', delivery: 'entrega', place: 'Uyuni' })).toContain('Entrega: envío a La Paz');
  });

  it('el aviso de entrega da el rango conocido y nunca lo suma', () => {
    expect(deliveryNote({ city: 'La Paz', delivery: 'entrega' })).toContain('Bs 40 a 60 aprox.');
    expect(deliveryNote({ city: 'Santa Cruz', delivery: 'entrega' })).toContain('Bs 30 a 65');
    expect(deliveryNote({ city: 'Santa Cruz', delivery: 'recojo' })).not.toMatch(/Bs/);
    const totals = cartTotals(cartLines({ qty: { T9495N: 2, G05C: 1 } }, items));
    expect(referenceSubtotal(totals, 'sf')).toBe(982);
    expect(referenceSubtotal(totals, 'cf')).toBe(1139);
    expect(referenceSubtotal(totals, 'sf', 10)).toBe(883.8);
  });

  it('el avance del regalo se mide sin factura', () => {
    const gift = { mode: 'eleccion', min_total: 800, gifts: [{ sku: 'A', name: 'Riel', remaining: 5 }] };
    expect(giftProgress(gift, 450)).toMatchObject({ earned: false, missing: 350 });
    expect(giftProgress(gift, 800).earned).toBe(true);
    expect(giftProgress(null, 900)).toBeNull();
  });

  it('la compra nueva solo se ve con el enlace oculto y se recuerda en la visita', () => {
    const storage = memory();
    expect(newShopEnabled('', storage)).toBe(false);
    expect(newShopEnabled('?compra=nueva', storage)).toBe(true);
    expect(newShopEnabled('', storage)).toBe(true);
    expect(newShopEnabled('?compra=actual', storage)).toBe(false);
    expect(newShopEnabled('', storage)).toBe(false);
  });
});
