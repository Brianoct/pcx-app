import { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { activeFilterChips, matchesQuoteSearch, rankQuoteSearch } from './quoteSearch';
import { FilterChips, FilterMenu, FilterSelect, ScopedSearch } from './QuoteFilters';
import RowMenu from './RowMenu';
import { WhatsAppIcon } from './WhatsAppIcon';
import { CARDS_MAX_WIDTH, ageText, whatsappLink } from './historyRow';
import { STAGES, canSkipChecklist, deliveryInfo, labelNotes, packText, pedidoUrgency, sortStage, stageOf, stageOrder, waitingSince, withPackKeys } from './pedidoRules';
import { labelData, labelPdf, labelSvg, layoutLabel, printLabels } from './pedidoLabel';
import logo from './assets/logo.png';
import { buildAccessForUser, canAccessPanel, normalizeRole } from './roleAccess';
import { apiRequest } from './apiClient';
import { useOutbox } from './OutboxProvider';
import { useToast } from './ui/toastContext';

// The raw logo is RGBA; jsPDF composites its alpha into a black box on the
// shipping label (same bug fixed in quotePdf.js). Pre-render it once onto a
// white canvas at natural size and keep the real aspect ratio.
let labelLogoPrepared = null;
if (typeof window !== 'undefined') {
  const img = new Image();
  img.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      labelLogoPrepared = {
        dataUrl: canvas.toDataURL('image/png'),
        ratio: img.naturalWidth / img.naturalHeight
      };
    } catch { /* label simply renders without logo */ }
  };
  img.src = logo;
}

const ALERT_SOUND_PREF_KEY = 'pcx.pedidosAlertSound';
const ORDER_PREF_KEY = 'pcx.pedidosOrden';
const loadOrders = () => {
  try { return JSON.parse(localStorage.getItem(ORDER_PREF_KEY)) || {}; } catch { return {}; }
};
const PEDIDOS_POLL_MS = 30000;
const MAX_PACKAGES = 20;

