// Reglas de Inventario: niveles, filtros y cambios sin guardar.
// `edits` = { [sku]: { [campo]: número } }, solo lo que difiere de lo guardado.

export const STORES = [
  { key: 'cochabamba', location: 'Cochabamba', field: 'stock_cochabamba', minField: 'min_stock_cochabamba', maxField: 'max_stock_cochabamba' },
  { key: 'santacruz', location: 'Santa Cruz', field: 'stock_santacruz', minField: 'min_stock_santacruz', maxField: 'max_stock_santacruz' }
];

export const storeOfCity = (city) => {
  const key = String(city || '').toLowerCase().replace(/\s+/g, '');
  return STORES.find((store) => store.key === key) || null;
};

export const savedValue = (product, field) => Number(product?.[field] ?? 0);
export const valueOf = (product, field, edits = {}) => edits[product.sku]?.[field] ?? savedValue(product, field);

// Todo producto lleva un mínimo (1 o más) en cada almacén: un mínimo en 0 no
// es «sin alerta», es un producto sin configurar.
export const stockLevel = (product, store, edits) => {
  const stock = valueOf(product, store.field, edits);
  const min = valueOf(product, store.minField, edits);
  const max = valueOf(product, store.maxField, edits);
  if (stock <= 0) return 'critical';
  if (min <= 0) return 'nomin';
  if (stock <= min) return 'low';
  if (max > 0 && stock > max) return 'over';
  return 'ok';
};

export const VIEWS = [
  { key: 'todos', label: 'Todos', test: () => true },
  { key: 'bajo', label: 'Bajo mínimo', test: (level) => level === 'critical' || level === 'low' },
  { key: 'sinmin', label: 'Sin mínimo', test: (level, product, store) => savedValue(product, store.minField) <= 0 },
  { key: 'sobre', label: 'Sobre máximo', test: (level) => level === 'over' }
];

// El filtro mira lo GUARDADO: la fila no desaparece mientras se corrige.
export const matchesView = (product, stores, viewKey) => {
  const view = VIEWS.find((item) => item.key === viewKey) || VIEWS[0];
  return view.key === 'todos' || stores.some((store) => view.test(stockLevel(product, store), product, store));
};

const fold = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/×/g, 'x');
export const matchesSearch = (product, term) => {
  const text = fold(`${product.sku} ${product.name}`);
  return fold(term).split(/\s+/).filter(Boolean).every((word) => text.includes(word));
};

// Volver al valor guardado quita el cambio.
export const applyEdit = (edits, product, field, value) => {
  const current = { ...(edits[product.sku] || {}) };
  if (value === savedValue(product, field)) delete current[field];
  else current[field] = value;
  const next = { ...edits };
  if (Object.keys(current).length === 0) delete next[product.sku];
  else next[product.sku] = current;
  return next;
};

const isLevelField = (field) => /^(min|max)_stock_/.test(field);

// Mínimos que faltan para poder guardar: el servidor los pide en todos los
// almacenes del producto cuyo mín/máx cambió.
export const missingMins = (products, edits, stores) => products.flatMap((product) => {
  if (!Object.keys(edits[product.sku] || {}).some(isLevelField)) return [];
  return stores
    .filter((store) => valueOf(product, store.minField, edits) < 1)
    .map((store) => ({ sku: product.sku, name: product.name, field: store.minField, location: store.location }));
});

// Pedidos al servidor, uno por almacén (stock) y uno por producto (mín/máx).
export const buildWrites = (products, edits, stores) => products.flatMap((product) => {
  const changed = edits[product.sku];
  if (!changed) return [];
  const writes = stores.filter((store) => store.field in changed).map((store) => ({
    sku: product.sku,
    label: `Stock ${product.sku} (${store.location})`,
    path: `/api/products/${product.sku}/stock`,
    body: { store_location: store.location, new_stock: changed[store.field] },
    values: { [store.field]: changed[store.field] },
    meta: { sku: product.sku, storeLocation: store.location, newStock: changed[store.field] }
  }));
  if (Object.keys(changed).some(isLevelField)) {
    const body = Object.fromEntries(stores.flatMap((store) => [store.minField, store.maxField].map((field) => [field, valueOf(product, field, edits)])));
    writes.push({
      sku: product.sku,
      label: `Mínimo y máximo ${product.sku}`,
      path: `/api/products/${product.sku}/min-stock`,
      body,
      values: body,
      meta: { sku: product.sku, minFields: body }
    });
  }
  return writes;
});
