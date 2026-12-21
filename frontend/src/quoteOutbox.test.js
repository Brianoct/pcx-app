// Cotización hecha sin conexión que se envía cuando la oferta ya empezó o ya
// terminó: no se pierde ni se le cambia el precio sola; queda en la cola para
// revisarla en Cotizar.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./apiClient', () => ({ apiRequest: vi.fn() }));

const memoryStorage = () => {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); }
  };
};
const target = new EventTarget();
globalThis.window = {
  localStorage: memoryStorage(),
  sessionStorage: memoryStorage(),
  addEventListener: target.addEventListener.bind(target),
  removeEventListener: target.removeEventListener.bind(target),
  dispatchEvent: target.dispatchEvent.bind(target)
};

const { apiRequest } = await import('./apiClient');
const outbox = await import('./outbox');
const {
  campaignConflictCode, campaignConflictMessage, frozenQuoteSummary, isFrozenQuoteItem,
  QUOTE_REVIEW_EVENT, reviewComparison, reviewPrefill, stashQuoteReview, takeQuoteReview
} = await import('./quoteOutbox');

const conflict = (code) => Object.assign(new Error('rechazada'), { status: 409, payload: { code, error: 'x' } });

// Lo que Cotizar encola: 1 tablero de 900 + accesorio de 82.33, con Navidad 15%.
const campaignBody = {
  customer_name: 'Ana Pérez', customer_phone: '70000001', venta_type: 'sf',
  rows: [{ sku: 'T1', qty: 1, unitPrice: 900, lineTotal: 900 }, { sku: 'A1', qty: 1, unitPrice: 82.33, lineTotal: 82.33 }],
  subtotal: 982.33, total: 834.98, discount_percent: 15, campaign_key: 'nav',
  store_location: 'Cochabamba', department: 'Cochabamba', provincia: 'Cercado', ciudad: 'Cochabamba', dest_geo_id: 31,
  selected_promo_ids: [4], coupon_code: null, delivery_fee_bs: 0
};
const listBody = { ...campaignBody, total: 982.33, discount_percent: 0, campaign_key: null };
const enqueueQuote = (body) => outbox.enqueueOutboxAction({
  request: { path: '/api/quotes', method: 'POST', body, headers: { 'X-Idempotency-Key': 'k-1' } }
});

beforeEach(() => {
  outbox.getOutboxItems().forEach((item) => outbox.cancelOutboxItem(item.id));
  apiRequest.mockReset();
});

describe('la cola no pierde ni reprecia una cotización que cruzó la campaña', () => {
  it.each([
    ['campaign_ended', campaignBody, 'la oferta ya había terminado'],
    ['campaign_required', listBody, 'ya estaba vigente una oferta']
  ])('409 %s: queda detenida, intacta y con explicación', async (code, body, phrase) => {
    const queued = enqueueQuote(body);
    apiRequest.mockRejectedValueOnce(conflict(code));
    await outbox.processOutboxQueue('token');

    const [item] = outbox.getOutboxItems();
    expect(outbox.getOutboxItems()).toHaveLength(1);
    expect(item.id).toBe(queued.id);
    expect(item.status).toBe('error');
    expect(item.retryable).toBe(false);
    expect(item.last_error_type).toBe('campaign');
    expect(item.last_error_code).toBe(code);
    expect(item.user_message).toContain(phrase);
    expect(item.user_message).toContain('Ana Pérez');
    expect(item.user_message).toContain(`${body.total.toFixed(2)} Bs`);
    expect(item.user_message).toContain('no se le cambió el precio');
    // El cuerpo que se cotizó sigue igual, con su clave de idempotencia.
    expect(item.request.body).toEqual(body);
    expect(item.request.headers).toEqual({ 'X-Idempotency-Key': 'k-1' });
    expect(isFrozenQuoteItem(item)).toBe(true);

    // No se reintenta sola ni se manda con otro precio.
    await outbox.processOutboxQueue('token');
    await outbox.processOutboxQueue('token');
    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(outbox.getOutboxItems()[0].request.body).toEqual(body);
  });

  it('si se envía dentro de la misma ventana, se guarda normal y sale de la cola', async () => {
    enqueueQuote(campaignBody);
    apiRequest.mockResolvedValueOnce({ id: 1 });
    await outbox.processOutboxQueue('token');
    expect(outbox.getOutboxItems()).toHaveLength(0);
  });

  it('otros 409 (conflicto de edición) siguen como antes', () => {
    const editConflict = Object.assign(new Error('x'), { status: 409, payload: { error: 'otro cambió' } });
    expect(outbox.classifyOutboxError(editConflict).type).not.toBe('campaign');
    expect(outbox.classifyOutboxError(editConflict)).toEqual(outbox.classifyOutboxError(Object.assign(new Error('x'), { status: 409 })));
    expect(campaignConflictCode(editConflict)).toBe(null);
    expect(campaignConflictCode(Object.assign(new Error('x'), { status: 400, payload: { code: 'campaign_ended' } }))).toBe(null);
    // Un rechazo de campaña en otra ruta no es una cotización para revisar.
    expect(isFrozenQuoteItem({ status: 'error', last_error_type: 'campaign', request: { method: 'PUT', path: '/api/quotes/3' } })).toBe(false);
    expect(isFrozenQuoteItem({ status: 'pending', request: { method: 'POST', path: '/api/quotes' } })).toBe(false);
  });
});

