// Catálogo para máquinas (GET /api/site/catalog.json).
// Un solo JSON con lo que el sitio ya muestra al público: quién es PCX, qué
// vende y a qué precio, cómo se entrega y cómo se pide. Pensado para
// buscadores, comparadores y agentes de compra, que no leen una página hecha
// para personas. No incluye nada interno: ni costos, ni cantidades en stock.
const SITE_URL = 'https://www.pcxind.com';
const WHATSAPP_NUMBER = '59169618264';
const FEED_VERSION = 1;

const money = (value) => Math.round(Number(value || 0) * 100) / 100;
// Medida de un tablero tal como va en su nombre («Tablero 61x95 Negro»).
const sizeLabel = (name) => {
  const match = String(name || '').match(/(\d{1,3})\s*[x×]\s*(\d{1,3})/i);
  return match ? `${match[1]}x${match[2]}` : null;
};
const typeOf = (row) => String(row.product_type || '').trim().toLowerCase() || (String(row.sku || '').startsWith('T') ? 'tablero' : 'accesorio');

const buildCatalogFeed = ({ products = [], combos = [], delivery = [], campaign = null, now = new Date() } = {}) => {
  const percent = campaign ? Number(campaign.percent || 0) : 0;
  const withOff = (value) => (percent > 0 ? money(Number(value || 0) * (100 - percent) / 100) : money(value));
  const price = (sf, cf) => {
    const list = { sin_factura: money(sf), con_factura: money(Number(cf || 0) > 0 ? cf : sf) };
    return percent > 0
      ? { ...list, con_descuento: { sin_factura: withOff(list.sin_factura), con_factura: withOff(list.con_factura) } }
      : list;
  };

  const productRows = products
    .filter((row) => Number(row.sf || 0) > 0)
    .map((row) => {
      const attributes = row.attributes && typeof row.attributes === 'object' && Object.keys(row.attributes).length > 0 ? row.attributes : undefined;
      return {
        sku: row.sku,
        name: row.name,
        description: row.description || undefined,
        type: typeOf(row),
        line: row.product_line || undefined,
        material: row.material || undefined,
        size: sizeLabel(row.name) || undefined,
        attributes,
        price_bs: price(row.sf, row.cf),
        in_stock: typeof row.in_stock === 'boolean' ? row.in_stock : undefined,
        image_url: row.image_url || undefined
      };
    });

  const comboRows = combos
    .filter((combo) => Number(combo.sf_price || 0) > 0)
    .map((combo) => ({
      sku: `COMBO_${combo.id}`,
      name: `${String(combo.name || '').trim()} (Combo)`,
      type: 'combo',
      line: combo.product_line || undefined,
      price_bs: price(combo.sf_price, combo.cf_price),
      includes: (Array.isArray(combo.items) ? combo.items : []).map((part) => ({ sku: String(part.sku || '').toUpperCase(), quantity: Number(part.quantity) || 1 })),
      image_url: combo.image_url || undefined
    }));

  // Entrega local: rango de precios de los anillos activos de cada ciudad.
  const local = delivery
    .filter((city) => city.active && Array.isArray(city.rings) && city.rings.length > 0)
    .map((city) => {
      const prices = city.rings.map((ring) => Number(ring.price_bs)).filter(Number.isFinite);
      const reach = Math.max(...city.rings.map((ring) => Number(ring.max_km)).filter(Number.isFinite));
      return { city: city.city, price_bs_min: Math.min(...prices), price_bs_max: Math.max(...prices), max_km: reach };
    });

  return {
    version: FEED_VERSION,
    generated_at: new Date(now).toISOString(),
    business: {
      name: 'PCX',
      description: 'Fabricante boliviano de tableros perforados metálicos y accesorios de organización para taller y casa.',
      country: 'BO',
      currency: 'BOB',
      language: 'es',
      website: `${SITE_URL}/`,
      contact: { whatsapp: `https://wa.me/${WHATSAPP_NUMBER}`, phone: '+591 696 18264', page: `${SITE_URL}/contacto/` },
      locations: [
        { city: 'Cochabamba', kind: 'fábrica y tienda', address: 'Av. Elías Meneses y Llaunquenquiri, El Paso' },
        { city: 'Santa Cruz', kind: 'tienda', address: 'Calle Río Apere, Local N° 8, al lado de Western Union' }
      ],
      privacy: `${SITE_URL}/privacidad/`
    },
    pricing: {
      note: 'Precios en bolivianos. «sin_factura» y «con_factura» son los dos precios de lista; el cliente elige uno.',
      promotion: campaign
        ? { name: campaign.name, percent, dates: campaign.datesLabel, applies_to: 'todos los productos, en pedidos armados en el sitio', note: 'Los precios «con_descuento» ya la incluyen.' }
        : null,
      quote_valid_days: 7
    },
    delivery: {
      pickup: { cities: ['Cochabamba', 'Santa Cruz'], price_bs: 0 },
      local: {
        note: 'Entrega dentro de la ciudad. El precio depende de la distancia a la tienda y se calcula con la ubicación del cliente al hacer el pedido en el sitio.',
        cities: local
      },
      national: { note: 'Envío a otras ciudades de Bolivia por transportadora. El costo no está en el precio: PCX lo confirma antes del pago.' }
    },
    ordering: {
      website: `${SITE_URL}/`,
      steps: [
        'Elegir productos y cantidades en el sitio.',
        'Elegir con o sin factura y cómo se recibe el pedido.',
        'Dejar nombre y celular y guardar el pedido: queda con un número.',
        'Un asesor de PCX confirma el pedido y coordina el pago por WhatsApp.'
      ],
      note: 'El pedido guardado es una cotización, no una compra pagada. El pago se coordina con una persona.'
    },
    products: productRows,
    combos: comboRows
  };
};

module.exports = { FEED_VERSION, buildCatalogFeed, sizeLabel };
