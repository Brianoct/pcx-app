import { lazy } from 'react';
import { canAccessPanel } from './roleAccess';
import { areaForRole } from './campaignShared';

// Route-level code splitting: each panel loads on first visit, keeping the
// initial bundle small for mobile connections.
const Dashboard = lazy(() => import('./Dashboard'));
const QuoteTool = lazy(() => import('./QuoteTool'));
const QuoteHistory = lazy(() => import('./QuoteHistory'));
const AdminDashboard = lazy(() => import('./AdminDashboard'));
const AdminPanel = lazy(() => import('./admin/AdminPanel'));
const InventoryPanel = lazy(() => import('./InventoryPanel'));
const PedidosPanel = lazy(() => import('./PedidosPanel'));
const Combos = lazy(() => import('./Combos'));
const Calendar = lazy(() => import('./Calendar'));
const ProductionKanban = lazy(() => import('./ProductionKanban'));
const ProductionPlanning = lazy(() => import('./ProductionPlanning'));
const ProductionLine = lazy(() => import('./ProductionLine'));
const ProductionStation = lazy(() => import('./ProductionStation'));
const ProductionCosts = lazy(() => import('./ProductionCosts'));
const ProductionReception = lazy(() => import('./ProductionReception'));
const ExpensesPanel = lazy(() => import('./ExpensesPanel'));
const ProfilePanel = lazy(() => import('./ProfilePanel'));
const ComprasBoard = lazy(() => import('./ComprasBoard'));
const CampaignsPanel = lazy(() => import('./CampaignsPanel'));
const LivePanel = lazy(() => import('./LivePanel'));
const MarketingCalendar = lazy(() => import('./MarketingCalendar'));
const InversionPanel = lazy(() => import('./InversionPanel'));
const PromosPanel = lazy(() => import('./PromosPanel'));
const SiteEditor = lazy(() => import('./SiteEditor'));
const ForjaPanel = lazy(() => import('./ForjaPanel'));
const CrmPanel = lazy(() => import('./CrmPanel'));
const EnvioLocalPage = lazy(() => import('./EnvioLocalSettings'));
const WhatsAppInbox = lazy(() => import('./admin/SalesAssistant'));

/**
 * Single source of truth for every internal destination.
 *
 * - `routeAccess`: panel keys (any-of) required to visit the route. `null` = any logged-in user.
 * - `navAccess`: panel keys (any-of) required to SHOW the item in navigation.
 *   Defaults to `routeAccess`. Some routes are reachable by admins as a fallback
 *   without being advertised in their menus.
 * - `render(ctx)`: builds the page element. `ctx` carries session data and callbacks.
 *
 * El orden del menú lo define SIDEBAR_SECTIONS, no este arreglo.
 */
