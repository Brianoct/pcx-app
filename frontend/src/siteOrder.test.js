import { describe, expect, it } from 'vitest';
import {
  addAnotherBoard, addBoardBack, colorInfo, currentBoard, currentLine, familyTitle, groupAccessories, itemTitle, matchBoardColor, needsFor, orderMissing, orderQty, orderSummary, orderedAccessories,
  pickBoard, placesFor, setItemQty, shownVariant, stashedUnits, suggestedBoard, switchLine, tidyCart
} from './siteOrder';
import { cartLines, cartTotals, emptyCart, formatBs, loadCart, quotePayload, requestFor, saveCart, savedQuoteFor } from './siteShop';

const board = (sku, name, price, cf, line = 'acero') => ({ sku, name, price, price_cf: cf, product_type: 'tablero', product_line: line });
const extra = (sku, name, price, cf, line = 'acero') => ({ sku, name, price, price_cf: cf, product_type: 'accesorio', product_line: line });
const items = [
  board('T9495N', 'Tablero 94x95 Negro', 450, 522), board('T9495R', 'Tablero 94x95 Rojo', 450, 522),
  board('T6195N', 'Tablero 61x95 Negro', 330, 383), board('T6195R', 'Tablero 61x95 Rojo', 330, 383),
  board('T4764B', 'Tablero 47x64 Blanco', 220, 255, 'armonia'), board('T6464B', 'Tablero 64x64 Blanco', 285, 330, 'armonia'),
  extra('L40N', 'Llave Grande Negro', 54, 63), extra('M08N', 'Martillo Negro', 54, 63), extra('RR15N', 'Repisa/Rollo Negro', 54, 63),
  extra('B11BP', 'Bandeja Pequeña Blanca', 34, 39, 'armonia'),
  { sku: 'COMBO_1', name: 'Taller (Combo)', price: 600, price_cf: 696, is_combo: true, product_type: 'combo', product_line: 'acero', items: [{ sku: 'T9495N', quantity: 1 }] }
];
const at = (cart) => currentBoard(cart, items, currentLine(cart, items));
const linesOf = (cart) => cartLines({ ...cart, qty: orderQty(cart, at(cart)) }, items);

