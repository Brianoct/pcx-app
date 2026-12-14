// Cotizador público del inicio: el visitante arma su pedido con la misma
// vitrina (fotos, filtros, precios) que usa Ventas en Cotizar y lo manda por
// WhatsApp con un clic. No crea nada en el sistema: el pedido llega como
// mensaje y Ventas lo cotiza formalmente desde ahí.
import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from './apiClient';
import QuoteCatalogPicker from './QuoteCatalogPicker';
import { applyPercent } from './cyberMonday';
import { imageSrc } from './siteMedia';
import { linePhoto } from './holidays';
import { track } from './siteTrack';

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
    detail: 'Tableros y accesorios de trabajo pesado para herramientas.',
    // El cliente elige por dónde lo va a usar, no por el nombre de la línea.
    use: 'En mi taller, fábrica o garaje',
    useShort: 'Taller, fábrica o garaje',
    useDetail: 'Para herramientas y trabajo pesado.',
    photoAlt: 'Tablero PCX Acero en un taller'
  },
  {
    key: 'armonia',
    name: 'PCX Armonía',
    short: 'Armonía',
    tag: 'Hogar',
    audience: 'Para hogar y oficina',
    detail: 'Orden para escritorio, cocina, entrada, manualidades y lavandería.',
    use: 'En mi casa u oficina',
    useShort: 'Casa u oficina',
    useDetail: 'Para escritorio, cocina, entrada y lavandería.',
    photoAlt: 'Tablero PCX Armonía en casa'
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
const buildOrderMessage = ({ intro, lines, total, percent = 0, promo = 'Cyber Monday', invoice = '', promoNote = '', giftNote = '' }) => {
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
  if (giftNote) parts.push(giftNote);
  return parts.join('\n');
};

// El pedido se arma en tres pasos y cada pregunta se hace una sola vez:
// 1 línea, 2 factura, 3 productos. `lineFromTop`: la línea ya se eligió
// arriba en la página (inicio de fiestas), así que aquí no se repite.
export default function PublicQuote({ section, whatsapp, preview = false, campaign = null, promoNote = '', lineFromTop = false, linePhotos = null, gift = null }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [qtyBySku, setQtyBySku] = useState({});
  const [sent, setSent] = useState(false);
  const [activeLine, setActiveLine] = useState('acero');
  const [linePicked, setLinePicked] = useState(lineFromTop);
  const [giftSku, setGiftSku] = useState('');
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
    const onLine = (event) => { if (event.detail === 'acero' || event.detail === 'armonia') { setActiveLine(event.detail); setLinePicked(true); track('line', { line: event.detail }); } };
    window.addEventListener('pcx:line', onLine);
    return () => window.removeEventListener('pcx:line', onLine);
  }, []);

  // Estadísticas: el visitante llegó a "Arma tu pedido".
  useEffect(() => {
    if (preview || typeof IntersectionObserver === 'undefined') return undefined;
    const node = document.getElementById('cotizar');
    if (!node) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { track('order_start', {}, { once: true }); observer.disconnect(); }
    }, { threshold: 0.15 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [preview]);

  const rows = useMemo(() => Object.entries(qtyBySku).filter(([, qty]) => qty > 0).map(([sku, qty]) => ({ sku, qty })), [qtyBySku]);

  const lines = useMemo(() => {
    if (!items) return [];
    return rows.map(({ sku, qty }) => {
      const item = items.find((it) => String(it.sku).toUpperCase() === sku);
      return item ? { sku, qty, name: item.name, price: Number((invoice === 'cf' ? item.cf : item.sf) || 0), sf: Number(item.sf || 0), line: lineOf(item) } : null;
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
  const pickLine = (key) => { setActiveLine(key); setLinePicked(true); if (!preview) track('line', { line: key }); };
  // Con una sola línea en catálogo no hay nada que elegir: son dos pasos.
  const lineDone = !hasLines || linePicked;
  // Número de cada paso: sin elección de línea, la factura es el paso 1.
  const stepNo = { line: 1, invoice: hasLines ? 2 : 1, products: hasLines ? 3 : 2 };
  const unsureUrl = `https://wa.me/${String(whatsapp?.number || '').replace(/\D/g, '')}?text=${encodeURIComponent('Hola PCX, no sé qué tablero me conviene. ¿Me ayudan a elegir?')}`;

  const total = lines.reduce((sum, line) => sum + line.qty * line.price, 0);
  const units = lines.reduce((sum, line) => sum + line.qty, 0);

  const setQty = (sku, qty) => {
    setSent(false);
    const key = String(sku).toUpperCase();
    // Estadísticas: cuenta cuando un producto entra al pedido (de 0 a 1 o más).
    if (!preview && Number(qty) > 0 && !(qtyBySku[key] > 0)) {
      const item = (items || []).find((it) => String(it.sku).toUpperCase() === key);
      track('add', { sku: key, line: lineOf(item) });
    }
    setQtyBySku((prev) => ({ ...prev, [String(sku).toUpperCase()]: Math.max(0, Number(qty) || 0) }));
  };

  const number = String(whatsapp?.number || '').replace(/\D/g, '');
  const percent = campaign?.live ? Number(campaign.selfPercent || 0) : 0;
  // Promo de regalo: la compra mínima se mide en precio sin factura, aunque el
  // pedido sea con factura.
  const sfTotal = lines.reduce((sum, line) => sum + line.qty * line.sf, 0);
  const giftOptions = gift ? (gift.gifts || []).filter((item) => item.remaining !== 0) : [];
  const giftMissing = gift ? Math.max(0, Number(gift.min_total || 0) - sfTotal) : 0;
  const giftEarned = Boolean(gift) && giftOptions.length > 0 && lines.length > 0 && giftMissing === 0;
  const giftIsChoice = gift?.mode === 'eleccion' && giftOptions.length > 1;
  const chosenGift = giftOptions.find((item) => item.sku === giftSku) || giftOptions[0] || null;
  const giftNote = !giftEarned ? ''
    : gift.mode === 'eleccion'
      ? `Regalo elegido: ${chosenGift.name}`
      : `Regalo: ${giftOptions.map((item) => item.name).join(' + ')}`;
  const message = buildOrderMessage({ intro: section.message_intro, lines, total, percent, promo: campaign?.name, invoice, promoNote, giftNote });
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
      {/* Los pasos van numerados sobre cada pregunta, uno debajo del otro. Un
          paso respondido se reduce a una línea con su respuesta. */}
      {items && (
        <ol className="lp-flow">
          {hasLines && (
            <li className={`lp-flow-step ${linePicked ? 'is-done' : 'is-open'}`}>
              <span className="lp-flow-num" aria-hidden="true">{stepNo.line}</span>
              {linePicked ? (
                <div className="lp-flow-done">
                  <p><strong>{currentLine.useShort}</strong> · Línea {currentLine.name}</p>
                  <button type="button" className="lp-flow-change" onClick={() => pickLine(otherLine.key)}>
                    Cambiar a {otherLine.useShort.toLowerCase()}
                    {(unitsByLine[otherLine.key] || 0) > 0 && <em> · {unitsByLine[otherLine.key]} en tu pedido</em>}
                  </button>
                </div>
              ) : (
                <div className="lp-flow-body">
                  <h3>¿Dónde lo vas a usar?</h3>
                  <div className="lp-uses" role="group" aria-label="¿Dónde lo vas a usar?">
                    {availableLines.map((def) => {
                      const photo = imageSrc(linePhoto({ holidays: linePhotos }, def.key));
                      return (
                        <button key={def.key} type="button" className={`lp-use lp-use--${def.key}`} onClick={() => pickLine(def.key)}>
                          {photo && <img src={photo} alt={def.photoAlt} loading="lazy" />}
                          <span className="lp-use-text">
                            <strong>{def.use}</strong>
                            <span>{def.useDetail}</span>
                            <small>Línea {def.name}</small>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <a className="lp-flow-unsure" data-tt-event="Contact" href={preview ? undefined : unsureUrl} target="_blank" rel="noopener noreferrer">
                    No estoy seguro, que un asesor me ayude
                  </a>
                </div>
              )}
            </li>
          )}

          <li className={`lp-flow-step ${invoice ? 'is-done' : lineDone ? 'is-open' : 'is-next'}`}>
            <span className="lp-flow-num" aria-hidden="true">{stepNo.invoice}</span>
            {invoice ? (
              <div className="lp-flow-done">
                <p><strong>{invoice === 'cf' ? 'Con factura' : 'Sin factura'}</strong> · Precios {invoice === 'cf' ? 'con' : 'sin'} factura</p>
                <button type="button" className="lp-flow-change" onClick={() => { setInvoice(invoice === 'cf' ? 'sf' : 'cf'); setSent(false); }}>
                  Cambiar a {invoice === 'cf' ? 'sin factura' : 'con factura'}
                </button>
              </div>
            ) : (
              <div className="lp-flow-body">
                <h3>¿Necesitas factura?</h3>
                {lineDone && (
                  <>
                    <p className="lp-flow-hint">El precio cambia según tu respuesta.</p>
                    <div className="lp-invoice-options" role="radiogroup" aria-label="¿Necesitas factura?">
                      {INVOICE_OPTIONS.map((option) => (
                        <button
                          key={option.key}
                          type="button"
                          role="radio"
                          aria-checked={false}
                          className="lp-invoice-option"
                          onClick={() => { setInvoice(option.key); setSent(false); if (!preview) track('invoice', {}, { once: true }); }}
                        >
                          <strong>{option.label}</strong>
                          <span>{option.detail}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </li>

          <li className={`lp-flow-step ${lineDone && invoice ? 'is-open' : 'is-next'}`}>
            <span className="lp-flow-num" aria-hidden="true">{stepNo.products}</span>
            <div className="lp-flow-body">
              <h3>Elige tus productos</h3>
              {lineDone && invoice && (
                <div className="lp-quote-picker" id="cotizar-linea">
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
            </div>
          </li>
        </ol>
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
              {gift && giftOptions.length > 0 && giftMissing > 0 && (
                <span className="lp-quote-gift">
                  Te faltan {formatBs(giftMissing)}{invoice === 'cf' ? ' en precio sin factura' : ''} para llevarte un regalo.
                </span>
              )}
              {giftEarned && (
                <span className="lp-quote-gift is-earned">
                  {giftIsChoice ? (
                    <label>
                      Tu regalo:
                      <select value={chosenGift.sku} onChange={(e) => setGiftSku(e.target.value)}>
                        {giftOptions.map((item) => (
                          <option key={item.sku} value={item.sku}>{item.name}</option>
                        ))}
                      </select>
                    </label>
                  ) : `Tu pedido lleva de regalo: ${gift.mode === 'eleccion' ? chosenGift.name : giftOptions.map((item) => item.name).join(' + ')}`}
                </span>
              )}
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
          onClick={(e) => { if (lines.length === 0 || preview) e.preventDefault(); else { setSent(true); track('send', { units, total, line: isMixed ? '' : Object.keys(unitsByLine)[0] || '' }); } }}
        >
          {section.cta_label || 'Enviar pedido'}
        </a>
      </div>
      {sent && <p className="lp-quote-sent">Se abrió WhatsApp con tu pedido. Si no se abrió, revisa las ventanas emergentes.</p>}
    </section>
  );
}
