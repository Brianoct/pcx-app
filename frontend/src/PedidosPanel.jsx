import { useState, useEffect, useMemo, useRef } from 'react';
import { activeFilterChips, matchesQuoteSearch, rankQuoteSearch } from './quoteSearch';
import { FilterChips, FilterMenu, FilterSelect, ScopedSearch } from './QuoteFilters';
import RowMenu from './RowMenu';
import { WhatsAppIcon } from './WhatsAppIcon';
import { CARDS_MAX_WIDTH, ageText, whatsappLink } from './historyRow';
import { STAGES, canSkipChecklist, deliveryInfo, labelNotes, pedidoUrgency, sortStage, stageOf, waitingSince, withPackKeys } from './pedidoRules';
import jsPDF from 'jspdf';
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
const PEDIDOS_POLL_MS = 30000;

function PedidosPanel({ token, role, access, userId = null, onStatusUpdated }) {
  const toast = useToast();
  const [pedidos, setPedidos] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchScope, setSearchScope] = useState('all');
  const [stage, setStage] = useState('prep');
  const [vendorFilter, setVendorFilter] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingId, setUpdatingId] = useState(null);
  const [prepModal, setPrepModal] = useState(null);
  const [labelCopies, setLabelCopies] = useState(1);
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
  const fitTextByWidth = (doc, text = '', maxWidth = 0, suffix = '...') => {
    const safe = String(text || '').trim();
    if (!safe) return '—';
    if (doc.getTextWidth(safe) <= maxWidth) return safe;
    const suffixW = doc.getTextWidth(suffix);
    let out = safe;
    while (out.length > 0 && (doc.getTextWidth(out) + suffixW) > maxWidth) {
      out = out.slice(0, -1);
    }
    return `${out}${suffix}`;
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
  const fetchPedidos = async ({ silent = false } = {}) => {
    fetchSeqRef.current += 1;
    const seq = fetchSeqRef.current;
    if (!silent) setLoading(true);
    try {
      const useTeamView = canViewPedidosGlobal;
      const data = await apiRequest(`/api/quotes${useTeamView ? '?team=true' : ''}`, { token });
      if (seq !== fetchSeqRef.current) return;
      const filtered = data.filter((q) => stageOf(q.status));

      const pagadoIds = new Set(filtered.filter((q) => q.status === 'Pagado').map((q) => q.id));
      if (knownPagadoIdsRef.current) {
        const fresh = filtered.filter((q) => q.status === 'Pagado' && !knownPagadoIdsRef.current.has(q.id));
        if (fresh.length > 0) notifyNewPagados(fresh);
      }
      knownPagadoIdsRef.current = pagadoIds;

      setPedidos(filtered);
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
    () => (searching ? matching : sortStage(matching.filter((q) => stageOf(q.status) === stage), stage)),
    [matching, searching, stage]
  );
  // Solo cambiar lo que se busca vuelve a la página 1, no la recarga de datos.
  useEffect(() => { setCurrentPage(1); }, [searchTerm, searchScope, stage, vendorFilter, warehouseFilter]);

  const openStage = (key) => {
    setSearchTerm('');
    setStage(key);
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

  const handleStatusChange = async (quoteId, newStatus, { checkedKeys } = {}) => {
    const body = { status: newStatus, ...(checkedKeys ? { checked_keys: checkedKeys } : {}) };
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
      toast.success(`Pedido #${quoteId}: pasó a ${target?.label || newStatus}`);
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

  // Recipient/destination data shared by the printed label and the on-screen preview.
  const buildLabelData = (quote) => ({
    recipientName: (quote?.alternative_name && String(quote.alternative_name).trim())
      ? quote.alternative_name.trim()
      : (quote?.customer_name || '—'),
    recipientPhone: (quote?.alternative_phone && String(quote.alternative_phone).trim())
      ? quote.alternative_phone.trim()
      : (quote?.customer_phone || '—'),
    destination: destinationLabel(quote),
    notes: labelNotes(quote)
  });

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
    setLabelCopies(1);
    setPrepModal({
      quote,
      items,
      checked,
      promoSections,
      delivery: checklistPayload?.delivery || null,
      packed
    });
  };

  // Cada marca se guarda al tocarla: cerrar la ventana no pierde el avance.
  const toggleItem = async (index) => {
    const item = prepModal?.items?.[index];
    if (!item?.isCheckable || prepModal.packed) return;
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

  const confirmPacking = async () => {
    const quoteId = prepModal?.quote?.id;
    if (!quoteId) return;
    const checkedKeys = prepModal.items.filter((item, i) => item.isCheckable && prepModal.checked[i]).map((item) => item.key);
    const ok = await handleStatusChange(quoteId, 'Embalado', { checkedKeys });
    if (ok) {
      setPrepModal((prev) => (prev ? { ...prev, packed: true } : prev));
    }
  };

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

  // 70×40mm thermal label, one page per bulto with a "Bulto i/N" counter.
  const printLabel = (quote, copies = 1) => {
    const totalCopies = Math.min(Math.max(1, Number.parseInt(copies, 10) || 1), 20);
    const { recipientName, recipientPhone, destination, notes } = buildLabelData(quote);

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [70, 40] });
    const pageW = 70;
    const pageH = 40;
    const margin = 2.2;
    const contentW = pageW - margin * 2;

    for (let copy = 0; copy < totalCopies; copy++) {
      if (copy > 0) doc.addPage([70, 40], 'landscape');

      doc.setDrawColor(0);
      doc.setLineWidth(0.25);
      doc.roundedRect(margin, margin, contentW, pageH - margin * 2, 1.2, 1.2);

      // Header: logo left, order number + bulto counter right.
      if (labelLogoPrepared) {
        const logoH = 5.6;
        const logoW = Math.min(16, logoH * labelLogoPrepared.ratio);
        doc.addImage(labelLogoPrepared.dataUrl, 'PNG', margin + 2, margin + 1.6, logoW, logoH);
      } else {
        doc.addImage(logo, 'PNG', margin + 2, margin + 1.6, 14.5, 5.6);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.text(`PEDIDO #${quote.id}`, pageW - margin - 2, margin + 4, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.6);
      doc.text(`Bulto ${copy + 1}/${totalCopies}`, pageW - margin - 2, margin + 6.8, { align: 'right' });

      const sepY = margin + 8.4;
      doc.setLineWidth(0.2);
      doc.line(margin + 1.5, sepY, pageW - margin - 1.5, sepY);

      // Recipient block.
      doc.setFontSize(5.8);
      doc.setTextColor(110, 110, 110);
      doc.text('D E S T I N A T A R I O', margin + 2, sepY + 3);
      doc.setTextColor(0, 0, 0);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5);
      doc.text(fitTextByWidth(doc, recipientName, contentW - 4), margin + 2, sepY + 7.6);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.6);
      doc.text(fitTextByWidth(doc, `Cel: ${recipientPhone}`, contentW - 4), margin + 2, sepY + 11.6);

      // Destination in a high-contrast inverted bar (easy to sort at a glance).
      const barY = sepY + 13.5;
      const barH = 6.4;
      doc.setFillColor(0, 0, 0);
      doc.rect(margin + 1.5, barY, contentW - 3, barH, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.text(fitTextByWidth(doc, destination.toUpperCase(), contentW - 9), pageW / 2, barY + barH / 2 + 1.4, { align: 'center' });
      doc.setTextColor(0, 0, 0);

      if (notes) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.6);
        const noteLines = doc.splitTextToSize(`Nota: ${notes}`, contentW - 4).slice(0, 2);
        noteLines.forEach((line, idx) => {
          doc.text(line, margin + 2, barY + barH + 3.2 + idx * 2.8);
        });
      }
    }

    doc.save(`etiqueta_${quote.id}_${recipientName.replace(/\s+/g, '_') || 'cliente'}.pdf`);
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
        const { quote } = prepModal;
        const labelData = buildLabelData(quote);
        const checkableTotal = prepModal.items.filter((item) => item.isCheckable).length;
        const checkedCount = prepModal.items.reduce(
          (sum, item, index) => sum + (item.isCheckable && prepModal.checked[index] ? 1 : 0),
          0
        );
        const allChecked = prepModal.checked.every(Boolean);
        const busy = updatingId === quote.id;
        return (
          <div className="pedidos-prep-overlay" onClick={() => setPrepModal(null)}>
            <div className="pedidos-prep-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              <div className="pedidos-prep-head">
                <div>
                  <h3 className="pedidos-prep-title">Preparar pedido #{quote.id}</h3>
                  <div className="pedidos-prep-sub">
                    {labelData.recipientName} · {labelData.destination}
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
                        className={`pedidos-check-item ${item.isComboHeader ? 'is-combo' : ''} ${item.isIndented ? 'is-indented' : ''} ${item.isGift ? 'is-gift-item' : ''} ${prepModal.checked[index] && item.isCheckable ? 'is-checked' : ''}`}
                      >
                        {item.isCheckable ? (
                          <input
                            type="checkbox"
                            className="pedidos-check-box"
                            checked={prepModal.checked[index]}
                            disabled={prepModal.packed}
                            onChange={() => toggleItem(index)}
                          />
                        ) : (
                          <span className="pedidos-check-combo-mark" aria-hidden="true" />
                        )}
                        <span className="pedidos-check-label">
                          <strong>{item.qty}</strong> × {formatChecklistItemLabel(item)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {prepModal.packed ? (
                    <div className="pedidos-prep-packed">✓ Empaque confirmado — pedido embalado</div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary pedidos-prep-confirm"
                      onClick={confirmPacking}
                      disabled={!allChecked || busy}
                    >
                      {busy ? 'Guardando…' : 'Confirmar empaque'}
                    </button>
                  )}
                </section>

                {/* ── Etiqueta de envío ── */}
                <section className="pedidos-prep-col">
                  <div className="pedidos-prep-col-head">
                    <span className="pedidos-prep-col-title">Etiqueta de envío</span>
                  </div>

                  <div className="pedidos-label-preview" aria-label="Vista previa de etiqueta">
                    <div className="pedidos-label-head">
                      <img src={logo} alt="PCX" className="pedidos-label-logo" />
                      <div className="pedidos-label-order">
                        <strong>PEDIDO #{quote.id}</strong>
                        <span>Bulto 1/{labelCopies}</span>
                      </div>
                    </div>
                    <div className="pedidos-label-kicker">DESTINATARIO</div>
                    <div className="pedidos-label-name">{labelData.recipientName}</div>
                    <div className="pedidos-label-phone">Cel: {labelData.recipientPhone}</div>
                    <div className="pedidos-label-dest">{labelData.destination.toUpperCase()}</div>
                    {labelData.notes && <div className="pedidos-label-notes">Nota: {labelData.notes}</div>}
                  </div>

                  <div className="pedidos-copies">
                    <span className="pedidos-copies-label">Etiquetas (bultos)</span>
                    <div className="pedidos-copies-stepper">
                      <button
                        type="button"
                        onClick={() => setLabelCopies((prev) => Math.max(1, prev - 1))}
                        aria-label="Menos etiquetas"
                      >
                        −
                      </button>
                      <span className="pedidos-copies-value">{labelCopies}</span>
                      <button
                        type="button"
                        onClick={() => setLabelCopies((prev) => Math.min(20, prev + 1))}
                        aria-label="Más etiquetas"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn btn-secondary pedidos-prep-print"
                    onClick={() => printLabel(quote, labelCopies)}
                  >
                    Imprimir {labelCopies === 1 ? 'etiqueta' : `${labelCopies} etiquetas`}
                  </button>
                </section>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export default PedidosPanel;