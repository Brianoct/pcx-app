import { useState, useEffect, useCallback, useRef } from 'react';
import { apiRequest, API_BASE } from '../apiClient';
import CustomerHub from '../crm/CustomerHub';
import NavIcon from '../NavIcon';
import { formatBs, localPhone, startQuote } from '../crmRules';
import {
  FILTERS, TEMPLATE_CATEGORY_LABELS, activeReplies, avatarColor, bubbleText, fillQuickReply, matchReplies, slashQuery, filterConversations, initialsOf, listTimeLabel, mediaTypeForFile,
  senderLabel, templatePreview, templateReady, tickFor, timeLabel, unreadTotal, withDayDividers
} from './whatsappInboxView';
import { MAX_VOICE_SECONDS, clockLabel, pickRecorderType, prepareVoiceNote, voiceSupported } from '../voiceNote';
import { useWhatsAppCalls } from './useWhatsAppCalls';
import { callPhaseLabel } from './whatsappCall';
import { disablePush, enablePush, needsHomeScreen, pushState, pushSupported } from '../pushClient';
import QuickReplies from './QuickReplies';
import './whatsappInbox.css';

const ICONS = {
  search: 'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  back: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20v-2z',
  micOff: 'M19 11h-1.7a5.3 5.3 0 0 1-.43 2.05l1.23 1.23A6.9 6.9 0 0 0 19 11zm-4.02.17V5a3 3 0 0 0-5.94-.6l5.94 5.77zM4.27 3 3 4.27l6.01 6.01V11a3 3 0 0 0 4.52 2.58l1.66 1.66A5.4 5.4 0 0 1 12 16.1c-2.76 0-5.3-2.1-5.3-5.1H5a7 7 0 0 0 6 6.72V21h2v-3.28a7 7 0 0 0 2.54-.9L19.73 21 21 19.73 4.27 3z',
  hangup: 'M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85a1 1 0 0 1-1.4-.02L.29 13.08a1 1 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67a1 1 0 0 1 0 1.41l-2.48 2.48a1 1 0 0 1-1.4.02 11.6 11.6 0 0 0-2.67-1.85 1 1 0 0 1-.56-.9v-3.1A15 15 0 0 0 12 9z',
  mic: 'M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z',
  trash: 'M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
  plus: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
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
function LocationDeliveryQuote({ message, token, prefill, onReply }) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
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

  const openCotizar = () => startQuote({ ...prefill, gps: `${Number(loc.lat)}, ${Number(loc.lng)}` });

  return (
    <div className="sia-delivery">
      <a
        className="sia-delivery-map"
        href={`https://www.google.com/maps?q=${Number(loc.lat)},${Number(loc.lng)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        <NavIcon name="pin" size={16} />{loc.name || loc.address || `${Number(loc.lat).toFixed(5)}, ${Number(loc.lng).toFixed(5)}`}
      </a>
      {!result && (
        <button type="button" className="admin-ai-pill" onClick={quoteDelivery} disabled={loading}>
          {loading ? 'Calculando…' : 'Cotizar envío'}
        </button>
      )}
      {result && (
        <div className={`sia-delivery-result ${result.in_range ? 'is-ok' : 'is-out'}`}>
          {result.in_range ? (
            <>
              <span>
                {result.city}, a {result.distance_km} km: <strong>{Number(result.price_bs).toFixed(2)} Bs</strong>
              </span>
              <button type="button" className="admin-ai-pill" onClick={() => onReply(replyText)}>Responder con el precio</button>
            </>
          ) : (
            <span>{result.message || 'Fuera de cobertura: cotizar manual'}</span>
          )}
          <button type="button" className="admin-ai-pill" onClick={openCotizar}>
            Cotizar con esta ubicación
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

const money = (n) => `Bs ${Number(n || 0).toFixed(2)}`;

function SalesAssistant({ token, access = null }) {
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
  const [cartera, setCartera] = useState(null);

  // Cartera: recognize the incoming number against the customer book so the
  // rep sees who this is (and who attends them) without asking.
  const contactPhone = conversation?.contact_phone || '';
  const phoneRef = useRef('');
  const loadCartera = useCallback(() => {
    const digits = String(contactPhone).replace(/\D/g, '');
    if (digits.length < 7) return;
    apiRequest(`/api/customers?search=${encodeURIComponent(digits.slice(-8))}&limit=1`, { token })
      .then((data) => { if (phoneRef.current === contactPhone) setCartera((data?.customers || [])[0] || null); })
      .catch(() => {});
  }, [contactPhone, token]);
  useEffect(() => {
    phoneRef.current = contactPhone;
    setCartera(null);
    loadCartera();
  }, [contactPhone, loadCartera]);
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

  // Productos elegidos para llevar a Cotizar (código → cantidad). La IA
  // propone; la cotización se arma en Cotizar, la herramienta completa.
  const [picked, setPicked] = useState(() => new Map());
  // El copiloto de IA es una beta privada: el botón solo aparece a quien el
  // servidor se lo permite. El resto ve el chat y el botón Cotizar.
  const [aiEnabled, setAiEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    apiRequest('/api/ai/assistant/access', { token })
      .then((data) => { if (active) setAiEnabled(Boolean(data?.enabled)); })
      .catch(() => { if (active) setAiEnabled(false); });
    return () => { active = false; };
  }, [token]);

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
  const callEventRef = useRef(() => {});
  const [attaching, setAttaching] = useState(false);
  const [rootTop, setRootTop] = useState(70);
  const [compact, setCompact] = useState(() => localStorage.getItem('pcx.wa.avisos') === 'no');
  const draftsRef = useRef(new Map());
  const rootRef = useRef(null);
  const msgsRef = useRef(null);
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const stickRef = useRef(true);
  const unread = unreadTotal(conversations);
  const focusReply = (always = false) => window.setTimeout(() => {
    const touch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if (always || !touch) inputRef.current?.focus();
  }, 0);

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
        try {
          const data = JSON.parse(event.data);
          if (data?.event === 'connected' || data?.event === 'pong') return;
          if (data?.channel === 'whatsapp_call') { callEventRef.current(data.event, data.payload || {}); return; }
        } catch { /* aviso sin formato: igual se refresca */ }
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

  // ── Avisos con la aplicación cerrada ─────────────────────────────────────
  const [push, setPush] = useState('unsupported');
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => { pushState().then(setPush).catch(() => setPush('unsupported')); }, []);
  const togglePush = async () => {
    if (pushBusy) return;
    if (push === 'unsupported' || !pushSupported()) {
      setError(needsHomeScreen()
        ? 'En iPhone, primero agrega PCX a la pantalla de inicio (Compartir, «Agregar a inicio») y abre la aplicación desde ahí.'
        : 'Este navegador no admite avisos.');
      return;
    }
    if (push === 'blocked') { setError('Los avisos están bloqueados. Permítelos en los ajustes del navegador para este sitio.'); return; }
    setPushBusy(true);
    setError('');
    try {
      if (push === 'on') setPush(await disablePush(token));
      else {
        setPush(await enablePush(token));
        apiRequest('/api/push/test', { method: 'POST', token, retries: 0 }).catch(() => {});
      }
    } catch (err) {
      setError(err?.message || 'No se pudieron activar los avisos.');
      pushState().then(setPush).catch(() => {});
    } finally {
      setPushBusy(false);
    }
  };

  // ── Chat nuevo: escribirle primero a un número ───────────────────────────
  const [newOpen, setNewOpen] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  const [newBusy, setNewBusy] = useState(false);
  const startChat = async (event) => {
    event?.preventDefault();
    if (newBusy || !newPhone.trim()) return;
    setNewBusy(true);
    setError('');
    try {
      const res = await apiRequest('/api/whatsapp/inbox/conversations/start', { method: 'POST', token, retries: 0, body: { phone: newPhone, name: newName } });
      setNewOpen(false); setNewPhone(''); setNewName('');
      setSearch(''); setFilter('all');
      await loadConversations({ silent: true });
      if (res?.conversation_id) openConversation(res.conversation_id);
    } catch (err) {
      setError(err?.message || 'No se pudo abrir el chat.');
    } finally {
      setNewBusy(false);
    }
  };

  // ── Plantillas aprobadas: lo único que se puede enviar pasadas 24 horas ──
  const [templates, setTemplates] = useState(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [tplKey, setTplKey] = useState('');
  const [tplValues, setTplValues] = useState({ header: {}, body: {} });
  const [tplSending, setTplSending] = useState(false);
  const openTemplates = async () => {
    setMenuOpen(false);
    closeQuick();
    setTplOpen(true);
    setTplKey('');
    setTplValues({ header: {}, body: {} });
    try {
      const res = await apiRequest('/api/whatsapp/inbox/templates', { token });
      setTemplates({ configured: Boolean(res?.configured), list: Array.isArray(res?.templates) ? res.templates : [] });
    } catch (err) {
      setTemplates({ configured: true, list: [], error: err?.message || 'No se pudieron cargar las plantillas.' });
    }
  };
  const tplChosen = (templates?.list || []).find((item) => item.key === tplKey) || null;
  const setTplValue = (group, key, value) => setTplValues((prev) => ({ ...prev, [group]: { ...prev[group], [key]: value } }));
  const sendTemplate = async () => {
    if (!selectedId || !tplChosen || tplSending || !templateReady(tplChosen, tplValues)) return;
    const convId = selectedId;
    setTplSending(true);
    setError('');
    try {
      await apiRequest(`/api/whatsapp/inbox/conversations/${convId}/messages`, {
        method: 'POST', token, retries: 0, body: { type: 'template', template_key: tplChosen.key, values: tplValues }
      });
      setTplOpen(false);
      stickRef.current = true;
      await reloadMessages(convId);
      loadConversations({ silent: true });
    } catch (err) {
      setError(err?.message || 'No se pudo enviar la plantilla.');
    } finally {
      setTplSending(false);
    }
  };

  // ── Respuestas rápidas: el botón del rayo, o «/» en el cuadro de texto ───
  const [quick, setQuick] = useState(null); // null = cargando
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [quickIndex, setQuickIndex] = useState(0);
  const [slashOff, setSlashOff] = useState(false);
  const loadQuick = useCallback(() => apiRequest('/api/whatsapp/inbox/shortcuts', { token })
    .then((res) => setQuick(activeReplies(res?.shortcuts)))
    .catch(() => setQuick((prev) => prev || [])), [token]);
  useEffect(() => { loadQuick(); }, [loadQuick]);
  const slash = slashOff ? null : slashQuery(reply);
  const quickItems = matchReplies(quick || [], quickOpen ? quickSearch : (slash || ''));
  // Con «/» solo aparece si hay algo que mostrar: un mensaje que empieza con «/» se envía igual.
  const quickShown = !windowClosed && (quickOpen || (slash !== null && quickItems.length > 0));
  const quickName = cartera?.name || conversation?.contact_name || '';
  const closeQuick = () => { setQuickOpen(false); setQuickSearch(''); setSlashOff(true); };
  const toggleQuick = () => {
    if (quickShown) { closeQuick(); return; }
    setQuickIndex(-1); setQuickSearch(''); setQuickOpen(true); loadQuick();
  };
  const pickQuick = (item) => {
    const text = fillQuickReply(item.body_text, quickName);
    setReply((prev) => (slashQuery(prev) !== null || !prev.trim() ? text : `${prev.trimEnd()}\n${text}`));
    closeQuick();
    focusReply(true);
  };
  const sendQuick = async (item) => {
    const usedSlash = slashQuery(reply) !== null;
    const convId = selectedId;
    if (!(await sendText(fillQuickReply(item.body_text, quickName)))) return;
    if (usedSlash) draftsRef.current.delete(convId);
    if (activeConvRef.current !== convId) return;
    if (usedSlash) setReply('');
    closeQuick();
  };

  // ── Llamadas de WhatsApp ─────────────────────────────────────────────────
  const calls = useWhatsAppCalls({ token, onError: setError, onChanged: () => loadConversations({ silent: true }) });
  useEffect(() => { callEventRef.current = calls.handleSocketEvent; });

  // ── Notas de voz ─────────────────────────────────────────────────────────
  const [voice, setVoice] = useState('idle'); // idle | recording | sending
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const voiceRef = useRef(null);
  const [canVoice] = useState(voiceSupported);
  // Termina la grabación en curso. `cancel` la descarta; si no, se envía.
  const stopVoice = (cancel) => {
    const state = voiceRef.current;
    if (!state || state.recorder.state === 'inactive') return;
    state.cancelled = Boolean(cancel);
    state.recorder.stop();
  };
  const finishVoice = async (state) => {
    clearInterval(state.timer);
    state.stream.getTracks().forEach((track) => track.stop());
    if (voiceRef.current === state) voiceRef.current = null;
    if (state.cancelled) { setVoice('idle'); return; }
    if ((Date.now() - state.startedAt) / 1000 < 1) { setVoice('idle'); setError('La nota de voz es muy corta. Mantén la grabación al menos un segundo.'); return; }
    setVoice('sending');
    try {
      const recorded = new Blob(state.chunks, { type: state.type });
      const note = prepareVoiceNote(new Uint8Array(await recorded.arrayBuffer()), state.recorder.mimeType || state.type);
      const formData = new FormData();
      formData.append('file', new File([note.bytes], note.filename, { type: note.type }));
      const upload = await apiRequest('/api/whatsapp/inbox/media/upload', { method: 'POST', token, body: formData, timeoutMs: 60000, retries: 0 });
      if (!upload?.media_id) throw new Error('WhatsApp no recibió la nota de voz.');
      await apiRequest(`/api/whatsapp/inbox/conversations/${state.convId}/messages`, {
        method: 'POST', token, retries: 0, body: { type: 'audio', media_id: upload.media_id }
      });
      stickRef.current = true;
      await reloadMessages(state.convId);
      loadConversations({ silent: true });
    } catch (err) {
      setError(err?.message || 'No se pudo enviar la nota de voz.');
    } finally {
      setVoice('idle');
    }
  };
  const startVoice = async () => {
    if (voice !== 'idle' || !selectedId) return;
    setError('');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError('No se pudo usar el micrófono. Permítelo en los ajustes del navegador para este sitio.');
      return;
    }
    try {
      const type = pickRecorderType();
      const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32000 });
      const state = { recorder, stream, type, chunks: [], cancelled: false, convId: selectedId, startedAt: Date.now(), timer: null };
      recorder.ondataavailable = (event) => { if (event.data?.size) state.chunks.push(event.data); };
      recorder.onstop = () => { finishVoice(state); };
      voiceRef.current = state;
      recorder.start();
      setVoiceSeconds(0);
      setVoice('recording');
      state.timer = setInterval(() => {
        const seconds = (Date.now() - state.startedAt) / 1000;
        setVoiceSeconds(seconds);
        if (seconds >= MAX_VOICE_SECONDS) stopVoice(false);
      }, 250);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      setError('Este navegador no pudo iniciar la grabación.');
    }
  };
  // Al salir de la pantalla, una grabación en curso se descarta y se suelta el micrófono.
  useEffect(() => () => {
    const state = voiceRef.current;
    if (state && state.recorder.state !== 'inactive') { state.cancelled = true; state.recorder.stop(); }
  }, []);

  const closeChat = () => {
    stopVoice(true);
    setTplOpen(false);
    activeConvRef.current = null;
    setSelectedId(null);
    setConversation(null);
    setMessages([]);
    setAiOpen(false);
    setMenuOpen(false);
  };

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
    // Lo que estaba escrito y sin enviar espera en su chat.
    if (selectedId) { if (reply.trim()) draftsRef.current.set(selectedId, reply); else draftsRef.current.delete(selectedId); }
    activeConvRef.current = id;
    setSelectedId(id);
    setSuggestion(null);
    setReply(draftsRef.current.get(id) || '');
    setPicked(new Map());
    setSelectedMsgIds(new Set());
    setMenuOpen(false);
    setTplOpen(false);
    closeQuick();
    stopVoice(true);
    stickRef.current = true;
    setLoadingThread(true);
    setError('');
    try {
      await reloadMessages(id);
    } catch (err) {
      setError(err?.message || 'No se pudo abrir la conversación.');
    } finally {
      if (activeConvRef.current === id) setLoadingThread(false);
      focusReply();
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
      // Lo que la IA armó como pedido queda marcado para llevar a Cotizar.
      const draft = new Map();
      (Array.isArray(res?.quote_draft?.rows) ? res.quote_draft.rows : []).forEach((row) => {
        const sku = String(row?.sku || '').trim().toUpperCase();
        if (sku) draft.set(sku, Math.max(1, Number.parseInt(row?.qty, 10) || 1));
      });
      setPicked(draft);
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
    const convId = selectedId;
    if (!(await sendText(reply.trim()))) return;
    draftsRef.current.delete(convId);
    if (activeConvRef.current === convId) setReply('');
  };
  // Envía un texto al chat abierto. Devuelve si salió.
  const sendText = async (text) => {
    const convId = selectedId;
    if (!convId || !text || sending) return false;
    stickRef.current = true;
    setSending(true);
    setError('');
    try {
      await apiRequest(`/api/whatsapp/inbox/conversations/${convId}/messages`, {
        method: 'POST',
        token,
        body: { type: 'text', text }
      });
      // El mensaje ya salió: si no se puede refrescar, el aviso en vivo lo trae.
      if (activeConvRef.current === convId) reloadMessages(convId).catch(() => {});
      loadConversations({ silent: true });
      return true;
    } catch (err) {
      setError(err?.message || 'No se pudo enviar el mensaje.');
      return false;
    } finally {
      setSending(false);
      focusReply();
    }
  };

  // Enter envía en computadora; en el teléfono Enter es salto de línea.
  const onComposerKey = (event) => {
    if (quickShown && !event.nativeEvent?.isComposing) {
      if (event.key === 'Escape') { event.preventDefault(); closeQuick(); return; }
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && quickItems.length > 0) {
        event.preventDefault();
        setQuickIndex((prev) => (prev + (event.key === 'ArrowDown' ? 1 : -1) + quickItems.length) % quickItems.length);
        return;
      }
      const chosen = quickItems[Math.min(quickIndex, quickItems.length - 1)];
      if (event.key === 'Enter' && !event.shiftKey && slash !== null && chosen) { event.preventDefault(); pickQuick(chosen); return; }
    }
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent?.isComposing) return;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) return;
    event.preventDefault();
    sendReply();
  };

  // Adjuntar una foto o un archivo desde el equipo, o pegar una captura.
  const pickFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    sendFile(file);
  };
  const onPaste = (event) => {
    const file = [...(event.clipboardData?.files || [])][0];
    if (!file) return;
    event.preventDefault();
    sendFile(file);
  };
  const sendFile = async (file) => {
    if (!file || !selectedId || attaching) return;
    if (file.size > 16 * 1024 * 1024) { setError('El archivo pesa más de 16 MB y WhatsApp no lo acepta.'); return; }
    if (!window.confirm(`¿Enviar «${file.name}» a ${contactTitle(conversation)} por WhatsApp?`)) return;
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

  // Abre Cotizar con el cliente del chat ya cargado. La cotización queda
  // ligada a esta conversación y su PDF se envía al chat desde Cotizar.
  const openCotizar = (items = []) => {
    if (conversation) startQuote({ ...quotePrefill, ...(items.length > 0 ? { items } : {}) });
  };
  const togglePicked = (sku) => setPicked((prev) => {
    const next = new Map(prev);
    if (next.has(sku)) next.delete(sku); else next.set(sku, 1);
    return next;
  });
  // Sugeridos por la IA, más lo que puso en el pedido y no estaba en la lista.
  const proposedProducts = suggestion ? [
    ...(suggestion.suggested_products || []).map((p) => ({ ...p, sku: String(p.sku || '').trim().toUpperCase() })),
    ...(Array.isArray(suggestion.quote_draft?.rows) ? suggestion.quote_draft.rows : [])
      .map((row) => ({ sku: String(row?.sku || '').trim().toUpperCase(), name: row?.displayName || row?.sku }))
      .filter((row) => row.sku && !(suggestion.suggested_products || []).some((p) => String(p.sku || '').trim().toUpperCase() === row.sku))
  ] : [];

  const scopeAll = inboxAccess.scope === 'all';
  // Cliente conocido: su nombre y celular tal como están guardados, para que la
  // cotización caiga en su ficha. Si no, el celular sin el 591.
  const quotePrefill = conversation ? {
    customerName: cartera?.name || String(conversation.contact_name || '').trim(),
    customerPhone: cartera?.phone || localPhone(conversation.contact_phone),
    conversationId: conversation.id || null
  } : null;
  const shownConversations = filterConversations(conversations, filter);
  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, filterConversations(conversations, f.key).length]));
  const contactTitle = (c) => c?.contact_name || (c?.contact_phone ? `+${String(c.contact_phone).replace(/\D/g, '')}` : '') || 'Sin nombre';
  const rows = withDayDividers(messages);
  const openCustomerCard = () => { setMenuOpen(false); if (conversation) setCrmOpen(true); };

  return (
    <div
      className={`sales-ia wa ${selectedId ? 'is-chat' : ''} ${aiOpen ? 'is-ai' : ''}`}
      ref={rootRef}
      style={{ height: `calc(100dvh - ${rootTop}px - 10px - var(--bottom-nav, 0px))` }}
    >
      <audio ref={calls.audioRef} autoPlay hidden />
      {calls.call && (
        <div className={`wa-call is-${calls.call.phase}`} role="status" aria-live="polite">
          <button type="button" className="wa-call-who" onClick={() => calls.call.conversationId && openConversation(calls.call.conversationId)}>
            <strong>{calls.call.name}</strong>
            <span>{callPhaseLabel(calls.call.phase, calls.seconds)}</span>
          </button>
          {calls.call.phase === 'incoming' ? (
            <>
              <button type="button" className="wa-call-btn is-end" onClick={calls.reject} aria-label="Rechazar la llamada" title="Rechazar"><Icon name="hangup" /></button>
              <button type="button" className="wa-call-btn is-go" onClick={calls.answer} aria-label="Contestar la llamada" title="Contestar"><Icon name="phone" /></button>
            </>
          ) : (
            <>
              {calls.call.phase === 'active' && (
                <button type="button" className={`wa-call-btn ${calls.call.muted ? 'is-on' : ''}`} onClick={calls.toggleMute} aria-pressed={Boolean(calls.call.muted)} aria-label={calls.call.muted ? 'Activar el micrófono' : 'Silenciar el micrófono'} title={calls.call.muted ? 'Activar el micrófono' : 'Silenciar'}>
                  <Icon name={calls.call.muted ? 'micOff' : 'mic'} />
                </button>
              )}
              <button type="button" className="wa-call-btn is-end" onClick={calls.hangUp} aria-label="Colgar" title="Colgar"><Icon name="hangup" /></button>
            </>
          )}
        </div>
      )}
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
          {(push === 'on' || compact) && (
            <button type="button" className={`wa-icon-btn wa-bell-btn ${push === 'on' ? 'is-on' : ''}`} onClick={togglePush} disabled={pushBusy} aria-pressed={push === 'on'} aria-label="Avisos de mensajes nuevos"
              title={push === 'on' ? 'Avisos activos en este equipo. Toca para desactivarlos.' : 'Activar avisos de mensajes nuevos con la aplicación cerrada'}><NavIcon name="bell" size={19} /></button>
          )}
          <button type="button" className={`wa-icon-btn wa-new ${newOpen ? 'is-on' : ''}`} onClick={() => setNewOpen((v) => !v)} title="Chat nuevo" aria-label="Chat nuevo" aria-expanded={newOpen}><Icon name="plus" /></button>
        </div>
        {newOpen && (
          <form className="wa-new-form" onSubmit={startChat}>
            <input type="tel" inputMode="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="Celular (ej. 70012345)" aria-label="Celular" autoFocus />
            <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nombre (opcional)" aria-label="Nombre" maxLength={120} />
            <small>El primer mensaje a un cliente que no escribió sale con una plantilla aprobada.</small>
            <div className="wa-new-actions">
              <button type="button" className="wa-pill" onClick={() => setNewOpen(false)}>Cancelar</button>
              <button type="submit" className="wa-pill wa-quote" disabled={newBusy || !newPhone.trim()}>{newBusy ? 'Abriendo…' : 'Abrir chat'}</button>
            </div>
          </form>
        )}
        <div className="wa-filters">
          {FILTERS.filter((f) => !f.adminOnly || scopeAll).map((f) => (
            <button key={f.key} type="button" className={`wa-chip ${filter === f.key ? 'is-on' : ''}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
              {f.label}{f.key !== 'all' && counts[f.key] > 0 && <span>{counts[f.key]}</span>}
            </button>
          ))}
        </div>
        {push !== 'on' && !compact && (
          <div className="wa-push-row">
            <button type="button" className="wa-bell" onClick={togglePush} disabled={pushBusy}><NavIcon name="bell" size={16} />Activar avisos de mensajes nuevos</button>
            <button type="button" className="wa-push-close" aria-label="No mostrar esto" title="Queda en la campana de arriba" onClick={() => { setCompact(true); try { localStorage.setItem('pcx.wa.avisos', 'no'); } catch { /* sin storage */ } }}><NavIcon name="close" size={15} /></button>
          </div>
        )}
        {!live && <p className="wa-live" role="status">Reconectando. Los mensajes se actualizan cada 25 segundos.</p>}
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
                  {c.has_overdue_followup && <span className="wa-item-flag" title="Tiene un seguimiento vencido"><NavIcon name="clock" size={15} /></span>}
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
                    ? [cartera.quotes_count > 0 && `${cartera.quotes_count} cotiz.`, cartera.total_spent > 0 && `compró ${formatBs(cartera.total_spent)}`, cartera.owner_name && `Atiende ${cartera.owner_name}`, `+${String(conversation?.contact_phone || '').replace(/\D/g, '')}`].filter(Boolean).join(' · ')
                    : [conversation?.contact_name && conversation?.contact_phone ? `+${String(conversation.contact_phone).replace(/\D/g, '')}` : '',
                      conversation?.assigned_user_name ? `Atiende ${conversation.assigned_user_name}` : (scopeAll && conversation ? 'Sin asignar' : '')].filter(Boolean).join(' · ')}
                </small>
              </button>
              <button type="button" className="wa-pill wa-card-btn" onClick={openCustomerCard} disabled={!conversation} title={cartera ? 'Ver notas, cotizaciones y seguimiento' : 'Guardar este contacto como cliente'}>{cartera ? 'Ficha' : 'Guardar'}</button>
              <button type="button" className="wa-pill wa-quote" onClick={() => openCotizar()} disabled={!conversation} title="Abrir Cotizar con este cliente ya cargado">Cotizar</button>
              {conversation?.contact_phone && (
                calls.enabled ? (
                  <button
                    type="button"
                    className="wa-icon-btn"
                    onClick={() => calls.start({ conversationId: selectedId, name: conversation.contact_name || conversation.contact_phone })}
                    disabled={Boolean(calls.call)}
                    title="Llamar por WhatsApp"
                    aria-label="Llamar por WhatsApp"
                  >
                    <Icon name="phone" />
                  </button>
                ) : (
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
                )
              )}
              <div className="wa-menu-wrap">
                <button type="button" className="wa-icon-btn" onClick={() => setMenuOpen((v) => !v)} aria-label="Más opciones" aria-expanded={menuOpen}><Icon name="more" /></button>
                {menuOpen && (
                  <>
                    <div className="wa-menu-backdrop" onClick={() => setMenuOpen(false)} />
                    <div className="wa-menu" role="menu">
                      <button type="button" role="menuitem" onClick={openCustomerCard}>{cartera ? 'Ficha del cliente' : 'Guardar como cliente'}</button>
                      <button type="button" role="menuitem" onClick={openTemplates}>Enviar una plantilla</button>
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

            {inboxAccess.can_assign && conversation && !conversation.assigned_user_id && (
              <div className="wa-banner">
                <span>Nadie atiende este chat.</span>
                <select className="wa-assign" value="" disabled={assigning} onChange={(e) => { if (e.target.value) assignConversation(e.target.value); }} aria-label="Elegir quién atiende">
                  <option value="">Elegir vendedor</option>
                  {salesUsers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
                <button type="button" className="wa-pill" onClick={() => assignConversation('auto')} disabled={assigning}>{assigning ? 'Asignando…' : 'Dar por turno'}</button>
              </div>
            )}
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
                    {aiOpen && aiEnabled && (
                      <input type="checkbox" className="wa-pick" checked={selectedMsgIds.has(m.id)} onChange={() => toggleMsgSelect(m.id)} aria-label="Enfocar la IA en este mensaje" />
                    )}
                    <div className={`wa-bubble ${tick?.kind === 'failed' ? 'is-failed' : ''}`}>
                      {sender && <span className="wa-sender">{sender}</span>}
                      <MediaAttachment message={m} token={token} />
                      {text && <div className="wa-text">{text}</div>}
                      <LocationDeliveryQuote message={m} token={token} prefill={quotePrefill} onReply={(text) => { setReply(text); focusReply(true); }} />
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
                  {' '}Solo se le puede enviar una plantilla aprobada.
                </span>
                <button type="button" className="wa-pill" onClick={openTemplates}>Enviar plantilla</button>
              </div>
            )}

            {calls.permissionFor === selectedId && (
              <div className="wa-banner" role="status">
                <span><strong>Falta el permiso del cliente.</strong> WhatsApp solo deja llamar a quien aceptó recibir llamadas.</span>
                <button type="button" className="wa-pill" onClick={() => calls.askPermission(selectedId)} disabled={windowClosed}>Pedir permiso para llamar</button>
                <button type="button" className="wa-icon-btn" onClick={() => calls.setPermissionFor(null)} aria-label="Cerrar">✕</button>
              </div>
            )}

            {tplOpen && (
              <div className="wa-tpl" role="dialog" aria-label="Enviar una plantilla">
                <div className="wa-tpl-head">
                  <strong>Enviar una plantilla</strong>
                  <button type="button" className="wa-icon-btn" onClick={() => setTplOpen(false)} aria-label="Cerrar">✕</button>
                </div>
                <div className="wa-tpl-body">
                  {!templates && <p className="wa-tpl-note">Cargando plantillas…</p>}
                  {templates?.error && <p className="wa-tpl-note is-bad">{templates.error}</p>}
                  {templates && !templates.configured && (
                    <p className="wa-tpl-note">Las plantillas todavía no están conectadas. Admin debe cargar el identificador de la cuenta de WhatsApp en el servidor.</p>
                  )}
                  {templates?.configured && !templates.error && templates.list.length === 0 && (
                    <p className="wa-tpl-note">No hay plantillas aprobadas. Se crean en el WhatsApp Manager de Meta y aparecen aquí cuando Meta las aprueba.</p>
                  )}
                  {!tplChosen && (templates?.list || []).map((item) => (
                    <button key={item.key} type="button" className="wa-tpl-item" disabled={!item.supported} onClick={() => { setTplKey(item.key); setTplValues({ header: {}, body: {} }); }}>
                      <span className="wa-tpl-name">{item.name.replace(/_/g, ' ')} <em>{TEMPLATE_CATEGORY_LABELS[item.category] || item.category}</em></span>
                      <span className="wa-tpl-text">{templatePreview(item, {})}</span>
                      {!item.supported && <span className="wa-tpl-off">No se puede enviar desde aquí. {item.unsupported_reason}</span>}
                    </button>
                  ))}
                  {tplChosen && (
                    <>
                      <button type="button" className="shop-link wa-tpl-back" onClick={() => setTplKey('')}>Elegir otra plantilla</button>
                      {['header', 'body'].flatMap((group) => (tplChosen.variables[group] || []).map((key) => (
                        <label key={`${group}-${key}`} className="wa-tpl-field">
                          {group === 'header' ? 'Encabezado' : 'Texto'}: dato {/^\d+$/.test(key) ? key : `«${key}»`}
                          <input type="text" value={tplValues[group]?.[key] || ''} maxLength={300} onChange={(e) => setTplValue(group, key, e.target.value)} />
                        </label>
                      )))}
                      <div className="wa-tpl-preview">
                        <small>Así lo leerá el cliente</small>
                        <div className="wa-bubble">{templatePreview(tplChosen, tplValues)}</div>
                        {tplChosen.buttons.length > 0 && <small>Botones: {tplChosen.buttons.join(' · ')}</small>}
                      </div>
                      <button type="button" className="wa-pill wa-quote wa-tpl-send" onClick={sendTemplate} disabled={tplSending || !templateReady(tplChosen, tplValues)}>
                        {tplSending ? 'Enviando…' : 'Enviar plantilla'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {quickShown && (
              <QuickReplies
                token={token} list={quick} items={quickItems} index={slash !== null ? Math.min(quickIndex, quickItems.length - 1) : -1}
                search={quickSearch} onSearch={setQuickSearch} clientName={quickName} canEdit={inboxAccess.can_assign} sending={sending}
                draft={slashQuery(reply) === null ? reply.trim() : ''} onPick={pickQuick} onSend={sendQuick} onChanged={loadQuick} onClose={() => { closeQuick(); focusReply(); }}
              />
            )}
            <footer className="wa-composer">
              <input ref={fileRef} type="file" hidden accept="image/jpeg,image/png,application/pdf,video/mp4,audio/*,.doc,.docx,.xls,.xlsx" onChange={pickFile} />
              {voice === 'recording' ? (
                <div className="wa-rec" role="status">
                  <button type="button" className="wa-icon-btn" onClick={() => stopVoice(true)} title="Descartar" aria-label="Descartar la nota de voz"><Icon name="trash" /></button>
                  <span className="wa-rec-dot" aria-hidden="true" />
                  <span className="wa-rec-time">{clockLabel(voiceSeconds)}</span>
                  <span className="wa-rec-hint">Grabando nota de voz</span>
                  <button type="button" className="wa-send" onClick={() => stopVoice(false)} title="Enviar nota de voz" aria-label="Enviar nota de voz"><Icon name="send" /></button>
                </div>
              ) : (
                <>
                <button type="button" className="wa-icon-btn" onClick={() => fileRef.current?.click()} disabled={attaching || windowClosed} title="Adjuntar foto o archivo" aria-label="Adjuntar foto o archivo">
                  <Icon name="clip" />
                </button>
                <button type="button" className={`wa-icon-btn wa-quick-btn ${quickShown ? 'is-on' : ''}`} onClick={toggleQuick} disabled={windowClosed} aria-expanded={quickShown} title="Respuestas rápidas (o escribe /)" aria-label="Respuestas rápidas"><NavIcon name="bolt" size={20} /></button>
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={reply}
                  onChange={(e) => { setReply(e.target.value); setSlashOff(false); if (e.target.value.startsWith('/')) setQuickIndex(0); }}
                  onKeyDown={onComposerKey}
                  onPaste={onPaste}
                  placeholder={windowClosed ? 'Ventana de 24 horas cerrada' : voice === 'sending' ? 'Enviando nota de voz…' : attaching ? 'Enviando archivo…' : 'Escribe un mensaje'}
                  readOnly={sending}
                  disabled={windowClosed}
                  aria-label="Mensaje"
                />
                {aiEnabled && <button type="button" className={`wa-icon-btn wa-ai-btn ${aiOpen ? 'is-on' : ''}`} onClick={() => setAiOpen((v) => !v)} title="Sugerencias de IA" aria-label="Sugerencias de IA" aria-pressed={aiOpen}>
                  ✦
                </button>}
                {canVoice && !reply.trim() ? (
                  <button type="button" className="wa-send" onClick={startVoice} disabled={windowClosed || voice !== 'idle' || attaching} title="Grabar nota de voz" aria-label="Grabar nota de voz">
                    <Icon name="mic" />
                  </button>
                ) : (
                  <button type="button" className="wa-send" onClick={sendReply} disabled={sending || windowClosed || !reply.trim()} aria-label="Enviar">
                    <Icon name="send" />
                  </button>
                )}
                </>
              )}
            </footer>
          </>
        )}
      </section>

      {/* Copiloto: sugerencias de IA y cotización, solo cuando se pide */}
      {aiOpen && aiEnabled && selectedId && (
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
                Propone una respuesta y productos a partir del chat. Puedes marcar mensajes en la conversación para que use solo esos. Nada se envía sin que lo revises.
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
                onClick={() => { setReply(suggestion.reply_draft || ''); focusReply(true); }}
              >
                Usar como respuesta
              </button>
            </div>

            <div className="sales-ia-section">
              <h4><span className="sia-chip sia-chip-ia">✦ IA</span>Productos sugeridos</h4>
              {proposedProducts.length === 0 && <p className="sales-ia-muted">Sin sugerencias.</p>}
              {proposedProducts.map((p) => (
                <div key={p.sku} className="sales-ia-product">
                  <div>
                    <strong>{picked.has(p.sku) && picked.get(p.sku) > 1 ? `${picked.get(p.sku)} × ` : ''}{p.name}</strong>
                    <small>{p.sku}{p.sf ? ` · SF ${money(p.sf)}` : ''}{p.cf ? ` · CF ${money(p.cf)}` : ''}</small>
                    {p.reason && <em>{p.reason}</em>}
                  </div>
                  <button type="button" className={`admin-ai-pill ${picked.has(p.sku) ? 'wa-picked' : ''}`} onClick={() => togglePicked(p.sku)} aria-pressed={picked.has(p.sku)}>
                    {picked.has(p.sku) ? '✓ Elegido' : 'Elegir'}
                  </button>
                </div>
              ))}
              <button type="button" className="btn wa-ai-quote" onClick={() => openCotizar([...picked].map(([sku, qty]) => ({ sku, qty })))}>
                {picked.size > 0 ? `Cotizar con ${picked.size} producto${picked.size === 1 ? '' : 's'}` : 'Cotizar'}
              </button>
              <p className="sales-ia-muted">Abre Cotizar con el cliente y estos productos ya cargados. Ahí revisas precios, envío y promociones, y el PDF se envía a este chat.</p>
            </div>
          </>
        )}
          </div>
        </aside>
      )}

      <CustomerHub
        token={token}
        access={access}
        open={crmOpen}
        onClose={() => { setCrmOpen(false); loadCartera(); }}
        onQuote={() => { setCrmOpen(false); openCotizar(); }}
        initialCustomerId={cartera ? cartera.id : null}
        create={cartera ? null : { name: String(conversation?.contact_name || '').trim(), phone: localPhone(conversation?.contact_phone), origen: 'whatsapp' }}
      />
    </div>
  );
}

export default SalesAssistant;
