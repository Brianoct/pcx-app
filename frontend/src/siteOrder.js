// Pedido del inicio nuevo: el tablero elegido arriba ya es el pedido, y los
// accesorios se le suman. Sin React, para poder probarlo solo.
import {
  LINES, OTHER_CITY, colorOf, deliveryMode, deliveryReady, displayName, featuredBoard, groupBoards, inLine, isAccessory, isBoard,
  lineDef, parseSize, validName, validPhone
} from './siteShop';

// ── Colores y medidas ──────────────────────────────────────────────────────
const COLORS = [
  { match: /azul\s*petr/i, label: 'Azul petróleo', hex: '#0b5a7e' },
  { match: /amarill/i, label: 'Amarillo', hex: '#f7c600' },
  { match: /blanc/i, label: 'Blanco', hex: '#ffffff' },
  { match: /negr/i, label: 'Negro', hex: '#1d1e20' },
  { match: /roj/i, label: 'Rojo', hex: '#d8101c' }
];
// Un color que no conocemos se muestra con su nombre y sin inventar el tono.
export const colorInfo = (raw) => {
  const found = COLORS.find((color) => color.match.test(String(raw || '')));
  return found ? { label: found.label, hex: found.hex } : { label: String(raw || '').trim() || 'Único', hex: '' };
};
export const sizeKey = (item) => { const size = parseSize(item?.name); return size ? `${size.w}x${size.h}` : String(item?.sku || ''); };
export const shortSize = (item) => { const size = parseSize(item?.name); return size ? `${size.w} × ${size.h}` : displayName(item); };
// "Tablero 94 × 95 negro": el nombre corto del tablero en el pedido.
export const boardTitle = (item) => (item ? `Tablero ${shortSize(item)} ${itemColor(item).label.toLowerCase()}`.trim() : '');
// El catálogo dice «Llave Grande Negro» y un cliente entiende que vendemos la
// llave. Aquí se nombra por lo que es; el pedido guardado y el mensaje llevan
// el nombre y el código del catálogo.
const HOLDERS = [
  [/^repisa\s*\/\s*rollo/i, 'Repisa con porta rollo'],
  [/^llave/i, 'Porta llaves'], [/^desarmador/i, 'Porta desarmadores'], [/^amoladora/i, 'Porta amoladora'], [/^martillo/i, 'Porta martillo']
];
const COLOR_WORD = /\s*\b(azul\s+petr[oó]leo|amarill[oa]|blanc[oa]|negr[oa]|roj[oa])\b/i;
const describe = (name) => {
  const found = HOLDERS.find(([match]) => match.test(name));
  const text = found ? name.replace(found[0], found[1]) : name;
  const feminine = /^(bandeja|canasta|repisa)\b/i.test(text);
  return text.replace(/\p{L}+/gu, (word) => {
    if (!/^(grande|median[oa]|pequeñ[oa]|rollo|cromo|inox|blanc[oa]|negr[oa]|roj[oa]|amarill[oa])$/i.test(word)) return word;
    // «Bandeja Pequeña Blanco» se lee «Bandeja pequeña blanca».
    return feminine ? word.toLowerCase().replace(/(median|pequeñ|blanc|negr|roj|amarill)o$/, '$1a') : word.toLowerCase();
  });
};
// En Acero los accesorios son negros y no hace falta decirlo; en Armonía hay
// que saber cuál de los colores es.
const accessoryTitle = (item) => describe(item.product_line === 'armonia' ? displayName(item) : displayName(item).replace(/\s+negr[oa]\b/i, ''));
export const itemTitle = (item) => (isBoard(item) ? boardTitle(item) : item?.is_combo ? displayName(item) : accessoryTitle(item));