describe('pedido del inicio nuevo', () => {
  it('el tablero que se ve ya es el pedido, sin agregarlo', () => {
    const cart = emptyCart();
    expect(at(cart).sku).toBe('T9495N');
    expect(orderQty(cart, at(cart))).toEqual({ T9495N: 1 });
    expect(orderSummary(linesOf(cart))).toBe('Tablero 94 × 95 negro, sin accesorios');
  });

  it('cambiar color o medida cambia el tablero y conserva la cantidad y los accesorios', () => {
    let cart = setItemQty(emptyCart(), items, at(emptyCart()), 'L40N', 2);
    cart = setItemQty(cart, items, at(cart), 'T9495N', 3);
    cart = pickBoard(cart, at(cart), 'T6195R');
    expect(orderQty(cart, at(cart))).toEqual({ L40N: 2, T6195R: 3 });
    expect(cartTotals(linesOf(cart))).toEqual({ units: 5, sf: 1098, cf: 1275 });
    expect(orderSummary(linesOf(cart))).toBe('3 × Tablero 61 × 95 rojo + 2 accesorios');
  });

  it('se puede pedir solo accesorios y volver a sumar el tablero', () => {
    let cart = setItemQty(emptyCart(), items, at(emptyCart()), 'M08N', 1);
    cart = setItemQty(cart, items, at(cart), 'T9495N', 0);
    expect(orderQty(cart, at(cart))).toEqual({ M08N: 1 });
    expect(orderSummary(linesOf(cart))).toBe('1 accesorio, sin tablero');
    expect(orderQty(addBoardBack(cart, at(cart)), at(cart))).toEqual({ T9495N: 1, M08N: 1 });
    // Sin nada en el pedido vuelve el tablero que se está mirando.
    expect(orderQty(setItemQty(cart, items, at(cart), 'M08N', 0), at(cart))).toEqual({ T9495N: 1 });
  });

  it('otro tablero se suma al elegido; al quitar uno queda el otro', () => {
    let cart = addAnotherBoard(emptyCart(), at(emptyCart()), 'T6195R');
    expect(orderQty(cart, at(cart))).toEqual({ T9495N: 1, T6195R: 1 });
    expect(orderSummary(linesOf(cart))).toBe('2 tableros, sin accesorios');
    cart = setItemQty(cart, items, at(cart), 'T9495N', 0);
    expect(orderQty(cart, at(cart))).toEqual({ T6195R: 1 });
    expect(at(cart).sku).toBe('T6195R');
  });

  it('un combo con tablero reemplaza al de muestra, no al que el cliente eligió', () => {
    const shown = setItemQty(emptyCart(), items, at(emptyCart()), 'COMBO_1', 1);
    expect(orderQty(shown, at(shown))).toEqual({ COMBO_1: 1 });
    expect(orderSummary(linesOf(shown))).toBe('1 combo');
    const chosen = pickBoard(emptyCart(), at(emptyCart()), 'T6195N');
    const both = setItemQty(chosen, items, at(chosen), 'COMBO_1', 1);
    expect(orderQty(both, at(both))).toEqual({ T6195N: 1, COMBO_1: 1 });
  });

  it('cada línea guarda lo suyo y un pedido nunca las mezcla', () => {
    let cart = setItemQty(emptyCart(), items, at(emptyCart()), 'L40N', 2);
    cart = switchLine(cart, currentLine(cart, items), 'armonia');
    expect(orderQty(cart, at(cart))).toEqual({ T4764B: 1 });
    expect(stashedUnits(cart, 'armonia')).toBe(2);
    cart = switchLine(cart, 'armonia', 'acero');
    expect(orderQty(cart, at(cart))).toEqual({ T9495N: 1, L40N: 2 });
    expect(stashedUnits(cart, 'acero')).toBe(0);
  });

  it('lo elegido vuelve al recargar, también lo de la otra línea', () => {
    const store = {}; const storage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
    let cart = pickBoard(emptyCart(), at(emptyCart()), 'T6195R');
    cart = switchLine(setItemQty(cart, items, at(cart), 'M08N', 1), 'acero', 'armonia');
    saveCart(storage, cart);
    const back = switchLine(loadCart(storage), 'armonia', 'acero');
    expect(orderQty(back, at(back))).toEqual({ T6195R: 1, M08N: 1 });
  });

  it('un pedido guardado pasa al diseño nuevo y suelta lo que ya no se vende', () => {
    const now = [...items, { ...board('T1099N-27', 'Tablero 10x99 Negro 27', 105, 122), replaces: 'T1099N' }];
    const cart = { ...emptyCart(), board: 'T1099N', qty: { T1099N: 2, 'T1099N-27': 1, T9495PL: 1, M08N: 1 }, stash: { armonia: { qty: { T4764B: 1, OTRO: 3 }, board: 'OTRO', noBoard: false } } };
    const next = tidyCart(cart, now);
    expect([next.board, next.qty]).toEqual(['T1099N-27', { 'T1099N-27': 3, M08N: 1 }]);
    expect(next.stash.armonia).toEqual({ qty: { T4764B: 1 }, board: '', noBoard: false });
  });

  it('se guarda el tablero elegido aunque nadie lo haya agregado, y un reintento usa la misma clave', () => {
    const cart = { ...emptyCart(), invoice: 'sf', delivery: 'recojo', city: 'Cochabamba', name: 'Ana Prueba', phone: '70000001' };
    const order = { ...cart, qty: orderQty(cart, at(cart)) };
    const request = requestFor(order, () => 'clave-1');
    expect(quotePayload(order, request).items).toEqual([{ sku: 'T9495N', qty: 1 }]);
    expect(requestFor({ ...order, request }, () => 'clave-2')).toEqual(request);
    expect(savedQuoteFor({ ...order, saved: { id: 7, sig: request.sig } }).id).toBe(7);
    const changed = pickBoard(cart, at(cart), 'T9495R');
    expect(savedQuoteFor({ ...changed, qty: orderQty(changed, at(changed)), saved: { id: 7, sig: request.sig } })).toBeNull();
  });

  it('dice lo primero que falta', () => {
    const cart = emptyCart();
    expect(orderMissing(cart).field).toBe('invoice');
    expect(orderMissing({ ...cart, invoice: 'sf' }).text).toBe('Elige cómo lo recibes.');
    expect(orderMissing({ ...cart, invoice: 'sf', delivery: 'entrega' }).field).toBe('city');
    expect(orderMissing({ ...cart, invoice: 'sf', delivery: 'entrega', city: 'Otra ciudad' }).field).toBe('place');
    const ready = { ...cart, invoice: 'sf', delivery: 'recojo', city: 'Santa Cruz' };
    expect(orderMissing(ready).field).toBe('name');
    expect(orderMissing({ ...ready, name: 'Ana', phone: '700' }).field).toBe('phone');
    expect(orderMissing({ ...ready, name: 'Ana', phone: '70000001' })).toBeNull();
  });
});

