import { useMemo, useState, useEffect, useRef } from 'react';
import { sitePhoneTag } from './sitePhone';
import logo from './assets/logo.png';
import { generateModernQuotePdf } from './quotePdf';
import { discountLabelFor, syncCampaignStamp } from './quoteCampaign';
import { canAccessPanel } from './roleAccess';
import { apiRequest } from './apiClient';
import { useOutbox } from './OutboxProvider';
import { useToast } from './ui/toastContext';
import { useNavigate } from 'react-router-dom';
import { ORIGIN_OPTIONS, activeFilterChips, inDateRange, matchesOrigin, matchesQuoteSearch, rankQuoteSearch } from './quoteSearch';
import { DateRange, FilterChips, ScopedSearch } from './QuoteFilters';
const QUOTE_STATUS_OPTIONS = ['Cotizado', 'Confirmado', 'Pagado', 'Embalado', 'Enviado'];
const STORE_OPTIONS = ['Cochabamba', 'Santa Cruz'];
const DEPARTMENT_OPTIONS = ['Beni', 'Chuquisaca', 'Cochabamba', 'La Paz', 'Oruro', 'Pando', 'Potosí', 'Santa Cruz', 'Tarija'];
const PAYMENT_METHOD_OPTIONS = [
  { value: '', label: 'Sin definir' },
  { value: 'QR', label: 'QR' },
  { value: 'Efectivo', label: 'Efectivo' },
  { value: 'Mixto', label: 'Mixto' }
];
const PAYMENT_ALLOWED_STATUSES = ['Pagado', 'Embalado', 'Enviado'];

