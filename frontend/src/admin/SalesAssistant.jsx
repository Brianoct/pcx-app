import { useState, useEffect, useCallback, useRef } from 'react';
import { apiRequest, API_BASE } from '../apiClient';
import { generateModernQuotePdf } from '../quotePdf';
import CustomerHub from '../crm/CustomerHub';
import { campaignPricing, stampFor } from '../quoteCampaign';
import useQuoteCampaign from '../useQuoteCampaign';
import {
  FILTERS, avatarColor, bubbleText, filterConversations, initialsOf, listTimeLabel, mediaTypeForFile,
  senderLabel, tickFor, timeLabel, unreadTotal, withDayDividers
} from './whatsappInboxView';
import './whatsappInbox.css';

const ICONS = {
  search: 'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  back: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20v-2z',
  more: 'M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  phone: 'M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1L6.6 10.8z',
  clip: 'M16.5 6v11.5a4 4 0 0 1-8 0V5a2.5 2.5 0 0 1 5 0v10.5a1 1 0 0 1-2 0V6H10v9.5a2.5 2.5 0 0 0 5 0V5a4 4 0 0 0-8 0v12.5a5.5 5.5 0 0 0 11 0V6h-1.5z',
  send: 'M2 21l21-9L2 3v7l15 2-15 2v7z',
  check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z',
  checks: 'M18 7l-1.4-1.4-6.3 6.3 1.4 1.4L18 7zm4.2-1.4L11.7 16.2 7.5 12l-1.4 1.4L11.7 19l12-12-1.5-1.4zM.4 13.4 6 19l1.4-1.4L1.8 12 .4 13.4z',
  alert: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z',
  chat: 'M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm0 14H6l-2 2V4h16v12z'
};
function Icon({ name }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true" focusable="false"><path d={ICONS[name]} /></svg>;
}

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

  // `silent`: refresco en segundo plano (aviso en vivo), sin tocar avisos ni «Cargando».
  const loadConversations = useCallback(async ({ silent = false } = {}) => {
    if (!silent) { setLoadingList(true); setError(''); }
    try {
      const res = await apiRequest(`/api/whatsapp/inbox/conversations?limit=80&search=${encodeURIComponent(search)}`, { token });
      setConversations(Array.isArray(res?.conversations) ? res.conversations : []);
      setSalesUsers(Array.isArray(res?.sales_users) ? res.sales_users : []);
      if (res?.access) setInboxAccess({ scope: res.access.scope || 'all', can_assign: Boolean(res.access.can_assign) });
    } catch (err) {
      if (!silent) setError(err?.message || 'No se pudieron cargar las conversaciones.');
    } finally {
      if (!silent) setLoadingList(false);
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
    // Chat abierto y a la vista: queda leído, como en WhatsApp.
    if (Number(res?.conversation?.unread_count) > 0 && document.visibilityState === 'visible') {
      setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, unread_count: 0 } : c)));
      apiRequest(`/api/whatsapp/inbox/conversations/${id}/read`, { method: 'PATCH', token }).catch(() => {});
    }
    return res;
  }, [token]);

  // ── Pantalla tipo WhatsApp ───────────────────────────────────────────────
  const [filter, setFilter] = useState('all');
  const [aiOpen, setAiOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [live, setLive] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [rootTop, setRootTop] = useState(70);
  const rootRef = useRef(null);
  const msgsRef = useRef(null);
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const stickRef = useRef(true);
  const unread = unreadTotal(conversations);

  // La bandeja ocupa el alto que queda bajo la barra superior.
  useEffect(() => {
    const measure = () => { if (rootRef.current) setRootTop(Math.max(0, Math.round(rootRef.current.getBoundingClientRect().top + window.scrollY))); };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Chats sin leer en el título de la pestaña.
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\)\s*/, '');
    document.title = unread > 0 ? `(${unread}) ${base}` : base;
    return () => { document.title = base; };
  }, [unread]);

  // Al llegar mensajes, baja al final solo si ya se estaba al final.
  const onMsgsScroll = () => {
    const el = msgsRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  useEffect(() => {
    const el = msgsRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, loadingThread, selectedId]);

  // El cuadro de texto crece con el mensaje, hasta unas cinco líneas.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 124)}px`;
  }, [reply, selectedId]);

  // En vivo: el servidor avisa cuando algo cambia y la pantalla vuelve a
  // pedir la lista y el chat abierto. Sin conexión, se pregunta cada 25 s.
  const refreshRef = useRef(() => {});
  useEffect(() => {
    refreshRef.current = () => {
      loadConversations({ silent: true });
      const id = activeConvRef.current;
      if (id && document.visibilityState === 'visible') reloadMessages(id).catch(() => {});
    };
  }, [loadConversations, reloadMessages]);
  useEffect(() => {
    if (!token || typeof WebSocket === 'undefined') return undefined;
    let socket = null; let closed = false; let attempt = 0; let retryTimer = null; let throttle = null;
    const trigger = () => {
      if (throttle || closed) return;
      throttle = setTimeout(() => { throttle = null; refreshRef.current(); }, 400);
    };
    const retry = () => {
      if (closed) return;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(connect, Math.min(30000, 2000 * 2 ** attempt));
      attempt += 1;
    };
    function connect() {
      if (closed) return;
      try {
        socket = new WebSocket(`${String(API_BASE || '').replace(/^http/i, 'ws').replace(/\/+$/, '')}/ws/whatsapp/inbox?token=${encodeURIComponent(token)}`);
      } catch { retry(); return; }
      socket.onopen = () => { attempt = 0; setLive(true); trigger(); };
      socket.onmessage = (event) => {
        try { const data = JSON.parse(event.data); if (data?.event === 'connected' || data?.event === 'pong') return; } catch { /* aviso sin formato: igual se refresca */ }
        trigger();
      };
      socket.onclose = () => { setLive(false); retry(); };
      socket.onerror = () => { try { socket.close(); } catch { /* ya cerrado */ } };
    }
    connect();
    const beat = setInterval(() => {
      if (socket && socket.readyState === 1) { try { socket.send('ping'); } catch { /* se reconecta solo */ } }
      else if (document.visibilityState === 'visible') trigger();
    }, 25000);
    const onVisible = () => { if (document.visibilityState === 'visible') trigger(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      closed = true;
      clearInterval(beat); clearTimeout(retryTimer); clearTimeout(throttle);
      document.removeEventListener('visibilitychange', onVisible);
      if (socket) { socket.onclose = null; try { socket.close(); } catch { /* ya cerrado */ } }
    };
  }, [token]);

  const closeChat = () => {
    activeConvRef.current = null;
    setSelectedId(null);
    setConversation(null);
    setMessages([]);
    setAiOpen(false);
    setMenuOpen(false);
  };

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
    setMenuOpen(false);
    stickRef.current = true;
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
    if (!selectedId || !text || sending) return;
    stickRef.current = true;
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
      loadConversations({ silent: true });
    } catch (err) {
      setError(err?.message || 'No se pudo enviar el mensaje.');
    } finally {
      setSending(false);
    }
  };

  // Enter envía en computadora; en el teléfono Enter es salto de línea.
  const onComposerKey = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent?.isComposing) return;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) return;
    event.preventDefault();
    sendReply();
  };

  // Adjuntar una foto o un archivo desde el equipo.
  const sendFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedId || attaching) return;
    if (file.size > 16 * 1024 * 1024) { setError('El archivo pesa más de 16 MB y WhatsApp no lo acepta.'); return; }
    if (!window.confirm(`¿Enviar «${file.name}» al cliente por WhatsApp?`)) return;
    const convId = selectedId;
    setAttaching(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const upload = await apiRequest('/api/whatsapp/inbox/media/upload', { method: 'POST', token, body: formData, timeoutMs: 60000, retries: 0 });
      if (!upload?.media_id) throw new Error('WhatsApp no recibió el archivo.');
      const type = mediaTypeForFile(file);
      await apiRequest(`/api/whatsapp/inbox/conversations/${convId}/messages`, {
        method: 'POST',
        token,
        retries: 0,
        body: { type, media_id: upload.media_id, ...(type === 'document' ? { filename: file.name } : {}) }
      });
      stickRef.current = true;
      await reloadMessages(convId);
      loadConversations({ silent: true });
    } catch (err) {
      setError(err?.message || 'No se pudo enviar el archivo.');
    } finally {
      setAttaching(false);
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

  const scopeAll = inboxAccess.scope === 'all';
  const shownConversations = filterConversations(conversations, filter);
  const contactTitle = (c) => c?.contact_name || (c?.contact_phone ? `+${String(c.contact_phone).replace(/\D/g, '')}` : '') || 'Sin nombre';
  const rows = withDayDividers(messages);
  const openCustomerCard = () => { setMenuOpen(false); setCrmCustomerId(cartera ? cartera.id : null); setCrmOpen(true); };

  return (
    <div
      className={`sales-ia wa ${selectedId ? 'is-chat' : ''} ${aiOpen ? 'is-ai' : ''}`}
      ref={rootRef}
      style={{ height: `calc(100dvh - ${rootTop}px - 10px)` }}
    >
      {error && (
        <div className="wa-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Cerrar aviso">✕</button>
        </div>
      )}

      {/* Lista de chats */}
      <aside className="wa-side">
        <div className="wa-side-head">
          <label className="wa-search">
            <Icon name="search" />
            <input type="search" value={search} placeholder="Buscar chat" onChange={(e) => setSearch(e.target.value)} aria-label="Buscar chat" />
          </label>
          <button type="button" className="wa-pill" onClick={() => { setCrmCustomerId(null); setCrmOpen(true); }}>Clientes</button>
        </div>
        <div className="wa-filters">
          {FILTERS.filter((f) => !f.adminOnly || scopeAll).map((f) => (
            <button key={f.key} type="button" className={`wa-chip ${filter === f.key ? 'is-on' : ''}`} onClick={() => setFilter(f.key)}>
              {f.label}{f.key === 'unread' && unread > 0 ? ` ${unread}` : ''}
            </button>
          ))}
          <span className={`wa-live ${live ? 'is-on' : ''}`} title={live ? 'Los mensajes nuevos aparecen solos' : 'Sin conexión en vivo: se actualiza cada 25 segundos'}>
            <i />{live ? '' : 'Reconectando'}
          </span>
        </div>
        <div className="wa-list">
          {shownConversations.length === 0 && (
            <p className="wa-empty-list">
              {loadingList ? 'Cargando…'
                : conversations.length === 0
                  ? (scopeAll ? 'Todavía no hay conversaciones.' : 'Todavía no tienes conversaciones asignadas.')
                  : 'Nada con este filtro.'}
            </p>
          )}
          {shownConversations.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`wa-item ${selectedId === c.id ? 'is-active' : ''} ${c.unread_count > 0 ? 'is-unread' : ''}`}
              onClick={() => openConversation(c.id)}
            >
              <span className="wa-avatar" style={{ background: avatarColor(c.contact_phone || c.contact_name) }} aria-hidden="true">
                {initialsOf(c.contact_name, c.contact_phone)}
              </span>
              <span className="wa-item-main">
                <span className="wa-item-top">
                  <strong>{contactTitle(c)}</strong>
                  <time>{listTimeLabel(c.last_message_at || c.updated_at)}</time>
                </span>
                <span className="wa-item-bottom">
                  <span className="wa-item-preview">{c.last_message_preview || '—'}</span>
                  {c.has_overdue_followup && <span className="wa-item-flag" title="Tiene un seguimiento vencido">⏰</span>}
                  {c.unread_count > 0 && <span className="wa-badge" aria-label={`${c.unread_count} sin leer`}>{c.unread_count > 99 ? '99+' : c.unread_count}</span>}
                </span>
                {scopeAll && (
                  <span className={`wa-item-owner ${c.assigned_user_id ? '' : 'is-none'}`}>
                    {c.assigned_user_id ? `Atiende ${c.assigned_user_name}` : 'Sin asignar'}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      </aside>

      {/* Conversación */}
      <section className="wa-chat">
        {!selectedId && (
          <div className="wa-chat-empty">
            <span className="wa-chat-empty-mark" aria-hidden="true"><Icon name="chat" /></span>
            <strong>WhatsApp de PCX</strong>
            <p>Elige un chat de la lista para leerlo y responder.</p>
          </div>
        )}
        {selectedId && (
          <>
            <header className="wa-chat-head">
              <button type="button" className="wa-icon-btn wa-back" onClick={closeChat} aria-label="Volver a los chats"><Icon name="back" /></button>
              <span className="wa-avatar" style={{ background: avatarColor(conversation?.contact_phone || conversation?.contact_name) }} aria-hidden="true">
                {initialsOf(conversation?.contact_name, conversation?.contact_phone)}
              </span>
              <button type="button" className="wa-chat-title" onClick={openCustomerCard} title="Abrir la ficha del cliente">
                <strong>{conversation ? contactTitle(conversation) : 'Cargando…'}</strong>
                <small>
                  {cartera
                    ? `Cliente: ${cartera.name}${cartera.owner_name ? ` · Atiende ${cartera.owner_name}` : ''}`
                    : [conversation?.contact_name && conversation?.contact_phone ? `+${String(conversation.contact_phone).replace(/\D/g, '')}` : '',
                      conversation?.assigned_user_name ? `Atiende ${conversation.assigned_user_name}` : (scopeAll && conversation ? 'Sin asignar' : '')].filter(Boolean).join(' · ')}
                </small>
              </button>
              {conversation?.contact_phone && (
                <a
                  className="wa-icon-btn"
                  href={`https://wa.me/${String(conversation.contact_phone).replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Abrir este chat en el WhatsApp del teléfono para llamar"
                  aria-label="Llamar por WhatsApp"
                >
                  <Icon name="phone" />
                </a>
              )}
              <div className="wa-menu-wrap">
                <button type="button" className="wa-icon-btn" onClick={() => setMenuOpen((v) => !v)} aria-label="Más opciones" aria-expanded={menuOpen}><Icon name="more" /></button>
                {menuOpen && (
                  <>
                    <div className="wa-menu-backdrop" onClick={() => setMenuOpen(false)} />
                    <div className="wa-menu" role="menu">
                      <button type="button" role="menuitem" onClick={openCustomerCard}>Ficha del cliente</button>
                      {!conversation?.pending_callback && (
                        <button type="button" role="menuitem" disabled={callbackBusy || windowClosed} onClick={() => { setMenuOpen(false); requestCallback(); }}>
                          Preguntar si prefiere una llamada
                        </button>
                      )}
                      {inboxAccess.can_assign && (
                        <label className="wa-menu-assign">
                          Atiende
                          <select
                            value={conversation?.assigned_user_id ? String(conversation.assigned_user_id) : ''}
                            onChange={(e) => { if (e.target.value) { setMenuOpen(false); assignConversation(e.target.value); } }}
                            disabled={assigning}
                          >
                            <option value="" disabled>Sin asignar, elegir…</option>
                            <option value="auto">Automático (por turno)</option>
                            {salesUsers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                          </select>
                        </label>
                      )}
                      {canDeleteData && (
                        <button type="button" role="menuitem" className="is-danger" onClick={() => { setMenuOpen(false); deleteContactData(); }}>
                          Eliminar datos del contacto
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </header>

            {conversation?.pending_callback && (
              <div className="wa-banner">
                <span>El cliente pidió que lo llamen.</span>
                <button type="button" className="wa-pill" onClick={completeCallback} disabled={callbackBusy}>{callbackBusy ? '…' : 'Llamada hecha'}</button>
              </div>
            )}

            <div className="wa-msgs" ref={msgsRef} onScroll={onMsgsScroll}>
              {loadingThread && <p className="wa-day"><span>Cargando…</span></p>}
              {!loadingThread && messages.length === 0 && <p className="wa-day"><span>Sin mensajes</span></p>}
              {!loadingThread && rows.map((row) => {
                if (row.divider) return <p key={row.key} className="wa-day"><span>{row.label}</span></p>;
                const m = row.message;
                const inbound = m.direction === 'inbound';
                const tick = tickFor(m);
                const sender = senderLabel(m);
                const text = bubbleText(m);
                return (
                  <div key={row.key} className={`wa-row ${inbound ? 'is-in' : 'is-out'} ${selectedMsgIds.has(m.id) ? 'is-picked' : ''}`}>
                    {aiOpen && (
                      <input type="checkbox" className="wa-pick" checked={selectedMsgIds.has(m.id)} onChange={() => toggleMsgSelect(m.id)} aria-label="Enfocar la IA en este mensaje" />
                    )}
                    <div className={`wa-bubble ${tick?.kind === 'failed' ? 'is-failed' : ''}`}>
                      {sender && <span className="wa-sender">{sender}</span>}
                      <MediaAttachment message={m} token={token} />
                      {text && <div className="wa-text">{text}</div>}
                      <LocationDeliveryQuote message={m} token={token} conversation={conversation} />
                      <span className="wa-meta">
                        {timeLabel(m.created_at)}
                        {tick && <span className={`wa-tick is-${tick.kind}`} title={tick.label} aria-label={tick.label}><Icon name={tick.kind === 'sent' ? 'check' : tick.kind === 'failed' ? 'alert' : 'checks'} /></span>}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {selectedMsgIds.size > 0 && (
              <div className="wa-banner is-ai">
                <span>{selectedMsgIds.size} mensaje(s) marcados: la IA usará solo esos.</span>
                <button type="button" className="wa-pill" onClick={clearMsgSelection}>Limpiar</button>
              </div>
            )}
            {windowClosed && (
              <div className="wa-banner is-warn" role="status">
                <span>
                  <strong>No se puede escribir por aquí.</strong>{' '}
                  {replyWindow.last_inbound_at
                    ? 'Pasaron más de 24 horas desde el último mensaje del cliente y WhatsApp lo bloquea hasta que vuelva a escribir.'
                    : 'Este cliente todavía no escribió por WhatsApp.'}
                  {' '}Puedes contactarlo desde el WhatsApp del teléfono.
                </span>
              </div>
            )}

            <footer className="wa-composer">
              <input ref={fileRef} type="file" hidden accept="image/jpeg,image/png,application/pdf,video/mp4,audio/*,.doc,.docx,.xls,.xlsx" onChange={sendFile} />
              <button type="button" className="wa-icon-btn" onClick={() => fileRef.current?.click()} disabled={attaching || windowClosed} title="Adjuntar foto o archivo" aria-label="Adjuntar foto o archivo">
                <Icon name="clip" />
              </button>
              <textarea
                ref={inputRef}
                rows={1}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={onComposerKey}
                placeholder={windowClosed ? 'Ventana de 24 horas cerrada' : attaching ? 'Enviando archivo…' : 'Escribe un mensaje'}
                disabled={sending || windowClosed}
                aria-label="Mensaje"
              />
              <button type="button" className={`wa-icon-btn wa-ai-btn ${aiOpen ? 'is-on' : ''}`} onClick={() => setAiOpen((v) => !v)} title="Sugerencias de IA y cotización" aria-label="Sugerencias de IA y cotización" aria-pressed={aiOpen}>
                ✦
              </button>
              <button type="button" className="wa-send" onClick={sendReply} disabled={sending || windowClosed || !reply.trim()} aria-label="Enviar">
                <Icon name="send" />
              </button>
            </footer>
          </>
        )}
      </section>

      {/* Copiloto: sugerencias de IA y cotización, solo cuando se pide */}
      {aiOpen && selectedId && (
        <aside className="wa-ai sales-ia-panel">
          <div className="wa-ai-head">
            <strong>✦ Copiloto</strong>
            <button type="button" className="wa-icon-btn" onClick={() => setAiOpen(false)} aria-label="Cerrar copiloto">✕</button>
          </div>
          <div className="wa-ai-body">
            <button type="button" className="sia-btn-ia wa-ai-run" onClick={generateSuggestion} disabled={suggesting || loadingThread}>
              {suggesting
                ? '✦ Generando…'
                : (selectedMsgIds.size > 0 ? `✦ Generar con ${selectedMsgIds.size} mensaje(s) marcados` : '✦ Generar sugerencias')}
            </button>
            {!suggestion && (
              <p className="sales-ia-muted">
                Propone una respuesta, productos y una cotización a partir del chat. Puedes marcar mensajes en la conversación para que use solo esos. Nada se envía sin que lo revises.
              </p>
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
                Usar como respuesta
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
        </aside>
      )}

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