describe('guía: no sé qué necesito', () => {
  it('ofrece solo lo que hay en el catálogo', () => {
    expect(needsFor(items, 'acero').map((need) => need.key)).toEqual(['llaves', 'martillo', 'rollo']);
    expect(needsFor(items, 'armonia').map((need) => need.item.sku)).toEqual(['B11BP']);
  });
  it('sugiere el mediano hasta 3 cosas y el grande desde 4, con el mismo color', () => {
    const red = items.find((item) => item.sku === 'T9495R');
    expect(suggestedBoard(items, 'acero', 3, red).sku).toBe('T6195R');
    expect(suggestedBoard(items, 'acero', 4, red).sku).toBe('T9495R');
    expect(suggestedBoard(items, 'armonia', 3, red).sku).toBe('T4764B');
    expect(suggestedBoard(items, 'armonia', 4, red).sku).toBe('T6464B');
    // El 64x64 de esta lista no viene en negro: no se cambia el color elegido.
    expect(suggestedBoard(items, 'armonia', 4, board('T4764N', 'Tablero 47x64 Negro', 220, 255, 'armonia')).sku).toBe('T4764N');
  });
});

describe('guía en Armonía', () => {
  const pair = (sku, name, price, more = {}) => ['Blanco', 'Negro'].map((color, i) => ({ ...extra(`${sku}${i}`, name.replace('*', color), price, price + 5, 'armonia'), ...more }));
  const home = [
    ...pair('BP', 'Bandeja Pequeña *', 34), ...pair('BG', 'Bandeja Grande *', 48), ...pair('GJ', 'Gancho J * (Media Docena)', 22), ...pair('GD', 'Gancho J * (Docena)', 40),
    ...pair('CP', 'Cubo Pequeño *', 45), ...pair('CG', 'Cubo Grande *', 60), ...pair('CO', 'Contenedor *', 45), ...pair('ZZ', 'Atril *', 30)
  ];
  it('ofrece todos los accesorios de la línea con cualquier código, sin repetir presentaciones', () => {
    const needs = needsFor([...items.filter((item) => item.product_line === 'acero'), ...home], 'armonia');
    expect(needs.map((need) => need.label)).toEqual(['Lápices y marcadores', 'Celular y cosas chicas', 'Llaves y audífonos', 'Plantas y adornos', 'Cámara y cargadores', 'Atril', 'Cubo grande']);
    expect(needs.every((need) => need.variants.length === 2)).toBe(true);
    expect(needs.find((need) => need.key === 'llaves').variants.map((item) => item.sku)).toEqual(['GJ0', 'GJ1']);
  });
  it('sugiere por lugar solo con lo que hay', () => {
    const places = (list) => placesFor(needsFor(list, 'armonia'), 'armonia').map((place) => [place.key, place.needs.join()]);
    expect(places(home)).toEqual([['escritorio', 'lapices,chicas,llaves,camara'], ['cocina', 'plantas,llaves'], ['entrada', 'llaves,chicas']]);
    expect(places(items)).toEqual([]);
    expect(placesFor(needsFor(items, 'acero'), 'acero')).toEqual([]);
  });
});

describe('cómo se muestra', () => {
  it('nombra el accesorio por lo que es', () => {
    const title = (sku) => itemTitle(items.find((item) => item.sku === sku));
    expect(title('L40N')).toBe('Porta llaves grande');
    expect(title('M08N')).toBe('Porta martillo');
    expect(title('RR15N')).toBe('Repisa con porta rollo');
    expect(title('B11BP')).toBe('Bandeja pequeña blanca');
    expect(title('T9495N')).toBe('Tablero 94 × 95 negro');
  });
  it('un color desconocido lleva su nombre y ningún tono inventado', () => {
    expect(colorInfo('Azul Petroleo').label).toBe('Azul petróleo');
    expect(colorInfo('Turquesa')).toEqual({ label: 'Turquesa', hex: '' });
  });
  it('los accesorios conocidos van primero', () => {
    expect(orderedAccessories([...items].reverse(), 'acero').map((item) => item.sku)).toEqual(['L40N', 'M08N', 'RR15N']);
  });
  it('los centavos llevan dos dígitos', () => {
    expect(formatBs(43.2)).toMatch(/^Bs 43[.,]20$/);
    expect(formatBs(360)).toBe('Bs 360');
  });
});