export const NAV_ITEMS = [
  {
    path: '/',
    label: 'Inicio',
    routeAccess: null,
    render: (ctx) => (
      <Dashboard token={ctx.token} user={ctx.user} role={ctx.role} access={ctx.access} features={ctx.features} />
    )
  },
  {
    path: '/cotizar',
    label: 'Cotizar',
    routeAccess: ['cotizar'],
    render: (ctx) => <QuoteTool token={ctx.token} user={ctx.user} access={ctx.access} />
  },
  {
    path: '/history',
    label: 'Historial',
    routeAccess: ['historial_global', 'historial_individual'],
    render: (ctx) => (
      <QuoteHistory token={ctx.token} role={ctx.role} access={ctx.access} userId={ctx.user?.id} onStatusUpdated={ctx.onQuoteStatusChanged} />
    )
  },
  {
    path: '/crm',
    label: 'Clientes',
    // Marketing entra en modo lectura (clientes_lectura): mismo CRM que Ventas.
    routeAccess: ['cotizar', 'historial_global', 'clientes_lectura'],
    // Para Ventas aparece cuando el admin activa el Panel de Ventas; para
    // Admin y para quien solo lee (Marketing) aparece siempre.
    visibleWhen: (access, features) => Boolean(features?.panel_ventas) || canAccessPanel(access, 'admin') || canAccessPanel(access, 'clientes_lectura'),
    render: (ctx) => <CrmPanel token={ctx.token} access={ctx.access} />
  },
  {
    path: '/whatsapp',
    label: 'WhatsApp',
    // Bandeja de WhatsApp por fases (Admin → Paneles): el líder entra con
    // whatsapp_inbox_lider, los vendedores con whatsapp_inbox_ventas. Admin
    // la tiene siempre (también en Admin → Ventas IA).
    routeAccess: ['cotizar', 'historial_global', 'admin'],
    visibleWhen: (access, features) => (
      canAccessPanel(access, 'admin')
      || (Boolean(features?.whatsapp_inbox_ventas) && canAccessPanel(access, 'cotizar'))
      || (Boolean(features?.whatsapp_inbox_lider) && canAccessPanel(access, 'historial_global'))
    ),
    render: (ctx) => <WhatsAppInbox token={ctx.token} access={ctx.access} />
  },
  {
    path: '/pedidos',
    label: 'Pedidos',
    routeAccess: ['pedidos_global', 'pedidos_individual'],
    render: (ctx) => (
      <PedidosPanel token={ctx.token} role={ctx.role} access={ctx.access} userId={ctx.user?.id} onStatusUpdated={ctx.onQuoteStatusChanged} />
    )
  },
  {
    path: '/inventory',
    label: 'Inventario',
    routeAccess: ['inventario_global', 'inventario_individual'],
    render: (ctx) => <InventoryPanel token={ctx.token} role={ctx.role} access={ctx.access} />
  },
  {
    path: '/comprar',
    label: 'Compras',
    routeAccess: ['compras_panel'],
    render: (ctx) => <ComprasBoard token={ctx.token} />
  },
  {
    path: '/gastos',
    label: 'Gastos',
    routeAccess: ['gastos_panel'],
    render: (ctx) => <ExpensesPanel token={ctx.token} user={ctx.user} role={ctx.role} />
  },
  {
    path: '/produccion-planificacion',
    label: 'Planificación',
    routeAccess: ['produccion_kanban', 'admin'],
    navAccess: ['produccion_kanban'],
    render: (ctx) => <ProductionPlanning token={ctx.token} />
  },
  {
    path: '/produccion-linea',
    label: 'Línea',
    routeAccess: ['produccion_kanban', 'admin'],
    navAccess: ['produccion_kanban'],
    render: (ctx) => <ProductionLine token={ctx.token} role={ctx.role} />
  },
  {
    path: '/produccion-estacion',
    label: 'Estación',
    routeAccess: ['produccion_kanban', 'admin'],
    navAccess: ['produccion_kanban'],
    render: (ctx) => <ProductionStation token={ctx.token} onCommissionChanged={ctx.onQuoteStatusChanged} />
  },
  {
    path: '/produccion-kanban',
    label: 'Kanban',
    routeAccess: ['produccion_kanban', 'admin'],
    navAccess: ['produccion_kanban'],
    render: (ctx) => <ProductionKanban token={ctx.token} onCommissionChanged={ctx.onQuoteStatusChanged} />
  },
  {
    path: '/produccion-costos',
    label: 'Costo por lote',
    routeAccess: ['admin'],
    navAccess: ['admin'],
    render: (ctx) => <ProductionCosts token={ctx.token} />
  },
  {
    path: '/recepcion',
    label: 'Recepción',
    routeAccess: ['recepcion_panel', 'admin'],
    navAccess: ['recepcion_panel'],
    render: (ctx) => <ProductionReception token={ctx.token} />
  },
  {
    path: '/envio-local',
    label: 'Envío local',
    // Vive en el menú de Almacén: mismos permisos que Inventario (editar
    // los precios lo exige el servidor: solo Almacén/Admin).
    routeAccess: ['inventario_global', 'inventario_individual', 'admin'],
    navAccess: ['inventario_global', 'inventario_individual'],
    render: (ctx) => <EnvioLocalPage token={ctx.token} />
  },
  {
    path: '/combos',
    label: 'Combos',
    routeAccess: ['marketing_combos'],
    render: (ctx) => <Combos token={ctx.token} />
  },
  {
    path: '/campanas',
    label: 'Campañas',
    routeAccess: ['campanas_live', 'admin'],
    render: (ctx) => <CampaignsPanel token={ctx.token} user={ctx.user} role={ctx.role} />
  },
  {
    path: '/live',
    label: 'Live',
    routeAccess: ['campanas_live', 'admin'],
    render: (ctx) => <LivePanel token={ctx.token} role={ctx.role} />
  },
  {
    path: '/marketing-calendario',
    label: 'Calendario',
    routeAccess: ['marketing_calendario', 'admin'],
    render: (ctx) => <MarketingCalendar token={ctx.token} role={ctx.role} />
  },
  {
    path: '/marketing-inversion',
    label: 'Inversión',
    routeAccess: ['marketing_inversion', 'admin'],
    render: (ctx) => <InversionPanel token={ctx.token} />
  },
  {
    path: '/promos',
    label: 'Promos',
    routeAccess: ['marketing_promos', 'admin'],
    render: (ctx) => <PromosPanel token={ctx.token} role={ctx.role} />
  },
  {
    path: '/sitio-web',
    label: 'Sitio web',
    routeAccess: ['sitio_web', 'admin'],
    render: (ctx) => <SiteEditor token={ctx.token} />
  },
  {
    path: '/calendario',
    label: 'Plan del día',
    routeAccess: ['calendario', 'admin'],
    render: (ctx) => <Calendar token={ctx.token} user={ctx.user} />
  },
  {
    path: '/perfil',
    label: 'Perfil',
    routeAccess: null,
    render: (ctx) => <ProfilePanel token={ctx.token} user={ctx.user} onUserUpdated={ctx.onUserUpdated} />
  },
  {
    path: '/montana',
    label: 'La Montaña',
    routeAccess: ['admin'],
    // Hidden on purpose: no aparece en ningún menú (reuniones con pantalla
    // compartida). Se entra escribiendo la URL /#/montana directamente.
    hidden: true,
    render: (ctx) => <ForjaPanel token={ctx.token} />
  },
  {
    path: '/admin',
    label: 'Admin',
    routeAccess: ['admin'],
    render: (ctx) => <AdminPanel token={ctx.token} user={ctx.user} />
  },
  {
    path: '/dashboard',
    label: 'Estadísticas',
    routeAccess: ['admin'],
    render: (ctx) => <AdminDashboard token={ctx.token} />
  }
];

