import { describe, expect, it } from 'vitest';
import {
  buildMessage, cartLine, cartLines, cartTotals, colorOf, deliveryMode, deliveryNote, deliveryReady, deliveryText,
  displayName, emptyCart, giftProgress, groupBoards, loadCart, localShip, matchesSearch, productsJsonLd, newShopEnabled, parseSize, placeName, promoBoard, promoCalendar, weekState,
  LINES, guideRowFits, inLine, lineLabel, lineSizeKeys, withoutLine,
  NOTE_MAX, clientNote, quotePayload, quoteSignature, referenceSubtotal, requestFor, saveCart, savedQuoteFor, sizeLabel, validName, validPhone
} from './siteShop';
import { matchesQuoteSearch } from './quoteSearch';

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

  it('la cotización se guarda con códigos y cantidades, sin precios, y pide nombre y celular', () => {
    const cart = { ...emptyCart(), qty: { T9495N: 2, G05C: 1 }, invoice: 'cf', city: 'Otra ciudad', place: ' Villa  Tunari ', delivery: 'entrega', name: '  Ana   Pérez ', phone: '+591 700-00000' };
    const request = requestFor(cart, () => 'clave-de-prueba-0001');
    expect(quotePayload(cart, request, 'Promo vista: X')).toEqual({
      request_key: 'clave-de-prueba-0001', customer_name: 'Ana Pérez', customer_phone: '+591 700-00000', venta_type: 'cf', delivery: 'entrega',
      city: 'Otra ciudad', place: 'Villa Tunari', items: [{ sku: 'T9495N', qty: 2 }, { sku: 'G05C', qty: 1 }], replaces: undefined, note: 'Promo vista: X'
    });
    expect([validName('Ana'), validName(' '), validName('12'), validPhone('70000000'), validPhone('123'), validPhone('7000x000'), validPhone('')]).toEqual([true, false, false, true, false, false, false]);
  });

  it('un reintento usa la misma clave; cualquier cambio pide guardar de nuevo con otra clave', () => {
    const cart = { ...emptyCart(), qty: { T9495N: 1 }, invoice: 'sf', city: 'La Paz', delivery: 'entrega', name: 'Ana', phone: '70000000' };
    let n = 0;
    const makeKey = () => `clave-${++n}`;
    const request = requestFor(cart, makeKey);
    expect(requestFor({ ...cart, request }, makeKey)).toBe(request);
    const saved = { ...cart, request, saved: { id: 7001, sig: request.sig, total: 450 } };
    expect(savedQuoteFor(saved)).toMatchObject({ id: 7001 });
    for (const change of [{ qty: { T9495N: 2 } }, { invoice: 'cf' }, { city: 'Oruro' }, { name: 'Ana P' }, { phone: '70000001' }, { delivery: 'recojo', city: 'Cochabamba' }]) {
      const edited = { ...saved, ...change };
      expect(savedQuoteFor(edited)).toBeNull();
      expect(requestFor(edited, makeKey).key).not.toBe(request.key);
      expect(quotePayload(edited, requestFor(edited, makeKey)).replaces).toBe(7001);
    }
    // Espacios de más no cambian la huella.
    expect(quoteSignature({ ...cart, name: ' Ana ', phone: '7000 0000' })).toBe(quoteSignature(cart));
  });

  it('la cotización guardada, su clave y los datos del cliente vuelven al recargar', () => {
    const storage = memory();
    const cart = { ...emptyCart(), qty: { T9495N: 1 }, invoice: 'sf', name: 'Ana', phone: '70000000', request: { key: 'k', sig: 's' }, saved: { id: 7001, sig: 's', total: 450 } };
    saveCart(storage, cart, 1_800_000_000_000);
    expect(loadCart(storage, 1_800_000_000_000 + 86400000)).toMatchObject({ name: 'Ana', phone: '70000000', request: { key: 'k', sig: 's' }, saved: { id: 7001, sig: 's', total: 450 } });
    expect(loadCart(storage, 1_800_000_000_000 + 8 * 86400000)).toEqual(emptyCart());
  });

  it('con la cotización guardada, el mensaje es un aviso con su número y no afirma un envío', () => {
    const lines = cartLines({ qty: { T9495N: 2 } }, items);
    const text = buildMessage({ intro: 'Hola PCX, quiero hacer este pedido:', lines, invoice: 'sf', city: 'La Paz', delivery: 'entrega', reference: 7001, name: ' Ana  Pérez ' });
    expect(text.startsWith('Hola PCX, guardé la cotización N.º 7001 en la web y quiero que la revisen.\nA nombre de: Ana Pérez\nPedido SIN factura')).toBe(true);
    expect(text).toContain('• 2 × Tablero 94x95 Negro (T9495N): Bs 900');
    expect(text).not.toMatch(/quiero hacer este pedido|confirmad|pagad|comprad/i);
  });

  it('la nota para ventas nunca pierde el regalo ni el descuento: solo se recorta el título de la promo, y se nota', () => {
    const essentials = ['Regalo elegido: Gancho de prueba (sin aplicar: ventas lo confirma)', 'Descuento web mostrado: 5% (Campaña), sin aplicar al total guardado'];
    expect(clientNote(essentials, 'Promo vista: Corta')).toBe(`${essentials.join('. ')}. Promo vista: Corta`);
    const long = clientNote(essentials, `Promo vista: ${'x'.repeat(900)}`);
    expect(long.length).toBe(NOTE_MAX); expect(long.startsWith(`${essentials.join('. ')}. Promo vista: xxx`)).toBe(true); expect(long.endsWith('…')).toBe(true);
    expect(clientNote([], '')).toBe(''); expect(clientNote(essentials, '')).toBe(essentials.join('. '));
    // quotePayload ya no recorta: el servidor rechaza una nota excedida en vez de cortarla.
    expect(quotePayload({ ...emptyCart(), qty: { T9495N: 1 } }, { key: 'k', sig: 's' }, long).note).toBe(long);
  });

  it('ventas encuentra la cotización por número, nombre o celular', () => {
    const quote = { id: 7001, customer_name: 'Ana Pérez', customer_phone: '+59170000000' };
    // Número exacto (con o sin prefijo), nombre, celular completo o una parte, y búsqueda vacía.
    for (const term of ['7001', '#7001', 'N.º 7001', 'n° 7001', 'ana', 'PÉREZ', '70000000', '7000 0000', '+591 700-00000', '700', '', '   ']) expect(matchesQuoteSearch(quote, term), term).toBe(true);
    // Otro número, otro nombre, y textos que no deben reducirse a sus cifras.
    for (const term of ['7002', '17001', '#700', 'n.º 700', '#12', 'luis', 'luis 7', 'ana 9', 'zz70000000', '#']) expect(matchesQuoteSearch(quote, term), term).toBe(false);
    // Una cotización sin nombre ni celular igual se encuentra por su número.
    expect([matchesQuoteSearch({ id: 5 }, '5'), matchesQuoteSearch({ id: 5 }, '#5'), matchesQuoteSearch({ id: 5 }, '55'), matchesQuoteSearch({ id: 5 }, 'x'), matchesQuoteSearch(null, '')]).toEqual([true, true, false, false, true]);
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

  it('la compra nueva se ve por defecto; ?compra=actual vuelve a la anterior y se recuerda en la visita', () => {
    const storage = memory();
    expect(newShopEnabled('', storage)).toBe(true);
    expect(newShopEnabled('?compra=actual', storage)).toBe(false);
    expect(newShopEnabled('', storage)).toBe(false);
    expect(newShopEnabled('?compra=nueva', storage)).toBe(true);
    expect(newShopEnabled('', storage)).toBe(true);
    expect(newShopEnabled('', null)).toBe(true);
    expect(newShopEnabled('?compra=actual', null)).toBe(false);
  });

  it('la línea se nombra con texto y al elegirla se ve lo suyo y lo que el catálogo no clasifica', () => {
    expect(LINES.map(lineLabel)).toEqual(['Acero — Taller y garaje', 'Armonía — Casa u oficina']);
    const acero = { sku: 'A', product_line: 'acero' };
    const armonia = { sku: 'B', product_line: 'armonia' };
    const sinLinea = { sku: 'C', product_line: '' };
    const lineaRara = { sku: 'D', product_line: 'otra' };
    expect([acero, armonia, sinLinea, lineaRara].filter((item) => inLine(item, 'acero')).map((item) => item.sku)).toEqual(['A', 'C', 'D']);
    expect([acero, armonia, sinLinea, lineaRara].filter((item) => inLine(item, 'armonia')).map((item) => item.sku)).toEqual(['B', 'C', 'D']);
    expect(inLine(armonia, '')).toBe(true);
    expect(withoutLine([acero, armonia, sinLinea, lineaRara]).map((item) => item.sku)).toEqual(['C', 'D']);
  });

  it('un tablero sin línea aparece en las dos líneas y no cuenta como medida de ninguna', () => {
    const mixed = [
      ...items,
      { sku: 'T4764B', name: 'Tablero 47x64 Blanco', product_type: 'tablero', product_line: 'armonia', price: 200, price_cf: 232 },
      { sku: 'T1099X', name: 'Tablero 10x99 Gris', product_type: 'tablero', product_line: '', price: 90, price_cf: 104 }
    ];
    expect(groupBoards(mixed, 'acero').map((group) => group.key)).toEqual(['94x95', '61x95', '10x99']);
    expect(groupBoards(mixed, 'armonia').map((group) => group.key)).toEqual(['47x64', '10x99']);
    expect(lineSizeKeys(mixed, 'acero')).toEqual(['94x95', '61x95']);
    expect(lineSizeKeys(mixed, 'armonia')).toEqual(['47x64']);
  });

  it('la guía de tamaños muestra solo las filas con medidas de la línea elegida', () => {
    expect(guideRowFits('1 tablero grande (94x95 cm) o 2 medianos (61x95 cm)', ['94x95', '61x95'])).toBe(true);
    expect(guideRowFits('1 tablero grande (94x95 cm) o 2 medianos (61x95 cm)', ['47x64'])).toBe(false);
    expect(guideRowFits('El tablero angosto (10 × 99 cm)', ['10x99'])).toBe(true);
    expect(guideRowFits('Consulta a un asesor', ['47x64'])).toBe(true);
    expect(guideRowFits('2 tableros grandes (94x95 cm)', [])).toBe(true);
    expect(guideRowFits('2 tableros grandes (94x95 cm)', null)).toBe(true);
  });
});

