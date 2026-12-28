import { useState, useEffect, useCallback, useRef } from 'react';
import { apiRequest, API_BASE } from '../apiClient';
import { generateModernQuotePdf } from '../quotePdf';
import CustomerHub from '../crm/CustomerHub';
import { campaignPricing, stampFor } from '../quoteCampaign';
import useQuoteCampaign from '../useQuoteCampaign';

const MEDIA_TYPES = ['image', 'video', 'audio', 'document'];

// Ubicación compartida por el cliente: botón para cotizar el envío local al
// instante (anillos de Almacén) y saltar a Cotizar con el GPS ya cargado.
function LocationDeliveryQuote({ message, token, conversation }) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const loc = message?.location;
  if (!loc || !Number.isFinite(Number(loc.lat)) || !Number.isFinite(Number(loc.lng))) return null;

  const quoteDelivery = async () => {
    setLoading(true);
    try {
      const data = await apiRequest('/api/delivery/quote', {
        method: 'POST',
        token,
        body: { lat: Number(loc.lat), lng: Number(loc.lng) }
      });
      setResult(data);
    } catch (err) {
      setResult({ in_range: false, message: err?.message || 'No se pudo cotizar el envío' });
    } finally {
      setLoading(false);
    }
  };

  const replyText = result?.in_range
    ? `El costo del envío hasta tu ubicación es de ${Number(result.price_bs).toFixed(0)} Bs (${result.city}, a ${result.distance_km} km). 🛵`
    : '';

  const copyReply = async () => {
    try {
      await navigator.clipboard.writeText(replyText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard bloqueado: el texto queda visible para copiar a mano */ }
  };

  const openCotizar = () => {
    try {
      sessionStorage.setItem('pcx.quotePrefill', JSON.stringify({
        customerName: String(conversation?.contact_name || '').trim(),
        customerPhone: String(conversation?.contact_phone || '').trim(),
        conversationId: conversation?.id || null,
        gps: `${Number(loc.lat)}, ${Number(loc.lng)}`
      }));
    } catch { /* sin sessionStorage: Cotizar abre vacío */ }
    window.location.hash = '#/cotizar';
  };

  return (
    <div className="sia-delivery">
      <a
        className="sia-delivery-map"
        href={`https://www.google.com/maps?q=${Number(loc.lat)},${Number(loc.lng)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        📍 {loc.name || loc.address || `${Number(loc.lat).toFixed(5)}, ${Number(loc.lng).toFixed(5)}`}
      </a>
      {!result && (
        <button type="button" className="admin-ai-pill" onClick={quoteDelivery} disabled={loading}>
          {loading ? 'Calculando…' : '🛵 Cotizar envío'}
        </button>
      )}
      {result && (
        <div className={`sia-delivery-result ${result.in_range ? 'is-ok' : 'is-out'}`}>
          {result.in_range ? (
            <>
              <span>
                ✅ {result.city} · {result.distance_km} km → <strong>{Number(result.price_bs).toFixed(2)} Bs</strong>
              </span>
              <button type="button" className="admin-ai-pill" onClick={copyReply}>
                {copied ? '✓ Copiado' : 'Copiar respuesta'}
              </button>
            </>
          ) : (
            <span>⚠️ {result.message || 'Fuera de cobertura: cotizar manual'}</span>
          )}
          <button type="button" className="admin-ai-pill" onClick={openCotizar}>
            Cotizar con este GPS →
          </button>
        </div>
      )}
    </div>
  );
}

// Outbound messages store raw_payload as { request, response }; inbound store
// the webhook object directly.
const normalizeMessagePayload = (message = {}) => {
  const rawPayload = message?.raw_payload;
  if (!rawPayload || typeof rawPayload !== 'object') return null;
  if (message.direction === 'outbound' && rawPayload.request && typeof rawPayload.request === 'object') {
    return rawPayload.request;
  }
  return rawPayload;
};

// Renders a clickable link (or image) for a media/document message. The media
// content endpoint needs the bearer token, so we fetch it and build a blob URL.
function MediaAttachment({ message, token }) {
  const payload = normalizeMessagePayload(message);
  const messageType = String(message?.message_type || payload?.type || 'text').trim().toLowerCase();
  const media = MEDIA_TYPES.includes(messageType) ? (payload?.[messageType] || {}) : null;
  const directLink = String(media?.link || '').trim();
  const mediaId = String(media?.id || '').trim();
  const filename = String(media?.filename || '').trim();

  const [url, setUrl] = useState(directLink);
  const [err, setErr] = useState('');

  useEffect(() => {
    // directLink (if present) is already the initial state; only fetch when we
    // must resolve a media id through the authenticated content endpoint.
    // Depend on primitives (not the recreated `media` object) to avoid refetch loops.
    if (!MEDIA_TYPES.includes(messageType) || directLink) return undefined;
    if (!mediaId || !token) return undefined;
    let active = true;
    let objectUrl = null;
    fetch(`${API_BASE}/api/whatsapp/inbox/media/${encodeURIComponent(mediaId)}/content`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`No se pudo abrir el archivo (${res.status})`);
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((e) => { if (active) setErr(e?.message || 'No se pudo abrir el archivo'); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [messageType, directLink, mediaId, token]);

  if (!media) return null;
  if (err) return <span className="sales-ia-media-err">{err}</span>;
  if (!url) return <span className="sales-ia-media-link">Cargando archivo…</span>;
  if (messageType === 'image') {
    return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={filename || 'imagen'} className="sales-ia-media-img" /></a>;
  }
  // Notas de voz: reproductor en línea (antes solo decía «[Audio]»).
  if (messageType === 'audio') {
    return <audio controls preload="metadata" src={url} className="sales-ia-audio" />;
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" download={filename || undefined} className="sales-ia-media-link">
      {messageType === 'document' ? `Abrir ${filename || 'documento'}` : 'Abrir archivo'}
    </a>
  );
}

// Quién escribió cada burbuja. En coexistencia el equipo también responde
// desde la app del teléfono: eso llega como eco (source 'phone') y se
// distingue de lo enviado desde el panel (con nombre del vendedor).
const actorLabelFor = (message = {}) => {
  if (message.direction === 'inbound') return 'Cliente';
  const source = String(message.source || '').trim();
  if (source === 'phone') return 'Ventas · teléfono';
  if (source === 'history') return 'Ventas · historial';
  if (message.sent_by_name) return `${message.sent_by_name} · panel`;
  return 'Ventas';
};

const STORE_OPTIONS = ['Cochabamba', 'Santa Cruz'];
const VENTA_TYPE_OPTIONS = [
  { value: 'SF', label: 'SF (sin factura)' },
  { value: 'CF', label: 'CF (con factura)' }
];

const money = (n) => `Bs ${Number(n || 0).toFixed(2)}`;

function SalesAssistant({ token, user }) {
  const [conversations, setConversations] = useState([]);
  const [salesUsers, setSalesUsers] = useState([]);
  // Alcance de quien mira: 'all' (Admin) o 'assigned' (equipo de ventas). El
  // servidor manda; esto solo decide qué controles se muestran.
  const [inboxAccess, setInboxAccess] = useState({ scope: 'all', can_assign: false });
  const [callbackBusy, setCallbackBusy] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [conversation, setConversation] = useState(null);
  const [crmOpen, setCrmOpen] = useState(false);
  const [crmCustomerId, setCrmCustomerId] = useState(null);
  const [cartera, setCartera] = useState(null);

  // Cartera: recognize the incoming number against the customer book so the
  // rep sees who this is (and who attends them) without asking.
  useEffect(() => {
    setCartera(null);
    const digits = String(conversation?.contact_phone || '').replace(/\D/g, '');
    if (digits.length < 7) return;
    let active = true;
    apiRequest(`/api/customers?search=${encodeURIComponent(digits.slice(-8))}&limit=1`, { token })
      .then((data) => {
        if (!active) return;
        const match = (data?.customers || [])[0];
        if (match) setCartera(match);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [conversation?.contact_phone, token]);
  const [messages, setMessages] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [error, setError] = useState('');

  // AI suggestion state
  const [suggesting, setSuggesting] = useState(false);
  const [suggestion, setSuggestion] = useState(null);
  // Optional: messages the rep selected so the AI focuses only on those
  const [selectedMsgIds, setSelectedMsgIds] = useState(() => new Set());

  // Reply composer
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);

  // Catalog (for manually searching/adding products the AI didn't suggest)
  const [catalog, setCatalog] = useState([]);
  const [productQuery, setProductQuery] = useState('');

  // Quote draft
  const [quoteRows, setQuoteRows] = useState([]);
  const [customerNameInput, setCustomerNameInput] = useState('');
  const [destinationInput, setDestinationInput] = useState('');
  const [storeLocation, setStoreLocation] = useState(STORE_OPTIONS[0]);
  const [ventaType, setVentaType] = useState('SF');
  const [sellerUserId, setSellerUserId] = useState('');
  const [creatingQuote, setCreatingQuote] = useState(false);
  const [quoteResult, setQuoteResult] = useState(null);
  const [sendingPdf, setSendingPdf] = useState(false);
  const [pdfSent, setPdfSent] = useState(false);

  const loadConversations = useCallback(async () => {
    setLoadingList(true);
    setError('');
    try {
      const res = await apiRequest(`/api/whatsapp/inbox/conversations?limit=80&search=${encodeURIComponent(search)}`, { token });
      setConversations(Array.isArray(res?.conversations) ? res.conversations : []);
      setSalesUsers(Array.isArray(res?.sales_users) ? res.sales_users : []);
      if (res?.access) setInboxAccess({ scope: res.access.scope || 'all', can_assign: Boolean(res.access.can_assign) });
    } catch (err) {
      setError(err?.message || 'No se pudieron cargar las conversaciones.');
    } finally {
      setLoadingList(false);
    }
  }, [token, search]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  // Tracks the conversation the user most recently opened. Async loads/suggests
  // compare against this so a slow earlier response can't overwrite the thread
  // after the user has switched to a different conversation.
  const activeConvRef = useRef(null);
  // Ventana de 24 horas de WhatsApp: fuera de ella no se puede escribir desde
  // aquí. El servidor también lo bloquea; esto solo lo explica antes.
  const [replyWindow, setReplyWindow] = useState(null);
  const [canDeleteData, setCanDeleteData] = useState(false);
  const windowClosed = Boolean(replyWindow) && !replyWindow.open;

  const reloadMessages = useCallback(async (id) => {
    const res = await apiRequest(`/api/whatsapp/inbox/conversations/${id}/messages`, { token });
    if (activeConvRef.current !== id) return res; // a newer conversation was opened
    setConversation(res?.conversation || null);
    setMessages(Array.isArray(res?.messages) ? res.messages : []);
    setReplyWindow(res?.reply_window || null);
    setCanDeleteData(Boolean(res?.access?.can_delete_data));
    return res;
  }, [token]);

  useEffect(() => {
    let active = true;
    apiRequest('/api/product-catalog', { token })
      .then((rows) => { if (active) setCatalog(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (active) setCatalog([]); });
    return () => { active = false; };
  }, [token]);

  const toggleMsgSelect = (id) => {
    setSelectedMsgIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const clearMsgSelection = () => setSelectedMsgIds(new Set());

  // «¿Prefieres que te llamemos?»: el cliente toca «Sí, llámenme» y aparece
  // la tarea de devolver llamada en este encabezado.
  const requestCallback = async () => {
    if (!selectedId || callbackBusy) return;
    if (!window.confirm('¿Enviar al cliente la pregunta «¿Prefieres que te llamemos?» con botones de respuesta?')) return;
    setCallbackBusy(true);
    setError('');
    try {
      await apiRequest(`/api/whatsapp/inbox/conversations/${selectedId}/callback-request`, { method: 'POST', token, retries: 0 });
      await reloadMessages(selectedId);
    } catch (err) {
      setError(err?.message || 'No se pudo enviar la solicitud de llamada.');
    } finally {
      setCallbackBusy(false);
    }
  };

  const completeCallback = async () => {
    const task = conversation?.pending_callback;
    if (!task || callbackBusy) return;
    setCallbackBusy(true);
    setError('');
    try {
      await apiRequest(`/api/whatsapp/inbox/followups/${task.id}`, { method: 'PATCH', token, body: { status: 'done' } });
      await reloadMessages(selectedId);
      loadConversations();
    } catch (err) {
      setError(err?.message || 'No se pudo cerrar la llamada pendiente.');
    } finally {
      setCallbackBusy(false);
    }
  };

  const assignConversation = async (userId) => {
    if (!selectedId || assigning) return;
    setAssigning(true);
    setError('');
    try {
      await apiRequest(`/api/whatsapp/inbox/conversations/${selectedId}/assign`, {
        method: 'PATCH',
        token,
        body: userId === 'auto' ? { mode: 'auto' } : { assigned_user_id: Number(userId) }
      });
      await reloadMessages(selectedId);
      loadConversations();
    } catch (err) {
      setError(err?.message || 'No se pudo asignar la conversación.');
    } finally {
      setAssigning(false);
    }
  };

  const openConversation = async (id) => {
    activeConvRef.current = id;
    setSelectedId(id);
    setSuggestion(null);
    setReply('');
    setQuoteRows([]);
    setQuoteResult(null);
    setPdfSent(false);
    setCustomerNameInput('');
    setDestinationInput('');
    setSelectedMsgIds(new Set());
    setProductQuery('');
    setLoadingThread(true);
    setError('');
    try {
      const res = await reloadMessages(id);
      const assigned = res?.conversation?.assigned_user_id;
      setSellerUserId(assigned ? String(assigned) : '');
      // default the quote name to the WhatsApp contact until the AI extracts one
      setCustomerNameInput(String(res?.conversation?.contact_name || '').trim());
    } catch (err) {
      setError(err?.message || 'No se pudo abrir la conversación.');
    } finally {
      setLoadingThread(false);
    }
  };

  const generateSuggestion = async () => {
    if (!selectedId) return;
    const convId = selectedId;
    setSuggesting(true);
    setError('');
    try {
      const res = await apiRequest('/api/ai/sales/suggest', {
        method: 'POST',
        token,
        body: {
          conversation_id: convId,
          ...(selectedMsgIds.size > 0 ? { message_ids: Array.from(selectedMsgIds) } : {})
        },
        timeoutMs: 45000,
        retries: 0
      });
      if (activeConvRef.current !== convId) return; // user switched conversations mid-request
      setSuggestion(res);
      setReply(res?.reply_draft || '');
      setQuoteRows(Array.isArray(res?.quote_draft?.rows) ? res.quote_draft.rows : []);
      // prioritize info the customer stated in the conversation; fall back to WhatsApp contact
      const extractedName = String(res?.quote_draft?.customer_name || '').trim();
      const extractedDestination = String(res?.quote_draft?.destination || '').trim();
      if (extractedName) setCustomerNameInput(extractedName);
      else if (!customerNameInput) setCustomerNameInput(String(conversation?.contact_name || '').trim());
      if (extractedDestination) setDestinationInput(extractedDestination);
    } catch (err) {
      if (activeConvRef.current === convId) setError(err?.message || 'No se pudo generar la sugerencia.');
    } finally {
      setSuggesting(false);
    }
  };

  // Pedido de eliminación de datos de un cliente (solo Admin).
  const deleteContactData = async () => {
    if (!selectedId) return;
    if (!window.confirm('Esto borra para siempre la conversación de WhatsApp de este contacto: mensajes, tareas y registros. Las cotizaciones y ventas no se tocan. ¿Eliminar?')) return;
    setError('');
    try {
      await apiRequest(`/api/whatsapp/inbox/conversations/${selectedId}/data`, { method: 'DELETE', token, retries: 0 });
      activeConvRef.current = null;
      setSelectedId(null);
      setConversation(null);
      setMessages([]);
      await loadConversations();
    } catch (err) {
      setError(err?.message || 'No se pudieron eliminar los datos.');
    }
  };

  const sendReply = async () => {
    const text = reply.trim();
    if (!selectedId || !text) return;
    if (!window.confirm('¿Enviar esta respuesta al cliente por WhatsApp?')) return;
    setSending(true);
    setError('');
    try {
      await apiRequest(`/api/whatsapp/inbox/conversations/${selectedId}/messages`, {
        method: 'POST',
        token,
        body: { type: 'text', text }
      });
      setReply('');
      await reloadMessages(selectedId);
    } catch (err) {
      setError(err?.message || 'No se pudo enviar el mensaje.');
    } finally {
      setSending(false);
    }
  };

  const addSuggestedToQuote = (product) => {
    setQuoteRows((prev) => {
      if (prev.some((r) => r.sku === product.sku)) return prev;
      const unitPrice = ventaType === 'CF' ? Number(product.cf || product.sf || 0) : Number(product.sf || 0);
      return [...prev, {
        sku: product.sku,
        displayName: product.name,
        qty: 1,
        unitPrice,
        lineTotal: unitPrice,
        isCombo: false
      }];
    });
  };

  const updateRow = (index, patch) => {
    setQuoteRows((prev) => prev.map((row, i) => {
      if (i !== index) return row;
      const next = { ...row, ...patch };
      const qty = Math.max(1, Number.parseInt(next.qty, 10) || 1);
      const unitPrice = Math.max(0, Number(next.unitPrice) || 0);
      return { ...next, qty, unitPrice, lineTotal: Number((qty * unitPrice).toFixed(2)) };
    }));
  };

  const removeRow = (index) => setQuoteRows((prev) => prev.filter((_, i) => i !== index));

  const subtotal = quoteRows.reduce((sum, r) => sum + Number(r.lineTotal || 0), 0);
  // Campaña de descuento del sitio (Navidad): se aplica sola, igual que en
  // Cotizar. Fuera de fecha `campaign` es null y el total es el subtotal.
  const { campaign: quoteCampaign, campaignNow, resync: resyncCampaign } = useQuoteCampaign(token);
  const pricing = campaignPricing({ subtotal: Number(subtotal.toFixed(2)), campaign: quoteCampaign });
  const quoteTotal = Number(pricing.total.toFixed(2));

  const normalizedProductQuery = productQuery.trim().toLowerCase();
  const productSearchResults = normalizedProductQuery
    ? catalog
        .filter((p) => {
          const haystack = `${p.sku || ''} ${p.name || ''} ${p.description || ''}`.toLowerCase();
          return normalizedProductQuery.split(/\s+/).every((term) => haystack.includes(term));
        })
        .filter((p) => !quoteRows.some((r) => r.sku === p.sku))
        .slice(0, 8)
    : [];

  const createQuote = async () => {
    if (!conversation) return;
    if (quoteRows.length === 0) {
      setError('Agrega al menos un producto a la cotización.');
      return;
    }
    if (!sellerUserId) {
      setError('Selecciona el vendedor responsable de la cotización.');
      return;
    }
    const seller = salesUsers.find((u) => String(u.id) === String(sellerUserId));
    const vendor = seller?.name || seller?.email || user?.display_name || 'Asesor';
    // prioritize the name the customer stated (editable field) over the WhatsApp contact
    const customerName = customerNameInput.trim() || (conversation.contact_name || '').trim() || 'Cliente WhatsApp';
    const customerPhone = (conversation.contact_phone || '').trim();
    const destination = destinationInput.trim();
    if ((campaignNow()?.key || null) !== (quoteCampaign?.key || null)) {
      await resyncCampaign();
      setError('La oferta vigente cambió y el total se recalculó. Revísalo y vuelve a crear la cotización.');
      return;
    }
    const confirmText = quoteCampaign
      ? `¿Crear cotización para ${customerName} por ${money(quoteTotal)}? (${quoteCampaign.name} ${quoteCampaign.percent}% ya aplicado; precio de lista ${money(subtotal)})`
      : `¿Crear cotización para ${customerName} por ${money(subtotal)}?`;
    if (!window.confirm(confirmText)) return;

    setCreatingQuote(true);
    setError('');
    setQuoteResult(null);
    setPdfSent(false);
    try {
      const res = await apiRequest('/api/quotes', {
        method: 'POST',
        token,
        body: {
          customer_name: customerName,
          customer_phone: customerPhone,
          ...(destination ? { department: destination.slice(0, 50) } : {}),
          store_location: storeLocation,
          venta_type: ventaType,
          vendor,
          seller_user_id: Number(sellerUserId),
          rows: quoteRows.map((r) => ({
            sku: r.sku,
            qty: r.qty,
            unitPrice: r.unitPrice,
            displayName: r.displayName,
            isCombo: false,
            lineTotal: r.lineTotal
          })),
          subtotal: Number(subtotal.toFixed(2)),
          total: quoteTotal,
          ...(quoteCampaign ? { discount_percent: quoteCampaign.percent, campaign_key: quoteCampaign.key } : {}),
          status: 'Cotizado'
        }
      });
      setQuoteResult({
        id: res?.id,
        customerName,
        customerPhone,
        vendor,
        storeLocation,
        department: destination,
        rows: quoteRows,
        subtotal: Number(subtotal.toFixed(2)),
        total: quoteTotal,
        discountPercent: quoteCampaign ? quoteCampaign.percent : 0,
        discountAmount: pricing.discountAmount,
        // Promos estampadas por el servidor (incluye el sello de la campaña).
        promos: Array.isArray(res?.promos) && res.promos.length > 0 ? res.promos : [stampFor(quoteCampaign)].filter(Boolean)
      });
    } catch (err) {
      // El servidor decide si la oferta está vigente: se toma su hora.
      if (err?.payload?.code === 'campaign_ended' || err?.payload?.code === 'campaign_required') await resyncCampaign();
      setError(err?.message || 'No se pudo crear la cotización.');
    } finally {
      setCreatingQuote(false);
    }
  };

  const sendQuotePdfToThread = async () => {
    if (!quoteResult?.id || !selectedId) return;
    if (!window.confirm('¿Enviar el PDF de la cotización al cliente por WhatsApp?')) return;
    setSendingPdf(true);
    setError('');
    try {
      const filename = `cotizacion-${quoteResult.id}.pdf`;
      const doc = generateModernQuotePdf({
        filename,
        autoSave: false,
        quoteNumber: quoteResult.id,
        customerName: quoteResult.customerName,
        customerPhone: quoteResult.customerPhone,
        vendorName: quoteResult.vendor,
        storeLocation: quoteResult.storeLocation,
        department: quoteResult.department,
        dateText: new Date().toLocaleDateString('es-BO'),
        rows: quoteResult.rows,
        subtotal: quoteResult.subtotal,
        discountPercent: quoteResult.discountPercent || 0,
        discountAmount: quoteResult.discountAmount || 0,
        total: quoteResult.total ?? quoteResult.subtotal,
        promos: quoteResult.promos || []
      });
      const blob = doc.output('blob');
      const file = new File([blob], filename, { type: 'application/pdf' });
      const formData = new FormData();
      formData.append('file', file);
      const upload = await apiRequest('/api/whatsapp/inbox/media/upload', {
        method: 'POST',
        token,
        body: formData,
        timeoutMs: 45000
      });
      if (!upload?.media_id) throw new Error('No se obtuvo media_id de WhatsApp.');
      await apiRequest(`/api/whatsapp/inbox/conversations/${selectedId}/messages`, {
        method: 'POST',
        token,
        body: {
          type: 'document',
          media_id: upload.media_id,
          filename,
          caption: `Cotización #${quoteResult.id}`
        }
      });
      setPdfSent(true);
      await reloadMessages(selectedId);
    } catch (err) {
      setError(err?.message || 'No se pudo enviar el PDF al chat.');
    } finally {
      setSendingPdf(false);
    }
  };

  return (
    <div className="sales-ia">
      <div className="sales-ia-head">
        <div className="sales-ia-head-top">
          <h3>Ventas IA <span className="sia-beta">beta privada</span></h3>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 34, padding: '6px 12px' }}
            onClick={() => { setCrmCustomerId(null); setCrmOpen(true); }}
          >
            Clientes
          </button>
          <div className="sia-legend" aria-hidden="true">
            <span className="sia-legend-item"><span className="sia-dot sia-dot-cliente" />Cliente</span>
            <span className="sia-legend-item"><span className="sia-dot sia-dot-ventas" />Ventas</span>
            <span className="sia-legend-item"><span className="sia-dot sia-dot-ia" />IA</span>
          </div>
        </div>
      </div>

      {error && <div className="admin-ai-error">{error}</div>}

      <div className="sales-ia-grid">
        {/* Column 1: conversations */}
        <div className="sales-ia-col sales-ia-list">
          <div className="sia-col-head">
            <span className="sia-dot sia-dot-cliente" />
            Bandeja de clientes
          </div>
          <div className="sales-ia-search">
            <input
              type="text"
              value={search}
              placeholder="Buscar conversación…"
              onChange={(e) => setSearch(e.target.value)}
            />
            <button type="button" className="admin-ai-pill" onClick={loadConversations} disabled={loadingList}>
              {loadingList ? '…' : 'Actualizar'}
            </button>
          </div>
          <div className="sales-ia-conv-scroll">
            {conversations.length === 0 && !loadingList && (
              <p className="sales-ia-muted">Sin conversaciones.</p>
            )}
            {conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`sales-ia-conv ${selectedId === c.id ? 'active' : ''}`}
                onClick={() => openConversation(c.id)}
              >
                <strong>{c.contact_name || c.contact_phone || `Conv ${c.id}`}</strong>
                <small>{c.last_message_preview || '—'}</small>
                <span className="sales-ia-conv-meta">
                  {c.pipeline_stage || 'new'}
                  {c.unread_count > 0 ? ` · ${c.unread_count} sin leer` : ''}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Column 2: thread + composer (shared space Cliente ↔ Ventas) */}
        <div className="sales-ia-col sales-ia-thread">
          <div className="sia-col-head">
            <span className="sia-dot-pair">
              <span className="sia-dot sia-dot-cliente" />
              <span className="sia-dot sia-dot-ventas" />
            </span>
            Conversación
          </div>
          {!selectedId && <p className="sales-ia-muted">Selecciona una conversación para empezar.</p>}
          {selectedId && (
            <>
              <div className="sales-ia-thread-head">
                <strong>{conversation?.contact_name || conversation?.contact_phone || `Conversación ${selectedId}`}</strong>
                {cartera && (
                  <button
                    type="button"
                    className="sia-cartera-chip"
                    onClick={() => { setCrmCustomerId(cartera.id); setCrmOpen(true); }}
                    title="Abrir ficha del cliente"
                  >
                    Cliente: {cartera.name}{cartera.owner_name ? ` · Atiende: ${cartera.owner_name}` : ''}
                  </button>
                )}
                <div className="sia-thread-tools">
                  {conversation?.contact_phone && (
                    <a
                      className="admin-ai-pill"
                      href={`https://wa.me/${String(conversation.contact_phone).replace(/\D/g, '')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Abre el chat en el WhatsApp de PCX de tu teléfono; desde ahí tocas el ícono de llamar"
                    >
                      📞 Llamar por WhatsApp
                    </a>
                  )}
                  {conversation?.pending_callback ? (
                    <span className="sia-callback-badge">
                      Llamada pendiente: el cliente pidió que lo llamen
                      <button type="button" className="admin-ai-pill" onClick={completeCallback} disabled={callbackBusy}>
                        {callbackBusy ? '…' : '✓ Llamada hecha'}
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="admin-ai-pill" onClick={requestCallback} disabled={callbackBusy || windowClosed}>
                      {callbackBusy ? 'Enviando…' : '¿Prefiere que lo llamemos?'}
                    </button>
                  )}
                  {inboxAccess.can_assign && (
                    <label className="sia-assign">
                      Atiende:
                      <select
                        value={conversation?.assigned_user_id ? String(conversation.assigned_user_id) : ''}
                        onChange={(e) => { if (e.target.value) assignConversation(e.target.value); }}
                        disabled={assigning}
                      >
                        <option value="" disabled>Sin asignar — elegir…</option>
                        <option value="auto">Automático (por turno)</option>
                        {salesUsers.map((u) => (
                          <option key={u.id} value={u.id}>{u.name}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {!inboxAccess.can_assign && conversation?.assigned_user_name && (
                    <small className="sales-ia-muted">Atiende: {conversation.assigned_user_name}</small>
                  )}
                  {canDeleteData && (
                    <button type="button" className="admin-ai-pill sia-delete-data" onClick={deleteContactData} title="Para cumplir un pedido de eliminación de datos">
                      Eliminar datos
                    </button>
                  )}
                </div>
                <small className="sales-ia-muted">Marca mensajes para enfocar la IA (opcional)</small>
              </div>
              <div className="sales-ia-messages">
                {loadingThread && <p className="sales-ia-muted">Cargando…</p>}
                {!loadingThread && messages.length === 0 && <p className="sales-ia-muted">Sin mensajes.</p>}
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`sales-ia-bubble ${m.direction === 'inbound' ? 'in' : 'out'} ${selectedMsgIds.has(m.id) ? 'selected' : ''}`}
                  >
                    <label className="sales-ia-bubble-select" title="Enfocar la IA en este mensaje">
                      <input
                        type="checkbox"
                        checked={selectedMsgIds.has(m.id)}
                        onChange={() => toggleMsgSelect(m.id)}
                      />
                    </label>
                    <span className={`sia-actor ${m.direction === 'inbound' ? 'sia-actor-cliente' : 'sia-actor-ventas'}`}>
                      {actorLabelFor(m)}
                    </span>
                    <div>{m.text_body || `[${m.message_type || 'mensaje'}]`}</div>
                    <MediaAttachment message={m} token={token} />
                    <LocationDeliveryQuote message={m} token={token} conversation={conversation} />
                  </div>
                ))}
              </div>
              {selectedMsgIds.size > 0 && (
                <div className="sales-ia-selection-bar">
                  <span>{selectedMsgIds.size} mensaje(s) seleccionado(s) — la IA usará solo estos.</span>
                  <button type="button" className="admin-ai-pill" onClick={clearMsgSelection}>Limpiar</button>
                </div>
              )}
              {windowClosed && (
                <div className="sia-window-closed" role="status">
                  <strong>No se puede escribir por aquí.</strong>{' '}
                  {replyWindow.last_inbound_at
                    ? 'Pasaron más de 24 horas desde el último mensaje del cliente y WhatsApp lo bloquea hasta que vuelva a escribir.'
                    : 'Este cliente todavía no escribió por WhatsApp.'}
                  {' '}Puedes contactarlo desde el WhatsApp del teléfono.
                </div>
              )}
              <div className="sales-ia-composer">
                <textarea
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder={windowClosed ? 'Ventana de 24 horas cerrada' : 'Escribe o usa el borrador de IA…'}
                  disabled={sending || windowClosed}
                />
                <div className="sales-ia-composer-actions">
                  <button type="button" className="sia-btn-ia" onClick={generateSuggestion} disabled={suggesting || loadingThread}>
                    {suggesting
                      ? '✦ Generando…'
                      : (selectedMsgIds.size > 0 ? `✦ Generar IA (${selectedMsgIds.size} sel.)` : '✦ Generar sugerencias IA')}
                  </button>
                  <button type="button" className="btn" onClick={sendReply} disabled={sending || windowClosed || !reply.trim()}>
                    {sending ? 'Enviando…' : 'Enviar respuesta'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Column 3: AI panel */}
        <div className="sales-ia-col sales-ia-panel">
          <div className="sia-col-head">
            <span className="sia-dot sia-dot-ia" />
            Copiloto IA
          </div>
          {!suggestion && (
            <div className="sia-empty">
              <span className="sia-empty-mark" aria-hidden="true">✦</span>
              <p className="sia-empty-flow">
                <span className="sia-flow-cliente">El cliente pregunta</span>
                <span className="sia-flow-arrow">→</span>
                <span className="sia-flow-ia">la IA propone</span>
                <span className="sia-flow-arrow">→</span>
                <span className="sia-flow-ventas">Ventas decide</span>
              </p>
              <p className="sales-ia-muted">Genera sugerencias para ver borrador de respuesta, productos y cotización.</p>
            </div>
          )}
          {suggestion && (
            <>
              {suggestion.focused && (
                <p className="sales-ia-muted" style={{ margin: 0 }}>
                  Enfocado en {suggestion.focused_count} mensaje(s) seleccionado(s).
                </p>
              )}
              {suggestion.provider === 'fallback' && (
                <div className="admin-ai-error" style={{ color: '#92400e', background: 'rgba(251, 191, 36, 0.14)', borderColor: 'rgba(251, 191, 36, 0.5)' }}>
                  {suggestion.uninterpreted
                    ? 'No pude interpretar este mensaje automáticamente (puede ser un audio o imagen que no se pudo leer). Escribe la respuesta y arma la cotización manualmente.'
                    : 'No pude generar una sugerencia completa. Abajo hay posibles coincidencias por palabras clave para revisar — la respuesta y la cotización quedan a tu criterio.'}
                </div>
              )}

              <div className="sales-ia-section">
                <h4><span className="sia-chip sia-chip-ia">✦ IA</span>Borrador de respuesta</h4>
                <p className="sales-ia-draft">{suggestion.reply_draft || '—'}</p>
                <button
                  type="button"
                  className="sia-handoff"
                  title="Pasa el borrador al compositor para que Ventas lo revise y envíe"
                  onClick={() => setReply(suggestion.reply_draft || '')}
                >
                  Usar como respuesta →
                </button>
              </div>

              <div className="sales-ia-section">
                <h4><span className="sia-chip sia-chip-ia">✦ IA</span>Productos sugeridos</h4>
                {(!suggestion.suggested_products || suggestion.suggested_products.length === 0) && (
                  <p className="sales-ia-muted">Sin sugerencias.</p>
                )}
                {(suggestion.suggested_products || []).map((p) => (
                  <div key={p.sku} className="sales-ia-product">
                    <div>
                      <strong>{p.name}</strong>
                      <small>{p.sku} · SF {money(p.sf)}{p.cf ? ` · CF ${money(p.cf)}` : ''}</small>
                      {p.reason && <em>{p.reason}</em>}
                    </div>
                    <button type="button" className="admin-ai-pill" onClick={() => addSuggestedToQuote(p)}>Agregar</button>
                  </div>
                ))}
              </div>

              <div className="sales-ia-section">
                <h4><span className="sia-chip sia-chip-mix">IA + Ventas</span>Borrador de cotización</h4>

                <div className="sales-ia-product-search">
                  <input
                    type="text"
                    value={productQuery}
                    placeholder="Buscar producto por nombre o código para agregar…"
                    onChange={(e) => setProductQuery(e.target.value)}
                  />
                  {normalizedProductQuery && (
                    <div className="sales-ia-search-results">
                      {productSearchResults.length === 0 && (
                        <p className="sales-ia-muted">Sin resultados en el catálogo.</p>
                      )}
                      {productSearchResults.map((p) => (
                        <div key={p.sku} className="sales-ia-product">
                          <div>
                            <strong>{p.name}</strong>
                            <small>{p.sku} · SF {money(p.sf)}{p.cf ? ` · CF ${money(p.cf)}` : ''}</small>
                          </div>
                          <button
                            type="button"
                            className="admin-ai-pill"
                            onClick={() => { addSuggestedToQuote(p); setProductQuery(''); }}
                          >
                            Agregar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {quoteRows.length === 0 && <p className="sales-ia-muted">Agrega productos para cotizar.</p>}
                {quoteRows.length > 0 && (
                  <div className="admin-ai-table-wrap">
                    <table className="admin-ai-table">
                      <thead>
                        <tr><th>Producto</th><th>Cant.</th><th>Precio</th><th>Total</th><th></th></tr>
                      </thead>
                      <tbody>
                        {quoteRows.map((r, i) => (
                          <tr key={r.sku}>
                            <td>{r.displayName}<br /><small>{r.sku}</small></td>
                            <td>
                              <input type="number" min="1" value={r.qty} style={{ width: '56px' }}
                                onChange={(e) => updateRow(i, { qty: e.target.value })} />
                            </td>
                            <td>
                              <input type="number" min="0" step="0.01" value={r.unitPrice} style={{ width: '80px' }}
                                onChange={(e) => updateRow(i, { unitPrice: e.target.value })} />
                            </td>
                            <td>{money(r.lineTotal)}</td>
                            <td><button type="button" className="sales-ia-remove" onClick={() => removeRow(i)}>✕</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="sales-ia-quote-meta">
                  <label className="sales-ia-quote-field">Cliente (cotización)
                    <input
                      type="text"
                      value={customerNameInput}
                      placeholder="Nombre para la cotización"
                      onChange={(e) => setCustomerNameInput(e.target.value)}
                    />
                  </label>
                  <label className="sales-ia-quote-field">Destino
                    <input
                      type="text"
                      value={destinationInput}
                      placeholder="Ciudad / departamento"
                      onChange={(e) => setDestinationInput(e.target.value)}
                    />
                  </label>
                  <label>Almacén
                    <select value={storeLocation} onChange={(e) => setStoreLocation(e.target.value)}>
                      {STORE_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                  <label>Tipo
                    <select value={ventaType} onChange={(e) => setVentaType(e.target.value)}>
                      {VENTA_TYPE_OPTIONS.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
                    </select>
                  </label>
                  <label>Vendedor
                    <select value={sellerUserId} onChange={(e) => setSellerUserId(e.target.value)}>
                      <option value="">Selecciona…</option>
                      {salesUsers.map((u) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
                    </select>
                  </label>
                </div>

                <div className="sales-ia-quote-foot">
                  {quoteCampaign && quoteRows.length > 0 ? (
                    <strong>
                      🎄 {quoteCampaign.name} {quoteCampaign.percent}%: {money(subtotal)} − {money(pricing.discountAmount)} = Total: {money(quoteTotal)}
                    </strong>
                  ) : (
                    <strong>Total: {money(subtotal)}</strong>
                  )}
                  <button type="button" className="btn" onClick={createQuote} disabled={creatingQuote || quoteRows.length === 0}>
                    {creatingQuote ? 'Creando…' : 'Crear cotización'}
                  </button>
                </div>

                {quoteResult?.id && (
                  <div className="sales-ia-ok">
                    <span>Cotización #{quoteResult.id} creada correctamente.</span>
                    <div className="sales-ia-quote-foot" style={{ marginTop: '6px' }}>
                      <small>{pdfSent ? 'PDF enviado al chat.' : 'Envía el PDF al cliente por WhatsApp.'}</small>
                      <button type="button" className="btn" onClick={sendQuotePdfToThread} disabled={sendingPdf || pdfSent}>
                        {sendingPdf ? 'Enviando PDF…' : (pdfSent ? 'PDF enviado' : 'Enviar PDF al chat')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <CustomerHub
        token={token}
        open={crmOpen}
        onClose={() => setCrmOpen(false)}
        initialCustomerId={crmCustomerId}
      />
    </div>
  );
}

export default SalesAssistant;