function PedidosPanel({ token, role, access, userId = null, onStatusUpdated }) {
  const toast = useToast();
  const [pedidos, setPedidos] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchScope, setSearchScope] = useState('all');
  const [stage, setStage] = useState('prep');
  const [orders, setOrders] = useState(loadOrders);
  const [vendorFilter, setVendorFilter] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingId, setUpdatingId] = useState(null);
  const [prepModal, setPrepModal] = useState(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= CARDS_MAX_WIDTH : false
  );
  // Live alert when a pedido turns Pagado: sound + toast (+ system
  // notification if the tab is in background and permission was granted).
  const [alertSoundOn, setAlertSoundOn] = useState(() =>
    typeof window !== 'undefined' ? localStorage.getItem(ALERT_SOUND_PREF_KEY) !== 'off' : true
  );
  const knownPagadoIdsRef = useRef(null); // null until the first load sets the baseline
  const audioCtxRef = useRef(null);
  const baseTitleRef = useRef(typeof document !== 'undefined' ? document.title : '');

  // Pagination
  const pedidosPerPage = 10;
  const [currentPage, setCurrentPage] = useState(1);

  const panelAccess = useMemo(() => buildAccessForUser(role, access), [role, access]);
  const { isOnline, enqueueWrite } = useOutbox();
  const canViewPedidosGlobal = canAccessPanel(panelAccess, 'pedidosGlobal');
  const normalizedRole = normalizeRole(role);
  const isAlmacenLider = normalizedRole === 'almacen lider';
  const isAdmin = normalizedRole === 'admin';
  const canFilterByWarehouse = isAlmacenLider || isAdmin;
  const canSkip = canSkipChecklist(role);
  const vendorOptions = useMemo(() => {
    const uniqueVendors = new Set();
    for (const quote of pedidos) {
      const vendorName = String(quote?.vendor || '').trim();
      if (vendorName) uniqueVendors.add(vendorName);
    }
    return Array.from(uniqueVendors).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [pedidos]);

  const normalizeText = (value = '') =>
    String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '');
  const canonicalWarehouse = (value = '') => {
    const normalized = normalizeText(value);
    if (normalized.includes('santacruz') || normalized.includes('scz')) return 'Santa Cruz';
    if (normalized.includes('cochabamba') || normalized.includes('cbba')) return 'Cochabamba';
    if (normalized.includes('lima')) return 'Lima';
    return String(value || '').trim();
  };
  const formatChecklistItemLabel = (item) => {
    if (item?.isGift) return String(item?.displayName || 'REGALO').trim();
    const sku = String(item?.sku || '').trim().toUpperCase();
    const rawName = String(item?.displayName || '').trim() || 'Producto desconocido';
    if (sku && /^COMBO_\d+$/i.test(sku)) return rawName;
    if (!sku) return rawName;

    // Avoid rendering duplicated SKU prefix like "SKU - SKU - Nombre".
    const duplicatePrefixPattern = new RegExp(`^${sku}\\s*-\\s*`, 'i');
    const normalizedName = rawName.replace(duplicatePrefixPattern, '').trim() || rawName;
    if (normalizedName.toUpperCase() === sku) return `${sku} - Componente`;
    return `${sku} - ${normalizedName}`;
  };
  useEffect(() => {
    fetchPedidos();
  }, [token, role]);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= CARDS_MAX_WIDTH);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Web Audio ding — no asset file, and reusing one context avoids the
  // browser's per-page context limit.
  const playAlertDing = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const now = ctx.currentTime;
      [[880, 0], [1318.5, 0.18]].forEach(([freq, delay]) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.exponentialRampToValueAtTime(0.35, now + delay + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.6);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + 0.65);
      });
    } catch { /* sound is best-effort */ }
  };

  const notifyNewPagados = (freshQuotes) => {
    if (alertSoundOn) playAlertDing();
    for (const quote of freshQuotes.slice(0, 3)) {
      toast.info(`🔔 Pedido pagado: ${quote.customer_name || 'Cliente'} — ${canonicalWarehouse(quote.store_location) || 'sin almacén'}`);
    }
    if (freshQuotes.length > 3) {
      toast.info(`…y ${freshQuotes.length - 3} pedidos pagados más`);
    }
    if (document.hidden) {
      document.title = `(${freshQuotes.length}) 🔔 Pedido pagado`;
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification('Nuevo pedido pagado', {
            body: freshQuotes.map((q) => `${q.customer_name || 'Cliente'} — ${canonicalWarehouse(q.store_location)}`).join('\n')
          });
        } catch { /* notification is best-effort */ }
      }
    }
  };

  // Una respuesta que salió antes del último cambio no lo pisa.
  const fetchSeqRef = useRef(0);
  // Bultos recién tocados que todavía no llegaron al servidor.
  const pendingPackagesRef = useRef(new Map());
  const withPendingPackages = (rows) => rows.map((q) => (pendingPackagesRef.current.has(q.id) ? { ...q, package_count: pendingPackagesRef.current.get(q.id).count } : q));
  const fetchPedidos = async ({ silent = false } = {}) => {
    fetchSeqRef.current += 1;
    const seq = fetchSeqRef.current;
    if (!silent) setLoading(true);
    try {
      const useTeamView = canViewPedidosGlobal;
      const data = await apiRequest(`/api/quotes?${useTeamView ? 'team=true' : 'vista=pedidos'}`, { token });
      if (seq !== fetchSeqRef.current) return;
      const filtered = data.filter((q) => stageOf(q.status));

      const pagadoIds = new Set(filtered.filter((q) => q.status === 'Pagado').map((q) => q.id));
      if (knownPagadoIdsRef.current) {
        const fresh = filtered.filter((q) => q.status === 'Pagado' && !knownPagadoIdsRef.current.has(q.id));
        if (fresh.length > 0) notifyNewPagados(fresh);
      }
      knownPagadoIdsRef.current = pagadoIds;

      setPedidos(withPendingPackages(filtered));
    } catch (err) {
      if (!silent) {
        setError(err.message);
      }
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Background poll so the warehouse hears about new pagados without
  // refreshing. Ref indirection keeps the interval on the latest closure.
  const fetchPedidosRef = useRef(fetchPedidos);
  fetchPedidosRef.current = fetchPedidos;
  useEffect(() => {
    const intervalId = setInterval(() => {
      fetchPedidosRef.current({ silent: true });
    }, PEDIDOS_POLL_MS);
    return () => clearInterval(intervalId);
  }, []);

  // Restore the tab title once the user looks at the page again.
  useEffect(() => {
    const baseTitle = baseTitleRef.current;
    const onVisible = () => {
      if (!document.hidden) document.title = baseTitle;
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      document.title = baseTitle;
    };
  }, []);

  const toggleAlertSound = () => {
    const next = !alertSoundOn;
    setAlertSoundOn(next);
    try { localStorage.setItem(ALERT_SOUND_PREF_KEY, next ? 'on' : 'off'); } catch { /* private mode */ }
    if (next) {
      playAlertDing();
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    }
  };

  // Vendedor y almacén aplican a todo; la búsqueda mira las tres etapas.
  const searching = Boolean(searchTerm.trim());
  const matching = useMemo(() => {
    const rows = pedidos.filter((q) => (!vendorFilter || String(q.vendor || '').trim() === vendorFilter)
      && (!warehouseFilter || canonicalWarehouse(q.store_location) === warehouseFilter));
    return searching ? rankQuoteSearch(rows.filter((q) => matchesQuoteSearch(q, searchTerm, searchScope)), searchTerm, searchScope) : rows;
  }, [pedidos, vendorFilter, warehouseFilter, searching, searchTerm, searchScope]);
  const visiblePedidos = useMemo(
    () => (searching ? matching : sortStage(matching.filter((q) => stageOf(q.status) === stage), stage, orders)),
    [matching, searching, stage, orders]
  );
  // Solo cambiar lo que se busca vuelve a la página 1, no la recarga de datos.
  useEffect(() => { setCurrentPage(1); }, [searchTerm, searchScope, stage, orders, vendorFilter, warehouseFilter]);

  // El QR de la etiqueta y el buscador abren Pedidos con ese N.º ya buscado
  // (?n=); el Inicio lo abre en una etapa (?etapa=).
  const [searchParams, setSearchParams] = useSearchParams();
  const scannedId = searchParams.get('n');
  const linkedStage = searchParams.get('etapa');
  useEffect(() => {
    if (!scannedId && !linkedStage) return;
    if (scannedId && /^\d+$/.test(scannedId)) {
      setSearchScope('id');
      setSearchTerm(scannedId);
    } else if (STAGES.some((item) => item.key === linkedStage)) {
      setSearchTerm('');
      setVendorFilter('');
      setWarehouseFilter('');
      setStage(linkedStage);
    }
    setSearchParams({}, { replace: true });
  }, [scannedId, linkedStage, setSearchParams]);

  const openStage = (key) => {
    setSearchTerm('');
    setStage(key);
  };
  const newestFirst = stageOrder(stage, orders) === 'new';
  const flipOrder = () => {
    const next = { ...orders, [stage]: newestFirst ? 'old' : 'new' };
    setOrders(next);
    try { localStorage.setItem(ORDER_PREF_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  };
  const clearMenuFilters = () => {
    setVendorFilter('');
    setWarehouseFilter('');
  };
  const menuChips = activeFilterChips({ vendor: vendorFilter, warehouse: warehouseFilter });
  const removeFilter = (key) => {
    if (key === 'vendor') setVendorFilter('');
    if (key === 'warehouse') setWarehouseFilter('');
  };

  const handleStatusChange = async (quoteId, newStatus, extra = {}, { quiet = false } = {}) => {
    const body = { status: newStatus, ...extra };
    setUpdatingId(quoteId);
    // Don't alert over a change this same user just made.
    if (newStatus === 'Pagado' && knownPagadoIdsRef.current) {
      knownPagadoIdsRef.current.add(quoteId);
    }
    try {
      if (!isOnline) {
        const actionId = enqueueWrite({
          label: `Estado pedido #${quoteId} → ${newStatus}`,
          path: `/api/quotes/${quoteId}/status`,
          options: {
            method: 'PATCH',
            token,
            body,
            retries: 0
          }
        });
        setPedidos((prev) => prev.map((q) => (
          q.id === quoteId
            ? { ...q, status: newStatus, sync_status: 'queued', sync_action_id: actionId }
            : q
        )));
        toast.info('Sin conexión: estado en cola para sincronizar.');
        return true;
      }

      await apiRequest(`/api/quotes/${quoteId}/status`, {
        method: 'PATCH',
        token,
        body
      });

      if (typeof onStatusUpdated === 'function') {
        onStatusUpdated();
      }
      setPedidos((prev) => prev.map((q) => (q.id === quoteId ? { ...q, status: newStatus } : q)));
      fetchPedidos({ silent: true });
      const target = STAGES.find((item) => item.key === stageOf(newStatus));
      if (!quiet) toast.success(`Pedido #${quoteId}: pasó a ${target?.label || newStatus}`);
      return true;
    } catch (err) {
      toast.error('Error al actualizar estado: ' + err.message);
      console.error(err);
      return false;
    } finally {
      setUpdatingId(null);
    }
  };

  const normalizeChecklistItems = (items = []) => (
    (Array.isArray(items) ? items : [])
      .map((item) => ({
        ...item,
        displayName: String(item?.displayName || item?.sku || 'Producto desconocido').trim() || 'Producto desconocido',
        qty: Math.max(1, Number.parseInt(item?.qty, 10) || 1),
        sku: String(item?.sku || '').trim().toUpperCase() || null,
        isComboHeader: Boolean(item?.isComboHeader),
        isIndented: Boolean(item?.isIndented),
        isCheckable: item?.isCheckable === false ? false : true
      }))
  );

  const buildChecklistItemsFromQuote = (quote) => {
    let rawRows = quote?.line_items || [];
    if (!Array.isArray(rawRows) && typeof rawRows === 'string') {
      try {
        rawRows = JSON.parse(rawRows);
      } catch (e) {
        console.error('Error parsing line_items:', e);
        return [];
      }
    }
    if (!Array.isArray(rawRows)) return [];

    const expanded = [];
    for (const row of rawRows) {
      const rowQty = Math.max(1, Number.parseInt(row?.qty, 10) || 1);
      const rowLabel = String(row?.displayName || row?.skuDisplay || row?.sku || 'Producto desconocido').trim() || 'Producto desconocido';
      const comboItems = Array.isArray(row?.comboItems) ? row.comboItems : [];
      if (Boolean(row?.isCombo) && comboItems.length > 0) {
        expanded.push({
          displayName: rowLabel,
          qty: rowQty,
          isComboHeader: true,
          isIndented: false,
          isCheckable: false
        });
        for (const comboItem of comboItems) {
          expanded.push({
            displayName: String(comboItem?.name || comboItem?.displayName || comboItem?.sku || 'Componente').trim() || 'Componente',
            sku: comboItem?.sku,
            qty: Math.max(1, Number.parseInt(comboItem?.quantity, 10) || 1) * rowQty,
            isComboHeader: false,
            isIndented: true,
            isCheckable: true
          });
        }
        continue;
      }
      expanded.push({
        displayName: rowLabel,
        sku: row?.sku,
        qty: rowQty,
        isComboHeader: false,
        isIndented: false,
        isCheckable: true
      });
    }
    const gifts = Array.isArray(quote?.gift_items) && quote.gift_items.length > 0
      ? quote.gift_items
      : (quote?.gift_name || quote?.gift_sku ? [{ name: quote.gift_name, sku: quote.gift_sku, qty: quote.gift_qty }] : []);
    for (const gift of gifts) {
      expanded.push({ displayName: `REGALO — ${gift.name || gift.sku}`, sku: gift.sku, qty: gift.qty, isCheckable: true, isGift: true });
    }
    return expanded;
  };

  // La CIUDAD es el destino que le sirve al cliente y al transporte; provincia
  // y departamento solo son el contexto. Antes de tener catálogo de destinos,
  // la ciudad se escribía en `provincia`, de ahí el fallback.
  const destinationCity = (quote) => String(
    quote?.ciudad || quote?.provincia || quote?.department || ''
  ).trim();

  // Etiqueta: ciudad + departamento cuando difieren. Hay municipios homónimos
  // en distintos departamentos (San Pedro, El Puente, Entre Ríos…), así que
  // "SAN PEDRO" solo sería ambiguo para la transportadora.
  const destinationLabel = (quote) => {
    const city = destinationCity(quote);
    const dept = String(quote?.department || '').trim();
    if (!city) return dept || '—';
    if (!dept || city.toLowerCase() === dept.toLowerCase()) return city;
    return `${city} · ${dept}`;
  };

  const openPrep = async (quote) => {
    let checklistPayload = null;
    let items = [];
    try {
      checklistPayload = await apiRequest(`/api/quotes/${quote.id}/checklist`, { token });
      items = normalizeChecklistItems(checklistPayload?.items || []);
    } catch (err) {
      console.warn('No se pudo cargar checklist expandido, usando fallback local:', err);
      items = withPackKeys(normalizeChecklistItems(buildChecklistItemsFromQuote(quote)));
    }
    if (items.length === 0) {
      toast.error('Este pedido no tiene productos.');
      return;
    }
    const packed = stageOf(quote.status) !== 'prep';
    const checked = items.map((item) => packed || !item.isCheckable || item.checked === true);
    const promoSections = Array.isArray(checklistPayload?.promo_sections) ? checklistPayload.promo_sections : [];
    setPrepModal({
      quote,
      items,
      checked,
      promoSections,
      delivery: checklistPayload?.delivery || null
    });
  };

  // Cada marca se guarda al tocarla: cerrar la ventana no pierde el avance.
  const toggleItem = async (index) => {
    const item = prepModal?.items?.[index];
    if (!item?.isCheckable || prepPacked) return;
    const quoteId = prepModal.quote.id;
    const next = !prepModal.checked[index];
    const apply = (value) => setPrepModal((prev) => (prev?.quote?.id === quoteId
      ? { ...prev, checked: prev.checked.map((old, i) => (i === index ? value : old)) }
      : prev));
    apply(next);
    if (!isOnline) return;
    try {
      await apiRequest(`/api/quotes/${quoteId}/checklist`, { method: 'PATCH', token, body: { key: item.key, checked: next } });
    } catch (err) {
      apply(!next);
      toast.error(err.message || 'No se pudo guardar la marca');
    }
  };

  // La ventana sigue al pedido: si otra persona lo embala, se ve aquí.
  const prepQuote = prepModal ? (pedidos.find((q) => q.id === prepModal.quote.id) || prepModal.quote) : null;
  const prepPacked = Boolean(prepQuote) && stageOf(prepQuote.status) !== 'prep';
  const packagesOf = (quote) => Math.min(MAX_PACKAGES, Math.max(1, Number(quote?.package_count) || 1));

  const confirmPacking = () => {
    const checkedKeys = prepModal.items.filter((item, i) => item.isCheckable && prepModal.checked[i]).map((item) => item.key);
    // Sin aviso flotante: el pie ya dice «Embalado» y el aviso taparía «Marcar enviado».
    return handleStatusChange(prepQuote.id, 'Embalado', { checked_keys: checkedKeys, package_count: packagesOf(prepQuote) }, { quiet: true });
  };
  const sendFromPrep = async () => {
    if (await handleStatusChange(prepQuote.id, 'Enviado')) setPrepModal(null);
  };

  // Los bultos se guardan solos, una vez que se deja de tocar + o −.
  const changePackages = (quote, count) => {
    if (count < 1 || count > MAX_PACKAGES) return;
    const pending = pendingPackagesRef.current;
    clearTimeout(pending.get(quote.id)?.timer);
    const entry = { count };
    entry.timer = setTimeout(async () => {
      try {
        if (isOnline) await apiRequest(`/api/quotes/${quote.id}/packages`, { method: 'PATCH', token, body: { count } });
        fetchSeqRef.current += 1; // una recarga ya en camino traería el número anterior
      } catch (err) {
        toast.error(err.message || 'No se pudieron guardar los bultos');
      } finally {
        if (pending.get(quote.id) === entry) pending.delete(quote.id);
      }
    }, 400);
    pending.set(quote.id, entry);
    setPedidos((prev) => prev.map((q) => (q.id === quote.id ? { ...q, package_count: count } : q)));
  };

  const prepOpen = Boolean(prepModal);
  useEffect(() => {
    if (!prepOpen) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') setPrepModal(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [prepOpen]);

  // «Para revisar»: la misma marca de Historial, para que Admin decida.
  const canClearReview = (quote) => isAdmin || (userId != null && Number(quote.review_flag_by) === Number(userId));
  const toggleReview = async (quote) => {
    const clear = Boolean(quote.review_flag_at);
    let note = '';
    if (clear) {
      if (!window.confirm(`¿Quitar la marca «Para revisar» del pedido #${quote.id}?`)) return;
    } else {
      note = window.prompt(`Marcar el pedido #${quote.id} para que Admin lo revise.\n\n¿Qué pasa con él? (opcional)`, '');
      if (note === null) return;
    }
    try {
      const out = await apiRequest(`/api/quotes/${quote.id}/review-flag`, { method: 'POST', token, body: clear ? { clear: true } : { note } });
      setPedidos((prev) => prev.map((q) => (q.id === quote.id ? { ...q, review_flag_at: out.review_flag_at, review_flag_note: out.review_flag_note, review_flag_by: out.review_flag_by, review_flag_by_name: out.review_flag_by_name } : q)));
    } catch (err) {
      toast.error(err.message || 'No se pudo marcar el pedido');
    }
  };

  const labelOf = (quote) => labelData(quote, window.location.origin);
  const downloadLabel = (quote) => {
    labelPdf(labelOf(quote), packagesOf(quote), labelLogoPrepared).save(`etiqueta_${quote.id}.pdf`);
  };
  const printLabel = async (quote) => {
    try {
      await printLabels(labelOf(quote), packagesOf(quote), labelLogoPrepared);
    } catch (err) {
      console.error('No se pudo abrir la impresión:', err);
      downloadLabel(quote);
      toast.info('No se pudo abrir la impresión. Se descargó la etiqueta en PDF.');
    }
  };

  if (loading) return <div style={{ textAlign: 'center', padding: '50px', color: '#78716c' }}>Cargando pedidos...</div>;
  if (error) return <div style={{ color: '#dc2626', textAlign: 'center', padding: '50px' }}>Error: {error}</div>;

  // Pagination logic
  const totalPedidos = visiblePedidos.length;
  const totalPages = Math.max(1, Math.ceil(totalPedidos / pedidosPerPage));
  const page = Math.min(currentPage, totalPages);
  const startIndex = (page - 1) * pedidosPerPage;
  const endIndex = Math.min(startIndex + pedidosPerPage, totalPedidos);
  const currentPedidos = visiblePedidos.slice(startIndex, endIndex);

  const goToPage = (next) => {
    if (next >= 1 && next <= totalPages) setCurrentPage(next);
  };

  const formatPedidoDate = (value) => {
    if (!value) return '—';
    try {
      return new Date(value).toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short', hour12: false });
    } catch {
      return '—';
    }
  };

  // Un solo paso siguiente por pedido; las correcciones van en «⋯».
  const renderActions = (quote) => {
    const at = stageOf(quote.status);
    const busy = updatingId === quote.id;
    const items = [
      at === 'ship' && { key: 'label', icon: '🏷️', label: 'Ver lista y etiqueta', onClick: () => openPrep(quote) },
      at === 'prep' && canSkip && {
        key: 'skip', icon: '⏭️', label: 'Embalado sin lista', disabled: busy,
        onClick: () => { if (window.confirm(`¿Pasar el pedido #${quote.id} a Embalado sin completar la lista?`)) handleStatusChange(quote.id, 'Embalado'); }
      },
      at === 'ship' && { key: 'back', icon: '↩️', label: 'Volver a Por preparar', disabled: busy, onClick: () => handleStatusChange(quote.id, 'Pagado') },
      at === 'sent' && { key: 'back', icon: '↩️', label: 'Volver a Por enviar', disabled: busy, onClick: () => handleStatusChange(quote.id, 'Embalado') },
      (!quote.review_flag_at || canClearReview(quote)) && { key: 'review', icon: '🚩', label: quote.review_flag_at ? 'Quitar «para revisar»' : 'Marcar para revisar', onClick: () => toggleReview(quote) }
    ].filter(Boolean);
    return (
      <div className="history-actions">
        {at === 'ship'
          ? <button type="button" className="pedido-next is-ship" disabled={busy} onClick={() => handleStatusChange(quote.id, 'Enviado')}>{busy ? 'Guardando…' : 'Marcar enviado'}</button>
          : <button type="button" className={`pedido-next is-${at}`} disabled={busy} onClick={() => openPrep(quote)}>{at === 'sent' ? 'Etiqueta' : 'Preparar'}</button>}
        <RowMenu label={`Más acciones del pedido ${quote.id}`} items={items} />
      </div>
    );
  };
  const reviewTitle = (quote) => `Para revisar${quote.review_flag_by_name ? ` · la marcó ${quote.review_flag_by_name}` : ''}${quote.review_flag_note ? ` · ${quote.review_flag_note}` : ''}`;
  const renderTags = (quote) => {
    const delivery = deliveryInfo(quote);
    return (
      <>
        {searching && <span className={`history-tag is-stage-${stageOf(quote.status)}`}>{STAGES.find((item) => item.key === stageOf(quote.status))?.label}</span>}
        {delivery && <span className={`history-tag is-${delivery.kind}`}>{delivery.text}</span>}
        {stageOf(quote.status) !== 'prep' && packagesOf(quote) > 1 && <span className="history-tag is-packages">📦 {packagesOf(quote)} bultos</span>}
        {quote.review_flag_at && <span className="history-tag is-review" title={reviewTitle(quote)}>🚩 {quote.review_flag_note || 'Para revisar'}</span>}
        {quote.sync_status === 'queued' && <span className="history-tag">En cola</span>}
      </>
    );
  };
  const renderVendor = (quote) => (quote.vendor_phone ? (
    <a href={whatsappLink(quote.vendor_phone)} target="_blank" rel="noopener noreferrer" className="history-phone-link pedido-vendor" title={`Escribir a ${quote.vendor || 'su vendedor'}`}>
      <WhatsAppIcon /><span>{quote.vendor || '—'}</span>
    </a>
  ) : <span className="history-cell-truncate">{quote.vendor || '—'}</span>);
  const destinationTitle = (quote) => [quote.ciudad, quote.provincia ? `Prov. ${quote.provincia}` : '', quote.department].filter(Boolean).join(' · ');
  const urgencyClass = (quote) => `is-${pedidoUrgency(quote) || 'calm'}`;

  return (
    <div className="container">
      <div className="filter-bar">
        <ScopedSearch
          term={searchTerm} scope={searchScope} onTerm={setSearchTerm} onScope={setSearchScope}
          count={searching ? `${totalPedidos} de ${pedidos.length}` : ''}
        />
        <FilterMenu active={menuChips.length} onClear={clearMenuFilters}>
          <FilterSelect label="Vendedor" value={vendorFilter} onChange={setVendorFilter} options={[{ key: '', label: 'Todos' }, ...vendorOptions.map((v) => ({ key: v, label: v }))]} />
          {canFilterByWarehouse && (
            <FilterSelect label="Almacén" value={warehouseFilter} onChange={setWarehouseFilter} options={[{ key: '', label: 'Todos' }, { key: 'Santa Cruz', label: 'Santa Cruz' }, { key: 'Cochabamba', label: 'Cochabamba' }]} />
          )}
        </FilterMenu>
        <button
          type="button"
          className={`pedidos-sound ${alertSoundOn ? 'is-on' : ''}`}
          aria-pressed={alertSoundOn}
          aria-label="Alerta de pedidos pagados"
          title={alertSoundOn ? 'Alerta de pagados activa: suena cuando entra un pedido pagado' : 'Alerta de pagados apagada'}
          onClick={toggleAlertSound}
        >
          {alertSoundOn ? '🔔' : '🔕'}
        </button>
      </div>
      <FilterChips chips={menuChips} onRemove={removeFilter} />

      <div className="stage-tabs" role="group" aria-label="Etapa del pedido">
        {STAGES.map((item) => (
          <button key={item.key} type="button" className={`stage-tab ${!searching && stage === item.key ? 'is-on' : ''}`} aria-pressed={!searching && stage === item.key} onClick={() => openStage(item.key)}>
            {item.label}<span className="stage-tab-count">{matching.filter((q) => stageOf(q.status) === item.key).length}</span>
          </button>
        ))}
      </div>
      {!searching && totalPedidos > 1 && (
        <button type="button" className="pedidos-order" onClick={flipOrder} title="Cambiar el orden de la lista">
          <span aria-hidden="true">⇅</span> {newestFirst ? 'Primero el más nuevo' : 'Primero el más antiguo'}
        </button>
      )}

      {totalPedidos === 0 ? (
        <p className="pedidos-empty">{searching || menuChips.length > 0 ? 'Ningún pedido coincide con lo que buscas.' : STAGES.find((item) => item.key === stage).empty}</p>
      ) : (
        <>
          {isMobile ? (
            <div className="history-cards">
              {currentPedidos.map((quote) => (
                <div key={quote.id} className={`history-card ${urgencyClass(quote)}`}>
                  <div className="history-client">
                    <strong className="history-client-name">{quote.customer_name || '—'}</strong>
                    {renderTags(quote)}
                  </div>
                  <div className="history-card-meta">
                    <span>#{quote.id}</span>
                    <span title={formatPedidoDate(waitingSince(quote))}>Pagado {ageText(waitingSince(quote), Date.now(), 'recién') || formatPedidoDate(waitingSince(quote))}</span>
                    <span>{quote.customer_phone || '—'}</span>
                  </div>
                  <div className="pedido-route"><strong>{destinationLabel(quote)}</strong><span>desde {quote.store_location || '—'}</span></div>
                  <div className="pedido-card-foot">
                    {renderVendor(quote)}
                    {renderActions(quote)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="history-table-wrap">
              <table className="history-table">
                <colgroup>
                  <col style={{ width: '70px' }} />
                  <col />
                  <col style={{ width: '20%' }} />
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '126px' }} />
                  <col style={{ width: '196px' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="history-th">N.º</th>
                    <th className="history-th">Cliente</th>
                    <th className="history-th">Destino</th>
                    <th className="history-th">Vendedor</th>
                    <th className="history-th">Pagado</th>
                    <th className="history-th is-right">Siguiente paso</th>
                  </tr>
                </thead>
                <tbody>
                  {currentPedidos.map((quote) => (
                    <tr key={quote.id} className={`history-row ${urgencyClass(quote)}`}>
                      <td className="history-td nowrap">{quote.id}</td>
                      <td className="history-td">
                        <div className="history-client">
                          <span className="history-client-name" title={quote.customer_name || ''}>{quote.customer_name || '—'}</span>
                          {renderTags(quote)}
                        </div>
                        <small className="history-sub">{quote.customer_phone || ''}</small>
                      </td>
                      <td className="history-td" title={destinationTitle(quote)}>
                        <span className="history-cell-truncate">{destinationLabel(quote)}</span>
                        <small className="history-sub">desde {quote.store_location || '—'}</small>
                      </td>
                      <td className="history-td">{renderVendor(quote)}</td>
                      <td className="history-td history-td-date">
                        <span className="history-age">{ageText(waitingSince(quote), Date.now(), 'recién') || '—'}</span>
                        <small className="history-sub">{formatPedidoDate(waitingSince(quote))}</small>
                      </td>
                      <td className="history-td is-right">{renderActions(quote)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination - exact same as QuoteHistory */}
          {totalPages > 1 && (
            <div style={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              gap: '16px',
              marginTop: '24px',
              flexWrap: 'wrap'
            }}>
              <button
                onClick={() => goToPage(page - 1)}
                disabled={page === 1}
                style={{
                  padding: '10px 16px',
                  background: page === 1 ? '#e7e0d8' : '#3b82f6',
                  color: page === 1 ? '#a8a29e' : 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: page === 1 ? 'not-allowed' : 'pointer'
                }}
              >
                Anterior
              </button>

              <span style={{ color: '#78716c' }}>
                Página {page} de {totalPages}
              </span>

              <button
                onClick={() => goToPage(page + 1)}
                disabled={page === totalPages}
                style={{
                  padding: '10px 16px',
                  background: page === totalPages ? '#e7e0d8' : '#3b82f6',
                  color: page === totalPages ? '#a8a29e' : 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: page === totalPages ? 'not-allowed' : 'pointer'
                }}
              >
                Siguiente
              </button>
            </div>
          )}
        </>
      )}

      {/* Preparar pedido: lista de chequeo + etiqueta en un solo diálogo */}
      {prepModal && (() => {
        const quote = prepQuote;
        const checkableTotal = prepModal.items.filter((item) => item.isCheckable).length;
        const checkedCount = prepPacked ? checkableTotal : prepModal.items.filter((item, i) => item.isCheckable && prepModal.checked[i]).length;
        const missing = checkableTotal - checkedCount;
        const busy = updatingId === quote.id;
        const delivery = deliveryInfo(quote);
        const packages = packagesOf(quote);
        const label = layoutLabel(labelOf(quote), { total: packages, logo: labelLogoPrepared });
        const askLink = quote.vendor_phone && whatsappLink(quote.vendor_phone);
        const printText = `Imprimir ${packages === 1 ? 'etiqueta' : `${packages} etiquetas`}`;
        return (
          <div className="pedidos-prep-overlay" onClick={() => setPrepModal(null)}>
            <div className="pedidos-prep-modal" role="dialog" aria-modal="true" aria-labelledby="pedidos-prep-title" onClick={(e) => e.stopPropagation()}>
              <div className="pedidos-prep-head">
                <div>
                  <h3 className="pedidos-prep-title" id="pedidos-prep-title">Preparar pedido #{quote.id}</h3>
                  <div className="pedidos-prep-sub">
                    {quote.alternative_name || quote.customer_name || '—'} · {destinationLabel(quote)}
                  </div>
                  <div className="pedidos-prep-delivery">
                    <span className={`history-tag ${delivery ? `is-${delivery.kind}` : 'is-unknown'}`}>{delivery ? delivery.text : 'Entrega sin definir'}</span>
                    {!delivery && askLink && (
                      <a className="history-phone-link" target="_blank" rel="noopener noreferrer" href={`${askLink}?text=${encodeURIComponent(`Hola, el pedido #${quote.id} de ${quote.customer_name || 'cliente'}: ¿recojo en tienda o envío?`)}`}>
                        <WhatsAppIcon /><span>Preguntar a {quote.vendor || 'su vendedor'}</span>
                      </a>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="pedidos-prep-close"
                  onClick={() => setPrepModal(null)}
                  aria-label="Cerrar"
                >
                  ✕
                </button>
              </div>

              <div className="pedidos-prep-body">
              {quote.review_flag_at && (
                <div className="pedidos-prep-warning" role="alert">🚩 {reviewTitle(quote)}. Consulta con Admin antes de embalar.</div>
              )}

              <div className="pedidos-prep-grid">
                {/* ── Lista de chequeo ── */}
                <section className="pedidos-prep-col">
                  <div className="pedidos-prep-col-head">
                    <span className="pedidos-prep-col-title">Lista de chequeo</span>
                    <span className={`pedidos-prep-progress ${checkedCount === checkableTotal ? 'is-done' : ''}`}>
                      {checkedCount}/{checkableTotal}
                    </span>
                  </div>

                  {Array.isArray(prepModal.promoSections) && prepModal.promoSections.length > 0 && (
                    <div className="pedidos-promos">
                      {prepModal.promoSections.map((promo, index) => {
                        const isGift = promo?.type === 'gift';
                        return (
                          <div key={`${promo.type || 'promo'}-${index}`} className={`pedidos-promo ${isGift ? 'is-gift' : 'is-coupon'}`}>
                            <div className="pedidos-promo-type">{promo?.title || (isGift ? 'Regalo' : 'Cupón')}</div>
                            <strong>{promo?.name || promo?.code || promo?.label || '—'}</strong>
                            {(promo?.sku || Number(promo?.qty || 0) > 1) && (
                              <div className="pedidos-promo-meta">
                                {promo?.sku ? `SKU: ${promo.sku}` : ''}{promo?.sku && Number(promo?.qty || 0) > 1 ? ' · ' : ''}{Number(promo?.qty || 0) > 1 ? `Cant: ${promo.qty}` : ''}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {prepModal.delivery && (
                    <div className="pedidos-delivery">
                      <span className="pedidos-delivery-title">🛵 Envío local · {Number(prepModal.delivery.fee_bs).toFixed(2)} Bs</span>
                      <span className="pedidos-delivery-label">{prepModal.delivery.label}</span>
                      {prepModal.delivery.maps_url && (
                        <a
                          href={prepModal.delivery.maps_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="pedidos-delivery-map"
                        >
                          📍 Abrir punto de entrega en Maps
                        </a>
                      )}
                    </div>
                  )}

                  <ul className="pedidos-check-list">
                    {prepModal.items.map((item, index) => (
                      <li
                        key={index}
                        className={`pedidos-check-item ${item.isComboHeader ? 'is-combo' : ''} ${item.isIndented ? 'is-indented' : ''} ${item.isGift ? 'is-gift-item' : ''} ${(prepPacked || prepModal.checked[index]) && item.isCheckable ? 'is-checked' : ''}`}
                      >
                        <label>
                          {item.isCheckable ? (
                            <input
                              type="checkbox"
                              className="pedidos-check-box"
                              checked={prepPacked || prepModal.checked[index]}
                              disabled={prepPacked}
                              onChange={() => toggleItem(index)}
                            />
                          ) : (
                            <span className="pedidos-check-combo-mark" aria-hidden="true" />
                          )}
                          <span className="pedidos-check-label">
                            <strong className={item.qty > 1 && item.isCheckable ? 'pedidos-check-many' : ''}>{item.qty}</strong> × {formatChecklistItemLabel(item)}
                            {item.isCheckable && packText(item) && <span className="pedidos-check-pack">{packText(item)}</span>}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>

                </section>

                {/* ── Etiqueta de envío ── */}
                <section className="pedidos-prep-col">
                  <div className="pedidos-prep-col-head">
                    <span className="pedidos-prep-col-title">Etiqueta de envío</span>
                  </div>

                  {/* El mismo dibujo que se imprime; sus textos van escapados en labelSvg. */}
                  <div className="pedidos-label-preview" role="img" aria-label={`Vista previa de la etiqueta del pedido ${quote.id}`} dangerouslySetInnerHTML={{ __html: labelSvg(label.ops) }} />
                  {label.cut.length > 0 && (
                    <div className="pedidos-label-cut" role="alert">
                      En la etiqueta no entra todo. Se corta: {label.cut.join(' y ').toLowerCase()}. Escribe a mano lo que falta.
                      {label.cut.includes('La nota') && <span>Nota completa: {labelNotes(quote)}</span>}
                    </div>
                  )}

                  <div className="pedidos-copies">
                    <span className="pedidos-copies-label">Bultos<small>Una etiqueta por bulto</small></span>
                    <div className="pedidos-copies-stepper">
                      <button type="button" onClick={() => changePackages(quote, packages - 1)} disabled={packages <= 1} aria-label="Menos bultos">−</button>
                      <span className="pedidos-copies-value" aria-live="polite">{packages}</span>
                      <button type="button" onClick={() => changePackages(quote, packages + 1)} disabled={packages >= MAX_PACKAGES} aria-label="Más bultos">+</button>
                    </div>
                  </div>

                  {!prepPacked && (
                    <button type="button" className="btn btn-secondary pedidos-prep-print" onClick={() => printLabel(quote)}>{printText}</button>
                  )}
                  <button type="button" className="pedidos-prep-pdf" onClick={() => downloadLabel(quote)}>Descargar en PDF</button>
                </section>
              </div>
              </div>

              {/* Siempre a la vista: qué falta, o qué sigue. */}
              <div className="pedidos-prep-foot">
                {prepPacked ? (
                  <>
                    <span className="pedidos-prep-packed">✓ {quote.status}</span>
                    <button type="button" className="btn btn-secondary" onClick={() => printLabel(quote)}>{printText}</button>
                    {quote.status === 'Embalado' && (
                      <button type="button" className="btn pedidos-prep-send" disabled={busy} onClick={sendFromPrep}>{busy ? 'Guardando…' : 'Marcar enviado'}</button>
                    )}
                  </>
                ) : (
                  <button type="button" className="btn btn-primary pedidos-prep-confirm" onClick={confirmPacking} disabled={missing > 0 || busy}>
                    {busy ? 'Guardando…' : missing > 0 ? `${missing === 1 ? 'Falta' : 'Faltan'} ${missing} por marcar` : 'Confirmar empaque'}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export default PedidosPanel;