describe('Navidad: 15% en todos los productos', () => {
  const lines = cartLines({ qty: { T9495N: 2 } }, items);
  it('el mensaje dice que el descuento vale para todo, no solo por armar el pedido en la web', () => {
    const text = buildMessage({ lines, invoice: 'sf', percent: 15, promoName: 'Navidad', allProducts: true, reference: 77 });
    expect(text).toContain('Subtotal: Bs 900');
    expect(text).toContain('Navidad: 15% de descuento en todos los productos');
    expect(text).toContain('Subtotal referencial: Bs 765');
    expect(text).not.toContain('armado por mí');
  });
  it('Año Nuevo: el mensaje dice que el 20% es por el pedido armado en la web', () => {
    const text = buildMessage({ lines, invoice: 'sf', percent: 20, promoName: 'Año Nuevo', allProducts: false, reference: 78 });
    expect(text).toContain('Año Nuevo, pedido armado por mí en la web: 20% de descuento');
    expect(text).toContain('Subtotal referencial: Bs 720');
  });
  it('otras campañas conservan su texto', () => {
    expect(buildMessage({ lines, invoice: 'sf', percent: 20, promoName: 'Cyber Monday' })).toContain('Cyber Monday, pedido armado por mí en la web: 20% de descuento');
  });
  it('la cotización guardada recuerda el descuento que aplicó el servidor', () => {
    const store = { data: {}, getItem(k) { return this.data[k] || null; }, setItem(k, v) { this.data[k] = v; } };
    saveCart(store, { ...emptyCart(), qty: { T9495N: 1 }, saved: { id: 9, sig: 'x', total: 382.5, percent: 15 } });
    expect(loadCart(store).saved).toEqual({ id: 9, sig: 'x', total: 382.5, percent: 15, delivery: null });
  });
});

