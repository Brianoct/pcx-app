import { lazy } from 'react';
import { canAccessPanel } from './roleAccess';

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
const MejorasPanel = lazy(() => import('./MejorasPanel'));
const BonoPanel = lazy(() => import('./BonoPanel'));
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
 * The array order is the display order of the non-admin nav (first 7 visible,
 * rest under "Más").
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
    render: (ctx) => <QuoteTool token={ctx.token} user={ctx.user} />
  },
  {
    path: '/history',
    label: 'Historial',
    routeAccess: ['historial_global', 'historial_individual'],
    render: (ctx) => (
      <QuoteHistory token={ctx.token} role={ctx.role} access={ctx.access} onStatusUpdated={ctx.onQuoteStatusChanged} />
    )
  },
  {
    path: '/crm',
    label: 'Clientes',
    // Marketing entra en modo lectura (clientes_lectura): mismo CRM que Ventas.
    routeAccess: ['cotizar', 'historial_global', 'clientes_lectura'],
    // Para Ventas aparece cuando el admin activa el Panel de Ventas; para
    // quien solo lee (Marketing) aparece siempre.
    visibleWhen: (access, features) => Boolean(features?.panel_ventas) || canAccessPanel(access, 'clientes_lectura'),
    render: (ctx) => <CrmPanel token={ctx.token} user={ctx.user} />
  },
  {
    path: '/whatsapp',
    label: 'WhatsApp',
    // Bandeja de WhatsApp por fases (Admin → Paneles): el líder entra con
    // whatsapp_inbox_lider, los vendedores con whatsapp_inbox_ventas. Admin
    // la tiene siempre en Admin → Ventas IA; aquí aparece solo para el equipo.
    routeAccess: ['cotizar', 'historial_global', 'admin'],
    visibleWhen: (access, features) => (
      (Boolean(features?.whatsapp_inbox_ventas) && canAccessPanel(access, 'cotizar'))
      || (Boolean(features?.whatsapp_inbox_lider) && canAccessPanel(access, 'historial_global') && !canAccessPanel(access, 'admin'))
    ),
    render: (ctx) => <WhatsAppInbox token={ctx.token} user={ctx.user} />
  },
  {
    path: '/pedidos',
    label: 'Pedidos',
    routeAccess: ['pedidos_global', 'pedidos_individual'],
    render: (ctx) => (
      <PedidosPanel token={ctx.token} role={ctx.role} access={ctx.access} onStatusUpdated={ctx.onQuoteStatusChanged} />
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
    path: '/mejoras',
    label: 'Mejoras',
    routeAccess: ['proyectos_panel', 'admin'],
    navAccess: ['proyectos_panel'],
    render: (ctx) => <MejorasPanel token={ctx.token} user={ctx.user} />
  },
  {
    path: '/bono',
    label: 'Bono',
    routeAccess: ['proyectos_panel', 'admin'],
    navAccess: ['proyectos_panel'],
    render: (ctx) => <BonoPanel token={ctx.token} user={ctx.user} />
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

// Sidebar groups, shown to every user. A section renders only when the user
// can see at least one of its items, so most roles get a short sidebar.
const SIDEBAR_SECTIONS = [
  { key: 'principal', label: 'Principal', paths: ['/', '/calendario'] },
  { key: 'ventas', label: 'Ventas', paths: ['/cotizar', '/whatsapp', '/crm', '/history'] },
  { key: 'almacen', label: 'Almacén', paths: ['/pedidos', '/inventory', '/recepcion', '/envio-local'] },
  { key: 'produccion', label: 'Producción', paths: ['/produccion-planificacion', '/produccion-linea', '/produccion-estacion', '/produccion-kanban', '/produccion-costos'] },
  { key: 'mejoras', label: 'Mejoras', paths: ['/mejoras', '/bono'] },
  { key: 'marketing', label: 'Marketing', paths: ['/marketing-calendario', '/campanas', '/live', '/promos', '/marketing-inversion', '/combos', '/sitio-web'] },
  { key: 'finanzas', label: 'Finanzas', paths: ['/gastos'] },
  { key: 'administracion', label: 'Administración', paths: ['/comprar', '/admin', '/dashboard'] }
];

export const allowsAny = (access, keys) =>
  !keys || keys.length === 0 || keys.some((key) => canAccessPanel(access, key));

export function getSidebarSections(access, features = {}) {
  const byPath = new Map(NAV_ITEMS.map((item) => [item.path, item]));
  return SIDEBAR_SECTIONS
    .map((section) => ({
      key: section.key,
      label: section.label,
      items: section.paths
        .map((path) => byPath.get(path))
        .filter((item) => item && !item.hidden && allowsAny(access, item.navAccess || item.routeAccess))
        .filter((item) => !item.feature || features[item.feature])
        .filter((item) => typeof item.visibleWhen !== 'function' || item.visibleWhen(access, features))
        .map(({ path, label }) => ({ to: path, label }))
    }))
    .filter((section) => section.items.length > 0);
}

export function getNavLabel(pathname) {
  const item = NAV_ITEMS.find((entry) => entry.path === pathname);
  return item ? item.label : 'PCX';
}

// The command center at "/" is available to every authenticated user, so it is
// the universal landing page and the safe redirect target for blocked routes.
export function getDefaultPath() {
  return '/';
}