// ── Accesorios por color ───────────────────────────────────────────────────
// En el catálogo cada color es un producto, con su código y su stock. En el
// sitio, los que se llaman igual salvo el color van en una sola tarjeta.
// El color puede ir en cualquier parte del nombre; en un tablero de un color que
// no conocemos, es lo que sigue a la medida.
export const itemColor = (item) => colorInfo((String(item?.name || '').match(COLOR_WORD) || [])[1] || (isBoard(item) ? colorOf(item.name) : ''));
// Los colores van siempre en el mismo orden, se venda más uno u otro.
const COLOR_ORDER = ['Blanco', 'Negro', 'Amarillo', 'Azul petróleo', 'Rojo'];
const colorRank = (item) => { const at = COLOR_ORDER.indexOf(itemColor(item).label); return at < 0 ? COLOR_ORDER.length : at; };
export const byColor = (list) => [...list].sort((a, b) => colorRank(a) - colorRank(b));
const familyKey = (item) => `${item.product_line}|${String(item.name || '').replace(COLOR_WORD, '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\bpequen[oa]\b/g, 'pequen').replace(/\s+/g, ' ').trim()}`;
export const groupAccessories = (items) => {
  const groups = [];
  for (const item of items) {
    const color = COLOR_WORD.test(item.name) ? itemColor(item).label : '';
    const key = familyKey(item);
    const group = color && isAccessory(item) ? groups.find((entry) => entry.key === key && entry.colors.length > 0 && !entry.colors.includes(color)) : null;
    if (group) { group.variants.push(item); group.colors.push(color); } else groups.push({ key, colors: color && isAccessory(item) ? [color] : [], variants: [item] });
  }
  return groups.map((group) => ({ ...group, variants: byColor(group.variants) }));
};
export const variantsOf = (items, item) => (item && isAccessory(item)
  ? groupAccessories(items.filter((entry) => isAccessory(entry) && entry.product_line === item.product_line)).find((group) => group.variants.some((entry) => entry.sku === item.sku))?.variants || [item]
  : item ? [item] : []);
export const familyTitle = (variants) => (variants.length > 1 ? describe(displayName(variants[0]).replace(COLOR_WORD, '')) : itemTitle(variants[0]));
// Color a la vista: el que tocó el cliente, el que ya está en su pedido, el del
// tablero elegido o el primero.
export const shownVariant = (variants, { picked = '', qty = {}, board = null } = {}) => variants.find((item) => item.sku === picked)
  || variants.find((item) => qty[item.sku] > 0)
  || (board && variants.find((item) => itemColor(item).label === itemColor(board).label))
  || variants[0];
// En la guía nadie eligió el color de cada accesorio: siguen al del tablero.
export const matchBoardColor = (cart, items, board) => {
  const qty = { ...cart.qty };
  Object.keys(cart.qty).forEach((sku) => {
    const variants = variantsOf(items, items.find((item) => item.sku === sku));
    const twin = variants.length > 1 && variants.find((item) => itemColor(item).label === itemColor(board).label);
    if (twin && twin.sku !== sku) { qty[twin.sku] = clean((qty[twin.sku] || 0) + qty[sku]); delete qty[sku]; }
  });
  return { ...cart, qty };
};

const SIZE_HINTS = {
  '94x95': 'Uno alcanza para el garaje de una casa.',
  '61x95': 'Pon dos juntos para el garaje de una casa.',
  '10x99': 'Para escobas, trapeadores, trapos o mochilas.',
  '47x64': 'Para escritorio, cocina o entrada.',
  '64x64': 'Para escritorio, cocina o entrada.'
};
export const sizeHint = (item) => SIZE_HINTS[sizeKey(item)] || '';