describe('revisión en Cotizar', () => {
  it('resume lo cotizado sin tocarlo', () => {
    const frozen = frozenQuoteSummary({ ...campaignBody, total: 859.98, delivery_fee_bs: 25 });
    expect(frozen).toMatchObject({ customerName: 'Ana Pérez', lines: 2, units: 2, subtotal: 982.33, total: 859.98, deliveryFee: 25, campaignKey: 'nav' });
    expect(frozen.productsTotal).toBeCloseTo(834.98, 2);
    expect(frozen.discountPercent).toBeCloseTo(15, 1);
    expect(campaignConflictMessage('campaign_ended', {}).userMessage).toContain('La cotización se hizo');
  });

  it('lleva los datos a Cotizar pero NO el descuento', () => {
    const item = { id: 'ob-1', last_error_code: 'campaign_ended', request: { body: campaignBody } };
    const prefill = reviewPrefill(item);
    expect(prefill).toMatchObject({
      outboxId: 'ob-1', code: 'campaign_ended', customerName: 'Ana Pérez', customerPhone: '70000001', ventaType: 'sf',
      storeLocation: 'Cochabamba', selectedPromoIds: [4], delivery: null,
      destination: { id: 31, departamento: 'Cochabamba', provincia: 'Cercado', municipio: 'Cochabamba' }
    });
    expect(prefill.rows).toEqual(campaignBody.rows);
    expect(prefill.frozen.total).toBe(834.98);
    expect(Object.keys(prefill)).not.toContain('discountPercent');
    expect(Object.keys(prefill)).not.toContain('campaignKey');
    expect(reviewPrefill({ request: { body: { ...campaignBody, delivery_fee_bs: 25, delivery_label: 'Moto' } } }).delivery)
      .toEqual({ in_range: true, price_bs: 25, label: 'Moto', gps: null });
  });

  it('pasa de la cola a Cotizar una sola vez, por sessionStorage + evento', () => {
    const storage = memoryStorage();
    let events = 0;
    window.addEventListener(QUOTE_REVIEW_EVENT, () => { events += 1; });
    expect(stashQuoteReview({ id: 'ob-1', last_error_code: 'campaign_ended', request: { body: campaignBody } }, storage)).toBe(true);
    expect(events).toBe(1);
    expect(takeQuoteReview(storage).outboxId).toBe('ob-1');
    expect(takeQuoteReview(storage)).toBe(null);
    storage.setItem('pcx.quoteReview', '{mal json');
    expect(takeQuoteReview(storage)).toBe(null);
    expect(stashQuoteReview({}, null)).toBe(false);
  });

  it('terminó la oferta: hoy sale a lista y se puede respetar lo cotizado', () => {
    const frozen = frozenQuoteSummary(campaignBody);
    const now = reviewComparison(frozen, { currentTotal: 982.33, listSubtotal: 982.33 });
    expect(now).toMatchObject({ same: false, canHonor: true });
    expect(now.honorTarget).toBeCloseTo(834.98, 2);
    expect(now.difference).toBeCloseTo(147.35, 2);
    // Una vez respetado, el total coincide y no hay nada que avisar.
    expect(reviewComparison(frozen, { currentTotal: 834.98, listSubtotal: 982.33 })).toMatchObject({ same: true, canHonor: false });
  });

  it('empezó la oferta: hoy sale más barato y NO se puede guardar por encima', () => {
    const frozen = frozenQuoteSummary(listBody);
    expect(reviewComparison(frozen, { currentTotal: 834.98, listSubtotal: 982.33, campaignFloorTotal: 834.98 }))
      .toMatchObject({ same: false, canHonor: false });
    // Si lo cotizado ya era más bajo que la oferta (20% negociado), sí se respeta.
    const negotiated = frozenQuoteSummary({ ...listBody, total: 785.86 });
    expect(reviewComparison(negotiated, { currentTotal: 834.98, listSubtotal: 982.33, campaignFloorTotal: 834.98 }).canHonor).toBe(true);
  });

  it('con envío: se respeta el total de productos y el envío va aparte', () => {
    const frozen = frozenQuoteSummary({ ...campaignBody, total: 859.98, delivery_fee_bs: 25 });
    const now = reviewComparison(frozen, { currentTotal: 1007.33, listSubtotal: 982.33, deliveryFee: 25 });
    expect(now.canHonor).toBe(true);
    expect(now.honorTarget).toBeCloseTo(834.98, 2);
  });
});