function QuoteHistory({ token, role, access, userId = null, onStatusUpdated }) {
  const navigate = useNavigate();
  const canQuote = canAccessPanel(access, 'cotizar');
  // Repetir: abre Cotizar con el mismo cliente y las mismas líneas (el
  // precio y el stock se toman de hoy, no de la cotización vieja).
  const repeatQuote = (quote) => {
    const items = (Array.isArray(quote?.line_items) ? quote.line_items : [])
      .filter((li) => li && li.sku && !li.isIndented)
      .map((li) => ({ sku: li.sku, qty: li.qty }));
    try {
      sessionStorage.setItem('pcx.quotePrefill', JSON.stringify({
        customerName: quote.customer_name,
        customerPhone: quote.customer_phone,
        items
      }));
    } catch { /* sin storage: se abre Cotizar vacío */ }
    navigate('/cotizar');
  };
  const toast = useToast();
  const { enqueueWrite, isWriteIntentError } = useOutbox();
  const [quotes, setQuotes] = useState([]);
  const [filteredQuotes, setFilteredQuotes] = useState([]);
  const [reviewOnly, setReviewOnly] = useState(false);
  const [searchScope, setSearchScope] = useState('all');
  const [originFilter, setOriginFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [vendorFilter, setVendorFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingQuote, setEditingQuote] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [openActionsMenuId, setOpenActionsMenuId] = useState(null);
  const [productCatalog, setProductCatalog] = useState([]);
  const [salesUsers, setSalesUsers] = useState([]);
  const actionsMenuRef = useRef(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );
  const [paymentMenuQuoteId, setPaymentMenuQuoteId] = useState(null);

  const canViewGlobalHistory = canAccessPanel(access, 'historialGlobal');
  const isAdmin = String(role || '').trim().toLowerCase() === 'admin';
  const canViewHistory = canAccessPanel(access, 'historialIndividual');
  const canMutateQuotes = canViewHistory || canViewGlobalHistory;
  const availableProducts = Array.isArray(productCatalog) ? productCatalog : [];
  const toMoneyNumber = (value, fallback = 0) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.round(parsed * 100) / 100;
  };
  const getPaymentMethodColor = (paymentMethod = '') => {
    if (paymentMethod === 'QR') return '#0ea5e9';
    if (paymentMethod === 'Efectivo') return '#16a34a';
    if (paymentMethod === 'Mixto') return '#a855f7';
    return '#a8a29e';
  };
  const paymentMethodSelectStyle = (paymentMethod = '', disabled = false) => ({
    background: getPaymentMethodColor(paymentMethod),
    color: 'white',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.68 : 1
  });
  const getPaymentSelectValue = (quote) => {
    const method = String(quote?.payment_method || '');
    if (method === 'QR' || method === 'Efectivo' || method === 'Mixto') return method;
    return '';
  };
  const canEditPaymentForStatus = (statusValue = '') => (
    PAYMENT_ALLOWED_STATUSES.includes(String(statusValue || '').trim())
  );
  const openPaymentMethodChooser = (quote) => {
    if (!canEditPaymentForStatus(quote?.status)) return;
    const quoteId = Number(quote?.id);
    if (!quoteId) return;
    setPaymentMenuQuoteId((prev) => (prev === quoteId ? null : quoteId));
  };
  const applyPaymentMethodFromMenu = (quote, nextValue) => {
    setPaymentMenuQuoteId(null);
    updatePaymentMethod(quote, nextValue, { forcePrompt: nextValue === 'Mixto' });
  };
  const formatPaymentDetail = (quote) => {
    const total = toMoneyNumber(quote?.total, 0);
    const method = String(quote?.payment_method || '');
    if (method === 'Mixto') {
      const cash = Math.max(0, toMoneyNumber(quote?.payment_cash_bs, 0));
      const qr = Math.max(0, toMoneyNumber(total - cash, 0));
      return `Ef ${cash.toFixed(2)} Bs / QR ${qr.toFixed(2)} Bs`;
    }
    if (method === 'Efectivo') {
      return `Ef ${total.toFixed(2)} Bs`;
    }
    if (method === 'QR') {
      return `QR ${total.toFixed(2)} Bs`;
    }
    return 'Sin definir';
  };
  const getProductNameBySku = (skuValue = '') => {
    const normalizedSku = String(skuValue || '').trim().toUpperCase();
    if (!normalizedSku) return '';
    const product = availableProducts.find((item) => String(item?.sku || '').trim().toUpperCase() === normalizedSku);
    return String(product?.name || '').trim();
  };

  // Pagination
  const quotesPerPage = 10;
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    const fetchQuotes = async () => {
      setLoading(true);
      try {
        const isTeamAllowed = canViewGlobalHistory;
        const url = `/api/quotes${isTeamAllowed ? '?team=true' : ''}`;
        const data = await apiRequest(url, { token });

        const fixedQuotes = data.map(quote => ({
          ...quote,
          subtotal: Number(quote.subtotal) || 0,
          total: Number(quote.total) || 0,
          discount_percent: Number(quote.discount_percent) || 0,
          payment_method: quote.payment_method === 'QR' || quote.payment_method === 'Efectivo' || quote.payment_method === 'Mixto'
            ? quote.payment_method
            : '',
          payment_cash_bs: Number.isFinite(Number(quote.payment_cash_bs))
            ? Number(quote.payment_cash_bs)
            : null,
          line_items: Array.isArray(quote.line_items) ? quote.line_items : []
        }));

        setQuotes(fixedQuotes);
        setFilteredQuotes(fixedQuotes);
      } catch (err) {
        setError(err.message);
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchQuotes();
  }, [token, canViewGlobalHistory]);

  useEffect(() => {
    const fetchProductCatalog = async () => {
      try {
        const data = await apiRequest('/api/product-catalog', { token });
        setProductCatalog(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error('No se pudo cargar catálogo de productos para edición:', err);
      }
    };
    fetchProductCatalog();
  }, [token]);

  useEffect(() => {
    const fetchSalesUsers = async () => {
      try {
        const data = await apiRequest('/api/sellers/assignable', { token });
        setSalesUsers(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error('No se pudo cargar lista de vendedores para edición:', err);
      }
    };
    fetchSalesUsers();
  }, [token]);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!actionsMenuRef.current) return;
      if (!actionsMenuRef.current.contains(event.target)) {
        setOpenActionsMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Apply filters
  useEffect(() => {
    let filtered = quotes;

    if (searchTerm.trim()) {
      filtered = rankQuoteSearch(filtered.filter((q) => matchesQuoteSearch(q, searchTerm, searchScope)), searchTerm, searchScope);
    }

    if (originFilter) filtered = filtered.filter((q) => matchesOrigin(q, originFilter));
    if (dateFrom || dateTo) filtered = filtered.filter((q) => inDateRange(q, dateFrom, dateTo));

    if (vendorFilter) {
      filtered = filtered.filter((q) => (q.vendor || '') === vendorFilter);
    }

    if (statusFilter) {
      filtered = filtered.filter(q => q.status === statusFilter);
    }

    if (reviewOnly) {
      filtered = filtered.filter((q) => Boolean(q.review_flag_at));
    }

    setFilteredQuotes(filtered);
    setCurrentPage(1);
  }, [searchTerm, searchScope, vendorFilter, statusFilter, originFilter, dateFrom, dateTo, reviewOnly, quotes]);

  const vendorOptions = useMemo(() => {
    const unique = Array.from(new Set(
      quotes
        .map((q) => String(q.vendor || '').trim())
        .filter(Boolean)
    ));
    unique.sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
    return unique;
  }, [quotes]);

  const clearFilters = () => {
    setSearchTerm('');
    setStatusFilter('');
    setVendorFilter('');
    setReviewOnly(false);
    setOriginFilter('');
    setDateFrom('');
    setDateTo('');
  };
  const filterChips = activeFilterChips({ search: searchTerm, scope: searchScope, vendor: vendorFilter, status: statusFilter, origin: originFilter, from: dateFrom, to: dateTo, review: reviewOnly });
  const removeFilter = (key) => {
    if (key === 'search') setSearchTerm('');
    if (key === 'vendor') setVendorFilter('');
    if (key === 'status') setStatusFilter('');
    if (key === 'origin') setOriginFilter('');
    if (key === 'dates') { setDateFrom(''); setDateTo(''); }
    if (key === 'review') setReviewOnly(false);
  };

  const updateStatus = async (quoteId, newStatus) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const quote = quotes.find((q) => q.id === quoteId);
      enqueueWrite({
        label: `Estado cotización #${quoteId} → ${newStatus}`,
        path: `/api/quotes/${quoteId}/status`,
        options: {
          method: 'PATCH',
          token,
          body: { status: newStatus },
          retries: 0
        },
        meta: {
          quoteId,
          customerName: quote?.customer_name || '',
          newStatus
        }
      });
      setQuotes((prev) => prev.map((q) => (
        q.id === quoteId ? { ...q, status: newStatus } : q
      )));
      if (typeof onStatusUpdated === 'function') {
        onStatusUpdated();
      }
      toast.info('Sin conexión: cambio guardado en cola y se enviará automáticamente.');
      return;
    }
    try {
      await apiRequest(`/api/quotes/${quoteId}/status`, {
        method: 'PATCH',
        token,
        body: { status: newStatus }
      });

      setQuotes(quotes.map(q =>
        q.id === quoteId ? { ...q, status: newStatus } : q
      ));

      if (typeof onStatusUpdated === 'function') {
        onStatusUpdated();
      }

      toast.success('Estado actualizado a: ' + newStatus);
    } catch (err) {
      toast.error('Error: ' + err.message);
      console.error(err);
    }
  };

  const updatePaymentMethod = async (quote, nextPaymentMethodValue, { forcePrompt = false } = {}) => {
    const quoteId = Number(quote?.id);
    if (!quoteId) return;
    const normalizedMethod = nextPaymentMethodValue === 'QR'
      || nextPaymentMethodValue === 'Efectivo'
      || nextPaymentMethodValue === 'Mixto'
      ? nextPaymentMethodValue
      : null;
    if (normalizedMethod && !canEditPaymentForStatus(quote?.status)) {
      toast.error(`Primero cambia el estado a ${PAYMENT_ALLOWED_STATUSES.join(', ')} para registrar el pago.`);
      return;
    }
    const quoteTotal = toMoneyNumber(quote?.total, 0);

    let nextCashBs = null;
    if (normalizedMethod === 'QR') {
      nextCashBs = 0;
    } else if (normalizedMethod === 'Efectivo') {
      nextCashBs = quoteTotal;
    } else if (normalizedMethod === 'Mixto') {
      const currentCash = toMoneyNumber(quote?.payment_cash_bs, 0);
      const needsPrompt = forcePrompt || !Number.isFinite(currentCash) || currentCash <= 0 || quote?.payment_method !== 'Mixto';
      let resolvedCash = currentCash;
      if (needsPrompt) {
        const promptValue = window.prompt(
          `Pedido #${quoteId}\nIngresa cuánto se recibió en efectivo (Bs):`,
          currentCash > 0 ? currentCash.toFixed(2) : ''
        );
        if (promptValue === null) return;
        const parsedPrompt = Number(String(promptValue).replace(',', '.').trim());
        if (!Number.isFinite(parsedPrompt) || parsedPrompt <= 0) {
          toast.error('Debes ingresar un monto en efectivo mayor a 0 para pago mixto.');
          return;
        }
        if (quoteTotal > 0 && parsedPrompt >= quoteTotal) {
          toast.error('Para pago mixto, el efectivo debe ser menor al total del pedido.');
          return;
        }
        resolvedCash = parsedPrompt;
      }
      nextCashBs = toMoneyNumber(resolvedCash, 0);
    }

    const payload = {
      payment_method: normalizedMethod,
      payment_cash_bs: normalizedMethod === null ? null : nextCashBs
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueWrite({
        label: `Pago cotización #${quoteId} → ${normalizedMethod || 'Sin definir'}`,
        path: `/api/quotes/${quoteId}/payment-method`,
        options: {
          method: 'PATCH',
          token,
          body: payload,
          retries: 0
        },
        meta: {
          quoteId,
          customerName: quote?.customer_name || '',
          paymentMethod: normalizedMethod || '',
          paymentCashBs: payload.payment_cash_bs
        }
      });
      setQuotes((prev) => prev.map((q) => (
        q.id === quoteId
          ? { ...q, payment_method: normalizedMethod || '', payment_cash_bs: payload.payment_cash_bs }
          : q
      )));
      if (typeof onStatusUpdated === 'function') {
        onStatusUpdated();
      }
      toast.info('Sin conexión: método de pago guardado en cola y se enviará automáticamente.');
      return;
    }
    try {
      const response = await apiRequest(`/api/quotes/${quoteId}/payment-method`, {
        method: 'PATCH',
        token,
        body: payload
      });
      const savedCash = response?.payment_cash_bs === null || response?.payment_cash_bs === undefined
        ? payload.payment_cash_bs
        : toMoneyNumber(response.payment_cash_bs, payload.payment_cash_bs ?? 0);
      setQuotes((prev) => prev.map((q) => (
        q.id === quoteId
          ? { ...q, payment_method: normalizedMethod || '', payment_cash_bs: savedCash }
          : q
      )));
      if (typeof onStatusUpdated === 'function') {
        onStatusUpdated();
      }
      toast.success(`Método de pago actualizado: ${normalizedMethod || 'Sin definir'}`);
    } catch (err) {
      toast.error('Error: ' + err.message);
      console.error(err);
    }
  };

  const formatSkuNameLabel = (skuValue, nameValue) => {
    const sku = String(skuValue || '').trim().toUpperCase();
    const name = String(nameValue || '').trim();
    if (sku && sku.startsWith('COMBO_')) return name || 'Combo';
    if (sku && name) return `${sku} - ${name}`;
    return sku || name || 'Producto';
  };

  const normalizeLabelToken = (value = '') => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  const buildChecklistComboBlocks = (items = []) => {
    const blocks = [];
    let currentBlock = null;
    for (const rawItem of Array.isArray(items) ? items : []) {
      const item = rawItem && typeof rawItem === 'object' ? rawItem : {};
      const isHeader = Boolean(item.isComboHeader);
      if (isHeader) {
        const headerText = formatSkuNameLabel(item.sku, item.displayName || item.sku || 'Combo');
        currentBlock = {
          header: headerText,
          headerNorm: normalizeLabelToken(headerText),
          components: []
        };
        blocks.push(currentBlock);
        continue;
      }
      if (currentBlock && Boolean(item.isIndented)) {
        currentBlock.components.push({
          sku: String(item.sku || '').trim().toUpperCase(),
          name: String(item.displayName || item.sku || 'Componente').trim(),
          absoluteQty: Number(item.qty || 0)
        });
      }
    }
    return blocks;
  };

  const isComboSku = (skuValue = '') => /^COMBO_\d+$/i.test(String(skuValue || '').trim());

  const regeneratePDF = async (quote) => {
    const subtotal = Number(quote.subtotal || 0);
    const discountPercent = Number(quote.discount_percent || 0);
    const discountAmount = subtotal * (discountPercent / 100);
    const rawRows = Array.isArray(quote.line_items) ? quote.line_items : [];
    let checklistComboBlocks = [];
    try {
      const checklistPayload = await apiRequest(`/api/quotes/${quote.id}/checklist`, { token });
      checklistComboBlocks = buildChecklistComboBlocks(checklistPayload?.items || []);
    } catch (_err) {
      checklistComboBlocks = [];
    }

    const rows = [];
    let comboBlockCursor = 0;
    for (const row of rawRows) {
      const rowSku = String(row?.sku || '').trim().toUpperCase();
      const rowIsCombo = Boolean(row?.isCombo) || isComboSku(rowSku);
      const rowDisplayName = String(
        row?.skuDisplay || row?.displayName || row?.name || rowSku || '—'
      ).trim();
      const normalized = {
        sku: rowSku,
        skuDisplay: formatSkuNameLabel(rowSku, rowDisplayName),
        qty: Number(row.qty || 0),
        unitPrice: Number(row.unitPrice || row.unit_price || 0),
        lineTotal: Number(row.lineTotal || row.line_total || 0),
        isComboHeader: Boolean(row.isComboHeader) || rowIsCombo,
        isIndented: Boolean(row.isIndented)
      };
      rows.push(normalized);

      if (rowIsCombo) {
        let effectiveComboItems = Array.isArray(row.comboItems)
          ? row.comboItems
            .map((comboItem) => ({
              sku: String(comboItem?.sku || '').trim().toUpperCase(),
              name: String(comboItem?.name || comboItem?.displayName || '').trim(),
              quantity: Number(comboItem?.quantity || 0),
              absoluteQty: null
            }))
            .filter((comboItem) => comboItem.sku && comboItem.quantity > 0)
          : [];

        // Prefer checklist expansion when available. It reflects the current
        // combo definition in DB and avoids partial legacy combo snapshots.
        if (checklistComboBlocks.length > 0) {
          const rowLabelNorm = normalizeLabelToken(formatSkuNameLabel(
            rowSku,
            rowDisplayName
          ));
          let selectedBlockIndex = checklistComboBlocks.findIndex((block, idx) => (
            idx >= comboBlockCursor
            && block?.headerNorm
            && rowLabelNorm
            && (block.headerNorm === rowLabelNorm || block.headerNorm.includes(rowLabelNorm) || rowLabelNorm.includes(block.headerNorm))
          ));
          if (selectedBlockIndex < 0) {
            selectedBlockIndex = checklistComboBlocks.findIndex((_, idx) => idx >= comboBlockCursor);
          }
          if (selectedBlockIndex >= 0) {
            comboBlockCursor = selectedBlockIndex + 1;
            const checklistComponents = (checklistComboBlocks[selectedBlockIndex]?.components || [])
              .map((component) => ({
                sku: String(component?.sku || '').trim().toUpperCase(),
                name: String(component?.name || component?.displayName || '').trim(),
                quantity: 0,
                absoluteQty: Number(component?.absoluteQty || component?.qty || 0)
              }))
              .filter((component) => component.sku && component.absoluteQty > 0);
            if (checklistComponents.length > 0) {
              effectiveComboItems = checklistComponents;
            }
          }
        }

        for (const comboItem of effectiveComboItems) {
          const componentQty = comboItem.absoluteQty > 0
            ? comboItem.absoluteQty
            : (Number(comboItem?.quantity || 0) * Number(row?.qty || 1));
          const componentSku = String(comboItem?.sku || '').trim().toUpperCase();
          const componentName = String(
            comboItem?.name
            || comboItem?.displayName
            || getProductNameBySku(componentSku)
            || ''
          ).trim();
          rows.push({
            sku: componentSku,
            skuDisplay: formatSkuNameLabel(componentSku, componentName || 'Componente'),
            qty: componentQty,
            unitPrice: 0,
            lineTotal: 0,
            isComboHeader: false,
            isIndented: true
          });
        }
      }
    }

    generateModernQuotePdf({
      logo,
      filename: `cotizacion_${quote.id}_${quote.customer_name?.replace(/\s+/g, '_') || 'anon'}.pdf`,
      quoteNumber: quote.id,
      customerName: quote.customer_name,
      customerPhone: quote.customer_phone,
      vendorName: quote.vendor,
      storeLocation: quote.store_location,
      dateText: new Date(quote.created_at).toLocaleString('es-BO', { hour12: false }),
      sourceText: quote.store_location ? `Despacho: ${quote.store_location}` : 'Origen no especificado',
      department: quote.department,
      provincia: quote.provincia,
      ciudad: quote.ciudad,
      shippingNotes: quote.shipping_notes,
      alternativeName: quote.alternative_name,
      alternativePhone: quote.alternative_phone,
      rows,
      subtotal,
      discountPercent,
      discountAmount,
      total: Number(quote.total || 0),
      // Promo de accesorios estampada: línea propia en el resumen del PDF,
      // igual que cuando la cotización se generó desde Cotizar.
      accessoryDiscount: (() => {
        const promo = Array.isArray(quote.promos)
          ? quote.promos.find((p) => p?.tool === 'descuento_accesorios')
          : null;
        return promo && Number(promo.discount_bs || 0) > 0
          ? { percent: Number(promo.discount_percent || 0), amount: Number(promo.discount_bs || 0) }
          : null;
      })(),
      promos: Array.isArray(quote.promos) ? quote.promos : []
    });
  };

  const quoteItemsSummary = useMemo(() => {
    if (!editingQuote) return [];
    const rawRows = Array.isArray(editingQuote.line_items) ? editingQuote.line_items : [];
    return rawRows.map((row, index) => {
      const qty = Number(row?.qty || 0);
      const unitPrice = Number(row?.unitPrice ?? row?.unit_price ?? 0);
      const rawLineTotal = Number(row?.lineTotal ?? row?.line_total);
      const lineTotal = Number.isFinite(rawLineTotal) ? rawLineTotal : (unitPrice * qty);
      return {
        key: `${index}-${row?.sku || 'sku'}`,
        label: row?.displayName || row?.skuDisplay || row?.sku || 'Producto',
        qty,
        unitPrice,
        lineTotal
      };
    });
  }, [editingQuote]);

  // Promo «descuento en accesorios» estampada en la cotización al venderse:
  // su monto debe SOBREVIVIR la edición, recalculado con las líneas nuevas
  // (mismo % de la promo sobre el subtotal de accesorios editado).
  const accessoryPromoOf = (quote) => (
    Array.isArray(quote?.promos)
      ? quote.promos.find((p) => p?.tool === 'descuento_accesorios') || null
      : null
  );

  const accessoriesSubtotalOf = (rows) => (Array.isArray(rows) ? rows : []).reduce((sum, row) => {
    if (!row?.sku || row.isCombo || isComboSku(row.sku)) return sum;
    const product = availableProducts.find(
      (item) => String(item?.sku || '').trim().toUpperCase() === String(row.sku).trim().toUpperCase()
    );
    return product?.product_type === 'accesorio' ? sum + Number(row.lineTotal || 0) : sum;
  }, 0);

  const accessoryDiscountFor = (quote, rows) => {
    const promo = accessoryPromoOf(quote);
    const percent = Number(promo?.discount_percent || 0);
    if (percent <= 0) return 0;
    return Math.round(accessoriesSubtotalOf(rows) * percent) / 100;
  };

  // quoteContext: normalmente el estado editingQuote; openEditModal pasa el
  // borrador recién armado porque el estado aún no existe en ese momento.
  const recalcEditTotals = (nextRows, nextDiscountPercent = null, deliveryFeeOverride = null, quoteContext = editingQuote) => {
    const safeRows = Array.isArray(nextRows) ? nextRows : [];
    const subtotal = safeRows.reduce((sum, row) => sum + Number(row?.lineTotal || 0), 0);
    const discountPercent = Number(
      nextDiscountPercent === null ? quoteContext?.discount_percent || 0 : nextDiscountPercent
    );
    const discountAmount = subtotal * (Math.max(0, Math.min(100, discountPercent)) / 100);
    const promoDiscount = accessoryDiscountFor(quoteContext, safeRows);
    // El envío local se suma después del descuento (el descuento es solo de productos).
    const deliveryFee = Number(deliveryFeeOverride ?? quoteContext?.delivery_fee_bs ?? 0) || 0;
    const total = Math.max(0, subtotal - discountAmount - promoDiscount) + deliveryFee;
    // discount_bs es el texto que muestra el campo "Descuento Bs"; se deriva
    // del % salvo mientras el usuario está escribiendo en ese campo.
    return { subtotal, total, discount_bs: discountAmount.toFixed(2) };
  };

  const updateEditRows = (nextRows, nextDiscountPercent = null) => {
    const { subtotal, total, discount_bs } = recalcEditTotals(nextRows, nextDiscountPercent);
    setEditingQuote((prev) => (
      prev
        ? {
            ...prev,
            line_items: nextRows,
            subtotal,
            total,
            discount_bs
          }
        : prev
    ));
  };

  const createDefaultEditRow = (sku = availableProducts[0]?.sku || '', ventaType = 'sf') => {
    const product = availableProducts.find((item) => item.sku === sku) || availableProducts[0];
    const safeQty = 1;
    const safeUnit = Number(
      ventaType === 'cf'
        ? (product?.cf ?? product?.sf ?? 0)
        : (product?.sf ?? product?.cf ?? 0)
    );
    return {
      sku: product?.sku || sku,
      displayName: product?.name || sku || 'Producto',
      qty: safeQty,
      unitPrice: safeUnit,
      lineTotal: safeUnit * safeQty,
      isCombo: false,
      comboItems: []
    };
  };

  const onEditDiscountPercent = (value) => {
    const parsed = Number(String(value).replace(',', '.'));
    const clamped = Math.max(0, Math.min(100, Number.isFinite(parsed) ? parsed : 0));
    const normalized = Math.round(clamped * 10000) / 10000;
    setEditingQuote((prev) => {
      if (!prev) return prev;
      const { subtotal, total, discount_bs } = recalcEditTotals(prev.line_items, normalized);
      return {
        ...prev,
        discount_percent: normalized,
        subtotal,
        total,
        discount_bs
      };
    });
  };

  // Descuento escrito en Bs: calcula el % equivalente (4 decimales) y el total
  // exacto. Así "dejar la cotización en 1900" es un solo campo, sin hacer la
  // regla de tres a mano.
  const onEditDiscountBs = (value) => {
    setEditingQuote((prev) => {
      if (!prev) return prev;
      const rows = Array.isArray(prev.line_items) ? prev.line_items : [];
      const subtotal = rows.reduce((sum, row) => sum + Number(row?.lineTotal || 0), 0);
      const parsed = Number(String(value).replace(',', '.'));
      const bs = Math.max(0, Math.min(subtotal, Number.isFinite(parsed) ? parsed : 0));
      const percent = subtotal > 0 ? Math.round((bs / subtotal) * 1000000) / 10000 : 0;
      // El total conserva la promo de accesorios y el envío local, igual que
      // recalcEditTotals — este campo solo mueve el descuento negociado.
      const promoDiscount = accessoryDiscountFor(prev, rows);
      const deliveryFee = Number(prev.delivery_fee_bs ?? 0) || 0;
      return {
        ...prev,
        discount_percent: percent,
        // Conservar lo tecleado para que el campo no "salte" mientras escribe.
        discount_bs: value,
        subtotal,
        total: Math.max(0, subtotal - bs - promoDiscount) + deliveryFee
      };
    });
  };

  const updateEditRowSku = (index, skuValue) => {
    setEditingQuote((prev) => {
      if (!prev) return prev;
      const rows = Array.isArray(prev.line_items) ? [...prev.line_items] : [];
      const current = rows[index];
      if (!current) return prev;
      const product = availableProducts.find((item) => item.sku === skuValue);
      if (!product) return prev;
      const qty = Number.parseInt(current.qty, 10);
      const safeQty = Number.isInteger(qty) && qty > 0 ? qty : 1;
      const unitPrice = Number(
        prev.venta_type === 'cf'
          ? (product.cf ?? product.sf ?? 0)
          : (product.sf ?? product.cf ?? 0)
      );
      rows[index] = {
        ...current,
        sku: product.sku,
        displayName: product.name,
        qty: safeQty,
        isCombo: false,
        comboItems: [],
        unitPrice,
        lineTotal: unitPrice * safeQty
      };
      const { subtotal, total, discount_bs } = recalcEditTotals(rows, prev.discount_percent);
      return {
        ...prev,
        line_items: rows,
        subtotal,
        total,
        discount_bs
      };
    });
  };

  const updateEditRowQty = (index, qtyValue) => {
    setEditingQuote((prev) => {
      if (!prev) return prev;
      const rows = Array.isArray(prev.line_items) ? [...prev.line_items] : [];
      const current = rows[index];
      if (!current) return prev;
      const parsed = Number.parseInt(qtyValue, 10);
      const qty = Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
      const unitPrice = Number(current.unitPrice || 0);
      rows[index] = {
        ...current,
        qty,
        lineTotal: unitPrice * qty
      };
      const { subtotal, total, discount_bs } = recalcEditTotals(rows, prev.discount_percent);
      return {
        ...prev,
        line_items: rows,
        subtotal,
        total,
        discount_bs
      };
    });
  };

  const updateEditRowUnitPrice = (index, unitPriceValue) => {
    setEditingQuote((prev) => {
      if (!prev) return prev;
      const rows = Array.isArray(prev.line_items) ? [...prev.line_items] : [];
      const current = rows[index];
      if (!current) return prev;
      const parsed = Number(unitPriceValue);
      const unitPrice = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      const qty = Number.parseInt(current.qty, 10);
      const safeQty = Number.isInteger(qty) && qty > 0 ? qty : 1;
      rows[index] = {
        ...current,
        unitPrice,
        qty: safeQty,
        lineTotal: unitPrice * safeQty
      };
      const { subtotal, total, discount_bs } = recalcEditTotals(rows, prev.discount_percent);
      return {
        ...prev,
        line_items: rows,
        subtotal,
        total,
        discount_bs
      };
    });
  };

  const addEditRow = () => {
    setEditingQuote((prev) => {
      if (!prev) return prev;
      const rows = Array.isArray(prev.line_items) ? [...prev.line_items] : [];
      rows.push(createDefaultEditRow(availableProducts[0]?.sku, prev.venta_type || 'sf'));
      const { subtotal, total, discount_bs } = recalcEditTotals(rows, prev.discount_percent);
      return {
        ...prev,
        line_items: rows,
        subtotal,
        total,
        discount_bs
      };
    });
  };

  const removeEditRow = (index) => {
    setEditingQuote((prev) => {
      if (!prev) return prev;
      const rows = Array.isArray(prev.line_items) ? [...prev.line_items] : [];
      if (rows.length <= 1) return prev;
      rows.splice(index, 1);
      const { subtotal, total, discount_bs } = recalcEditTotals(rows, prev.discount_percent);
      return {
        ...prev,
        line_items: rows,
        subtotal,
        total,
        discount_bs
      };
    });
  };

  // Cotización guardada por un cliente en el sitio web, todavía sin vendedor.
  const isUnclaimedSiteQuote = (quote) => quote?.user_id == null && quote?.vendor === 'Sitio web' && quote?.status === 'Cotizado';
  // Cotización que el cliente armó en el sitio (la marca queda aunque ya
  // tenga vendedor). Mientras siga en «Cotizado» espera respuesta: la fila se
  // resalta y dice hace cuánto llegó.
  const isSiteQuote = (quote) => String(quote?.origen_detalle || '').startsWith('sitio web · ')
    || String(quote?.shipping_notes || '').startsWith('Cotización hecha por el cliente en el sitio web');
  const isSitePending = (quote) => isSiteQuote(quote) && quote?.status === 'Cotizado' && quote?.phone_status !== 'equivocado';
  // Celular del pedido del sitio: lo escribe el cliente y nadie lo comprueba
  // hasta que ese número escribe por WhatsApp.
  const phoneTag = (quote) => sitePhoneTag(quote, isSiteQuote(quote));
  // «Para revisar»: cualquiera la marca para que Admin decida qué hacer.
  const reviewCount = quotes.filter((q) => Boolean(q.review_flag_at)).length;
  const canClearReview = (quote) => Boolean(quote?.review_flag_at) && (isAdmin || (userId != null && Number(quote.review_flag_by) === Number(userId)));
  const reviewTitle = (quote) => `Para revisar${quote.review_flag_by_name ? ` · la marcó ${quote.review_flag_by_name}` : ''}${quote.review_flag_note ? ` · ${quote.review_flag_note}` : ''}`;
  const toggleReview = async (quote) => {
    if (reviewingId) return;
    const clear = Boolean(quote.review_flag_at);
    if (clear && !canClearReview(quote)) { setError('Solo Admin o quien la marcó puede quitar la marca'); return; }
    let note = '';
    if (clear) {
      if (!window.confirm(`¿Quitar la marca «Para revisar» de la cotización #${quote.id}?`)) return;
    } else {
      note = window.prompt(`Marcar la cotización #${quote.id} para que Admin la revise.\n\n¿Qué pasa con ella? (opcional)`, '');
      if (note === null) return;
    }
    setReviewingId(quote.id);
    try {
      const out = await apiRequest(`/api/quotes/${quote.id}/review-flag`, { method: 'POST', token, body: JSON.stringify(clear ? { clear: true } : { note }) });
      setQuotes((prev) => prev.map((q) => (q.id === quote.id ? { ...q, review_flag_at: out.review_flag_at, review_flag_note: out.review_flag_note, review_flag_by: out.review_flag_by, review_flag_by_name: out.review_flag_by_name } : q)));
    } catch (err) {
      setError(err.message || 'No se pudo marcar la cotización');
    } finally {
      setReviewingId(null);
    }
  };
  const canFlagWrongNumber = (quote) => canMutateQuotes && isSiteQuote(quote) && quote?.user_id != null && quote?.status === 'Cotizado'
    && quote?.phone_status !== 'confirmado' && quote?.phone_status !== 'equivocado';
  const canUndoWrongNumber = (quote) => isAdmin && quote?.phone_status === 'equivocado';
  const flagWrongNumber = async (quote, undo = false) => {
    if (flaggingId) return;
    const ask = undo
      ? `¿Quitar la marca de número equivocado de la cotización #${quote.id}?`
      : `¿Marcar la cotización #${quote.id} como número equivocado?\n\nÚsalo cuando la persona de ese número dice que no hizo el pedido. Recuperas tu turno.`;
    if (!window.confirm(ask)) return;
    setFlaggingId(quote.id);
    try {
      const out = await apiRequest(`/api/quotes/${quote.id}/wrong-number`, { method: 'POST', token, body: JSON.stringify(undo ? { undo: true } : {}) });
      setQuotes((prev) => prev.map((q) => (q.id === quote.id ? { ...q, phone_status: out.phone_status } : q)));
    } catch (err) {
      setError(err.message || 'No se pudo marcar el pedido');
    } finally {
      setFlaggingId(null);
    }
  };
  const siteTag = (quote) => {
    if (!isSiteQuote(quote)) return null;
    if (isUnclaimedSiteQuote(quote)) return { kind: 'free', text: 'Sitio web · sin vendedor' };
    if (quote.status !== 'Cotizado') return { kind: 'plain', text: 'Sitio web' };
    return { kind: 'mine', text: isLeader ? 'Sitio web · asignada' : 'Sitio web · asignada a ti' };
  };
  const waitingText = (quote) => {
    const minutes = Math.floor((Date.now() - new Date(quote.created_at).getTime()) / 60000);
    if (!Number.isFinite(minutes) || minutes < 0) return '';
    if (minutes < 1) return 'recién llegó';
    if (minutes < 60) return `hace ${minutes} min`;
    if (minutes < 60 * 48) return `hace ${Math.floor(minutes / 60)} h`;
    return `hace ${Math.floor(minutes / 1440)} días`;
  };
  const [claimingId, setClaimingId] = useState(null);
  const [flaggingId, setFlaggingId] = useState(null);
  const [reviewingId, setReviewingId] = useState(null);
  const claimSiteQuote = async (quote) => {
    if (claimingId) return;
    setClaimingId(quote.id);
    try {
      const claimed = await apiRequest(`/api/quotes/${quote.id}/claim`, { method: 'POST', token });
      setQuotes((prev) => prev.map((q) => (q.id === quote.id ? { ...q, user_id: claimed.user_id, vendor: claimed.vendor } : q)));
    } catch (err) {
      setError(err.message || 'No se pudo tomar la cotización');
    } finally {
      setClaimingId(null);
    }
  };

  const openEditModal = (quote) => {
    const quoteVendor = String(quote.vendor || '').trim().toLowerCase();
    const matchedSeller = salesUsers.find((seller) => {
      const byDisplay = String(seller.display_name || '').trim().toLowerCase();
      const byEmailUser = String(seller.email || '').split('@')[0].trim().toLowerCase();
      return quoteVendor && (quoteVendor === byDisplay || quoteVendor === byEmailUser);
    });
    const draft = {
      id: quote.id,
      customer_name: quote.customer_name || '',
      customer_phone: quote.customer_phone || '',
      vendor: quote.vendor || '',
      seller_user_id: matchedSeller ? String(matchedSeller.id) : '',
      department: quote.department || '',
      provincia: quote.provincia || '',
      shipping_notes: quote.shipping_notes || '',
      alternative_name: quote.alternative_name || '',
      alternative_phone: quote.alternative_phone || '',
      store_location: quote.store_location || '',
      venta_type: quote.venta_type || 'sf',
      discount_percent: Number(quote.discount_percent || 0),
      subtotal: Number(quote.subtotal || 0),
      total: Number(quote.total || 0),
      status: quote.status || 'Cotizado',
      gift_sku: String(quote.gift_sku || '').trim().toUpperCase(),
      // Regalo de la venta, editable: sirve para corregir una cantidad mal
      // cargada. Solo viaja al guardar si alguien lo tocó (giftTouched).
      gift_items: (Array.isArray(quote.gift_items) && quote.gift_items.length > 0
        ? quote.gift_items
        : (quote.gift_sku ? [{ sku: quote.gift_sku, qty: quote.gift_qty, name: quote.gift_name }] : []))
        .map((item) => ({
          sku: String(item?.sku || '').trim().toUpperCase(),
          qty: Math.max(1, Number.parseInt(item?.qty, 10) || 1),
          name: String(item?.name || '').trim()
        }))
        .filter((item) => item.sku),
      giftTouched: false,
      gift_qty: Math.max(1, Number.parseInt(quote.gift_qty, 10) || 1),
      gift_name: String(quote.gift_name || '').trim(),
      delivery_fee_bs: quote.delivery_fee_bs !== null && quote.delivery_fee_bs !== undefined
        ? Number(quote.delivery_fee_bs)
        : null,
      delivery_label: quote.delivery_label || null,
      delivery_gps: quote.delivery_gps || null,
      // El snapshot de promos viaja al borrador: la promo de accesorios
      // estampada participa del recálculo del total durante la edición.
      promos: Array.isArray(quote.promos) ? quote.promos : null,
      line_items: Array.isArray(quote.line_items) ? quote.line_items : []
    };

    const normalizedRows = (Array.isArray(draft.line_items) ? draft.line_items : [])
      .filter((row) => row && typeof row === 'object')
      .map((row) => {
        const sku = String(row.sku || '').toUpperCase();
        const product = availableProducts.find((item) => item.sku === sku);
        const rowIsCombo = Boolean(row.isCombo) || isComboSku(sku);
        const qty = Number.parseInt(row.qty, 10);
        const safeQty = Number.isInteger(qty) && qty > 0 ? qty : 1;
        const fallbackUnit = Number(
          draft.venta_type === 'cf'
            ? (product?.cf ?? product?.sf ?? 0)
            : (product?.sf ?? product?.cf ?? 0)
        );
        const existingUnit = Number(row.unitPrice ?? row.unit_price);
        const unitPrice = Number.isFinite(existingUnit) && existingUnit >= 0 ? existingUnit : fallbackUnit;
        return {
          ...row,
          sku: product?.sku || sku,
          displayName: product?.name || row.displayName || row.skuDisplay || sku || 'Producto',
          qty: safeQty,
          unitPrice,
          lineTotal: unitPrice * safeQty,
          // Los combos conservan sus componentes (y colores elegidos) al editar.
          isCombo: rowIsCombo,
          comboItems: rowIsCombo && Array.isArray(row.comboItems) ? row.comboItems : []
        };
      });

    const finalRows = normalizedRows.length > 0
      ? normalizedRows
      : [createDefaultEditRow(availableProducts[0]?.sku, draft.venta_type || 'sf')];
    const { subtotal, total, discount_bs } = recalcEditTotals(finalRows, draft.discount_percent, draft.delivery_fee_bs || 0, draft);
    setEditingQuote({
      ...draft,
      line_items: finalRows,
      subtotal,
      total,
      discount_bs
    });
  };

  const closeEditModal = () => {
    if (savingEdit) return;
    setEditingQuote(null);
  };

  const onEditField = (field, value) => {
    if (field === 'discount_percent') {
      onEditDiscountPercent(value);
      return;
    }
    if (field === 'venta_type') {
      setEditingQuote((prev) => {
        if (!prev) return prev;
        const nextType = value || 'sf';
        const nextRows = (Array.isArray(prev.line_items) ? prev.line_items : []).map((row) => {
          const product = availableProducts.find((item) => item.sku === row.sku);
          const fallbackUnit = Number(
            nextType === 'cf'
              ? (product?.cf ?? product?.sf ?? 0)
              : (product?.sf ?? product?.cf ?? 0)
          );
          const qty = Number.parseInt(row.qty, 10);
          const safeQty = Number.isInteger(qty) && qty > 0 ? qty : 1;
          return {
            ...row,
            unitPrice: fallbackUnit,
            lineTotal: fallbackUnit * safeQty
          };
        });
        const { subtotal, total, discount_bs } = recalcEditTotals(nextRows, prev.discount_percent);
        return {
          ...prev,
          venta_type: nextType,
          line_items: nextRows,
          subtotal,
          total,
          discount_bs
        };
      });
      return;
    }
    setEditingQuote((prev) => (prev ? { ...prev, [field]: value } : prev));
  };

  const submitEdit = async () => {
    if (!editingQuote) return;
    if (!Array.isArray(productCatalog) || productCatalog.length === 0) {
      toast.error('Aún no se cargó el catálogo de productos. Intenta nuevamente en unos segundos.');
      return;
    }
    if (!editingQuote.customer_name.trim() || !editingQuote.customer_phone.trim() || !editingQuote.store_location.trim()) {
      toast.error('Completa cliente, teléfono y almacén para guardar los cambios.');
      return;
    }
    setSavingEdit(true);
    try {
      const payload = {
        customer_name: editingQuote.customer_name.trim(),
        customer_phone: editingQuote.customer_phone.trim(),
        vendor: editingQuote.vendor ? editingQuote.vendor.trim() : null,
        department: editingQuote.department ? editingQuote.department.trim() : null,
        provincia: editingQuote.provincia ? editingQuote.provincia.trim() : null,
        shipping_notes: editingQuote.shipping_notes ? editingQuote.shipping_notes.trim() : null,
        alternative_name: editingQuote.alternative_name ? editingQuote.alternative_name.trim() : null,
        alternative_phone: editingQuote.alternative_phone ? editingQuote.alternative_phone.trim() : null,
        store_location: editingQuote.store_location,
        // Solo líderes reasignan; para vendedores el campo no viaja (el 403 al editar lo propio venía de aquí).
        seller_user_id: isAdmin && editingQuote.seller_user_id ? Number(editingQuote.seller_user_id) : null,
        venta_type: editingQuote.venta_type || 'sf',
        discount_percent: Number(editingQuote.discount_percent || 0),
        // El regalo solo viaja si se corrigió en este formulario. Si nadie lo
        // tocó, el servidor lo conserva tal cual (regalos históricos).
        ...(editingQuote.giftTouched
          ? { gift_items: (editingQuote.gift_items || []).map((item) => ({ sku: item.sku, qty: item.qty })) }
          : {}),
        rows: (Array.isArray(editingQuote.line_items) ? editingQuote.line_items : []).map((row) => ({
          sku: String(row.sku || '').toUpperCase(),
          qty: Number.parseInt(row.qty, 10) || 1,
          unitPrice: Number(row.unitPrice || 0),
          lineTotal: Number(row.lineTotal || 0),
          displayName: row.displayName || row.skuDisplay || row.sku,
          isCombo: Boolean(row.isCombo) || isComboSku(row.sku),
          comboItems: Array.isArray(row.comboItems)
            ? row.comboItems.map((comboItem) => ({
              sku: String(comboItem?.sku || '').toUpperCase(),
              quantity: Number.parseInt(comboItem?.quantity, 10) || 1
            }))
            : []
        })),
        subtotal: Number(editingQuote.subtotal || 0),
        total: Number(editingQuote.total || 0),
        status: editingQuote.status || 'Cotizado',
        // Envío local: viaja siempre para que el total (que lo incluye) y el
        // cargo guardado se mantengan consistentes tras la edición.
        delivery_fee_bs: editingQuote.delivery_fee_bs !== null && editingQuote.delivery_fee_bs !== undefined
          ? Number(editingQuote.delivery_fee_bs)
          : null,
        delivery_label: editingQuote.delivery_label || null,
        delivery_gps: editingQuote.delivery_gps || null
      };
      const editPath = `/api/quotes/${editingQuote.id}`;
      // El servidor recalcula la promo de accesorios del snapshot con las
      // líneas nuevas; espejamos ese cálculo localmente para que el PDF
      // descargado justo después de editar ya salga cuadrado.
      const localPromos = (() => {
        // Sello de campaña: mismo ajuste que hace el servidor al editar.
        const stamped = Array.isArray(editingQuote.promos)
          ? syncCampaignStamp(editingQuote.promos, { subtotal: payload.subtotal, total: payload.total, deliveryFee: payload.delivery_fee_bs || 0 })
          : editingQuote.promos;
        if (!accessoryPromoOf(editingQuote)) return stamped;
        const accSubtotal = accessoriesSubtotalOf(payload.rows);
        return stamped.map((p) => (
          p?.tool === 'descuento_accesorios'
            ? {
                ...p,
                accessories_subtotal: Math.round(accSubtotal * 100) / 100,
                discount_bs: Math.round(accSubtotal * Number(p.discount_percent || 0)) / 100
              }
            : p
        ));
      })();
      const applyLocalEdit = () => {
        setQuotes((prev) => prev.map((quote) => (
          quote.id === editingQuote.id
            ? {
                ...quote,
                ...(Array.isArray(localPromos) ? { promos: localPromos } : {}),
                customer_name: payload.customer_name,
                customer_phone: payload.customer_phone,
                vendor: payload.vendor,
                department: payload.department,
                provincia: payload.provincia,
                shipping_notes: payload.shipping_notes,
                alternative_name: payload.alternative_name,
                alternative_phone: payload.alternative_phone,
                store_location: payload.store_location,
                venta_type: payload.venta_type,
                discount_percent: payload.discount_percent,
                line_items: payload.rows,
                subtotal: payload.subtotal,
                total: payload.total,
                status: payload.status
              }
            : quote
        )));
      };

      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (isOffline) {
        enqueueWrite({
          label: `Editar cotización #${editingQuote.id}`,
          path: editPath,
          options: {
            method: 'PUT',
            token,
            body: payload,
            retries: 0
          },
          meta: {
            quoteId: editingQuote.id,
            customerName: payload.customer_name
          }
        });
        applyLocalEdit();
        setEditingQuote(null);
        if (typeof onStatusUpdated === 'function') onStatusUpdated();
        toast.info('Sin conexión: edición guardada en cola y se sincronizará automáticamente.');
        return;
      }

      await apiRequest(editPath, {
        method: 'PUT',
        token,
        body: payload
      });

      applyLocalEdit();
      setEditingQuote(null);
      if (typeof onStatusUpdated === 'function') onStatusUpdated();
      toast.success('Cotización actualizada correctamente');
    } catch (err) {
      if (isWriteIntentError(err)) {
        const payload = {
          customer_name: editingQuote.customer_name.trim(),
          customer_phone: editingQuote.customer_phone.trim(),
          vendor: editingQuote.vendor ? editingQuote.vendor.trim() : null,
          department: editingQuote.department ? editingQuote.department.trim() : null,
          provincia: editingQuote.provincia ? editingQuote.provincia.trim() : null,
          shipping_notes: editingQuote.shipping_notes ? editingQuote.shipping_notes.trim() : null,
          alternative_name: editingQuote.alternative_name ? editingQuote.alternative_name.trim() : null,
          alternative_phone: editingQuote.alternative_phone ? editingQuote.alternative_phone.trim() : null,
          store_location: editingQuote.store_location,
          // Solo líderes reasignan; para vendedores el campo no viaja (el 403 al editar lo propio venía de aquí).
          seller_user_id: isAdmin && editingQuote.seller_user_id ? Number(editingQuote.seller_user_id) : null,
          venta_type: editingQuote.venta_type || 'sf',
          discount_percent: Number(editingQuote.discount_percent || 0),
          rows: (Array.isArray(editingQuote.line_items) ? editingQuote.line_items : []).map((row) => ({
            sku: String(row.sku || '').toUpperCase(),
            qty: Number.parseInt(row.qty, 10) || 1,
            unitPrice: Number(row.unitPrice || 0),
            lineTotal: Number(row.lineTotal || 0),
            displayName: row.displayName || row.skuDisplay || row.sku,
            isCombo: Boolean(row.isCombo) || isComboSku(row.sku),
            comboItems: Array.isArray(row.comboItems)
              ? row.comboItems.map((comboItem) => ({
                sku: String(comboItem?.sku || '').toUpperCase(),
                quantity: Number.parseInt(comboItem?.quantity, 10) || 1
              }))
              : []
          })),
          subtotal: Number(editingQuote.subtotal || 0),
          total: Number(editingQuote.total || 0),
          status: editingQuote.status || 'Cotizado'
        };
        enqueueWrite({
          label: `Editar cotización #${editingQuote.id}`,
          path: `/api/quotes/${editingQuote.id}`,
          options: {
            method: 'PUT',
            token,
            body: payload,
            retries: 0
          },
          meta: {
            quoteId: editingQuote.id,
            customerName: payload.customer_name
          }
        });
        setQuotes((prev) => prev.map((quote) => (
          quote.id === editingQuote.id
            ? {
                ...quote,
                customer_name: payload.customer_name,
                customer_phone: payload.customer_phone,
                vendor: payload.vendor,
                department: payload.department,
                provincia: payload.provincia,
                shipping_notes: payload.shipping_notes,
                alternative_name: payload.alternative_name,
                alternative_phone: payload.alternative_phone,
                store_location: payload.store_location,
                venta_type: payload.venta_type,
                discount_percent: payload.discount_percent,
                line_items: payload.rows,
                subtotal: payload.subtotal,
                total: payload.total,
                status: payload.status
              }
            : quote
        )));
        setEditingQuote(null);
        if (typeof onStatusUpdated === 'function') onStatusUpdated();
        toast.info('Conexión inestable: edición guardada en cola y se enviará automáticamente.');
        return;
      }
      toast.error('Error: ' + err.message);
      console.error(err);
    } finally {
      setSavingEdit(false);
    }
  };

  const deleteQuote = async (quote) => {
    if (!isAdmin || !canMutateQuotes || deletingId) return;
    const confirmDelete = window.confirm(`¿Eliminar la cotización #${quote.id}? Esta acción no se puede deshacer.`);
    if (!confirmDelete) return;
    setDeletingId(quote.id);
    try {
      const deletePath = `/api/quotes/${quote.id}`;
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (isOffline) {
        enqueueWrite({
          label: `Eliminar cotización #${quote.id}`,
          path: deletePath,
          options: {
            method: 'DELETE',
            token,
            retries: 0
          },
          meta: {
            quoteId: quote.id,
            customerName: quote.customer_name || ''
          }
        });
        setQuotes((prev) => prev.filter((q) => q.id !== quote.id));
        if (typeof onStatusUpdated === 'function') onStatusUpdated();
        toast.info(`Sin conexión: eliminación #${quote.id} quedó en cola.`);
        return;
      }

      await apiRequest(`/api/quotes/${quote.id}`, {
        method: 'DELETE',
        token
      });
      setQuotes((prev) => prev.filter((q) => q.id !== quote.id));
      if (typeof onStatusUpdated === 'function') onStatusUpdated();
      toast.success(`Cotización #${quote.id} eliminada`);
    } catch (err) {
      if (isWriteIntentError(err)) {
        enqueueWrite({
          label: `Eliminar cotización #${quote.id}`,
          path: `/api/quotes/${quote.id}`,
          options: {
            method: 'DELETE',
            token,
            retries: 0
          },
          meta: {
            quoteId: quote.id,
            customerName: quote.customer_name || ''
          }
        });
        setQuotes((prev) => prev.filter((q) => q.id !== quote.id));
        if (typeof onStatusUpdated === 'function') onStatusUpdated();
        toast.info(`Conexión inestable: eliminación #${quote.id} quedó en cola.`);
        return;
      }
      toast.error('Error: ' + err.message);
      console.error(err);
    } finally {
      setDeletingId(null);
    }
  };

  const toggleActionsMenu = (quoteId) => {
    setOpenActionsMenuId((prev) => (prev === quoteId ? null : quoteId));
  };

  if (loading) return <div style={{ textAlign: 'center', padding: '50px', color: '#78716c' }}>Cargando historial...</div>;
  if (error) return <div style={{ color: '#dc2626', textAlign: 'center', padding: '50px' }}>Error: {error}</div>;

  const totalQuotes = filteredQuotes.length;
  const totalPages = Math.ceil(totalQuotes / quotesPerPage);
  const startIndex = (currentPage - 1) * quotesPerPage;
  const endIndex = Math.min(startIndex + quotesPerPage, totalQuotes);
  const currentQuotes = filteredQuotes.slice(startIndex, endIndex);

  const goToPage = (page) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  };

  const formatHistoryDate = (value) => {
    if (!value) return '—';
    try {
      return new Date(value).toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short', hour12: false });
    } catch {
      return '—';
    }
  };

  const isLeader = canViewGlobalHistory;
  // Auditoría solo para Admin: quién creó la cotización estando logueado
  // (aunque la venta esté asignada a otro) y quién la editó por última vez.
  const auditText = (quote) => {
    if (!isAdmin || quote.created_by_name === undefined) return null;
    // Las cotizaciones anteriores al registro de autor no tienen nada que
    // mostrar: sin línea, en vez de «sin registro» en cada fila.
    const parts = [];
    if (quote.created_by_name) parts.push(`Creó: ${quote.created_by_name}`);
    // Pedido que armó el cliente en el sitio: no hay usuario que la creara.
    else if (quote.created_on_site) parts.push('Creó: Sitio web');
    if (quote.updated_by_name) parts.push(`Editó: ${quote.updated_by_name}${quote.updated_by_at ? ` · ${formatHistoryDate(quote.updated_by_at)}` : ''}`);
    return parts.length ? parts.join(' · ') : null;
  };

  if (!canViewHistory && !canViewGlobalHistory) {
    return (
      <div className="container">
        <div className="card" style={{ textAlign: 'center', color: '#dc2626' }}>
          No tienes acceso al historial.
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      {/* Filter Bar */}
      <div className="filter-bar">
        <ScopedSearch term={searchTerm} scope={searchScope} onTerm={setSearchTerm} onScope={setSearchScope} />

        <select
          className="filter-select"
          value={vendorFilter}
          onChange={(e) => setVendorFilter(e.target.value)}
        >
          <option value="">Todos los vendedores</option>
          {vendorOptions.map((vendorName) => (
            <option key={vendorName} value={vendorName}>
              {vendorName}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">Todos los estados</option>
          <option value="Cotizado">Cotizado</option>
          <option value="Confirmado">Confirmado</option>
          <option value="Pagado">Pagado</option>
          <option value="Embalado">Embalado</option>
          <option value="Enviado">Enviado</option>
        </select>

        <select className="filter-select" value={originFilter} onChange={(e) => setOriginFilter(e.target.value)} aria-label="Origen">
          {ORIGIN_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
        <DateRange from={dateFrom} to={dateTo} onFrom={setDateFrom} onTo={setDateTo} />

        <button
          className="btn btn-danger"
          onClick={clearFilters}
        >
          Limpiar filtros
        </button>
        <button
          type="button"
          className={`btn history-review-filter ${reviewOnly ? 'is-on' : ''}`}
          aria-pressed={reviewOnly}
          onClick={() => setReviewOnly((v) => !v)}
          title="Ver solo las cotizaciones marcadas para revisar"
        >
          🚩 Para revisar{reviewCount > 0 ? ` (${reviewCount})` : ''}
        </button>
      </div>
      <FilterChips chips={filterChips} shown={filteredQuotes.length} total={quotes.length} onRemove={removeFilter} onClear={clearFilters} />

      {totalQuotes === 0 ? (
        <p style={{ textAlign: 'center', color: '#78716c' }}>
          No hay cotizaciones que coincidan con los filtros.
        </p>
      ) : (
        <>
          {isMobile ? (
            <div className="mobile-cards-list">
              {currentQuotes.map((quote) => (
                <div key={quote.id} className={`mobile-card ${quote.review_flag_at ? 'is-review' : ''}`}>
                  <div className="mobile-card-header">
                    <span className="mobile-card-id">#{quote.id}</span>
                    <div style={{ display: 'grid', justifyItems: 'end', gap: '2px' }}>
                      <span className="mobile-card-total">{Number(quote.total).toFixed(2)} Bs</span>
                      {quote.payment_method === 'Mixto' && canEditPaymentForStatus(quote.status) ? (
                        <button
                          type="button"
                          onClick={() => updatePaymentMethod(quote, 'Mixto', { forcePrompt: true })}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            padding: 0,
                            margin: 0,
                            color: '#2563eb',
                            fontSize: '0.75rem',
                            textDecoration: 'underline',
                            cursor: 'pointer'
                          }}
                        >
                          {formatPaymentDetail(quote)}
                        </button>
                      ) : (
                        <span style={{ fontSize: '0.75rem', color: '#2563eb' }}>{formatPaymentDetail(quote)}</span>
                      )}
                    </div>
                  </div>

                  <div className="mobile-card-body">
                    <div className="mobile-card-row">
                      <span className="mobile-card-label">Cliente</span>
                      <span>
                        {quote.customer_name || '—'}
                        {siteTag(quote) && <span className={`history-site-tag is-${siteTag(quote).kind}`}>{siteTag(quote).text}{isSitePending(quote) ? ` · ${waitingText(quote)}` : ''}</span>}
                        {phoneTag(quote) && <span className={`history-site-tag is-${phoneTag(quote).kind}`} title={phoneTag(quote).title}>{phoneTag(quote).text}</span>}
                        {quote.review_flag_at && <span className="history-site-tag is-review" title={reviewTitle(quote)}>🚩 Para revisar{quote.review_flag_note ? ` · ${quote.review_flag_note}` : ''}</span>}
                      </span>
                    </div>
                    <div className="mobile-card-row">
                      <span className="mobile-card-label">Teléfono</span>
                      {quote.customer_phone ? (
                        <a
                          href={`https://wa.me/${quote.customer_phone}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: '#25D366', textDecoration: 'none', fontWeight: '600' }}
                        >
                          {quote.customer_phone}
                        </a>
                      ) : (
                        <span>—</span>
                      )}
                    </div>
                    {isLeader && (
                      <div className="mobile-card-row">
                        <span className="mobile-card-label">Vendedor</span>
                        <span>{quote.vendor || '—'}</span>
                      </div>
                    )}
                    {auditText(quote) && (
                      <div className="mobile-card-row">
                        <span className="mobile-card-label">Registro</span>
                        <span className="history-audit">{auditText(quote)}</span>
                      </div>
                    )}
                    <div className="mobile-card-row">
                      <span className="mobile-card-label">Fecha</span>
                      <span>{formatHistoryDate(quote.created_at)}</span>
                    </div>
                  </div>

                  <div className="mobile-card-actions">
                    <select
                      className="mobile-select"
                      value={quote.status}
                      onChange={(e) => updateStatus(quote.id, e.target.value)}
                    >
                      <option value="Cotizado">Cotizado</option>
                      <option value="Confirmado">Confirmado</option>
                      <option value="Pagado">Pagado</option>
                      <option value="Embalado">Embalado</option>
                      <option value="Enviado">Enviado</option>
                    </select>
                    <select
                      className="mobile-select"
                      value={getPaymentSelectValue(quote)}
                      onChange={(e) => updatePaymentMethod(
                        quote,
                        e.target.value,
                        { forcePrompt: e.target.value === 'Mixto' }
                      )}
                      disabled={!canEditPaymentForStatus(quote.status)}
                      style={paymentMethodSelectStyle(quote.payment_method || '', !canEditPaymentForStatus(quote.status))}
                    >
                      {PAYMENT_METHOD_OPTIONS.map((option) => (
                        <option key={option.value || 'none'} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                    {canMutateQuotes && isUnclaimedSiteQuote(quote) && (
                      <button
                        type="button"
                        className="btn history-take-btn"
                        disabled={claimingId === quote.id}
                        onClick={() => claimSiteQuote(quote)}
                      >
                        {claimingId === quote.id ? 'Tomando…' : '🙋 Tomar cotización'}
                      </button>
                    )}
                    <button
                      className="btn btn-secondary"
                      onClick={() => regeneratePDF(quote)}
                    >
                      Ver PDF
                    </button>
                    {canMutateQuotes && (
                      <div className="quote-actions-menu" ref={openActionsMenuId === quote.id ? actionsMenuRef : null}>
                        <button
                          className="quote-actions-toggle"
                          type="button"
                          onClick={() => toggleActionsMenu(quote.id)}
                        >
                          <span aria-hidden="true" style={{ fontSize: '0.95rem' }}>⋯</span>
                          <span>Más</span>
                        </button>
                        {openActionsMenuId === quote.id && (
                          <div className="quote-actions-list">
                            <button
                              type="button"
                              className="quote-actions-item quote-actions-item--edit"
                              onClick={() => {
                                setOpenActionsMenuId(null);
                                openEditModal(quote);
                              }}
                            >
                              <span aria-hidden="true">✏️</span>
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              className="quote-actions-item"
                              disabled={reviewingId === quote.id}
                              onClick={() => { setOpenActionsMenuId(null); toggleReview(quote); }}
                            >
                              <span aria-hidden="true">🚩</span>
                              <span>{quote.review_flag_at ? 'Quitar «para revisar»' : 'Marcar para revisar'}</span>
                            </button>
                            {(canFlagWrongNumber(quote) || canUndoWrongNumber(quote)) && (
                              <button
                                type="button"
                                className="quote-actions-item"
                                disabled={flaggingId === quote.id}
                                onClick={() => { setOpenActionsMenuId(null); flagWrongNumber(quote, canUndoWrongNumber(quote)); }}
                              >
                                <span aria-hidden="true">📵</span>
                                <span>{canUndoWrongNumber(quote) ? 'Quitar «número equivocado»' : 'Número equivocado'}</span>
                              </button>
                            )}
                            {isAdmin && <button
                              type="button"
                              className="quote-actions-item quote-actions-item--delete"
                              disabled={deletingId === quote.id}
                              onClick={() => {
                                setOpenActionsMenuId(null);
                                deleteQuote(quote);
                              }}
                            >
                              <span aria-hidden="true">{deletingId === quote.id ? '⏳' : '🗑️'}</span>
                              <span>{deletingId === quote.id ? 'Eliminando...' : 'Eliminar'}</span>
                            </button>}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="history-table-wrap">
              <table className="history-table">
                <colgroup>
                  <col style={{ width: '5%' }} />
                  <col style={{ width: isLeader ? '14%' : '19%' }} />
                  <col style={{ width: isLeader ? '11%' : '13%' }} />
                  {isLeader && <col style={{ width: '10%' }} />}
                  <col style={{ width: isLeader ? '13%' : '16%' }} />
                  <col style={{ width: isLeader ? '11%' : '13%' }} />
                  <col style={{ width: isLeader ? '11%' : '11%' }} />
                  <col style={{ width: isLeader ? '25%' : '23%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="history-th center">ID</th>
                    <th className="history-th center">Cliente</th>
                    <th className="history-th center">WhatsApp</th>
                    {isLeader && <th className="history-th center">Vendedor</th>}
                    <th className="history-th center">Total</th>
                    <th className="history-th center">Estado</th>
                    <th className="history-th center">Fecha</th>
                    <th className="history-th center">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {currentQuotes.map(quote => (
                    <tr key={quote.id} className={`history-row ${isSitePending(quote) ? 'is-site-pending' : ''} ${quote.review_flag_at ? 'is-review' : ''}`}>
                      <td className="history-td center nowrap">{quote.id}</td>
                      <td className="history-td center" title={quote.customer_name || '—'}>
                        <span className="history-cell-truncate">{quote.customer_name || '—'}</span>
                        {siteTag(quote) && <span className={`history-site-tag is-${siteTag(quote).kind}`}>{siteTag(quote).text}</span>}
                        {phoneTag(quote) && <span className={`history-site-tag is-${phoneTag(quote).kind}`} title={phoneTag(quote).title}>{phoneTag(quote).text}</span>}
                        {quote.review_flag_at && <span className="history-site-tag is-review" title={reviewTitle(quote)}>🚩 Para revisar{quote.review_flag_note ? ` · ${quote.review_flag_note}` : ''}</span>}
                      </td>
                      <td className="history-td center nowrap">
                        {quote.customer_phone ? (
                          <a
                            href={`https://wa.me/${quote.customer_phone}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="history-phone-link"
                          >
                            {quote.customer_phone}
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                      {isLeader && (
                        <td className="history-td center" title={auditText(quote) ? `${quote.vendor || '—'} · ${auditText(quote)}` : (quote.vendor || '—')}>
                          <span className="history-cell-truncate">{quote.vendor || '—'}</span>
                          {auditText(quote) && (
                            <small className={`history-audit ${(quote.created_by_name || (quote.created_on_site ? 'Sitio web' : '')) && (quote.created_by_name || 'Sitio web') !== quote.vendor ? 'is-different' : ''}`}>
                              {auditText(quote)}
                            </small>
                          )}
                        </td>
                      )}
                      <td className="history-td center" style={{ fontWeight: '600' }}>
                        <div style={{ display: 'grid', gap: '4px', justifyItems: 'center' }}>
                          <span className="nowrap">{Number(quote.total).toFixed(2)} Bs</span>
                          <button
                            type="button"
                            disabled={!canEditPaymentForStatus(quote.status)}
                            onClick={() => openPaymentMethodChooser(quote)}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              padding: 0,
                              margin: 0,
                              fontSize: '0.72rem',
                              color: canEditPaymentForStatus(quote.status) ? '#2563eb' : '#a8a29e',
                              fontWeight: 600,
                              textDecoration: canEditPaymentForStatus(quote.status) ? 'underline' : 'none',
                              cursor: canEditPaymentForStatus(quote.status) ? 'pointer' : 'not-allowed'
                            }}
                            title={canEditPaymentForStatus(quote.status)
                              ? 'Haz click para cambiar el método de pago'
                              : `Disponible cuando el estado sea ${PAYMENT_ALLOWED_STATUSES.join(', ')}`}
                          >
                            {formatPaymentDetail(quote)}
                          </button>
                          {paymentMenuQuoteId === quote.id && (
                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '2px' }}>
                              <select
                                value={getPaymentSelectValue(quote)}
                                onChange={(e) => applyPaymentMethodFromMenu(quote, e.target.value)}
                                className="history-status-select"
                                style={{
                                  minHeight: '30px',
                                  padding: '4px 8px',
                                  fontSize: '0.72rem',
                                  ...paymentMethodSelectStyle(quote.payment_method || '')
                                }}
                              >
                                {PAYMENT_METHOD_OPTIONS.map((option) => (
                                  <option key={`${quote.id}-${option.value || 'none'}`} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="btn"
                                onClick={() => setPaymentMenuQuoteId(null)}
                                style={{
                                  minHeight: '30px',
                                  padding: '4px 8px',
                                  fontSize: '0.72rem',
                                  background: '#e7e0d8',
                                  color: '#292524',
                                  border: '1px solid #d9d0c5'
                                }}
                              >
                                Cerrar
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="history-td center">
                        <select
                          value={quote.status}
                          onChange={(e) => updateStatus(quote.id, e.target.value)}
                          className="history-status-select"
                          style={{
                            background: 
                              quote.status === 'Enviado' ? '#047857' :
                              quote.status === 'Embalado' ? '#8b5cf6' :
                              quote.status === 'Pagado' ? '#3b82f6' :
                              quote.status === 'Confirmado' ? '#f59e0b' :
                              '#a8a29e',
                            color: 'white',
                            cursor: 'pointer'
                          }}
                        >
                          <option value="Cotizado">Cotizado</option>
                          <option value="Confirmado">Confirmado</option>
                          <option value="Pagado">Pagado</option>
                          <option value="Embalado">Embalado</option>
                          <option value="Enviado">Enviado</option>
                        </select>
                      </td>
                      <td className="history-td center history-td-date">
                        {formatHistoryDate(quote.created_at)}
                        {isSitePending(quote) && <small className="history-site-wait">{waitingText(quote)}</small>}
                      </td>
                      <td className="history-td center">
                        <div className="history-actions-wrap">
                          {canMutateQuotes && isUnclaimedSiteQuote(quote) && (
                            <button
                              type="button"
                              className="btn history-take-btn"
                              disabled={claimingId === quote.id}
                              onClick={() => claimSiteQuote(quote)}
                              title="Asignarte esta cotización del sitio"
                            >
                              {claimingId === quote.id ? 'Tomando…' : '🙋 Tomar'}
                            </button>
                          )}
                          <button
                            onClick={() => regeneratePDF(quote)}
                            className="btn history-pdf-btn"
                          >
                            PDF
                          </button>
                          {canQuote && !isUnclaimedSiteQuote(quote) && (
                            <button
                              type="button"
                              onClick={() => repeatQuote(quote)}
                              className="btn history-pdf-btn history-repeat-btn"
                              title="Abrir Cotizar con el mismo cliente y los mismos productos"
                            >
                              ↻ Repetir
                            </button>
                          )}
                          {canMutateQuotes && (
                            <button
                              type="button"
                              className={`history-icon-btn ${quote.review_flag_at ? 'is-review-on' : ''}`}
                              disabled={reviewingId === quote.id}
                              onClick={() => toggleReview(quote)}
                              title={quote.review_flag_at ? reviewTitle(quote) : 'Marcar para que Admin la revise'}
                              aria-label={`${quote.review_flag_at ? 'Quitar para revisar de' : 'Marcar para revisar'} cotización ${quote.id}`}
                              aria-pressed={Boolean(quote.review_flag_at)}
                            >
                              <span aria-hidden="true">🚩</span>
                            </button>
                          )}
                          {(canFlagWrongNumber(quote) || canUndoWrongNumber(quote)) && (
                            <button
                              type="button"
                              className="history-icon-btn"
                              disabled={flaggingId === quote.id}
                              onClick={() => flagWrongNumber(quote, canUndoWrongNumber(quote))}
                              title={canUndoWrongNumber(quote) ? 'Quitar la marca de número equivocado' : 'Número equivocado: la persona dice que no hizo el pedido'}
                              aria-label={`${canUndoWrongNumber(quote) ? 'Quitar número equivocado de' : 'Número equivocado en'} cotización ${quote.id}`}
                            >
                              <span aria-hidden="true">{canUndoWrongNumber(quote) ? '↩️' : '📵'}</span>
                            </button>
                          )}
                          {canMutateQuotes && (
                            <>
                              <button type="button" className="history-icon-btn" onClick={() => openEditModal(quote)} title="Editar" aria-label={`Editar cotización ${quote.id}`}>
                                <span aria-hidden="true">✏️</span>
                              </button>
                              {isAdmin && <button type="button" className="history-icon-btn is-delete" disabled={deletingId === quote.id} onClick={() => deleteQuote(quote)} title="Eliminar" aria-label={`Eliminar cotización ${quote.id}`}>
                                <span aria-hidden="true">{deletingId === quote.id ? '⏳' : '🗑️'}</span>
                              </button>}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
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
                onClick={() => goToPage(currentPage - 1)}
                disabled={currentPage === 1}
                style={{
                  padding: '10px 16px',
                  background: currentPage === 1 ? '#e7e0d8' : '#3b82f6',
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: currentPage === 1 ? 'not-allowed' : 'pointer'
                }}
              >
                Anterior
              </button>

              <span style={{ color: '#78716c' }}>
                Página {currentPage} de {totalPages}
              </span>

              <button
                onClick={() => goToPage(currentPage + 1)}
                disabled={currentPage === totalPages}
                style={{
                  padding: '10px 16px',
                  background: currentPage === totalPages ? '#e7e0d8' : '#3b82f6',
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: currentPage === totalPages ? 'not-allowed' : 'pointer'
                }}
              >
                Siguiente
              </button>
            </div>
          )}
        </>
      )}
      {editingQuote && (
        <div className="quote-edit-overlay" onClick={closeEditModal}>
          <div className="quote-edit-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginBottom: '12px' }}>Editar cotización #{editingQuote.id}</h3>
            <div className="quote-edit-grid">
              <label>
                Cliente
                <input
                  value={editingQuote.customer_name}
                  onChange={(e) => onEditField('customer_name', e.target.value)}
                />
              </label>
              <label>
                Teléfono
                <input
                  value={editingQuote.customer_phone}
                  onChange={(e) => onEditField('customer_phone', e.target.value)}
                />
              </label>
              {isAdmin ? (
                <label>
                  Vendedor asignado
                  <select
                    value={editingQuote.seller_user_id || ''}
                    onChange={(e) => {
                      const sellerId = e.target.value;
                      const seller = salesUsers.find((s) => String(s.id) === String(sellerId));
                      onEditField('seller_user_id', sellerId);
                      onEditField(
                        'vendor',
                        seller
                          ? (seller.display_name || String(seller.email || '').split('@')[0] || '')
                          : ''
                      );
                    }}
                  >
                    <option value="">Seleccionar vendedor</option>
                    {salesUsers.map((seller) => (
                      <option key={seller.id} value={seller.id}>
                        {(seller.display_name || String(seller.email || '').split('@')[0] || 'Vendedor')} ({seller.role})
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                // El vendedor no se toca desde aquí: solo Admin reasigna.
                <label>
                  Vendedor
                  <input value={editingQuote.vendor || ''} disabled />
                </label>
              )}
              <label>
                Departamento
                <select
                  value={editingQuote.department || ''}
                  onChange={(e) => onEditField('department', e.target.value)}
                >
                  <option value="">Seleccionar</option>
                  {DEPARTMENT_OPTIONS.map((dep) => (
                    <option key={dep} value={dep}>{dep}</option>
                  ))}
                </select>
              </label>
              <label>
                Provincia
                <input
                  value={editingQuote.provincia || ''}
                  onChange={(e) => onEditField('provincia', e.target.value)}
                />
              </label>
              <label>
                Almacén
                <select
                  value={editingQuote.store_location}
                  onChange={(e) => onEditField('store_location', e.target.value)}
                >
                  <option value="">Seleccionar</option>
                  {STORE_OPTIONS.map((store) => (
                    <option key={store} value={store}>{store}</option>
                  ))}
                </select>
              </label>
              <label>
                Estado
                <select
                  value={editingQuote.status}
                  onChange={(e) => onEditField('status', e.target.value)}
                >
                  {QUOTE_STATUS_OPTIONS.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label>
                Tipo de venta
                <select
                  value={editingQuote.venta_type || 'sf'}
                  onChange={(e) => onEditField('venta_type', e.target.value)}
                >
                  <option value="sf">Sin Factura</option>
                  <option value="cf">Con Factura</option>
                </select>
              </label>
              <label>
                Descuento %
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={editingQuote.discount_percent}
                  onChange={(e) => onEditField('discount_percent', e.target.value)}
                />
              </label>
              <label>
                Descuento Bs
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editingQuote.discount_bs ?? ''}
                  onChange={(e) => onEditDiscountBs(e.target.value)}
                  title="Monto a rebajar en Bs; el porcentaje se calcula solo"
                />
              </label>
              <div className="edit-gift">
                <span className="edit-gift-title">Regalo de esta venta</span>
                {(editingQuote.gift_items || []).length === 0 ? (
                  <span className="edit-gift-none">{editingQuote.giftTouched ? 'Sin regalo (se quitará al guardar)' : (editingQuote.gift_name || 'Sin regalo')}</span>
                ) : (
                  (editingQuote.gift_items || []).map((item) => {
                    const giftName = item.name
                      || availableProducts.find((product) => String(product.sku || '').toUpperCase() === item.sku)?.name
                      || item.sku;
                    return (
                      <div key={item.sku} className="edit-gift-row">
                        <input
                          type="number"
                          min="1"
                          max="100"
                          inputMode="numeric"
                          aria-label={`Unidades de ${giftName} de regalo`}
                          value={item.qty}
                          onChange={(e) => setEditingQuote((prev) => (prev ? {
                            ...prev,
                            giftTouched: true,
                            gift_items: prev.gift_items.map((g) => (g.sku === item.sku
                              ? { ...g, qty: Math.max(1, Math.min(100, Number.parseInt(e.target.value, 10) || 1)) }
                              : g))
                          } : prev))}
                        />
                        <span>× {giftName}</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setEditingQuote((prev) => (prev ? { ...prev, giftTouched: true, gift_items: prev.gift_items.filter((g) => g.sku !== item.sku) } : prev))}
                        >
                          Quitar
                        </button>
                      </div>
                    );
                  })
                )}
                {editingQuote.giftTouched && (
                  <small>Al guardar se ajusta el stock y el contador de la promo.</small>
                )}
              </div>
              {editingQuote.delivery_fee_bs !== null && editingQuote.delivery_fee_bs !== undefined && (
                <label>
                  Envío local (se suma al total)
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="text"
                      value={`${Number(editingQuote.delivery_fee_bs).toFixed(2)} Bs`}
                      disabled
                      title={editingQuote.delivery_label || 'Envío local'}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ whiteSpace: 'nowrap' }}
                      onClick={() => setEditingQuote((prev) => {
                        if (!prev) return prev;
                        const { total } = recalcEditTotals(prev.line_items, prev.discount_percent, 0);
                        return { ...prev, delivery_fee_bs: null, delivery_label: null, delivery_gps: null, total };
                      })}
                    >
                      Quitar envío
                    </button>
                  </div>
                </label>
              )}
              <label style={{ display: 'none' }}>
                Subtotal
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editingQuote.subtotal}
                  onChange={(e) => onEditField('subtotal', Number(e.target.value || 0))}
                />
              </label>
              <label style={{ display: 'none' }}>
                Total
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editingQuote.total}
                  onChange={(e) => onEditField('total', Number(e.target.value || 0))}
                />
              </label>
              <label>
                Nombre alternativo
                <input
                  value={editingQuote.alternative_name || ''}
                  onChange={(e) => onEditField('alternative_name', e.target.value)}
                />
              </label>
              <label>
                Teléfono alternativo
                <input
                  value={editingQuote.alternative_phone || ''}
                  onChange={(e) => onEditField('alternative_phone', e.target.value)}
                />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>
                Notas de envío
                <textarea
                  rows={2}
                  value={editingQuote.shipping_notes || ''}
                  onChange={(e) => onEditField('shipping_notes', e.target.value)}
                />
              </label>
            </div>

            <div className="quote-edit-lines">
              <div className="quote-edit-line-editor">
                <div className="quote-edit-line-editor-header">
                  <h4>Productos</h4>
                  <button type="button" className="btn btn-secondary" onClick={addEditRow}>
                    + Agregar línea
                  </button>
                </div>

                <div className="quote-edit-line-table-wrap">
                  <table className="quote-edit-line-table">
                    <thead>
                      <tr>
                        <th>Producto</th>
                        <th style={{ width: '92px' }}>Cant.</th>
                        <th style={{ width: '130px' }}>Unitario</th>
                        <th style={{ width: '130px' }}>Subtotal</th>
                        <th style={{ width: '78px' }}>Quitar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(Array.isArray(editingQuote.line_items) ? editingQuote.line_items : []).map((row, index) => (
                        <tr key={`${row.sku || 'sku'}-${index}`}>
                          <td data-label="Producto">
                            {row.isCombo ? (
                              <div className="edit-combo-row">
                                <strong>{row.displayName || row.sku}</strong>
                                {Array.isArray(row.comboItems) && row.comboItems.length > 0 && (
                                  <small>
                                    {row.comboItems.map((comboItem) => {
                                      const comboSku = String(comboItem?.sku || '').toUpperCase();
                                      const comboProduct = availableProducts.find((item) => String(item.sku || '').toUpperCase() === comboSku);
                                      return `${comboItem?.quantity || 1} × ${comboProduct?.name || comboSku}`;
                                    }).join(' · ')}
                                  </small>
                                )}
                              </div>
                            ) : (
                              <select
                                value={row.sku || ''}
                                onChange={(e) => updateEditRowSku(index, e.target.value)}
                              >
                                {productCatalog.map((item) => (
                                  <option key={item.sku} value={item.sku}>
                                    {item.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          <td data-label="Cantidad">
                            <input
                              type="number"
                              min="1"
                              value={row.qty}
                              onChange={(e) => updateEditRowQty(index, e.target.value)}
                            />
                          </td>
                          <td data-label="Unitario (Bs)">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={Number(row.unitPrice || 0)}
                              onChange={(e) => updateEditRowUnitPrice(index, e.target.value)}
                            />
                          </td>
                          <td data-label="Subtotal (Bs)">
                            <strong>{Number(row.lineTotal || 0).toFixed(2)}</strong>
                          </td>
                          <td data-label="Quitar">
                            <button
                              type="button"
                              className="quote-edit-line-remove-btn"
                              onClick={() => removeEditRow(index)}
                              disabled={(editingQuote.line_items || []).length <= 1}
                            >
                              X
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div style={{ marginTop: '10px', color: '#57534e', display: 'flex', justifyContent: 'flex-end', gap: '16px', fontWeight: 600, flexWrap: 'wrap' }}>
              <span>Subtotal: {Number(editingQuote.subtotal || 0).toFixed(2)} Bs</span>
              <span>
                Descuento: −{(Number(editingQuote.subtotal || 0) * Math.max(0, Math.min(100, Number(editingQuote.discount_percent || 0))) / 100).toFixed(2)} Bs
                {' '}({Number(editingQuote.discount_percent || 0).toFixed(2)}%)
                {/* Cotizada en campaña: el descuento es el de la oferta, no uno negociado. */}
                {discountLabelFor(editingQuote.promos, editingQuote.discount_percent) !== 'Descuento'
                  && ` · ${discountLabelFor(editingQuote.promos, editingQuote.discount_percent)}`}
              </span>
              {accessoryPromoOf(editingQuote) && (
                <span style={{ color: '#0f766e' }}>
                  Promo accesorios: −{accessoryDiscountFor(editingQuote, editingQuote.line_items).toFixed(2)} Bs
                  {' '}({Number(accessoryPromoOf(editingQuote).discount_percent || 0)}%)
                </span>
              )}
              {Number(editingQuote.delivery_fee_bs || 0) > 0 && (
                <span>Envío local: +{Number(editingQuote.delivery_fee_bs).toFixed(2)} Bs</span>
              )}
              <span>Total: {Number(editingQuote.total || 0).toFixed(2)} Bs</span>
            </div>

            <div className="quote-edit-actions">
              <button className="btn" onClick={closeEditModal} disabled={savingEdit}>Cancelar</button>
              <button className="btn btn-primary" onClick={submitEdit} disabled={savingEdit}>
                {savingEdit ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default QuoteHistory;