// ── Pedido ─────────────────────────────────────────────────────────────────
// Línea a la vista: la elegida; si no, la de lo que ya hay en el pedido; si
// no, la primera con productos.
export const currentLine = (cart, items) => {
  const has = (key) => items.some((item) => item.product_line === key);
  if (lineDef(cart.line) && has(cart.line)) return cart.line;
  const inCart = items.find((item) => cart.qty[item.sku] > 0 && lineDef(item.product_line));
  return inCart?.product_line || LINES.find((def) => has(def.key))?.key || '';
};
// El tablero elegido: el que tocó el cliente, el que ya estaba en su pedido o
// el que se muestra de entrada.
export const currentBoard = (cart, items, line) => {
  const boards = items.filter((item) => isBoard(item) && inLine(item, line));
  return boards.find((item) => item.sku === cart.board)
    || boards.find((item) => cart.qty[item.sku] > 0)
    || featuredBoard(items, line)
    || boards[0] || null;
};
// Un pedido guardado puede traer productos que ya no están en la web: los que
// tienen diseño nuevo pasan a él y los demás se quitan. Si no, se enviarían sin
// que el cliente los vea.
export const tidyCart = (cart, items) => {
  const now = (sku) => (items.find((item) => item.sku === sku) || items.find((item) => item.replaces === sku))?.sku || '';
  const tidy = (part) => {
    const qty = {};
    Object.entries(part.qty || {}).forEach(([sku, n]) => { const to = now(sku); if (to) qty[to] = clean((qty[to] || 0) + n); });
    return { ...part, qty, board: part.board ? now(part.board) : '' };
  };
  return { ...tidy(cart), stash: Object.fromEntries(Object.entries(cart.stash || {}).map(([key, part]) => [key, tidy(part)])) };
};
// Lo que se pide de verdad: lo agregado más el tablero elegido, que cuenta
// aunque nadie lo haya «agregado».
export const orderQty = (cart, board) => (board && !cart.noBoard && !(cart.qty[board.sku] > 0) ? { [board.sku]: 1, ...cart.qty } : { ...cart.qty });

const clean = (value) => Math.max(0, Math.min(999, Math.floor(Number(value) || 0)));
const comboHasBoard = (combo, items) => (combo?.items || []).some((part) => {
  const item = items.find((entry) => entry.sku === String(part.sku || '').toUpperCase());
  return item && isBoard(item);
});

// Cambiar de color o medida cambia el tablero del pedido y conserva cuántos eran.
export const pickBoard = (cart, current, sku) => {
  if (!current || current.sku === sku) return { ...cart, board: sku };
  const qty = { ...cart.qty };
  const units = qty[current.sku] || 0;
  if (units > 0) { delete qty[current.sku]; qty[sku] = clean((qty[sku] || 0) + units); }
  return { ...cart, qty, board: sku };
};
export const addBoardBack = (cart, board) => ({ ...cart, noBoard: false, board: board?.sku || cart.board });

// Cantidad de cualquier producto del pedido, tablero incluido.
export const setItemQty = (cart, items, board, sku, value) => {
  const item = items.find((entry) => entry.sku === sku);
  if (!item) return cart;
  const n = clean(value);
  const qty = { ...cart.qty };
  if (n > 0) qty[sku] = n; else delete qty[sku];
  const next = { ...cart, qty };
  if (isBoard(item)) {
    if (n > 0) return { ...next, noBoard: false, board: cart.board || board?.sku || sku };
    if (board?.sku !== sku) return next;
    // Se quitó el tablero elegido: si hay otro en el pedido, pasa a ser ese.
    const other = items.find((entry) => isBoard(entry) && qty[entry.sku] > 0);
    return other ? { ...next, board: other.sku } : { ...next, noBoard: true };
  }
  // Un combo que ya trae su tablero reemplaza al que solo estaba de muestra.
  if (n > 0 && item.is_combo && !cart.board && board && !(qty[board.sku] > 0) && comboHasBoard(item, items)) next.noBoard = true;
  // Sin nada más en el pedido, vuelve el tablero que se está mirando.
  if (Object.keys(qty).length === 0) next.noBoard = false;
  return next;
};
// Otro tablero además del elegido (el elegido queda fijado en el pedido).
export const addAnotherBoard = (cart, board, sku) => {
  const qty = orderQty(cart, board);
  qty[sku] = clean((qty[sku] || 0) + 1);
  return { ...cart, qty, noBoard: false, board: cart.noBoard ? sku : (cart.board || board?.sku || sku) };
};

// Cada línea guarda lo suyo: ir a mirar la otra no borra nada. Un pedido
// nunca mezcla Acero con Armonía.
export const switchLine = (cart, from, to) => {
  if (from === to) return { ...cart, line: to };
  const stash = { ...(cart.stash || {}) };
  if (from) stash[from] = { qty: cart.qty, board: cart.board, noBoard: cart.noBoard };
  const back = stash[to] || { qty: {}, board: '', noBoard: false };
  delete stash[to];
  return { ...cart, stash, line: to, qty: back.qty, board: back.board, noBoard: back.noBoard };
};
// Productos que esperan en la otra línea (para avisarlo en el pedido).
export const stashedUnits = (cart, line) => Object.entries(cart.stash || {})
  .filter(([key]) => key !== line)
  .reduce((sum, [, part]) => sum + Object.values(part.qty || {}).reduce((a, b) => a + b, 0), 0);

