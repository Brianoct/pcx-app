import { stageOf } from './pedidoRules';
import { foldText } from './quoteSearch';

// Palabras con las que el equipo nombra cada sección, además de su nombre.
// Sin tildes: lo escrito se compara ya sin tildes ni mayúsculas.
const HINTS = {
  '/calendario': ['tareas', 'hoy', 'agenda'],
  '/cotizar': ['proforma', 'presupuesto', 'nueva cotizacion'],
  '/whatsapp': ['mensajes', 'chat', 'bandeja'],
  '/crm': ['crm', 'cartera'],
  '/history': ['cotizaciones', 'ventas', 'facturas'],
  '/pedidos': ['despacho', 'embalar', 'preparar', 'etiqueta'],
  '/inventory': ['stock', 'existencias', 'almacen', 'minimos'],
  '/recepcion': ['recibir'],
  '/envio-local': ['delivery', 'tarifas de envio'],
  '/produccion-planificacion': ['produccion', 'planificar'],
  '/produccion-linea': ['produccion', 'linea', 'kanban', 'lotes', 'tablero'],
  '/produccion-estacion': ['produccion', 'maquina'],
  '/produccion-costos': ['costeo', 'lotes'],
  '/campanas': ['marketing', 'calendario', 'live', 'tiktok', 'descuento', 'publicaciones'],
  '/promos': ['cupon', 'sorteo', 'descuentos', 'marketing'],
  '/marketing-inversion': ['inversion', 'publicidad', 'anuncios', 'marketing'],
  '/combos': ['kits', 'marketing'],
  '/sitio-web': ['pagina web', 'landing', 'marketing'],
  '/finanzas': ['finanzas', 'ganancia', 'utilidad', 'ingresos', 'resultado', 'reunion', 'presentar'],
  '/gastos': ['finanzas', 'egresos'],
  '/comprar': ['proveedor', 'materiales', 'finanzas'],
  '/dashboard': ['ventas', 'rentabilidad', 'reportes', 'margen'],
  '/mi-comision': ['cuanto gano', 'pago', 'porcentaje', 'sueldo'],
  '/perfil': ['contrasena', 'mi cuenta', 'foto'],
  '/admin/comisiones': ['pagos', 'sueldos', 'nomina', 'cierre de mes', 'qr', 'admin'],
  '/admin/equipo': ['personal', 'empleados', 'admin'],
  '/admin/catalogo': ['productos', 'costos', 'admin'],
  '/admin/ajustes': ['configuracion', 'admin'],
  '/admin?tab=usuarios': ['personal', 'empleados', 'turnos', 'admin'],
  '/admin?tab=permisos': ['roles', 'accesos', 'admin'],
  '/admin?tab=porcentajes': ['comisiones', 'admin'],
  '/admin?tab=accesos': ['logins', 'dispositivos', 'seguridad'],
  '/admin?tab=convocatorias': ['empleo', 'puestos', 'carreras'],
  '/admin?tab=productos': ['precios', 'catalogo', 'fotos', 'sku'],
  '/admin?tab=estructura': ['costeo', 'ruta', 'margen'],
  '/admin?tab=materiales': ['insumos', 'costos'],
  '/admin?tab=equipos': ['maquinas', 'costos'],
  '/admin?tab=paneles': ['metas', 'reparto', 'llamadas'],
  '/admin?tab=programas': ['operaciones', 'misiones'],
  '/admin?tab=destinos': ['municipios', 'provincias']
};

const wordStarts = (text, query) => text.startsWith(query) || text.split(' ').some((word) => word.startsWith(query));

// Secciones que calzan con lo escrito, primero las que coinciden por nombre.
export const matchSections = (items, raw, limit = 5) => {
  const query = foldText(raw);
  if (query.length < 2) return [];
  return items
    .map((item) => {
      const label = foldText(item.label);
      if (label.startsWith(query)) return { item, rank: 0 };
      if (wordStarts(label, query)) return { item, rank: 1 };
      const hints = HINTS[item.to] || [];
      if (hints.some((hint) => wordStarts(hint, query))) return { item, rank: 2 };
      // «pedidos pendientes», «ver el stock»: la frase nombra la sección.
      const words = query.split(/\s+/);
      if ([label, ...hints].some((name) => (name.includes(' ') ? query.includes(name) : words.includes(name)))) return { item, rank: 3 };
      return null;
    })
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ item }) => item);
};

// Dónde se abre un pedido o cotización, según lo que la persona puede ver.
export const quotePath = (quote, visible) => {
  const isOrder = Boolean(stageOf(quote?.status));
  if (isOrder && visible.has('/pedidos')) return `/pedidos?n=${quote.id}`;
  if (visible.has('/history')) return `/history?n=${quote.id}`;
  return null;
};

// Barra de abajo del celular: Inicio y Más fijos; en medio, las tres secciones
// que más usa cada puesto entre las que puede abrir.
const PHONE_PRIORITY = [
  '/cotizar', '/pedidos', '/whatsapp', '/history', '/inventory',
  '/produccion-estacion', '/produccion-linea', '/campanas', '/promos', '/calendario'
];
export const phoneTabs = (items) => {
  const byPath = new Map(items.map((item) => [item.to, item]));
  // Campañas la ve todo el equipo, pero solo a Marketing le toca a diario.
  const order = byPath.has('/promos') ? PHONE_PRIORITY : PHONE_PRIORITY.filter((path) => path !== '/campanas').concat('/campanas');
  return order.map((path) => byPath.get(path)).filter(Boolean).slice(0, 3);
};

// Con pocas secciones no hace falta esconder nada: los grupos van abiertos.
export const isShortMenu = (sections) => (
  sections.reduce((rows, section) => rows + section.items.length + (section.daily ? 0 : 1), 0) <= 13
);

export const badgeText = (count) => (count > 99 ? '99+' : String(count));
// Número junto a cada sección del menú.
export const navBadge = (path, summary) => {
  if (path === '/pedidos') return Number(summary?.orders?.prep) || 0;
  if (path === '/whatsapp') return Number(summary?.whatsapp?.unread) || 0;
  if (path === '/recepcion') return Number(summary?.reception?.count) || 0;
  return 0;
};
const BADGE_NAMES = { '/pedidos': ['por preparar', 'por preparar'], '/whatsapp': ['chat sin leer', 'chats sin leer'], '/recepcion': ['lote por recibir', 'lotes por recibir'] };
export const badgeTitle = (path, count) => `${count} ${BADGE_NAMES[path]?.[count === 1 ? 0 : 1] || ''}`.trim();

export const alertCount = (summary) => (Number(summary?.web?.count) || 0) + (Number(summary?.review?.count) || 0) + (Number(summary?.passwords?.count) || 0) + (Number(summary?.campaigns?.count) || 0);
