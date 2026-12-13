// Cotizador público del inicio: el visitante arma su pedido con la misma
// vitrina (fotos, filtros, precios) que usa Ventas en Cotizar y lo manda por
// WhatsApp con un clic. No crea nada en el sistema: el pedido llega como
// mensaje y Ventas lo cotiza formalmente desde ahí.
import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from './apiClient';
import QuoteCatalogPicker from './QuoteCatalogPicker';
import { applyPercent } from './cyberMonday';

const formatBs = (value) => `Bs ${Number(value || 0).toLocaleString('es-BO', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

// Las dos líneas se compran por separado: sus accesorios no siempre son
// compatibles entre sí. Acero es la principal y la que se muestra primero.
const LINES = [
  {
    key: 'acero',
    name: 'PCX Acero',
    short: 'Acero',
    tag: 'Línea principal',
    audience: 'Para talleres, fábricas y garajes',
    detail: 'Tableros y accesorios de trabajo pesado para herramientas.'
  },
  {
    key: 'armonia',
    name: 'PCX Armonía',
    short: 'Armonía',
    tag: 'Hogar',
    audience: 'Para hogar y oficina',
    detail: 'Orden para escritorio, cocina, entrada, manualidades y lavandería.'
  }
];
// El cliente dice si necesita factura antes de ver productos: cambia el
// precio, y Ventas lo recibe escrito en el pedido.
const INVOICE_OPTIONS = [
  { key: 'sf', label: 'Sin factura', detail: 'El precio más bajo.' },
  { key: 'cf', label: 'Con factura', detail: 'A tu nombre o al de tu empresa.' }
];
const lineOf = (item) => String(item?.product_line || '');
// Lo que no tiene línea asignada se ofrece en las dos.
const inLine = (item, key) => !lineOf(item) || lineOf(item) === key;

// `percent` > 0: el pedido lo armó el cliente solo durante Cyber Monday. El
// mensaje lo dice para que Ventas aplique ese descuento al cotizar.
const buildOrderMessage = ({ intro, lines, total, percent = 0, promo = 'Cyber Monday', invoice = '', promoNote = '' }) => {
  const parts = [String(intro || 'Hola PCX, quiero hacer este pedido:').trim(), ''];
  if (invoice) parts.splice(1, 0, invoice === 'cf' ? 'Pedido CON factura' : 'Pedido SIN factura');
  // Con productos de las dos líneas, el mensaje los separa para que Ventas
  // revise la compatibilidad antes de cotizar.
  const groups = LINES
    .map((def) => ({ def, items: lines.filter((line) => line.line === def.key) }))
    .filter((group) => group.items.length > 0);
  const loose = lines.filter((line) => !line.line);
  const pushLine = (line) => parts.push(`• ${line.qty} × ${line.name} — ${formatBs(line.qty * line.price)}`);
  if (groups.length === 1 && loose.length === 0) parts.splice(1, 0, `Línea ${groups[0].def.name}`);
  if (groups.length > 1) {
    groups.forEach((group) => { parts.push(`${group.def.name}:`); group.items.forEach(pushLine); parts.push(''); });
    loose.forEach(pushLine);
    if (loose.length === 0) parts.pop();
  } else {
    lines.forEach(pushLine);
  }
  if (percent > 0) {
    parts.push('', `Subtotal: ${formatBs(total)}`);
    parts.push(`${promo}, pedido armado por mí en la web: ${percent}% de descuento`);
    parts.push(`Total referencial: ${formatBs(applyPercent(total, percent))}`);
  } else {
    parts.push('', `Total referencial: ${formatBs(total)}`);
  }
  // Promo de la semana (Navidad y Año Nuevo): Ventas la aplica al cotizar.
  if (promoNote) parts.push(`Promo de la semana: ${promoNote}`);
  return parts.join('\n');
};

// El pedido se arma en tres pasos y cada pregunta se hace una sola vez:
// 1 línea, 2 factura, 3 productos. `lineFromTop`: la línea ya se eligió
// arriba en la página (inicio de fiestas), así que aquí no se repite.
export default function PublicQuote({ section, whatsapp, preview = false, campaign = null, promoNote = '', lineFromTop = false }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [qtyBySku, setQtyBySku] = useState({});
  const [sent, setSent] = useState(false);
  const [activeLine, setActiveLine] = useState('acero');
  const [linePicked, setLinePicked] = useState(lineFromTop);
  // '' hasta que el cliente elige: los productos se muestran después.
  const [invoice, setInvoice] = useState('');

  useEffect(() => {
    let alive = true;
    apiRequest('/api/site/products')
      .then((data) => {
        if (!alive) return;
        const products = (data?.products || []).map((p) => ({ ...p, sf: p.price, cf: p.price_cf ?? p.price, displayName: p.name }));
        const combos = section.show_combos === false ? [] : (data?.combos || []).map((c) => ({ ...c, sf: c.price, cf: c.price_cf ?? c.price, displayName: c.name, isCombo: true }));
        setItems([...products, ...combos]);
      })
      .catch((err) => { if (alive) setError(err.message || 'No se pudieron cargar los productos'); });
    return () => { alive = false; };
  }, [section.show_combos]);

  // El inicio de fiestas abre el pedido directo en una línea ("Ver Acero").
  useEffect(() => {
    const onLine = (event) => { if (event.detail === 'acero' || event.detail === 'armonia') { setActiveLine(event.detail); setLinePicked(true); } };
    window.addEventListener('pcx:line', onLine);
    return () => window.removeEventListener('pcx:line', onLine);
  }, []);

  const rows = useMemo(() => Object.entries(qtyBySku).filter(([, qty]) => qty > 0).map(([sku, qty]) => ({ sku, qty })), [qtyBySku]);

  const lines = useMemo(() => {
    if (!items) return [];
    return rows.map(({ sku, qty }) => {
      const item = items.find((it) => String(it.sku).toUpperCase() === sku);
      return item ? { sku, qty, name: item.name, price: Number((invoice === 'cf' ? item.cf : item.sf) || 0), line: lineOf(item) } : null;
    }).filter(Boolean);
  }, [rows, items, invoice]);

  // El selector de línea solo aparece si de verdad hay productos de las dos.
  const availableLines = useMemo(
    () => LINES.filter((def) => (items || []).some((item) => lineOf(item) === def.key)),
    [items]
  );
  const hasLines = availableLines.length > 1;
  const currentLine = hasLines
    ? (availableLines.find((def) => def.key === activeLine) || availableLines[0])
    : null;
  const otherLine = hasLines ? availableLines.find((def) => def.key !== currentLine.key) : null;
  const visibleItems = useMemo(
    () => (items && currentLine ? items.filter((item) => inLine(item, currentLine.key)) : items),
    [items, currentLine]
  );
  const unitsByLine = useMemo(() => {
    const map = {};
    lines.forEach((line) => { if (line.line) map[line.line] = (map[line.line] || 0) + line.qty; });
    return map;
  }, [lines]);
  const isMixed = Object.keys(unitsByLine).length > 1;
  const pickLine = (key) => { setActiveLine(key); setLinePicked(true); };
  // Con una sola línea en catálogo no hay nada que elegir: son dos pasos.
  const lineDone = !hasLines || linePicked;
  const steps = [
    ...(hasLines ? [{ key: 'line', label: 'Línea', done: lineDone, value: lineDone ? currentLine.short : '' }] : []),
    { key: 'invoice', label: 'Factura', done: Boolean(invoice), value: invoice === 'cf' ? 'Con factura' : invoice === 'sf' ? 'Sin factura' : '' },
    { key: 'products', label: 'Productos', done: false, value: '' }
  ];
  const currentStep = steps.findIndex((step) => !step.done);

  const total = lines.reduce((sum, line) => sum + line.qty * line.price, 0);
  const units = lines.reduce((sum, line) => sum + line.qty, 0);

  const setQty = (sku, qty) => {
    setSent(false);
    setQtyBySku((prev) => ({ ...prev, [String(sku).toUpperCase()]: Math.max(0, Number(qty) || 0) }));
  };

  const number = String(whatsapp?.number || '').replace(/\D/g, '');
  const percent = campaign?.live ? Number(campaign.selfPercent || 0) : 0;
  const message = buildOrderMessage({ intro: section.message_intro, lines, total, percent, promo: campaign?.name, invoice, promoNote });
  const waUrl = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;

  return (
    <section className="lp-quote" id="cotizar">
      <div className="lp-section-head">
        <h2>{section.title}</h2>
        {section.subtitle && <p>{section.subtitle}</p>}
      </div>

      {percent > 0 && (
        <p className="lp-cm-quote-note">
          <strong>{campaign.name}: {percent}% de descuento</strong> en el pedido que armes y envíes aquí. Se aplica sobre el total al confirmar.
        </p>
      )}

      {error && <p className="lp-quote-error">{error}</p>}
      {!items && !error && <p className="lp-quote-loading">Cargando productos…</p>}
      {items && (
        <ol className="lp-steps" aria-label="Pasos para armar tu pedido">
          {steps.map((step, i) => (
            <li key={step.key} className={`${step.done ? 'is-done' : ''} ${i === currentStep ? 'is-current' : ''}`} aria-current={i === currentStep ? 'step' : undefined}>
              <span className="lp-step-num">{i + 1}</span>
              <span className="lp-step-label">{step.label}{step.value && <em>{step.value}</em>}</span>
            </li>
          ))}
        </ol>
      )}

      {/* Paso 1: la línea. Las tarjetas grandes solo hasta que se elige. */}
      {items && hasLines && !linePicked && (
        <>
          <h3 className="lp-step-title">¿Para dónde es tu tablero?</h3>
          <div className="lp-lines" role="group" aria-label="Línea de productos">
            {availableLines.map((def) => (
              <button
                key={def.key}
                type="button"
                className={`lp-line lp-line--${def.key}`}
                onClick={() => pickLine(def.key)}
              >
                <span className="lp-line-tag">{def.tag}</span>
                <span className="lp-line-name">{def.name}</span>
                <span className="lp-line-audience">{def.audience}</span>
                <span className="lp-line-detail">{def.detail}</span>
                <span className="lp-line-state">Elegir {def.short}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {items && hasLines && linePicked && (
        <div className={`lp-line-head lp-line-head--${currentLine.key}`}>
          <div>
            <h3>{currentLine.name} <span>{currentLine.audience.replace(/^Para /, '· ')}</span></h3>
            <p>Tableros y accesorios de la misma línea: todo combina entre sí.</p>
          </div>
          <button type="button" className="lp-line-swap" onClick={() => pickLine(otherLine.key)}>
            Cambiar a {otherLine.short}
            {(unitsByLine[otherLine.key] || 0) > 0 && <em> · {unitsByLine[otherLine.key]} en tu pedido</em>}
          </button>
        </div>
      )}

      {/* Paso 2: con o sin factura. */}
      {items && lineDone && (
        <div className={`lp-invoice ${invoice ? 'is-chosen' : ''}`}>
          <div className="lp-invoice-text">
            <h3>{invoice ? 'Tu pedido es' : '¿Necesitas factura?'}</h3>
            <p>{invoice ? 'Puedes cambiarlo cuando quieras. Los precios se actualizan solos.' : 'El precio cambia según tu respuesta. Elige y verás los productos con el precio correcto.'}</p>
          </div>
          <div className="lp-invoice-options" role="radiogroup" aria-label="¿Necesitas factura?">
            {INVOICE_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                role="radio"
                aria-checked={invoice === option.key}
                className={`lp-invoice-option ${invoice === option.key ? 'is-selected' : ''}`}
                onClick={() => { setInvoice(option.key); setSent(false); }}
              >
                <strong>{option.label}</strong>
                <span>{option.detail}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Paso 3: los productos. */}
      {items && lineDone && invoice && (
        <div className="lp-quote-picker" id="cotizar-linea">
          <p className="lp-invoice-prices">Precios {invoice === 'cf' ? 'con factura' : 'sin factura'}.</p>
          <QuoteCatalogPicker
            key={currentLine?.key || 'todo'}
            items={visibleItems}
            rows={rows}
            ventaType={invoice}
            onSetQty={setQty}
            showLineFilter={!hasLines}
          />
        </div>
      )}

      {/* La nota del editor habla de precios "sin factura": sigue la elección. */}
      {section.note && invoice && (
        <p className="lp-note lp-quote-note">
          {invoice === 'cf' ? String(section.note).replace(/sin factura/gi, 'con factura') : section.note}
        </p>
      )}

      <div className={`lp-quote-bar ${lines.length > 0 ? 'is-active' : ''}`}>
        <div className="lp-quote-summary">
          {lines.length === 0 ? (
            <span className="lp-quote-hint">Agrega productos para armar tu pedido.</span>
          ) : (
            <>
              {percent > 0 ? (
                <strong>
                  {units} {units === 1 ? 'unidad' : 'unidades'} · <s className="lp-cm-was">{formatBs(total)}</s> {formatBs(applyPercent(total, percent))}
                  <span className="lp-cm-tag">−{percent}%</span>
                </strong>
              ) : (
                <strong>{units} {units === 1 ? 'unidad' : 'unidades'} · {formatBs(total)}</strong>
              )}
              <span className="lp-quote-invoice">{invoice === 'cf' ? 'Con factura' : 'Sin factura'}</span>
              {isMixed && (
                <span className="lp-quote-mixed">
                  Tu pedido tiene Acero y Armonía. Los accesorios de una línea no siempre sirven en los tableros de la otra.
                </span>
              )}
              <ul className="lp-quote-lines">
                {lines.map((line) => (
                  <li key={line.sku}>
                    {isMixed && line.line && <b className={`lp-quote-line-tag is-${line.line}`}>{LINES.find((def) => def.key === line.line)?.short}</b>}
                    <span>{line.qty} × {line.name}</span>
                    <button type="button" aria-label={`Quitar ${line.name}`} onClick={() => setQty(line.sku, 0)}>×</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <a
          className={`lp-btn lp-btn-wa ${lines.length === 0 ? 'is-disabled' : ''}`}
          data-tt-event="SubmitForm"
          href={lines.length === 0 || preview ? undefined : waUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={lines.length === 0}
          onClick={(e) => { if (lines.length === 0 || preview) e.preventDefault(); else setSent(true); }}
        >
          {section.cta_label || 'Enviar pedido'}
        </a>
      </div>
      {sent && <p className="lp-quote-sent">Se abrió WhatsApp con tu pedido. Si no se abrió, revisa las ventanas emergentes.</p>}
    </section>
  );
}