// "Tablero 94 × 95 negro + 2 accesorios"
export const orderSummary = (lines) => {
  if (lines.length === 0) return 'Elige un tablero o un accesorio';
  const boards = lines.filter((line) => isBoard(line.item));
  const rest = lines.filter((line) => !isBoard(line.item));
  const count = (list) => list.reduce((sum, line) => sum + line.qty, 0);
  const extras = count(rest);
  const boardUnits = count(boards);
  const first = boardUnits === 0 ? ''
    : boards.length === 1 ? `${boardUnits > 1 ? `${boardUnits} × ` : ''}${boardTitle(boards[0].item)}`
      : `${boardUnits} tableros`;
  const names = rest.every((line) => line.item.is_combo) ? ['combo', 'combos'] : rest.some((line) => line.item.is_combo) ? ['producto', 'productos'] : ['accesorio', 'accesorios'];
  if (!first) return `${extras} ${names[extras === 1 ? 0 : 1]}, sin tablero`.replace(/(combos?), sin tablero/, '$1');
  return extras === 0 ? `${first}, sin accesorios` : `${first} + ${extras} ${names[extras === 1 ? 0 : 1]}`;
};

// ── «No sé qué necesito» ───────────────────────────────────────────────────
// Lo que la gente tiene y el accesorio que lo sostiene. Solo se ofrece lo que
// está en el catálogo.
const NEEDS = {
  acero: [
    { key: 'llaves', label: 'Llaves', skus: ['L40N', 'L22N'] },
    { key: 'desarmadores', label: 'Desarmadores', skus: ['D40N', 'D22N'] },
    { key: 'amoladora', label: 'Amoladora', skus: ['A15N'] },
    { key: 'martillo', label: 'Martillo', skus: ['M08N'] },
    { key: 'aceites', label: 'Aceites y frascos', skus: ['R40N', 'R25N'] },
    { key: 'sueltas', label: 'Cosas sueltas', skus: ['C15N'] },
    { key: 'alicates', label: 'Alicates y más', skus: ['G05C', 'G10C'] },
    { key: 'rollo', label: 'Rollo de papel', skus: ['RR15N'] }
  ],
  // En Armonía se reconoce por el nombre: los códigos cambian con el color y la
  // presentación. Los usos salen de la foto de la línea (lineas/armonia.jpg).
  armonia: [
    { key: 'lapices', label: 'Lápices y marcadores', match: /^cubo(?!.*grande)/i },
    { key: 'chicas', label: 'Celular y cosas chicas', match: /^bandeja.*pequeñ/i },
    { key: 'llaves', label: 'Llaves y audífonos', match: /^gancho j\b/i },
    { key: 'plantas', label: 'Plantas y adornos', match: /^bandeja.*grande/i },
    { key: 'camara', label: 'Cámara y cargadores', match: /^contenedor/i },
    { key: 'papel', label: 'Rollo de papel', match: /^porta ?rollo/i },
    { key: 'bolsos', label: 'Llaves y bolsos', match: /^gancho(?! j\b)/i }
  ]
};
// «Gancho J (Media Docena)» y «Gancho J (Docena)» son lo mismo en otra cantidad.
const withoutPack = (name) => name.replace(/\([^)]*\)|\bx\s?\d+\b|\b(media )?docena\b/gi, '').replace(/\s+/g, ' ').trim().toLowerCase();
// Ningún accesorio de la línea queda fuera de la guía: el que no tiene un uso
// conocido, o repite el de otro, sale con su nombre.
const needsByName = (items, line) => {
  const mine = items.filter((item) => isAccessory(item) && item.product_line === line)
    .sort((a, b) => (a.best_seller_rank || 50) - (b.best_seller_rank || 50) || a.price - b.price);
  const seen = new Set();
  const groups = groupAccessories(mine).filter(({ variants }) => {
    const base = withoutPack(describe(displayName(variants[0]).replace(COLOR_WORD, '')));
    return !seen.has(base) && seen.add(base);
  });
  const used = new Set();
  const known = NEEDS[line].flatMap((need) => {
    const group = groups.find((entry) => !used.has(entry) && need.match.test(entry.variants[0].name));
    if (!group) return [];
    used.add(group);
    return [{ key: need.key, label: need.label, item: group.variants[0], variants: group.variants }];
  });
  const rest = groups.filter((entry) => !used.has(entry)).map(({ variants }) => ({ key: variants[0].sku, label: familyTitle(variants), named: true, item: variants[0], variants }));
  return [...known, ...rest];
};
// Lo que sirve para empezar en cada lugar. Se ofrece si hay al menos dos cosas.
const PLACES = {
  armonia: [
    { key: 'escritorio', label: 'Escritorio', needs: ['lapices', 'chicas', 'llaves', 'camara'] },
    { key: 'cocina', label: 'Cocina', needs: ['papel', 'plantas', 'llaves', 'bolsos'] },
    { key: 'entrada', label: 'Entrada', needs: ['llaves', 'bolsos', 'chicas'] }
  ]
};
export const placesFor = (needs, line) => (PLACES[line] || [])
  .map((place) => ({ ...place, needs: place.needs.filter((key) => needs.some((need) => need.key === key)) }))
  .filter((place) => place.needs.length > 1);
