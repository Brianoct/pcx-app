import { describe, expect, it } from 'vitest';
import { canSkipChecklist, deliveryInfo, labelNotes, packText, pedidoUrgency, sortStage, stageOf, stageOrder, withPackKeys } from './pedidoRules';

const now = new Date('2026-12-29T12:00:00Z').getTime();
const ago = (h) => new Date(now - h * 3600000).toISOString();
const SITE = 'Cotización hecha por el cliente en el sitio web. Asignada automáticamente a Maria J. Ventas (por turno).';

describe('Pedidos', () => {
  it('etapa y orden: primero el cobro más antiguo, aunque se haya cotizado después', () => {
    expect(['Pagado', 'Confirmado', 'Embalado', 'Enviado', 'Cotizado'].map(stageOf)).toEqual(['prep', 'prep', 'ship', 'sent', null]);
    const list = [{ id: 1, created_at: ago(300), paid_at: ago(1) }, { id: 2, created_at: ago(50), paid_at: ago(40) }, { id: 3, created_at: ago(20) }];
    expect(sortStage(list, 'prep').map((q) => q.id)).toEqual([2, 3, 1]);
    expect(sortStage(list, 'sent').map((q) => q.id)).toEqual([1, 3, 2]);
    // Invertido por la persona, solo en esa etapa.
    expect(sortStage(list, 'prep', { prep: 'new' }).map((q) => q.id)).toEqual([1, 3, 2]);
    expect(sortStage(list, 'sent', { sent: 'old' }).map((q) => q.id)).toEqual([2, 3, 1]);
    expect([stageOrder('ship', { prep: 'new' }), stageOrder('prep', { prep: 'x' }), stageOrder('sent', null)]).toEqual(['old', 'old', 'new']);
  });
  it('atrasado a las 24 h del cobro mientras siga pendiente; la marca manda', () => {
    expect(pedidoUrgency({ status: 'Pagado', paid_at: ago(23), created_at: ago(200) }, now)).toBe('');
    expect(pedidoUrgency({ status: 'Embalado', paid_at: ago(24) }, now)).toBe('late');
    expect(pedidoUrgency({ status: 'Enviado', paid_at: ago(90) }, now)).toBe('');
    expect(pedidoUrgency({ status: 'Pagado', paid_at: ago(1), review_flag_at: ago(1) }, now)).toBe('review');
    expect(pedidoUrgency({ status: 'Pagado' }, now)).toBe('');
  });
  it('recojo o envío solo si el pedido lo dice', () => {
    expect(deliveryInfo({ shipping_notes: `${SITE} Entrega: recojo en tienda en Cochabamba.`, department: 'Cochabamba', store_location: 'Cochabamba' }).kind).toBe('pickup');
    expect(deliveryInfo({ shipping_notes: `${SITE} Entrega: entrega en Cochabamba.` }).kind).toBe('local');
    expect(deliveryInfo({ delivery_fee_bs: '15.00' }).kind).toBe('local');
    expect(deliveryInfo({ department: 'La Paz', store_location: 'Cochabamba' }).kind).toBe('ship');
    expect(deliveryInfo({ department: 'Cochabamba', store_location: 'Cochabamba' })).toBe(null);
  });
  it('la etiqueta no lleva texto interno y conserva lo que escribió una persona', () => {
    expect(labelNotes({ shipping_notes: `${SITE} Entrega: recojo en tienda en Cochabamba. Año Nuevo: 20% de descuento en todos los productos (del 26 al 30 de diciembre) por pedido armado en línea, ya aplicado al total.` })).toBe('');
    expect(labelNotes({ shipping_notes: `${SITE} Entrega: envío a St. Ana. El envío no está cotizado ni incluido en el total. El cliente la cambió: reemplaza a la cotización N.º 12. Nota del sitio (sin verificar): Llamar antes. Va por flota Bolívar.` })).not.toMatch(/Asignada|cotiza|reemplaza|verificar/);
    expect(labelNotes({ shipping_notes: `Cotización hecha por el cliente en el sitio web. Sin vendedor asignado. Entrega: entrega en Santa Cruz. Envío local calculado con la ubicación del cliente: Bs 12.5 (3.2 km), ya incluido en el total. Nota del sitio (sin verificar): Portón azul` })).toBe('Portón azul');
    expect(labelNotes({ shipping_notes: 'Frágil. Entrega: envío a La Paz.' })).toBe('Frágil. Entrega: envío a La Paz.');
    expect(labelNotes({})).toBe('');
  });
  it('claves iguales a las del servidor y permiso de saltar la lista', () => {
    const items = withPackKeys([{ sku: 'l40n', qty: 2, isCheckable: true }, { sku: 'L40N', qty: 2, isCheckable: true }, { sku: 'B1', qty: 1, isCheckable: true, isGift: true }, { displayName: 'Combo', isCheckable: false }]);
    expect(items.map((i) => i.key)).toEqual(['P|L40N|2|1', 'P|L40N|2|2', 'R|B1|1|1', undefined]);
    expect(['Admin', 'Almacen Lider', 'Almacén Líder', 'Almacen', 'Ventas Lider'].map(canSkipChecklist)).toEqual([true, true, true, false, false]);
  });
  it('dice cuántas piezas son los productos por paquete', () => {
    expect(packText({ displayName: 'Gancho 10cm Inox (Docena)', qty: 1 })).toBe('1 docena = 12 piezas');
    expect(packText({ displayName: 'Gancho 10cm Inox (Docena)', qty: 2 })).toBe('2 docenas = 24 piezas');
    expect(packText({ displayName: 'Gancho', pack_label: 'Media docena', pack_pieces: 6, qty: 3 })).toBe('3 medias docenas = 18 piezas');
    expect(packText({ displayName: 'Tarugos', pack_label: 'Bolsa', pack_pieces: 10, qty: 2 })).toBe('Son 20 piezas');
    expect(packText({ displayName: 'Porta Llave', qty: 4 })).toBe('');
  });
});
