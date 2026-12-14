// Promos — la caja de herramientas de marketing para Cotizar.
// Cada herramienta se activa por ventana de fechas (idealmente junto a una
// campaña); Cotizar la muestra al vendedor y la estampa en la proforma.
// Herramientas de hoy: Envío gratis y Sorteo (tickets ponderados por compra).
// La lista crecerá y se podará según resultados — por eso todo es config, no código.
import { useCallback, useEffect, useState } from 'react';
import jsPDF from 'jspdf';
import { apiRequest } from './apiClient';

const TOOL_META = {
  envio_gratis: { icon: '🚚', label: 'Envío gratis' },
  sorteo: { icon: '🎟️', label: 'Sorteo' },
  cupon: { icon: '🎫', label: 'Cupón próxima compra' },
  regalo: { icon: '🎁', label: 'Regalo por compra' },
  descuento_accesorios: { icon: '🔩', label: 'Descuento en accesorios' }
};

// Tickets físicos para el sorteo en vivo (TikTok): un talón recortable por
// ticket PAGADO — el código con 4 tickets sale 4 veces en la urna, igual que
// en el sorteo automático ponderado.
const printSorteoTickets = (tool, codes) => {
  const slips = [];
  codes
    .filter((code) => Number(code.tickets || 0) > 0)
    .forEach((code) => {
      for (let n = 1; n <= Number(code.tickets); n += 1) {
        slips.push({ ...code, slipNumber: n });
      }
    });
  if (slips.length === 0) return 0;

  const doc = new jsPDF();
  const cols = 2;
  const rows = 7;
  const colW = 92;
  const rowH = 38;
  const marginX = 9;
  const marginY = 11;
  const perPage = cols * rows;

  slips.forEach((slip, idx) => {
    const pos = idx % perPage;
    if (idx > 0 && pos === 0) doc.addPage();
    const x = marginX + (pos % cols) * (colW + 6);
    const y = marginY + Math.floor(pos / cols) * rowH;

    doc.setDrawColor(180, 83, 9);
    doc.setLineDashPattern([1.6, 1.4], 0);
    doc.roundedRect(x, y, colW, rowH - 5, 2, 2, 'D');
    doc.setLineDashPattern([], 0);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(180, 83, 9);
    doc.text(String(tool.name || 'SORTEO').toUpperCase(), x + 5, y + 7);

    doc.setFontSize(17);
    doc.setTextColor(30, 41, 59);
    doc.text(String(slip.code || ''), x + 5, y + 16.5);
    doc.setFontSize(9);
    doc.setTextColor(120, 113, 108);
    doc.text(`Ticket ${slip.slipNumber} de ${slip.tickets}`, x + colW - 5, y + 16.5, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(68, 64, 60);
    doc.text(String(slip.customer_name || 'Cliente'), x + 5, y + 23.5);
    doc.setFontSize(8.5);
    doc.setTextColor(120, 113, 108);
    doc.text(`Tel: ${slip.customer_phone || ''}`, x + 5, y + 28.5);
  });

  const safeName = String(tool.name || 'sorteo').trim().replace(/\s+/g, '_');
  doc.save(`tickets_${safeName}.pdf`);
  return slips.length;
};

const money = (value) => `${Math.round(Number(value || 0)).toLocaleString('es-BO')} Bs`;

const formatDate = (value) => {
  if (!value) return null;
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('es-BO', { day: 'numeric', month: 'short', year: 'numeric' });
};

const windowLabel = (tool) => {
  const start = formatDate(tool.starts_on);
  const end = formatDate(tool.ends_on);
  if (start && end) return `${start} — ${end}`;
  if (end) return `hasta ${end}`;
  if (start) return `desde ${start}`;
  return 'sin fecha límite';
};

const configSummary = (tool) => {
  const config = tool.config || {};
  const parts = [];
  if (Number(config.min_total) > 0) parts.push(`compra mínima ${money(config.min_total)}`);
  if (tool.tool === 'sorteo') {
    if (Number(config.bs_per_ticket) > 0) {
      parts.push(`1 ticket por cada ${money(config.bs_per_ticket)} (máx. ${config.max_tickets || 5})`);
    } else {
      parts.push('1 ticket por cliente');
    }
  }
  if (tool.tool === 'cupon') {
    parts.push(`${Number(config.discount_percent || 0)}% dcto en la próxima compra`);
    parts.push(`válido ${Number(config.validity_days || 30)} días desde el pago`);
  }
  if (tool.tool === 'descuento_accesorios') {
    parts.push(`${Number(config.discount_percent || 0)}% dcto en todos los accesorios de la compra`);
  }
  if (tool.tool === 'regalo') {
    const items = Array.isArray(config.gift_items)
      ? config.gift_items
      : (Array.isArray(config.gift_skus) ? config.gift_skus.map((sku) => ({ sku, qty: 1 })) : []);
    const perSale = (item) => (Number(item.qty) > 1 ? `${item.qty}× ` : '');
    const itemsLabel = items.map((item) => `${perSale(item)}${item.name || item.sku}`).join(config.gift_mode === 'eleccion' ? ' / ' : ' + ');
    parts.push(config.gift_mode === 'eleccion'
      ? `cada venta se lleva 1 regalo a elegir: ${itemsLabel}`
      : `regalo: ${itemsLabel}`);
    if (Number(config.gift_limit) > 0) parts.push(`hay ${config.gift_limit} de cada regalo, hasta agotar`);
    // Elección con más de 1 por venta casi siempre es un error de carga.
    if (config.gift_mode === 'eleccion' && items.some((item) => Number(item.qty) > 1)) {
      parts.push('⚠️ cada venta se lleva más de 1 unidad: abre Editar y guarda para dejarlo en 1');
    }
  }
  if (config.exclusion_group) parts.push(`grupo «${config.exclusion_group}» (no combina con su grupo)`);
  return parts.join(' · ');
};

const couponStatusLabel = (code) => {
  if (code.status === 'canjeada') {
    return `✓ Canjeado${code.redeemed_quote_id ? ` en #${code.redeemed_quote_id}` : ''}`;
  }
  if (code.status === 'valida') {
    const expires = code.meta?.expires_on;
    return `Activo${expires ? ` · vence ${formatDate(expires)}` : ''}`;
  }
  return 'Pendiente de pago';
};

const EMPTY_FORM = {
  tool: 'envio_gratis',
  name: '',
  starts_on: '',
  ends_on: '',
  campaign_id: '',
  min_total: '',
  exclusion_group: '',
  bs_per_ticket: '',
  max_tickets: '5',
  discount_percent: '10',
  validity_days: '30',
  gift_mode: 'eleccion',
  gift_limit: '',
  gift_items: [],
  gift_pick: '',
  gift_pick_qty: '1'
};

export default function PromosPanel({ token, role }) {
  const canManage = /admin|marketing lider/i.test(String(role || ''));
  const [tools, setTools] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  // Herramienta que se está editando (null = el formulario crea una nueva).
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [codesByTool, setCodesByTool] = useState({});
  const [drawingId, setDrawingId] = useState(null);

  const load = useCallback(() => {
    apiRequest('/api/promos', { token })
      .then((data) => { setTools(Array.isArray(data?.tools) ? data.tools : []); setError(''); })
      .catch((err) => setError(err.message || 'No se pudo cargar'))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    apiRequest('/api/campaigns', { token })
      .then((data) => setCampaigns(Array.isArray(data?.campaigns) ? data.campaigns : []))
      .catch(() => {});
  }, [token]);

  // Catálogo para el picker de regalos (sku + nombre alcanza).
  const [products, setProducts] = useState([]);
  useEffect(() => {
    apiRequest('/api/product-catalog', { token })
      .then((data) => {
        const rows = Array.isArray(data) ? data : (Array.isArray(data?.products) ? data.products : []);
        setProducts(rows.map((row) => ({ sku: String(row.sku || '').toUpperCase(), name: row.name || row.sku })));
      })
      .catch(() => {});
  }, [token]);

  const addGiftItem = () => {
    setForm((prev) => {
      const sku = String(prev.gift_pick || '').trim().toUpperCase();
      const qty = Math.max(1, Math.min(100, Number.parseInt(prev.gift_pick_qty, 10) || 1));
      if (!sku || prev.gift_items.some((item) => item.sku === sku)) {
        return { ...prev, gift_pick: '', gift_pick_qty: '1' };
      }
      return { ...prev, gift_items: [...prev.gift_items, { sku, qty }], gift_pick: '', gift_pick_qty: '1' };
    });
  };

  // Unidades de un regalo que se lleva CADA venta (casi siempre 1).
  const setGiftItemQty = (sku, value) => {
    const qty = Math.max(1, Math.min(100, Number.parseInt(value, 10) || 1));
    setForm((prev) => ({ ...prev, gift_items: prev.gift_items.map((item) => (item.sku === sku ? { ...item, qty } : item)) }));
  };

  // Carga una herramienta existente en el formulario para corregirla.
  const startEdit = (tool) => {
    const config = tool.config || {};
    const items = Array.isArray(config.gift_items)
      ? config.gift_items
      : (Array.isArray(config.gift_skus) ? config.gift_skus.map((sku) => ({ sku, qty: 1 })) : []);
    const text = (value) => (value === undefined || value === null ? '' : String(value));
    setForm({
      ...EMPTY_FORM,
      tool: tool.tool,
      name: tool.name || '',
      starts_on: text(tool.starts_on).slice(0, 10),
      ends_on: text(tool.ends_on).slice(0, 10),
      campaign_id: text(tool.campaign_id),
      min_total: text(config.min_total),
      exclusion_group: text(config.exclusion_group),
      bs_per_ticket: text(config.bs_per_ticket),
      max_tickets: text(config.max_tickets ?? EMPTY_FORM.max_tickets),
      discount_percent: text(config.discount_percent ?? EMPTY_FORM.discount_percent),
      validity_days: text(config.validity_days ?? EMPTY_FORM.validity_days),
      gift_mode: config.gift_mode === 'eleccion' ? 'eleccion' : 'paquete',
      gift_limit: text(config.gift_limit),
      gift_items: items.map((item) => ({ sku: String(item.sku || '').toUpperCase(), qty: Math.max(1, Number.parseInt(item.qty, 10) || 1) }))
    });
    setEditingId(tool.id);
    setShowForm(true);
    setError('');
    setNotice('');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeForm = () => { setForm(EMPTY_FORM); setEditingId(null); setShowForm(false); };

  const removeGiftItem = (sku) => {
    setForm((prev) => ({ ...prev, gift_items: prev.gift_items.filter((item) => item.sku !== sku) }));
  };

  // Regalo a elección: cada venta se lleva 1 unidad del regalo elegido.
  const isChoice = form.gift_mode === 'eleccion';

  const productName = (sku) => products.find((p) => p.sku === sku)?.name || sku;

  const setField = (field) => (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }));

  const createTool = async (event) => {
    event.preventDefault();
    if (!form.name.trim()) { setError('Ponle un nombre a la herramienta'); return; }
    setSaving(true);
    setError('');
    try {
      const config = {};
      if (form.min_total !== '') config.min_total = Number(form.min_total);
      if (form.exclusion_group.trim()) config.exclusion_group = form.exclusion_group.trim();
      if (form.tool === 'sorteo') {
        if (form.bs_per_ticket !== '') config.bs_per_ticket = Number(form.bs_per_ticket);
        if (form.max_tickets !== '') config.max_tickets = Number(form.max_tickets);
      }
      if (form.tool === 'cupon') {
        config.discount_percent = Number(form.discount_percent || 10);
        config.validity_days = Number(form.validity_days || 30);
      }
      if (form.tool === 'descuento_accesorios') {
        config.discount_percent = Number(form.discount_percent || 10);
      }
      if (form.tool === 'regalo') {
        if (form.gift_items.length === 0) {
          setError('Elige al menos un producto de regalo');
          setSaving(false);
          return;
        }
        config.gift_mode = form.gift_mode === 'eleccion' ? 'eleccion' : 'paquete';
        // A elección siempre es 1 unidad por venta: el total va en gift_limit.
        config.gift_items = config.gift_mode === 'eleccion'
          ? form.gift_items.map((item) => ({ ...item, qty: 1 }))
          : form.gift_items;
        if (Number(form.gift_limit) > 0) config.gift_limit = Number(form.gift_limit);
      }
      const body = {
        name: form.name.trim(),
        starts_on: form.starts_on || null,
        ends_on: form.ends_on || null,
        campaign_id: form.campaign_id || null,
        config
      };
      if (editingId) {
        // Editar no cambia el tipo de herramienta ni si está activa.
        await apiRequest(`/api/promos/${editingId}`, { method: 'PATCH', token, body });
      } else {
        await apiRequest('/api/promos', { method: 'POST', token, body: { ...body, tool: form.tool, active: false } });
      }
      const wasEditing = Boolean(editingId);
      closeForm();
      setNotice(wasEditing ? 'Cambios guardados.' : 'Herramienta creada. Actívala cuando estés listo.');
      load();
    } catch (err) {
      setError(err.message || (editingId ? 'No se pudo guardar' : 'No se pudo crear'));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (tool) => {
    setError('');
    try {
      await apiRequest(`/api/promos/${tool.id}`, { method: 'PATCH', token, body: { active: !tool.active } });
      setNotice(tool.active ? `"${tool.name}" desactivada.` : `"${tool.name}" activada: Cotizar ya la muestra.`);
      load();
    } catch (err) {
      setError(err.message || 'No se pudo actualizar');
    }
  };

  const removeTool = async (tool) => {
    if (!window.confirm(`¿Eliminar "${tool.name}"? Se pierde su registro de códigos.`)) return;
    setError('');
    try {
      await apiRequest(`/api/promos/${tool.id}`, { method: 'DELETE', token });
      setNotice('Herramienta eliminada.');
      load();
    } catch (err) {
      setError(err.message || 'No se pudo eliminar');
    }
  };

  const toggleRegistry = async (tool) => {
    if (expandedId === tool.id) { setExpandedId(null); return; }
    setExpandedId(tool.id);
    try {
      const data = await apiRequest(`/api/promos/${tool.id}/codes`, { token });
      setCodesByTool((prev) => ({ ...prev, [tool.id]: Array.isArray(data?.codes) ? data.codes : [] }));
    } catch (err) {
      setError(err.message || 'No se pudo cargar el registro');
    }
  };

  // Sorteo en vivo (TikTok): el ganador se saca a mano de la urna con los
  // tickets impresos; aquí solo se registra el resultado en el sistema.
  const markWinner = async (tool, code) => {
    if (!window.confirm(`Registrar a ${code.customer_name || code.code} (${code.code}) como ganador del sorteo "${tool.name}". ¿Confirmar?`)) return;
    setError('');
    try {
      await apiRequest(`/api/promos/${tool.id}/winner`, { method: 'PATCH', token, body: { code_id: code.id } });
      setNotice(`🏆 Ganador registrado: ${code.customer_name || 'cliente'} (${code.code}).`);
      load();
      const codes = await apiRequest(`/api/promos/${tool.id}/codes`, { token });
      setCodesByTool((prev) => ({ ...prev, [tool.id]: Array.isArray(codes?.codes) ? codes.codes : [] }));
    } catch (err) {
      setError(err.message || 'No se pudo registrar el ganador');
    }
  };

  const printTickets = async (tool) => {
    setError('');
    try {
      const data = await apiRequest(`/api/promos/${tool.id}/codes`, { token });
      const codes = Array.isArray(data?.codes) ? data.codes : [];
      const printed = printSorteoTickets(tool, codes);
      setNotice(printed > 0
        ? `${printed} ticket${printed > 1 ? 's' : ''} listos para imprimir y recortar (solo compras pagadas).`
        : 'Aún no hay tickets pagados para imprimir.');
    } catch (err) {
      setError(err.message || 'No se pudieron generar los tickets');
    }
  };

  const runDraw = async (tool) => {
    if (!window.confirm(`Realizar el sorteo de "${tool.name}" ahora. El ganador se elige al azar ponderado por tickets pagados. ¿Continuar?`)) return;
    setDrawingId(tool.id);
    setError('');
    try {
      const data = await apiRequest(`/api/promos/${tool.id}/draw`, { method: 'POST', token });
      const winner = data?.winner;
      setNotice(winner
        ? `🏆 Ganador: ${winner.customer_name || 'cliente'} (${winner.code}) con ${winner.tickets} de ${winner.total_tickets} tickets.`
        : 'Sorteo realizado.');
      load();
      const codes = await apiRequest(`/api/promos/${tool.id}/codes`, { token });
      setCodesByTool((prev) => ({ ...prev, [tool.id]: Array.isArray(codes?.codes) ? codes.codes : [] }));
    } catch (err) {
      setError(err.message || 'No se pudo realizar el sorteo');
    } finally {
      setDrawingId(null);
    }
  };

  if (loading) return <div className="container prod-page"><p className="dashboard-muted">Cargando promos…</p></div>;

  return (
    <div className="container prod-page">
      {error && <div className="camp-error">{error}</div>}
      {notice && <div className="promo-notice" onClick={() => setNotice('')}>{notice}</div>}

      {canManage && (
        <div className="promo-toolbar">
          <button type="button" className="btn btn-primary" onClick={() => (showForm ? closeForm() : setShowForm(true))}>
            {showForm ? 'Cancelar' : '+ Nueva herramienta'}
          </button>
        </div>
      )}

      {showForm && canManage && (
        <form className="card promo-form" onSubmit={createTool}>
          {editingId && <h3 className="promo-form-title">Editar: {form.name || 'herramienta'}</h3>}
          <div className="promo-form-grid">
            <label>
              Herramienta
              <select value={form.tool} onChange={setField('tool')} disabled={Boolean(editingId)} title={editingId ? 'El tipo no se cambia al editar' : undefined}>
                <option value="envio_gratis">🚚 Envío gratis</option>
                <option value="sorteo">🎟️ Sorteo</option>
                <option value="cupon">🎫 Cupón próxima compra</option>
                <option value="regalo">🎁 Regalo por compra</option>
                <option value="descuento_accesorios">🔩 Descuento en accesorios</option>
              </select>
            </label>
            <label>
              Nombre (aparece en la proforma)
              <input
                type="text"
                maxLength={120}
                placeholder={form.tool === 'sorteo' ? 'Sorteo aniversario PCX' : 'Envío gratis agosto'}
                value={form.name}
                onChange={setField('name')}
              />
            </label>
            <label>
              Campaña vinculada (opcional)
              <select value={form.campaign_id} onChange={setField('campaign_id')}>
                <option value="">— Sin campaña —</option>
                {campaigns.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>
                    {campaign.kind === 'live' ? '🔴 ' : '📣 '}{campaign.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Inicio (opcional)
              <input type="date" value={form.starts_on} onChange={setField('starts_on')} />
            </label>
            <label>
              Fin (fecha límite para el cliente)
              <input type="date" value={form.ends_on} onChange={setField('ends_on')} />
            </label>
            <label>
              Compra mínima (Bs{form.tool === 'sorteo' ? ', para participar' : form.tool === 'cupon' ? ', para ganar el cupón' : ', 0 = siempre'})
              <input type="number" min="0" step="1" placeholder="0" value={form.min_total} onChange={setField('min_total')} />
            </label>
            <label>
              Grupo de exclusión (opcional)
              <input
                type="text"
                maxLength={40}
                placeholder="ej. descuentos"
                value={form.exclusion_group}
                onChange={setField('exclusion_group')}
              />
              <small className="promo-field-hint">
                Las promos del MISMO grupo no se combinan en una venta (el vendedor elige una).
                Sin grupo, la promo se puede combinar con las demás.
              </small>
            </label>
            {form.tool === 'sorteo' && (
              <>
                <label>
                  Bs por ticket (vacío = 1 ticket fijo)
                  <input type="number" min="0" step="1" placeholder="500" value={form.bs_per_ticket} onChange={setField('bs_per_ticket')} />
                </label>
                <label>
                  Máximo de tickets por compra
                  <input type="number" min="1" max="100" step="1" value={form.max_tickets} onChange={setField('max_tickets')} />
                </label>
              </>
            )}
            {form.tool === 'cupon' && (
              <>
                <label>
                  Descuento del cupón (%)
                  <input type="number" min="1" max="100" step="1" value={form.discount_percent} onChange={setField('discount_percent')} />
                </label>
                <label>
                  Vigencia (días desde el pago)
                  <input type="number" min="1" max="365" step="1" value={form.validity_days} onChange={setField('validity_days')} />
                </label>
              </>
            )}
            {form.tool === 'descuento_accesorios' && (
              <label>
                Descuento sobre accesorios (%)
                <input type="number" min="1" max="100" step="1" value={form.discount_percent} onChange={setField('discount_percent')} />
                <small className="promo-field-hint">
                  Aplica a TODOS los accesorios que entren en la compra (los tableros y combos pagan precio normal).
                </small>
              </label>
            )}
            {form.tool === 'regalo' && (
              <div className="promo-gift-picker">
                <label>
                  ¿Qué se lleva cada venta?
                  <select value={form.gift_mode} onChange={setField('gift_mode')}>
                    <option value="eleccion">👉 UN regalo, a elegir de la lista</option>
                    <option value="paquete">📦 TODOS los regalos de la lista</option>
                  </select>
                </label>
                <label>
                  {isChoice ? '1. Regalos entre los que se puede elegir' : '1. Regalos que se lleva cada venta'}
                  <div className="promo-gift-add">
                    <select value={form.gift_pick} onChange={setField('gift_pick')}>
                      <option value="">— Elegir producto —</option>
                      {products
                        .filter((product) => !form.gift_items.some((item) => item.sku === product.sku))
                        .map((product) => (
                          <option key={product.sku} value={product.sku}>{product.name} ({product.sku})</option>
                        ))}
                    </select>
                    {/* A elección cada venta se lleva 1 unidad: no hay nada que escribir. */}
                    {!isChoice && (
                      <input
                        type="number"
                        min="1"
                        max="100"
                        className="promo-gift-qty"
                        aria-label="Unidades por venta"
                        title="Unidades de este producto que se lleva cada venta"
                        value={form.gift_pick_qty}
                        onChange={setField('gift_pick_qty')}
                      />
                    )}
                    <button type="button" className="btn btn-secondary" onClick={addGiftItem} disabled={!form.gift_pick}>
                      + Agregar
                    </button>
                  </div>
                </label>
                {form.gift_items.length > 0 && (
                  <div className="promo-gift-chips">
                    {form.gift_items.map((item) => (
                      <span key={item.sku} className="promo-gift-chip">
                        🎁
                        {!isChoice && (
                          <>
                            <input
                              type="number"
                              min="1"
                              max="100"
                              inputMode="numeric"
                              className="promo-gift-chip-qty"
                              aria-label={`Unidades de ${productName(item.sku)} por venta`}
                              title="Unidades que se lleva cada venta"
                              value={item.qty}
                              onChange={(e) => setGiftItemQty(item.sku, e.target.value)}
                            />
                            ×
                          </>
                        )}
                        {' '}{productName(item.sku)}
                        <button type="button" aria-label={`Quitar ${item.sku}`} onClick={() => removeGiftItem(item.sku)}>✕</button>
                      </span>
                    ))}
                  </div>
                )}
                <label>
                  2. ¿Cuántos hay de cada regalo para regalar? (opcional)
                  <input type="number" min="1" inputMode="numeric" value={form.gift_limit} onChange={setField('gift_limit')} placeholder="Ej.: 20" />
                  <small>Es el total de la promo, no lo que se lleva cada venta. El sitio muestra cuántos quedan y solo las ventas pagadas descuentan. Vacío: sin tope.</small>
                </label>
                {form.gift_items.length > 0 && (
                  <p className="promo-gift-summary">
                    <strong>Así queda:</strong>{' '}
                    {isChoice
                      ? `cada venta${Number(form.min_total) > 0 ? ` desde ${Number(form.min_total)} Bs` : ''} se lleva 1 regalo, a elegir entre ${form.gift_items.map((item) => productName(item.sku)).join(', ')}.`
                      : `cada venta${Number(form.min_total) > 0 ? ` desde ${Number(form.min_total)} Bs` : ''} se lleva ${form.gift_items.map((item) => `${item.qty} × ${productName(item.sku)}`).join(' + ')}.`}
                    {Number(form.gift_limit) > 0
                      ? ` Hay ${Number(form.gift_limit)} de cada uno${isChoice ? `: alcanza para hasta ${Number(form.gift_limit) * form.gift_items.length} ventas` : ''}.`
                      : ' Sin tope de unidades.'}
                  </p>
                )}
              </div>
            )}
          </div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {editingId ? (saving ? 'Guardando…' : 'Guardar cambios') : (saving ? 'Creando…' : 'Crear herramienta')}
          </button>
        </form>
      )}

      {tools.length === 0 ? (
        <div className="card"><p className="dashboard-muted">Todavía no hay herramientas. Crea la primera con "+ Nueva herramienta".</p></div>
      ) : (
        <div className="promo-list">
          {tools.map((tool) => {
            const meta = TOOL_META[tool.tool] || { icon: '🧰', label: tool.tool };
            const codes = codesByTool[tool.id] || [];
            return (
              <div key={tool.id} className={`card promo-card ${tool.active ? 'is-active' : ''}`}>
                <div className="promo-card-head">
                  <div className="promo-card-title">
                    <span className="promo-card-icon">{meta.icon}</span>
                    <div>
                      <strong>{tool.name}</strong>
                      <span className="promo-card-kind">
                        {meta.label}
                        {tool.campaign_name ? ` · 📣 ${tool.campaign_name}` : ''}
                      </span>
                    </div>
                  </div>
                  <span className={`promo-status ${tool.active ? 'is-on' : 'is-off'}`}>
                    {tool.active ? 'ACTIVA' : 'Inactiva'}
                  </span>
                </div>

                <div className="promo-card-meta">
                  <span>📅 {windowLabel(tool)}</span>
                  {configSummary(tool) && <span>⚙️ {configSummary(tool)}</span>}
                  <span>🧾 {tool.quotes_count || 0} cotizaciones con esta promo</span>
                  {tool.tool === 'sorteo' && (
                    <span>🎟️ {tool.codes_count || 0} clientes · {tool.valid_tickets || 0} tickets pagados</span>
                  )}
                  {tool.tool === 'cupon' && (
                    <span>🎫 {tool.codes_count || 0} cupones emitidos</span>
                  )}
                </div>

                {tool.tool === 'sorteo' && tool.winner_code && (
                  <div className="promo-winner">
                    🏆 Ganador: <strong>{tool.winner_name || 'Cliente'}</strong> · {tool.winner_code}
                    {tool.drawn_at ? ` · sorteado el ${formatDate(tool.drawn_at)}` : ''}
                  </div>
                )}

                <div className="promo-card-actions">
                  {canManage && (
                    <button
                      type="button"
                      className={`btn ${tool.active ? 'btn-outline' : 'btn-primary'}`}
                      onClick={() => toggleActive(tool)}
                    >
                      {tool.active ? 'Desactivar' : 'Activar'}
                    </button>
                  )}
                  {canManage && (
                    <button type="button" className="btn btn-outline" onClick={() => startEdit(tool)}>Editar</button>
                  )}
                  {(tool.tool === 'sorteo' || tool.tool === 'cupon') && (
                    <button type="button" className="btn btn-outline" onClick={() => toggleRegistry(tool)}>
                      {expandedId === tool.id ? 'Ocultar registro' : 'Ver registro de códigos'}
                    </button>
                  )}
                  {tool.tool === 'sorteo' && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={Number(tool.valid_tickets || 0) === 0}
                      title={Number(tool.valid_tickets || 0) === 0 ? 'Aún no hay tickets pagados' : 'Un talón recortable por ticket pagado, para la urna del live'}
                      onClick={() => printTickets(tool)}
                    >
                      🖨️ Imprimir tickets
                    </button>
                  )}
                  {tool.tool === 'sorteo' && canManage && (
                    <button
                      type="button"
                      className="btn btn-outline promo-draw-btn"
                      disabled={drawingId === tool.id || Number(tool.valid_tickets || 0) === 0}
                      title={Number(tool.valid_tickets || 0) === 0 ? 'Aún no hay tickets pagados' : 'Sorteo automático ponderado (alternativa al sorteo en vivo)'}
                      onClick={() => runDraw(tool)}
                    >
                      {drawingId === tool.id ? 'Sorteando…' : '🎲 Sorteo automático'}
                    </button>
                  )}
                  {canManage && (
                    <button type="button" className="btn btn-outline promo-delete-btn" onClick={() => removeTool(tool)}>
                      Eliminar
                    </button>
                  )}
                </div>

                {(tool.tool === 'sorteo' || tool.tool === 'cupon') && expandedId === tool.id && (
                  <div className="promo-registry">
                    {codes.length === 0 ? (
                      <p className="dashboard-muted">Sin códigos todavía: se generan solos cuando una cotización alcanza el mínimo.</p>
                    ) : tool.tool === 'sorteo' ? (
                      <table className="promo-registry-table">
                        <thead>
                          <tr>
                            <th>Código</th><th>Cliente</th><th>Teléfono</th><th>Tickets pagados</th><th>Compras</th><th>Estado</th>
                            {canManage && <th></th>}
                          </tr>
                        </thead>
                        <tbody>
                          {codes.map((code) => (
                            <tr key={code.id} className={code.status === 'ganadora' ? 'is-winner' : ''}>
                              <td><strong>{code.code}</strong></td>
                              <td>{code.customer_name || '—'}</td>
                              <td>{code.customer_phone}</td>
                              <td>{code.tickets}</td>
                              <td>
                                {(code.quotes || []).map((quote) => (
                                  <span key={quote.quote_id} className={`promo-quote-chip ${quote.paid ? 'is-paid' : ''}`}>
                                    #{quote.quote_id} · {money(quote.quote_total)}{quote.paid ? ` · ${quote.tickets}🎟` : ' · sin pagar'}
                                  </span>
                                ))}
                              </td>
                              <td>
                                {code.status === 'ganadora' ? '🏆 Ganadora' : code.status === 'valida' ? '✓ Válida' : 'Pendiente de pago'}
                              </td>
                              {canManage && (
                                <td>
                                  {code.status !== 'ganadora' && Number(code.tickets || 0) > 0 && (
                                    <button
                                      type="button"
                                      className="btn btn-outline promo-mini-btn"
                                      title="Registrar el ganador sacado en el sorteo en vivo"
                                      onClick={() => markWinner(tool, code)}
                                    >
                                      🏆 Marcar ganador
                                    </button>
                                  )}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <table className="promo-registry-table">
                        <thead>
                          <tr><th>Cupón</th><th>Cliente</th><th>Teléfono</th><th>Descuento</th><th>Compra que lo ganó</th><th>Estado</th></tr>
                        </thead>
                        <tbody>
                          {codes.map((code) => (
                            <tr key={code.id} className={code.status === 'canjeada' ? 'is-winner' : ''}>
                              <td><strong>{code.code}</strong></td>
                              <td>{code.customer_name || '—'}</td>
                              <td>{code.customer_phone}</td>
                              <td>{Number(code.meta?.discount_percent || 0)}%</td>
                              <td>
                                {(code.quotes || []).map((quote) => (
                                  <span key={quote.quote_id} className={`promo-quote-chip ${quote.paid ? 'is-paid' : ''}`}>
                                    #{quote.quote_id} · {money(quote.quote_total)}{quote.paid ? ' · pagada' : ' · sin pagar'}
                                  </span>
                                ))}
                              </td>
                              <td>{couponStatusLabel(code)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