export const needsFor = (items, line) => (NEEDS[line]?.[0].match ? needsByName(items, line) : (NEEDS[line] || [])
  .map((need) => ({ ...need, item: need.skus.map((sku) => items.find((entry) => entry.sku === sku)).find(Boolean) }))
  .filter((need) => need.item)
  .map((need) => ({ ...need, variants: variantsOf(items, need.item) })));
// Medida sugerida: hasta 3 cosas, el tablero más chico de los dos; con 4 o más,
// el grande. Siempre se puede cambiar.
export const suggestedSize = (line, count) => (line === 'armonia' ? (count >= 4 ? '64x64' : '47x64') : count >= 4 ? '94x95' : '61x95');
export const suggestedBoard = (items, line, count, like = null) => {
  const groups = groupBoards(items, line);
  const group = groups.find((entry) => entry.key === suggestedSize(line, count)) || groups[0];
  if (!group) return null;
  const next = sameColor(group, like);
  // Si esa medida no viene en el color elegido, se queda el tablero que tiene.
  return like?.product_line === line && itemColor(next).label !== itemColor(like).label ? like : next;
};
// El mismo color en otra medida; si esa medida no lo tiene, el primero.
export const sameColor = (group, like) => {
  const wanted = like ? itemColor(like).label : '';
  return group.variants.find((item) => itemColor(item).label === wanted) || group.variants[0];
};

// Accesorios de la línea, primero los que resuelven algo conocido y los más vendidos.
export const orderedAccessories = (items, line) => {
  const needs = needsFor(items, line).map((need) => need.variants.map((item) => item.sku));
  const rank = (item) => {
    const at = needs.findIndex((skus) => skus.includes(item.sku));
    return (item.best_seller_rank > 0 ? item.best_seller_rank : 20) + (at >= 0 ? at / 10 : 50);
  };
  return items.filter((item) => isAccessory(item) && inLine(item, line)).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
};

// ── Envío del pedido ───────────────────────────────────────────────────────
// Lo primero que falta, dicho en una frase, y dónde está.
export const orderMissing = (cart) => {
  if (!cart.invoice) return { field: 'invoice', text: 'Elige con o sin factura.' };
  if (!deliveryReady(cart)) {
    if (deliveryMode(cart) === 'entrega') {
      return cart.city === OTHER_CITY ? { field: 'place', text: 'Escribe a qué ciudad lo enviamos.' } : { field: 'city', text: 'Elige a qué ciudad lo enviamos.' };
    }
    return { field: 'how', text: 'Elige cómo lo recibes.' };
  }
  if (!validName(cart.name)) return { field: 'name', text: 'Escribe tu nombre.' };
  if (!validPhone(cart.phone)) return { field: 'phone', text: 'Escribe tu celular completo.' };
  return null;
};