describe('entrega local con la ubicación del cliente', () => {
  const base = { ...emptyCart(), qty: { T9495N: 1 }, invoice: 'sf', delivery: 'entrega', city: 'Cochabamba', name: 'Ana', phone: '70000000' };
  const ship = { lat: -17.39, lng: -66.15, city: 'Cochabamba', fee: 25, km: 4.2 };

  it('solo vale para una entrega en la misma ciudad para la que se calculó', () => {
    expect(localShip({ ...base, ship })).toEqual(ship);
    expect(localShip({ ...base, ship, city: 'Santa Cruz' })).toBe(null);
    expect(localShip({ ...base, ship, delivery: 'recojo' })).toBe(null);
    expect(localShip({ ...base, ship, city: 'La Paz' })).toBe(null);
    expect(localShip(base)).toBe(null);
  });

  it('manda solo la ubicación al guardar y cambia la huella del pedido', () => {
    const request = { key: 'k', sig: 's' };
    expect(quotePayload({ ...base, ship }, request).gps).toEqual({ lat: -17.39, lng: -66.15 });
    expect(quotePayload(base, request).gps).toBeUndefined();
    expect(JSON.stringify(quotePayload({ ...base, ship }, request))).not.toContain('"fee"');
    expect(quoteSignature({ ...base, ship })).not.toBe(quoteSignature(base));
    // Sin ubicación la huella no cambia de forma: lo ya guardado sigue valiendo.
    expect(JSON.parse(quoteSignature(base))).toHaveLength(7);
  });

  it('la nota y el mensaje muestran el envío y el total con envío', () => {
    expect(deliveryNote({ ...base, ship })).toMatch(/Bs 25 según tu ubicación \(4.2 km\)\. Ya está sumado al total/);
    expect(deliveryNote(base)).toMatch(/Bs 30 a 65/);
    const lines = [{ sku: 'T9495N', qty: 1, sf: 450, cf: 522, item: { name: 'Tablero 94x95 Negro', product_line: 'acero' } }];
    const withFee = buildMessage({ lines, invoice: 'sf', city: 'Cochabamba', delivery: 'entrega', shipFee: 25 });
    expect(withFee).toContain('Envío local según mi ubicación: Bs 25');
    expect(withFee).toContain('Total con envío: Bs 475');
    expect(withFee).not.toContain('(sin envío)');
    expect(withFee).not.toContain('costo de envío');
    expect(buildMessage({ lines, invoice: 'sf', city: 'Cochabamba', delivery: 'entrega' })).toContain('(sin envío)');
  });

  it('la ubicación sobrevive a recargar la página y se descarta si está dañada', () => {
    const store = { data: {}, getItem(k) { return this.data[k] || null; }, setItem(k, v) { this.data[k] = v; } };
    saveCart(store, { ...base, ship });
    expect(loadCart(store).ship).toEqual(ship);
    saveCart(store, { ...base, ship: { lat: 'x', lng: 1, fee: 5, km: 1 } });
    expect(loadCart(store).ship).toBe(null);
  });
});

