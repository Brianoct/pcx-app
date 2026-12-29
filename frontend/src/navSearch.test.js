import { describe, expect, it } from 'vitest';
import { getSearchItems, getSidebarSections, usesNewHome } from './navConfig';
import { alertCount, badgeText, badgeTitle, isShortMenu, matchSections, navBadge, phoneTabs, quotePath } from './navSearch';
import { activeFilterChips, isWebPending } from './quoteSearch';
import { buildAccessForUser } from './roleAccess';

// La cuenta de Admin real también tiene Producción activada.
const accessOf = (role) => buildAccessForUser(role, role === 'Admin' ? { produccion_kanban: true } : null);
const menuOf = (role, features = {}) => getSidebarSections(accessOf(role), features);
const paths = (sections) => sections.flatMap((s) => s.items.map((i) => i.to));
const labels = (items) => items.map((i) => i.label);

describe('menú por puesto', () => {
  it('Admin: ocho secciones diarias en orden y cinco grupos', () => {
    const menu = menuOf('Admin');
    expect(labels(menu[0].items)).toEqual(['Inicio', 'Plan del día', 'Cotizar', 'WhatsApp', 'Clientes', 'Historial', 'Pedidos', 'Inventario']);
    expect(menu.slice(1).map((s) => s.label)).toEqual(['Almacén', 'Producción', 'Marketing', 'Finanzas', 'Administración']);
    expect(isShortMenu(menu)).toBe(false);
  });

  it('ninguna sección se pierde ni se repite', () => {
    const all = paths(menuOf('Admin'));
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([
      '/', '/admin', '/calendario', '/campanas', '/combos', '/comprar', '/cotizar', '/crm', '/dashboard', '/envio-local', '/gastos',
      '/history', '/inventory', '/live', '/marketing-calendario', '/marketing-inversion', '/pedidos', '/produccion-costos',
      '/produccion-estacion', '/produccion-kanban', '/produccion-linea', '/produccion-planificacion', '/promos', '/recepcion', '/sitio-web', '/whatsapp'
    ]);
  });

  it('un vendedor no gana secciones nuevas', () => {
    expect(paths(menuOf('Ventas'))).toEqual(['/', '/calendario', '/cotizar', '/history', '/campanas', '/live']);
    expect(paths(menuOf('Ventas', { whatsapp_inbox_ventas: true, panel_ventas: true }))).toContain('/whatsapp');
    expect(paths(menuOf('Ventas Lider'))).not.toContain('/whatsapp');
    expect(isShortMenu(menuOf('Ventas'))).toBe(true);
  });

  it('el Inicio nuevo es de Admin y Almacén; el resto conserva el suyo', () => {
    const uses = (role) => usesNewHome(accessOf(role), role);
    expect(['Admin', 'Almacen', 'Almacen Lider'].map(uses)).toEqual([true, true, true]);
    expect(['Ventas', 'Ventas Lider', 'Marketing', 'Produccion'].map(uses)).toEqual([false, false, false, false]);
  });

  it('barra del celular: tres secciones según el puesto', () => {
    const tabs = (role, features) => labels(phoneTabs(menuOf(role, features).flatMap((s) => s.items)));
    expect(tabs('Admin')).toEqual(['Cotizar', 'Pedidos', 'WhatsApp']);
    expect(tabs('Almacen')).toEqual(['Cotizar', 'Pedidos', 'Inventario']);
    expect(tabs('Ventas')).toEqual(['Cotizar', 'Historial', 'Plan del día']);
    expect(tabs('Produccion')).toEqual(['Estación', 'Kanban', 'Plan del día']);
  });
});

describe('buscador', () => {
  const items = getSearchItems(menuOf('Admin'));
  const find = (text) => labels(matchSections(items, text));

  it('encuentra por nombre, por palabra del equipo y por frase', () => {
    expect(find('invent')[0]).toBe('Inventario');
    expect(find('estacion')[0]).toBe('Estación');
    expect(find('stock')).toEqual(['Inventario']);
    expect(find('pedidos pendientes')).toEqual(['Pedidos']);
    expect(find('costeo')).toContain('Costeo');
    expect(find('a')).toEqual([]);
    expect(find('rosa quispe')).toEqual([]);
  });

  it('solo ofrece lo que la persona puede abrir', () => {
    const seller = getSearchItems(menuOf('Ventas'));
    expect(matchSections(seller, 'stock')).toEqual([]);
    expect(labels(seller)).not.toContain('Costeo');
  });

  it('abre un pedido en Pedidos y una cotización en Historial', () => {
    const both = new Set(['/pedidos', '/history']);
    expect(quotePath({ id: 5, status: 'Pagado' }, both)).toBe('/pedidos?n=5');
    expect(quotePath({ id: 5, status: 'Cotizado' }, both)).toBe('/history?n=5');
    expect(quotePath({ id: 5, status: 'Pagado' }, new Set(['/history']))).toBe('/history?n=5');
    expect(quotePath({ id: 5, status: 'Cotizado' }, new Set(['/pedidos']))).toBe(null);
  });
});

describe('números', () => {
  const summary = { orders: { prep: 12 }, whatsapp: { unread: 1 }, web: { count: 2 }, review: { count: 3 } };
  it('menú y campana', () => {
    expect(navBadge('/pedidos', summary)).toBe(12);
    expect(navBadge('/pedidos', null)).toBe(0);
    expect(badgeTitle('/whatsapp', 1)).toBe('1 chat sin leer');
    expect(badgeText(120)).toBe('99+');
    expect(alertCount(summary)).toBe(5);
    expect(alertCount({ web: null, review: null })).toBe(0);
  });

  it('pedido web sin cerrar: Cotizado, del sitio y de las últimas 48 h', () => {
    const now = Date.parse('2027-01-10T12:00:00Z');
    const quote = { status: 'Cotizado', origen_detalle: 'sitio web · tienda', created_at: '2027-01-09T12:00:00Z' };
    expect(isWebPending(quote, now)).toBe(true);
    expect(isWebPending({ ...quote, status: 'Pagado' }, now)).toBe(false);
    expect(isWebPending({ ...quote, phone_status: 'equivocado' }, now)).toBe(false);
    expect(isWebPending({ ...quote, origen_detalle: 'TikTok' }, now)).toBe(false);
    expect(isWebPending({ ...quote, created_at: '2027-01-08T11:00:00Z' }, now)).toBe(false);
    expect(activeFilterChips({ web: true })).toEqual([{ key: 'web', label: 'Pedidos web sin cerrar (48 h)' }]);
  });
});