describe('accesorios en varios colores', () => {
  const home = [
    extra('B11BP', 'Bandeja Pequeña Blanca', 34, 39, 'armonia'), extra('B11NP', 'Bandeja Pequeño Negro', 34, 39, 'armonia'),
    extra('G05B', 'Gancho 5cm Blanco x6', 28, 33, 'armonia'), extra('G05N', 'Gancho 5cm x6 Negro', 28, 33, 'armonia'), extra('G05N12', 'Gancho 5cm Negro x12', 50, 58, 'armonia'),
    extra('PR20B', 'Porta Rollo Blanco', 48, 56, 'armonia')
  ];
  const all = [...items.filter((item) => item.sku !== 'B11BP'), board('T4764N', 'Tablero 47x64 Negro', 220, 255, 'armonia'), ...home];
  it('una tarjeta por producto; otra presentación o un solo color van aparte', () => {
    const groups = groupAccessories(orderedAccessories(all, 'armonia'));
    expect(groups.map((group) => group.variants.map((item) => item.sku).sort().join('+')).sort()).toEqual(['B11BP+B11NP', 'G05B+G05N', 'G05N12', 'PR20B']);
    expect(groups.map((group) => familyTitle(group.variants)).sort()).toEqual(['Bandeja pequeña', 'Gancho 5cm negro x12', 'Gancho 5cm x6', 'Porta rollo blanco']);
  });
  it('en Acero nada se junta y el pedido nombra el color en Armonía', () => {
    expect(groupAccessories(orderedAccessories(all, 'acero')).every((group) => group.variants.length === 1)).toBe(true);
    expect(home.slice(0, 2).map(itemTitle)).toEqual(['Bandeja pequeña blanca', 'Bandeja pequeña negra']);
  });
  it('se ve el color tocado; si no, el del pedido; si no, el del tablero', () => {
    const pair = home.slice(0, 2); const black = all.find((item) => item.sku === 'T4764N');
    expect(shownVariant(pair, { board: black }).sku).toBe('B11NP');
    expect(shownVariant(pair, { qty: { B11BP: 1 }, board: black }).sku).toBe('B11BP');
    expect(shownVariant(pair, { picked: 'B11NP', qty: { B11BP: 1 } }).sku).toBe('B11NP');
    expect(shownVariant(pair).sku).toBe('B11BP');
  });
  it('los colores van siempre en el mismo orden y sin tablero de ese color abre el primero, aunque se venda más el otro', () => {
    const hooks = [{ ...extra('J6N', 'Gancho J Negro (Media Docena)', 22, 26, 'armonia'), best_seller_rank: 1 }, extra('J6B', 'Gancho J Blanco (Media Docena)', 22, 26, 'armonia')];
    const [group] = groupAccessories(orderedAccessories(hooks, 'armonia'));
    expect(group.variants.map((item) => item.sku)).toEqual(['J6B', 'J6N']);
    expect(shownVariant(group.variants, { board: board('T9495R', 'Tablero 94x95 Rojo', 450, 522) }).sku).toBe('J6B');
  });
  it('lee el color del tablero aunque vaya antes de la medida', () => {
    const black = board('T4764N', 'Tablero Negro 47x64', 220, 255, 'armonia');
    expect(itemTitle(black)).toBe('Tablero 47 × 64 negro');
    expect(shownVariant(home.slice(0, 2), { board: black }).sku).toBe('B11NP');
  });
  it('en la guía, cambiar el color del tablero cambia el de sus accesorios', () => {
    const cart = { ...emptyCart(), line: 'armonia', board: 'T4764N', qty: { B11BP: 2, PR20B: 1 } };
    expect(matchBoardColor(cart, all, all.find((item) => item.sku === 'T4764N')).qty).toEqual({ B11NP: 2, PR20B: 1 });
  });
});