// Menú lateral. Lo de todos los días va siempre a la vista, en este orden; el
// resto se agrupa y se abre al tocarlo. Cada quien ve solo lo que puede abrir.
const SIDEBAR_SECTIONS = [
  { key: 'diario', label: 'Todos los días', daily: true, paths: ['/', '/calendario', '/cotizar', '/whatsapp', '/crm', '/history', '/pedidos', '/inventory'] },
  { key: 'almacen', label: 'Almacén', icon: 'warehouse', paths: ['/recepcion', '/envio-local'] },
  { key: 'produccion', label: 'Producción', icon: 'factory', paths: ['/produccion-planificacion', '/produccion-linea', '/produccion-estacion', '/produccion-kanban', '/produccion-costos'] },
  { key: 'marketing', label: 'Marketing', icon: 'megaphone', paths: ['/marketing-calendario', '/campanas', '/live', '/promos', '/marketing-inversion', '/combos', '/sitio-web'] },
  { key: 'finanzas', label: 'Finanzas', icon: 'wallet', paths: ['/gastos', '/comprar'] },
  { key: 'administracion', label: 'Administración', icon: 'settings', paths: ['/admin', '/dashboard'] }
];

// Materiales, equipos y costos: una pestaña de Admin con acceso directo.
export const COSTING_PATH = '/admin?tab=estructura';

// Icono de cada sección del día a día (y de los accesos del Inicio).
export const NAV_ICON_BY_PATH = {
  '/': 'home',
  '/calendario': 'plan',
  '/cotizar': 'quote',
  '/whatsapp': 'chat',
  '/crm': 'users',
  '/history': 'history',
  '/pedidos': 'orders',
  '/inventory': 'stock',
  '/recepcion': 'warehouse',
  '/envio-local': 'truck',
  '/produccion-planificacion': 'plan',
  '/produccion-linea': 'factory',
  '/produccion-estacion': 'factory',
  '/produccion-kanban': 'kanban',
  '/produccion-costos': 'calculator',
  '/marketing-calendario': 'plan',
  '/campanas': 'megaphone',
  '/live': 'megaphone',
  '/promos': 'megaphone',
  '/marketing-inversion': 'wallet',
  '/combos': 'package',
  '/sitio-web': 'globe',
  '/gastos': 'wallet',
  '/comprar': 'wallet',
  '/admin': 'settings',
  '/dashboard': 'settings'
};

export const allowsAny = (access, keys) =>
  !keys || keys.length === 0 || keys.some((key) => canAccessPanel(access, key));

export function getSidebarSections(access, features = {}) {
  const byPath = new Map(NAV_ITEMS.map((item) => [item.path, item]));
  return SIDEBAR_SECTIONS
    .map((section) => ({
      key: section.key,
      label: section.label,
      icon: section.icon || null,
      daily: Boolean(section.daily),
      items: section.paths
        .map((path) => byPath.get(path))
        .filter((item) => item && !item.hidden && allowsAny(access, item.navAccess || item.routeAccess))
        .filter((item) => !item.feature || features[item.feature])
        .filter((item) => typeof item.visibleWhen !== 'function' || item.visibleWhen(access, features))
        .map(({ path, label }) => ({ to: path, label }))
    }))
    .filter((section) => section.items.length > 0);
}

// Todo lo que el buscador puede abrir: el menú, el perfil y el costeo.
export const getSearchItems = (sections) => {
  const items = sections.flatMap((section) => section.items);
  const isAdmin = items.some((item) => item.to === '/admin');
  return [...items, { to: '/perfil', label: 'Perfil' }, ...(isAdmin ? [{ to: COSTING_PATH, label: 'Costeo' }] : [])];
};

// El Inicio nuevo («Para hoy») es de Admin (permiso inicio_nuevo) y de
// Almacén. Ventas, Marketing y Producción conservan su propio Inicio.
export const usesNewHome = (access, role) => canAccessPanel(access, 'inicio_nuevo') || areaForRole(role) === 'almacen';

export function getNavLabel(pathname) {
  const item = NAV_ITEMS.find((entry) => entry.path === pathname);
  return item ? item.label : 'PCX';
}

// The command center at "/" is available to every authenticated user, so it is
// the universal landing page and the safe redirect target for blocked routes.
export function getDefaultPath() {
  return '/';
}