describe('calendario del modal de promos', () => {
  // La misma cartelera que arma el inicio (LandingPage) para una fecha.
  // `title`: la promo vigente fuera de la oferta (regalo o texto de Marketing).
  const boardAt = async (iso, title = 'Regalo con tu compra desde 500 Bs') => {
    const { getCampaign, getEndedOffer, getEndedOffers } = await import('./cyberMonday');
    const { getHolidays } = await import('./holidays');
    const now = Date.parse(iso);
    const campaign = getCampaign(now, '');
    const holiday = getHolidays(now, { override: '' });
    const offer = campaign.live && campaign.title ? campaign : null;
    return promoBoard({ holiday, offer, endedOffer: offer ? null : getEndedOffer(now, ''), pastOffers: getEndedOffers(now, ''), title: offer ? offer.title : title, detail: '' });
  };
  const content = { holidays: { weeks: [{ title: 'Regalo de la semana 1' }, { title: 'Promo de Navidad escrita' }] } };
  const cal = async (iso) => promoCalendar(await boardAt(iso), content).map((w) => [w.tag, w.state, w.dates]);
  const SEMANA1 = ['Semana 1', 'past', '14 al 20 de diciembre'];
  const ANIO = ['Año Nuevo', 'next', '28 de diciembre al 3 de enero'];
  const REYES = ['Reyes', 'next', '4 al 10 de enero'];
  const offerCal = [SEMANA1, ['Navidad', 'now', '20 al 23 de diciembre'], ANIO, REYES];
  const endedNavidad = ['Navidad', 'past', '20 al 23 de diciembre'];

  it('antes del 20, la semana 1 es la vigente y Navidad aún no se anuncia', async () => {
    expect((await cal('2026-12-19T23:59:59-04:00')).slice(0, 2)).toEqual([
      ['Semana 1', 'now', '14 al 20 de diciembre'], ['Navidad', 'next', '21 al 27 de diciembre']
    ]);
  });
  it('del 20 al 23 inclusive, el 15% es la promo de Navidad, con sus fechas y una sola vez', async () => {
    for (const iso of ['2026-12-20T00:00:00-04:00', '2026-12-20T23:59:59-04:00', '2026-12-21T00:00:00-04:00', '2026-12-23T23:59:59-04:00']) {
      const rows = await cal(iso);
      expect(rows).toEqual(offerCal);
      expect(rows.filter((row) => row[1] === 'now')).toHaveLength(1);
    }
  });
  it('del 24 al 25, Navidad figura terminada con sus fechas reales y la promo vigente va aparte', async () => {
    for (const iso of ['2026-12-24T00:00:00-04:00', '2026-12-25T12:00:00-04:00', '2026-12-25T23:59:59-04:00']) {
      const board = await boardAt(iso);
      const rows = promoCalendar(board, content);
      expect(rows.map((w) => [w.tag, w.state, w.dates])).toEqual([SEMANA1, endedNavidad, ['', 'now', 'Hasta el domingo 27'], ANIO, REYES]);
      // La casilla terminada nombra la oferta real, no el texto de la semana ni el regalo.
      expect(rows[1].written).toBe('15% off en todos los productos');
      expect(rows.some((w) => w.dates === '21 al 27 de diciembre')).toBe(false);
      // Los puntos y las etiquetas de la cartelera tampoco marcan Navidad como vigente.
      expect(board.weeks.map((_, i) => weekState(board, i))).toEqual(['past', 'past', 'next', 'next']);
    }
  });
  it('del 24 al 25 sin regalo ni texto: solo el calendario, sin casilla vigente ni promo inventada', async () => {
    for (const iso of ['2026-12-24T00:00:00-04:00', '2026-12-25T23:59:59-04:00']) {
      const board = await boardAt(iso, '');
      expect([board.idle, board.title, board.teaser]).toEqual([true, '', 'La promo de Año Nuevo se anuncia el lunes 28']);
      expect(promoCalendar(board, content).map((w) => [w.tag, w.state, w.dates])).toEqual([SEMANA1, endedNavidad, ANIO, REYES]);
    }
    // Fuera de esa semana, sin promo no hay cartelera (como antes).
    expect(await boardAt('2026-12-19T12:00:00-04:00', '')).toBe(null);
    expect(await boardAt('2027-01-05T00:00:00-04:00', '')).toBe(null);
  });
  it('del 26 al 30, el 20% ocupa la casilla de Año Nuevo con sus fechas y Navidad sigue terminada', async () => {
    for (const iso of ['2026-12-26T00:00:00-04:00', '2026-12-30T23:59:59-04:00']) {
      expect(await cal(iso)).toEqual([SEMANA1, endedNavidad, ['Año Nuevo', 'now', '26 al 30 de diciembre'], REYES]);
    }
  });
  it('desde el 31, las dos ofertas quedan terminadas con sus fechas reales', async () => {
    const endedAnio = ['Año Nuevo', 'past', '26 al 30 de diciembre'];
    expect(await cal('2026-12-31T00:00:00-04:00')).toEqual([SEMANA1, endedNavidad, endedAnio, ['', 'now', 'Hasta el domingo 3 de enero'], REYES]);
    expect(await cal('2027-01-10T23:59:59-04:00')).toEqual([SEMANA1, endedNavidad, endedAnio, ['Reyes', 'now', '4 al 10 de enero']]);
  });
  it('la oferta terminada se informa desde el 24 a las 00:00, hora de Bolivia', async () => {
    const { getEndedOffer } = await import('./cyberMonday');
    expect(getEndedOffer(Date.parse('2026-12-23T23:59:59-04:00'), '')).toBe(null);
    expect(getEndedOffer(Date.parse('2026-12-24T00:00:00-04:00'), '')).toEqual({ weekTag: 'Navidad', dates: '20 al 23 de diciembre', title: '15% off en todos los productos' });
    expect(getEndedOffer(Date.parse('2026-12-25T00:00:00-04:00'), 'off')).toBe(null);
  });
  it('conserva lo que se escribió para las otras semanas', async () => {
    expect(promoCalendar(await boardAt('2026-12-21T10:00:00-04:00'), content)[0].written).toBe('Regalo de la semana 1');
    expect(promoCalendar(await boardAt('2026-12-25T10:00:00-04:00'), content)[0].written).toBe('Regalo de la semana 1');
    expect(promoCalendar({ title: 'x' })).toEqual([]);
  });
});

describe('datos estructurados de productos', () => {
  it('lista cada producto con precio en bolivianos y su enlace directo', () => {
    const data = productsJsonLd([
      { sku: 'T9495N', name: ' Tablero 94x95 Negro ', price: 450, image_url: '/img/a.jpg' },
      { sku: 'COMBO_1', name: 'Kit (Combo)', price: 600, is_combo: true },
      { sku: 'X', name: 'Sin precio', price: 0 }
    ], (url) => (url ? `https://api${url}` : ''));
    expect(data['@type']).toBe('ItemList');
    expect(data.itemListElement).toHaveLength(2);
    const first = data.itemListElement[0];
    expect(first.position).toBe(1);
    expect(first.item).toMatchObject({ '@type': 'Product', name: 'Tablero 94x95 Negro', sku: 'T9495N', image: 'https://api/img/a.jpg' });
    expect(first.item.offers).toMatchObject({ price: 450, priceCurrency: 'BOB', url: 'https://www.pcxind.com/?p=T9495N' });
    expect(data.itemListElement[1].item.image).toBeUndefined();
  });
});
