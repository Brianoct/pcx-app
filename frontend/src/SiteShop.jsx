// Compra en el sitio público con la menor fricción posible: los tableros y
// sus dos precios en la primera pantalla, catálogo sin preguntas previas,
// ficha de cada producto y una cotización que se revisa y se manda por
// WhatsApp. La factura se elige al final, con los dos totales a la vista.
// La promo de la semana acompaña todo el camino como cartelera.
import { phoneCheck } from './sitePhone';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { API_BASE, apiRequest } from './apiClient';
import { imageSrc } from './siteMedia';
import { linePhoto } from './holidays';
import { GiftPromo } from './HolidayHome';
import { track } from './siteTrack';
import {
  CITIES, LINES, OTHER_CITY, STORE_CITIES, buildMessage, cartLine, cartLines, cartTotals, colorOf, comboContents,
  deliveryMode, deliveryNote, deliveryReady, displayName, emptyCart, featuredBoard, featuredExtra, formatBs,
  giftProgress, groupBoards, helpMessage, inLine, isAccessory, isBoard, lineDef, lineLabel, lineSizeKeys, loadCart, localShip, productsJsonLd, matchesSearch, parseSize, promoCalendar, weekState,
  clientNote, quotePayload, referenceSubtotal, requestFor, saveCart, savedQuoteFor, sizeLabel, validName, validPhone
} from './siteShop';

const productImage = (rawUrl = '') => {
  const value = String(rawUrl || '').trim();
  if (!value || /^https?:\/\//i.test(value)) return value;
  return value.startsWith('/') ? `${String(API_BASE || '').replace(/\/+$/, '')}${value}` : value;
};

const TABS = [
  { key: 'tablero', label: 'Tableros' },
  { key: 'combo', label: 'Combos' },
  { key: 'accesorio', label: 'Accesorios' }
];

// Descuento de campaña en todos los productos (Navidad): los precios se
// muestran ya rebajados. 0 = sin campaña, precios de lista.
const PromoPercent = createContext(0);
const withOff = (value, percent) => (percent > 0 ? Math.round(Number(value || 0) * (100 - percent)) / 100 : Number(value || 0));

function Prices({ item, className = '' }) {
  const percent = useContext(PromoPercent);
  return (
    <span className={`shop-prices ${className}`}>
      <span>{formatBs(withOff(item.price, percent))} sin factura</span>
      <span>{formatBs(withOff(item.price_cf, percent))} con factura</span>
      {percent > 0 && <span className="shop-off">−{percent}% · antes {formatBs(item.price)}</span>}
    </span>
  );
}

// Foto del producto o, si no tiene, un dibujo simple del tablero perforado.
function Thumb({ item, className = '', onLoad = undefined }) {
  const src = productImage(item.image_url);
  if (src) return <img className={`shop-thumb ${className}`} src={src} alt="" loading="lazy" onLoad={onLoad} />;
  if (isBoard(item)) {
    const size = parseSize(item.name);
    const ratio = size ? Math.max(0.3, Math.min(1, size.w / size.h)) : 1;
    return <span className={`shop-thumb shop-thumb-board is-${item.product_line || 'acero'} ${className}`} style={{ '--shop-ratio': ratio }} aria-hidden="true"><i /></span>;
  }
  return <span className={`shop-thumb shop-thumb-code ${className}`} aria-hidden="true">{item.is_combo ? 'COMBO' : item.sku}</span>;
}

// Ventana sobre la página: ficha, cotización y cartelera. Se cierra con
// Escape, con su botón o tocando fuera.
function Sheet({ label, onClose, side = false, className = '', children }) {
  const closeRef = useRef(null);
  // `onClose` suele ser una función nueva en cada dibujo. Se guarda aparte
  // para que el foco vaya a «Cerrar» solo al abrir: si se repitiera en cada
  // cambio, quien escribe en un campo de la ventana perdería el foco.
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onCloseRef.current(); };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = previous; };
  }, []);
  return (
    <div className={`shop-overlay ${side ? 'is-side' : ''}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={`shop-sheet ${className}`} role="dialog" aria-modal="true" aria-label={label}>
        <div className="shop-sheet-top">
          <strong>{label}</strong>
          <button type="button" ref={closeRef} className="shop-sheet-close" onClick={onClose}>Cerrar</button>
        </div>
        <div className="shop-sheet-body">{children}</div>
      </div>
    </div>
  );
}

// ── Cartelera de promos ────────────────────────────────────────────────────
// La misma promo en tres tamaños: franja (inicio), aviso (entre productos) y
// línea personal (ficha y cotización). Tocarla abre el calendario completo.
function WeekDots({ board }) {
  if (!board.weeks) return null;
  return (
    <span className="shop-bb-dots" aria-hidden="true">
      {board.weeks.map((week, i) => <i key={week.tag} className={{ now: 'is-now', past: 'is-past', next: '' }[weekState(board, i)]} />)}
    </span>
  );
}

function BillboardStrip({ board, onOpen }) {
  return (
    <button type="button" className="shop-bb shop-bb-strip" onClick={onOpen}>
      <span className="shop-bb-text">
        <span className="shop-bb-eyebrow">Promo de la semana{board.until ? ` · hasta el ${board.until}` : ''}</span>
        <strong>{board.title}</strong>
      </span>
      <span className="shop-bb-side"><WeekDots board={board} /><span className="shop-bb-more">Ver promos</span></span>
    </button>
  );
}

// Sin promo vigente en la semana cuya oferta ya terminó: la franja no anuncia
// nada; lleva al calendario, donde la oferta figura terminada.
function CalendarStrip({ board, onOpen }) {
  return (
    <button type="button" className="shop-bb shop-bb-strip" onClick={onOpen}>
      <span className="shop-bb-text">
        <span className="shop-bb-eyebrow">Promos de Navidad y Año Nuevo</span>
        <strong>{board.teaser || 'Calendario de promos'}</strong>
      </span>
      <span className="shop-bb-side"><WeekDots board={board} /><span className="shop-bb-more">Ver promos</span></span>
    </button>
  );
}

// Oferta de campaña (Navidad: 15 % en todo): la franja crece a banner, con
// el porcentaje en grande. Mismos textos que las piezas de Marketing.
function OfferBanner({ board, percent, name, onOpen }) {
  return (
    <button type="button" className="shop-bb shop-offer" onClick={onOpen}>
      <span className="shop-offer-big" aria-hidden="true"><b>{percent}%</b><i>off</i></span>
      <span className="shop-bb-text">
        <span className="shop-bb-eyebrow">{name || 'Promo'} PCX</span>
        <strong>{board.title}</strong>
        <span className="shop-offer-dates">{board.detail}</span>
      </span>
      <span className="shop-bb-side"><span className="shop-bb-until">Hasta el {board.until}</span><span className="shop-bb-more">Ver promos</span></span>
    </button>
  );
}

function BillboardCard({ board, onOpen }) {
  // Una oferta de campaña no sigue el calendario semanal: sin anuncio de la siguiente.
  const next = board.weeks && !board.offer ? board.weeks[board.index + 1] : null;
  return (
    <button type="button" className="shop-bb shop-bb-card" onClick={onOpen}>
      <span className="shop-bb-row">
        <span className="shop-bb-eyebrow">Promo de la semana</span>
        {board.until && <span className="shop-bb-until">Termina el {board.until}</span>}
      </span>
      <strong>{board.title}</strong>
      {board.detail && <span className="shop-bb-detail">{board.detail}</span>}
      {board.weeks && (
        <span className="shop-bb-weeks" aria-hidden="true">
          {board.weeks.map((week, i) => <i key={week.tag} className={weekState(board, i) === 'now' ? 'is-now' : ''}>{week.tag}</i>)}
        </span>
      )}
      <span className="shop-bb-more">{next ? `La promo de ${next.tag} se anuncia el ${next.reveal}` : 'Ver cómo funciona'}</span>
    </button>
  );
}

// `extra`: lo que sumaría el producto que se está mirando (precio sin factura).
function BillboardLine({ board, gift, sfTotal, extra = 0, onOpen, big = false }) {
  const progress = giftProgress(gift, sfTotal + extra);
  let text = <>{board.title}{board.until ? `. Hasta el ${board.until}.` : ''}</>;
  if (progress) {
    text = progress.earned
      ? <>{extra > 0 ? 'Con este producto tu pedido' : 'Tu pedido'} <b>lleva un regalo</b>.</>
      : <>{extra > 0 ? 'Con este producto te' : 'Te'} faltan <b>{formatBs(progress.missing)}</b> para llevar un regalo.</>;
  }
  return (
    <button type="button" className={`shop-bb shop-bb-line ${big ? 'is-big' : ''}`} onClick={onOpen}>
      <span className="shop-bb-tag">PROMO</span>
      <span className="shop-bb-text">
        <span>{text}</span>
        {big && progress && (
          <>
            <span className="shop-bb-bar" role="img" aria-label={`Llevas ${formatBs(sfTotal)} de ${formatBs(progress.min)}`}><i style={{ width: `${progress.percent}%` }} /></span>
            <small>Llevas {formatBs(sfTotal)} de {formatBs(progress.min)}, contados sin factura. El regalo se reserva al pagar.</small>
          </>
        )}
      </span>
    </button>
  );
}

export function PromoSheet({ board, gift, content, onClose }) {
  return (
    <Sheet label="Promos" onClose={onClose} className="shop-promo-sheet lp-fx">
      {board.weeks ? (
        <ol className="shop-cal">
          {promoCalendar(board, content).map((week) => (
            <li key={week.key} className={`shop-cal-week is-${week.state}`}>
              <span className="shop-cal-head">
                <b>{week.state === 'now' ? (week.tag ? `Ahora · ${week.tag}` : 'Ahora') : week.tag}</b>
                <span>{week.dates}</span>
              </span>
              {week.state === 'now' && <strong>{board.title}</strong>}
              {week.state === 'now' && board.detail && <span>{board.detail}</span>}
              {week.state === 'past' && <span>{week.written || 'Promo de la semana'} · Terminó</span>}
              {week.state === 'next' && <span className="shop-cal-reveal">Se anuncia el {week.reveal}</span>}
            </li>
          ))}
        </ol>
      ) : board.title ? (
        <div className="shop-cal-week is-now"><strong>{board.title}</strong>{board.detail && <span>{board.detail}</span>}</div>
      ) : null}
      <GiftPromo gift={gift} />
      <button type="button" className="shop-btn is-gold" onClick={onClose}>Seguir con mi compra</button>
    </Sheet>
  );
}

// ── Catálogo ───────────────────────────────────────────────────────────────
function AddControl({ sku, qty, onSet, label = 'Agregar' }) {
  if (qty > 0) {
    return (
      <span className="shop-stepper">
        <button type="button" onClick={() => onSet(sku, qty - 1)} aria-label="Quitar uno">−</button>
        <b aria-live="polite">{qty}</b>
        <button type="button" onClick={() => onSet(sku, qty + 1)} aria-label="Agregar uno">+</button>
      </span>
    );
  }
  return <button type="button" className="shop-btn is-dark is-small" onClick={() => onSet(sku, 1)}>{label}</button>;
}

// Elección de línea: siempre a la vista sobre el catálogo. Son dos opciones
// de radio (flechas y Tab funcionan solas); el color acompaña al texto, no lo
// reemplaza.
function LineSwitch({ lines, value, onPick }) {
  if (lines.length < 2) return null;
  return (
    <fieldset className="shop-lineswitch">
      <legend>Elige tu línea</legend>
      <div className="shop-lineswitch-options">
        {lines.map((def) => (
          <label key={def.key} className={`is-${def.key} ${value === def.key ? 'is-on' : ''}`}>
            <input type="radio" name="shop-linea" value={def.key} checked={value === def.key} onChange={() => onPick(def.key)} />
            <span className="shop-lineswitch-dot" aria-hidden="true" />
            <span className="shop-lineswitch-text"><b>{def.short}</b> <span>{def.use}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// Tarjeta compacta: foto real, línea, medidas, los dos precios, color (si hay
// más de uno) y Agregar. La foto y el nombre abren la ficha.
function ProductCard({ variants, items, cart, onSet, onOpen }) {
  const [picked, setPicked] = useState(variants[0].sku);
  const item = variants.find((v) => v.sku === picked) || variants[0];
  const def = lineDef(item.product_line);
  const size = parseSize(item.name);
  const color = isBoard(item) ? colorOf(item.name) : '';
  const contents = item.is_combo ? comboContents(item, items) : [];
  const title = isBoard(item) ? `Tablero${color ? ` · ${color}` : ''}` : displayName(item);
  return (
    <li className={`shop-pcard ${def ? `is-${def.key}` : ''}`}>
      <button type="button" className="shop-pcard-main" onClick={() => onOpen(item.sku)} aria-label={`Ver detalles de ${displayName(item)}${color ? ` ${color}` : ''}`}>
        <Thumb item={item} />
        <span className="shop-pcard-text">
          {def && <em className={`shop-line-tag is-${def.key}`}>{def.tag}</em>}
          <strong>{title}</strong>
          {size && <span className="shop-pcard-size">{sizeLabel(size)}</span>}
          <Prices item={item} />
          {item.best_seller_rank > 0 && <em className="shop-best">Más vendido</em>}
        </span>
      </button>
      {variants.length > 1 && (
        <span className="shop-colors" role="group" aria-label={`Color del tablero de ${sizeLabel(size) || item.name}`}>
          {variants.map((v) => (
            <button key={v.sku} type="button" className={v.sku === item.sku ? 'is-on' : ''} aria-pressed={v.sku === item.sku} onClick={() => setPicked(v.sku)}>{v.color || v.sku}</button>
          ))}
        </span>
      )}
      {item.is_combo && (
        contents.length > 0
          ? <ul className="shop-contents">{contents.map((part, i) => <li key={i}>{part.qty} × {part.name}</li>)}</ul>
          : <p className="shop-contents-ask">Consulta el contenido por WhatsApp.</p>
      )}
      <span className="shop-pcard-actions"><AddControl sku={item.sku} qty={cart.qty[item.sku] || 0} onSet={onSet} /></span>
    </li>
  );
}

// Foto grande de la ficha con las medidas al lado. Una foto muy apaisada
// (el tablero de 10 × 99) va arriba a lo ancho y las medidas debajo.
function ProductView({ item, size }) {
  const [wide, setWide] = useState(false);
  const onLoad = (event) => {
    const { naturalWidth, naturalHeight } = event.currentTarget;
    setWide(naturalHeight > 0 && naturalWidth / naturalHeight > 2);
  };
  return (
    <div className={`shop-product-view ${size ? '' : 'is-solo'} ${wide ? 'is-wide' : ''}`}>
      <Thumb item={item} className="is-large" onLoad={onLoad} />
      {size && (
        <dl className="shop-measure">
          <div><dt>Ancho</dt><dd>{size.w} cm</dd></div>
          <div><dt>Alto</dt><dd>{size.h} cm</dd></div>
        </dl>
      )}
    </div>
  );
}

// ── Ficha de producto ──────────────────────────────────────────────────────
function ProductSheet({ item, items, cart, board, gift, sfTotal, onSet, onQuote, onOpenPromo, onClose, helpUrl, preview }) {
  const size = isBoard(item) ? parseSize(item.name) : null;
  const group = isBoard(item) ? groupBoards(items, item.product_line).find((g) => g.variants.some((v) => v.sku === item.sku)) : null;
  const line = lineDef(item.product_line);
  const extra = isBoard(item) ? featuredExtra(items, item.product_line) : null;
  const contents = item.is_combo ? comboContents(item, items) : [];
  const inCart = cart.qty[item.sku] || 0;
  const color = group?.variants.find((v) => v.sku === item.sku)?.color || '';
  const percent = useContext(PromoPercent);
  return (
    <Sheet label={displayName(item)} onClose={onClose} className="shop-product">
      <p className="shop-product-code">
        {line && <em className={`shop-line-tag is-${line.key}`}>{line.tag}</em>}
        {!item.is_combo && <span>{item.sku}</span>}
      </p>
      {isBoard(item) && <p className="shop-product-sub">{[color, 'Acero de 1 mm de espesor, ya pintado'].filter(Boolean).join(' · ')}</p>}
      <ProductView key={item.sku} item={item} size={size} />
      {group && group.variants.length > 1 && (
        <span className="shop-colors" role="group" aria-label="Color">
          {group.variants.map((v) => (
            <button key={v.sku} type="button" className={v.sku === item.sku ? 'is-on' : ''} aria-pressed={v.sku === item.sku} onClick={() => onQuote(null, v.sku)}>{v.color || v.sku}</button>
          ))}
        </span>
      )}
      <div className="shop-price-boxes">
        <div><span>Sin factura</span>{percent > 0 && <s>{formatBs(item.price)}</s>}<strong>{formatBs(withOff(item.price, percent))}</strong></div>
        <div><span>Con factura</span>{percent > 0 && <s>{formatBs(item.price_cf)}</s>}<strong>{formatBs(withOff(item.price_cf, percent))}</strong></div>
      </div>
      {isBoard(item) && (
        <p className="shop-includes">
          <strong>Incluye 1 tablero{color ? ` ${color.toLowerCase()}` : ''}.</strong>
          <span>Los accesorios se venden por separado. No incluye tornillos, tarugos ni objetos de la foto.</span>
        </p>
      )}
      {item.is_combo && (
        <div className="shop-includes">
          <strong>Qué incluye</strong>
          {contents.length > 0
            ? <ul className="shop-contents">{contents.map((part, i) => <li key={i}>{part.qty} × {part.name}</li>)}</ul>
            : <span>Consulta el contenido por WhatsApp.</span>}
          <span>No incluye tornillos ni tarugos.</span>
        </div>
      )}
      {board && <BillboardLine board={board} gift={gift} sfTotal={sfTotal} extra={inCart > 0 ? 0 : item.price} onOpen={onOpenPromo} />}
      {extra && (
        <div className="shop-extra">
          <span className="shop-extra-title">Accesorio opcional de la línea {line?.tag}</span>
          <div className="shop-extra-row">
            <Thumb item={extra} />
            <span className="shop-card-text"><strong>{displayName(extra)}</strong><Prices item={extra} /></span>
          </div>
        </div>
      )}
      {/* El botón principal queda fijo abajo: siempre a la vista aunque la ficha sea larga. */}
      <div className="shop-product-cta">
        {inCart > 0
          ? <button type="button" className="shop-btn is-red" onClick={() => onQuote([])}>Ver mi cotización</button>
          : <button type="button" className="shop-btn is-red" onClick={() => onQuote([item.sku])}>{isBoard(item) ? 'Cotizar este tablero' : 'Agregar a mi cotización'}</button>}
      </div>
      <div className="shop-product-actions">
        {extra && inCart === 0 && <button type="button" className="shop-link" onClick={() => onQuote([item.sku, extra.sku])}>Cotizar tablero y {displayName(extra).toLowerCase()}</button>}
        {inCart > 0 && <span className="shop-product-qty">En tu cotización: <AddControl sku={item.sku} qty={inCart} onSet={onSet} /></span>}
        <a className="shop-link is-help" data-tt-event="Contact" href={preview ? undefined : helpUrl} target="_blank" rel="noopener noreferrer">Tengo una duda, hablar por WhatsApp</a>
      </div>
    </Sheet>
  );
}

// ── Mi cotización ──────────────────────────────────────────────────────────
// Todo lo que PCX necesita para cotizar, en una sola vista: productos con su
// cantidad, factura, entrega, nombre y celular, y el subtotal referencial.
// Primero el cliente guarda la cotización en PCX (queda con un número y
// ventas la encuentra sin volver a escribirla); después, si quiere, abre
// WhatsApp con un aviso que revisa y envía él. Nada se confirma aquí.
function QuoteSheet({ shipping, lines, totals, cart, setCart, board, gift, giftSku, setGiftSku, message, waUrl, number, percent, promoApplied = false, promoName = '', onSet, onOpenPromo, onSent, onClose, preview, saved, saving, saveError, onSave, helpUrl }) {
  const [copied, setCopied] = useState(false);
  const line = lineDef(cartLine(lines));
  const progress = giftProgress(gift, totals.sf);
  const mode = deliveryMode(cart);
  // Con "Otra ciudad" falta el nombre: sin él, el asesor tendría que preguntarlo.
  const needsPlace = mode === 'entrega' && cart.city === OTHER_CITY;
  const missing = [
    !cart.invoice && 'con o sin factura', !deliveryReady(cart) && (needsPlace ? 'el nombre de tu ciudad' : 'cómo lo recibes'),
    !validName(cart.name) && 'tu nombre', !validPhone(cart.phone) && 'tu celular'
  ].filter(Boolean);
  // Los precios los pone PCX al guardar: si no coinciden con los de la página, se avisa.
  const ready = lines.length > 0 && missing.length === 0;
  // El servidor guarda a precio de lista, salvo el descuento de una campaña
  // que él mismo aplica (`promoApplied`). Lo que no aplica (otro descuento
  // web, el regalo) se le dice al cliente antes y después de guardar.
  const listTotal = cart.invoice === 'cf' ? totals.cf : totals.sf;
  // Con la campaña aplicada, todos los precios de la cotización van rebajados.
  const off = promoApplied ? percent : 0;
  const pendingParts = [percent > 0 && !promoApplied ? `El descuento de ${percent}%` : '', progress?.earned ? (percent > 0 && !promoApplied ? 'el regalo' : 'El regalo') : ''].filter(Boolean);
  const pendingPromo = pendingParts.length > 0;
  const pendingPlural = pendingParts.length > 1;
  const pendingText = pendingParts.join(' y ');
  // Lo que el cliente veía como subtotal frente a lo que el servidor guardó.
  // Entrega local con costo ya calculado por PCX a partir de la ubicación.
  const ship = localShip(cart);
  const canLocate = mode === 'entrega' && STORE_CITIES.includes(cart.city);
  const [locating, setLocating] = useState(false);
  const [locateNote, setLocateNote] = useState('');
  const locate = () => {
    if (preview || locating) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) { setLocateNote('Tu navegador no comparte la ubicación. PCX te confirma el costo del envío.'); return; }
    setLocating(true); setLocateNote('');
    const city = cart.city;
    navigator.geolocation.getCurrentPosition(async (position) => {
      try {
        const lat = Math.round(position.coords.latitude * 1e6) / 1e6;
        const lng = Math.round(position.coords.longitude * 1e6) / 1e6;
        const data = await apiRequest('/api/site/delivery-quote', { method: 'POST', body: { lat, lng, city } });
        if (data?.available && data.in_range && Number.isFinite(Number(data.price_bs))) {
          setCopied(false);
          setCart((prev) => ({ ...prev, ship: { lat, lng, city, fee: Number(data.price_bs), km: Number(data.distance_km) } }));
        } else {
          setCart((prev) => ({ ...prev, ship: null }));
          setLocateNote(data?.available
            ? `Tu ubicación queda a ${data.distance_km} km de la tienda de ${city}, fuera de la zona de entrega local. PCX te confirma el costo.`
            : 'Ahora no se puede calcular el envío aquí. PCX te confirma el costo.');
        }
      } catch {
        setLocateNote('No se pudo calcular el envío. PCX te confirma el costo.');
      } finally { setLocating(false); }
    }, () => {
      setLocating(false);
      setLocateNote('No pudimos leer tu ubicación. Puedes seguir sin ella: PCX te confirma el costo del envío.');
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  };
  const goodsTotal = cart.invoice ? referenceSubtotal(totals, cart.invoice, percent) : 0;
  const shownTotal = Math.round((goodsTotal + (ship ? ship.fee : 0)) * 100) / 100;
  const shownDiffers = Boolean(saved) && Math.abs(saved.total - shownTotal) > 0.005;
  const note = deliveryNote(cart, shipping);
  const copy = async () => {
    try { await navigator.clipboard.writeText(message); setCopied(true); } catch { setCopied(false); }
  };
  const setDelivery = (patch) => { setCopied(false); setCart((prev) => ({ ...prev, ...patch(prev) })); };
  if (lines.length === 0) {
    return (
      <Sheet label="Mi cotización" onClose={onClose} side className="shop-quote">
        <p className="shop-empty">Todavía no agregaste productos.</p>
        <button type="button" className="shop-btn is-dark" onClick={onClose}>Ver tableros y precios</button>
      </Sheet>
    );
  }
  return (
    <Sheet label="Mi cotización" onClose={onClose} side className="shop-quote">
      {line && <p className="shop-quote-line"><em className={`shop-line-tag is-${line.key}`}>{line.tag}</em> {line.use}</p>}
      <ul className="shop-lines">
        {lines.map((entry) => (
          <li key={entry.sku}>
            <Thumb item={entry.item} />
            <span className="shop-card-text">
              <strong>{displayName(entry.item)}</strong>
              <span>{[isBoard(entry.item) ? entry.item.name.replace(/^.*?\d\s*[x×]\s*\d+\s*/i, '') : '', entry.item.is_combo ? 'Combo' : entry.sku].filter(Boolean).join(' · ')}</span>
              <span className="shop-line-price">
                {cart.invoice
                  ? formatBs(withOff(entry.qty * (cart.invoice === 'cf' ? entry.cf : entry.sf), off))
                  : `${formatBs(withOff(entry.qty * entry.sf, off))} sin factura · ${formatBs(withOff(entry.qty * entry.cf, off))} con factura`}
              </span>
            </span>
            <span className="shop-line-side">
              <AddControl sku={entry.sku} qty={entry.qty} onSet={onSet} />
              <button type="button" className="shop-link" onClick={() => onSet(entry.sku, 0)} aria-label={`Quitar ${displayName(entry.item)}`}>Quitar</button>
            </span>
          </li>
        ))}
      </ul>
      <button type="button" className="shop-link shop-quote-more" onClick={onClose}>+ Agregar otro producto</button>

      <fieldset className="shop-invoice">
        <legend>¿Con o sin factura?</legend>
        <div>
          {[['sf', 'Sin factura', totals.sf], ['cf', 'Con factura', totals.cf]].map(([key, label, amount]) => (
            <label key={key} className={cart.invoice === key ? 'is-on' : ''}>
              <span><input type="radio" name="shop-factura" checked={cart.invoice === key} onChange={() => { setCopied(false); setCart((prev) => ({ ...prev, invoice: key })); if (!preview) track('invoice', {}, { once: true }); }} /> {label}</span>
              <strong>{formatBs(withOff(amount, off))}</strong>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="shop-delivery">
        <legend>¿Cómo lo recibes?</legend>
        <div className="shop-delivery-how">
          {[['recojo', 'Recojo en tienda'], ['entrega', 'Envío a mi ciudad']].map(([key, label]) => (
            <label key={key} className={mode === key ? 'is-on' : ''}>
              <input
                type="radio" name="shop-entrega" checked={mode === key}
                onChange={() => setDelivery((prev) => ({ delivery: key, city: key === 'recojo' && !STORE_CITIES.includes(prev.city) ? '' : prev.city }))}
              /> {label}
            </label>
          ))}
        </div>
        {mode === 'recojo' && (
          <div className="shop-delivery-how" role="radiogroup" aria-label="Tienda donde recoges">
            {STORE_CITIES.map((city) => (
              <label key={city} className={cart.city === city ? 'is-on' : ''}>
                <input type="radio" name="shop-tienda" checked={cart.city === city} onChange={() => setDelivery(() => ({ city, place: '' }))} /> {city}
              </label>
            ))}
          </div>
        )}
        {mode === 'entrega' && (
          <select aria-label="Ciudad de entrega" value={cart.city} onChange={(e) => setDelivery(() => ({ city: e.target.value, place: '' }))}>
            <option value="">Elige tu ciudad</option>
            {CITIES.map((city) => <option key={city} value={city}>{city}</option>)}
          </select>
        )}
        {needsPlace && (
          <label className="shop-delivery-place">
            <span>¿A qué ciudad o localidad lo enviamos?</span>
            <input type="text" placeholder="Ej.: Uyuni" maxLength={40} autoComplete="address-level2" value={cart.place || ''} onChange={(e) => setDelivery(() => ({ place: e.target.value }))} />
          </label>
        )}
        {note && deliveryReady(cart) && <p>{note}</p>}
        {canLocate && (
          <div className="shop-locate">
            {!ship && <button type="button" className="shop-btn is-dark" onClick={locate} aria-disabled={locating}>{locating ? 'Calculando…' : 'Calcular el envío con mi ubicación'}</button>}
            {!ship && !locateNote && <small>Úsalo si estás en el lugar de entrega. Así el envío queda con precio exacto y dentro del total.</small>}
            {ship && <button type="button" className="shop-link" onClick={() => { setLocateNote(''); setDelivery(() => ({ ship: null })); }}>Quitar mi ubicación</button>}
            {locateNote && <small role="status">{locateNote}</small>}
          </div>
        )}
      </fieldset>

      <fieldset className="shop-contact">
        <legend>¿A nombre de quién?</legend>
        <label><span>Nombre</span><input type="text" autoComplete="name" maxLength={120} value={cart.name || ''} onChange={(e) => setDelivery(() => ({ name: e.target.value }))} /></label>
        <label><span>Celular</span><input type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="Ej.: 70000000" value={cart.phone || ''} onChange={(e) => setDelivery(() => ({ phone: e.target.value }))} /></label>
        {phoneCheck(cart.phone) && <p className={`shop-phone-check ${phoneCheck(cart.phone).ok ? '' : 'is-warn'}`} role="status">{phoneCheck(cart.phone).text}</p>}
        <p>Sirven para que ventas encuentre tu cotización cuando les escribas.</p>
      </fieldset>

      {board && <BillboardLine board={board} gift={gift} sfTotal={totals.sf} onOpen={onOpenPromo} big />}
      {progress?.earned && (
        <p className="shop-gift">
          {progress.choice ? (
            <label>Elige tu regalo
              <select value={giftSku || progress.options[0].sku} onChange={(e) => setGiftSku(e.target.value)}>
                {progress.options.map((option) => <option key={option.sku} value={option.sku}>{option.name}</option>)}
              </select>
            </label>
          ) : `Tu regalo: ${gift.mode === 'eleccion' ? progress.options[0].name : progress.options.map((option) => option.name).join(' + ')}`}
        </p>
      )}

      {/* Subtotal y botón fijos abajo: siempre a la vista mientras se elige. */}
      <div className="shop-quote-send">
        <div className="shop-total">
          <div>
            <strong>Subtotal referencial <small>sin envío</small></strong>
            <b>{cart.invoice ? formatBs(referenceSubtotal(totals, cart.invoice, percent)) : `${formatBs(withOff(totals.sf, off))} a ${formatBs(withOff(totals.cf, off))}`}</b>
          </div>
          {ship && (
            <>
              <div className="shop-total-ship"><strong>Envío local <small>{ship.km} km</small></strong><b>{formatBs(ship.fee)}</b></div>
              {cart.invoice && <div><strong>Total con envío</strong><b>{formatBs(shownTotal)}</b></div>}
            </>
          )}
          {percent > 0 && cart.invoice && (promoApplied
            ? <p>Antes <s>{formatBs(listTotal)}</s>. Incluye {percent}% de descuento de {promoName || 'la promoción'} en todos los productos.</p>
            : <p>Incluye {percent}% de descuento por armar tu pedido aquí.</p>)}
        </div>
        {pendingPromo && cart.invoice && !saved && (
          <p className="shop-pending" role="note">
            Estimado a precio de lista: <b>{formatBs(listTotal)}</b>. PCX recalcula los precios al guardar y te muestra el total guardado. {pendingText} todavía no {pendingPlural ? 'quedan aplicados' : 'queda aplicado'}: ventas lo confirma al atenderte.
          </p>
        )}
        {!ready && <p className="shop-need" role="status">Falta: {missing.join(', ')}.</p>}
        {ready && !saved && cart.saved && !saving && <p className="shop-need" role="status">Cambiaste tu cotización N.º {cart.saved.id}. Toca «Continuar para avisar a ventas» otra vez para guardar esta versión.</p>}
        {saveError && !saved && (
          <p className="shop-save-error" role="alert">
            {saveError} Tu cotización sigue aquí: puedes intentar de nuevo o <a data-tt-event="Contact" href={preview ? undefined : helpUrl} target="_blank" rel="noopener noreferrer">pedir ayuda por WhatsApp</a>.
          </p>
        )}
        {!saved && (
          <button type="button" className={`shop-btn is-red ${ready && !saving ? '' : 'is-disabled'}`} aria-disabled={!ready || saving} onClick={() => { if (ready && !saving && !preview) onSave(); }}>
            {saving ? 'Guardando…' : 'Continuar para avisar a ventas'}
          </button>
        )}
        {saved && (
          <>
            <p className="shop-saved" role="status">
              <b>Tu cotización está lista.</b> Para avisar a un asesor, envía el mensaje por WhatsApp. Es la N.º {saved.id}: ventas no recibe ningún aviso hasta que envíes ese mensaje.
              <span className="shop-saved-total">Total guardado en PCX: <b>{formatBs(saved.total)}</b> ({saved.percent > 0 ? `con ${saved.percent}% de descuento ya aplicado` : 'precio de lista'}, {saved.delivery !== null && saved.delivery !== undefined ? `con envío local de ${formatBs(saved.delivery)} incluido` : 'sin envío'}).</span>
              {shownDiffers && <> Es distinto del total que veías aquí ({formatBs(shownTotal)}).</>}
              {pendingPromo && <> {pendingText} todavía no {pendingPlural ? 'están aplicados' : 'está aplicado'}: ventas lo confirma.</>}
            </p>
            <a
              className="shop-btn is-wa"
              data-tt-event="SubmitForm"
              href={preview ? undefined : waUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => { if (preview) event.preventDefault(); else onSent(); }}
            >
              Avisar a ventas por WhatsApp
            </a>
          </>
        )}
      </div>
      <p className="shop-fine">Al continuar, tu cotización queda guardada; eso no confirma la compra, no reserva productos ni avisa a ventas. Abrir WhatsApp no envía nada: revisas el mensaje y lo envías tú. El envío se cotiza aparte. Pago por QR o en efectivo. PCX te confirma disponibilidad, total, entrega y pago en el chat.</p>
      {saved && (
        <details className="shop-preview">
          <summary>Ver el mensaje que se abrirá en WhatsApp</summary>
          <pre>{message}</pre>
          <p className="shop-copy">
            ¿No se abrió? <button type="button" className="shop-link" onClick={copy}>{copied ? 'Mensaje copiado' : 'Copiar mensaje'}</button> y escríbenos al +{number}.
          </p>
        </details>
      )}
    </Sheet>
  );
}

// ── Página ─────────────────────────────────────────────────────────────────
// `board`: cartelera del inicio (promoBoard en siteShop.js) o null.
export default function SiteShop({ content, section, preview = false, campaign = null, board = null, gift = null, openQuoteTick = 0, onCartChange = null, onLineChange = null }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [cart, setCart] = useState(() => (preview || typeof window === 'undefined' ? emptyCart() : loadCart(window.localStorage)));
  const [tab, setTab] = useState('tablero');
  const [pickedLine, setPickedLine] = useState('');
  const [search, setSearch] = useState('');
  const [sheetSku, setSheetSku] = useState('');
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);
  const [pending, setPending] = useState(null);
  const [giftSku, setGiftSku] = useState('');
  const [sent, setSent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    let alive = true;
    apiRequest('/api/site/products')
      .then((data) => {
        if (!alive) return;
        const combos = section?.show_combos === false ? [] : (data?.combos || []);
        const all = [...(data?.products || []), ...combos].map((item) => ({ ...item, sku: String(item.sku || '').toUpperCase(), price_cf: item.price_cf ?? item.price }));
        setItems(all);
        // Enlace directo a un producto (anuncios): ?p=T9495N abre su ficha.
        const wanted = new URLSearchParams(window.location.search).get('p');
        if (wanted && all.some((item) => item.sku === wanted.toUpperCase())) setSheetSku(wanted.toUpperCase());
      })
      .catch((err) => { if (alive) setError(err.message || 'No se pudieron cargar los productos'); });
    return () => { alive = false; };
  }, [section?.show_combos]);

  useEffect(() => { if (!preview) saveCart(window.localStorage, cart); }, [cart, preview]);

  // Datos estructurados de los productos, para buscadores y agentes de compra.
  useEffect(() => {
    if (preview || !items || items.length === 0) return undefined;
    const node = document.createElement('script');
    node.type = 'application/ld+json';
    node.id = 'pcx-products-jsonld';
    node.textContent = JSON.stringify(productsJsonLd(items, productImage));
    document.getElementById(node.id)?.remove();
    document.head.appendChild(node);
    return () => { node.remove(); };
  }, [items, preview]);

  // Estadísticas: el visitante llegó al catálogo.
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

  const all = useMemo(() => items || [], [items]);
  const lines = useMemo(() => cartLines(cart, all), [cart, all]);
  const totals = useMemo(() => cartTotals(lines), [lines]);
  const orderLine = cartLine(lines);
  const availableLines = useMemo(() => LINES.filter((def) => all.some((item) => item.product_line === def.key)), [all]);

  useEffect(() => { onCartChange?.(totals.units); }, [totals.units, onCartChange]);
  // El botón del encabezado abre la cotización cuando ya hay productos.
  const [seenTick, setSeenTick] = useState(openQuoteTick);
  if (openQuoteTick !== seenTick) { setSeenTick(openQuoteTick); setQuoteOpen(true); }

  const applyQty = useCallback((sku, qty, { reset = false } = {}) => {
    setSent(false);
    setCart((prev) => {
      const next = { ...(reset ? {} : prev.qty) };
      const value = Math.max(0, Math.min(999, Math.floor(Number(qty) || 0)));
      if (value > 0) next[sku] = value; else delete next[sku];
      return { ...prev, qty: next };
    });
  }, []);

  // Agrega o cambia cantidades. Un pedido es de una sola línea: si el
  // producto es de la otra, se pregunta antes de empezar una cotización nueva.
  const setQty = useCallback((sku, qty) => {
    const item = all.find((it) => it.sku === sku);
    if (!item) return;
    const adding = qty > 0 && !(cart.qty[sku] > 0);
    if (adding && orderLine && item.product_line && item.product_line !== orderLine) { setPending({ sku, qty }); return; }
    if (adding && !preview) {
      track('add', { sku, line: item.product_line || '' });
      if (!orderLine && item.product_line) track('line', { line: item.product_line });
    }
    applyQty(sku, qty);
  }, [all, cart.qty, orderLine, preview, applyQty]);

  const openSheet = useCallback((sku) => {
    setSheetSku(sku);
    if (preview) return;
    const url = new URL(window.location.href);
    if (sku) url.searchParams.set('p', sku); else url.searchParams.delete('p');
    window.history.replaceState(window.history.state, '', url);
  }, [preview]);

  // Desde la ficha: agrega lo pedido y abre la cotización. Con `swap`, solo
  // cambia el color que se está mirando.
  const quoteFromSheet = (skus, swap = '') => {
    if (swap) { openSheet(swap); return; }
    const first = all.find((it) => it.sku === skus[0]);
    if (first && orderLine && first.product_line && first.product_line !== orderLine) { setPending({ sku: skus[0], qty: 1, more: skus.slice(1), open: true }); return; }
    skus.forEach((sku) => { if (!(cart.qty[sku] > 0)) setQty(sku, 1); });
    openSheet('');
    setQuoteOpen(true);
  };

  const confirmSwitch = () => {
    const item = all.find((it) => it.sku === pending.sku);
    if (!preview) { track('add', { sku: pending.sku, line: item?.product_line || '' }); track('line', { line: item?.product_line || '' }); }
    applyQty(pending.sku, pending.qty, { reset: true });
    (pending.more || []).forEach((sku) => applyQty(sku, 1));
    if (pending.open) { openSheet(''); setQuoteOpen(true); }
    setPending(null);
  };

  const number = String(content?.whatsapp?.number || '').replace(/\D/g, '');
  // Cartelera con una promo vigente: la que solo abre el calendario (`idle`)
  // no se repite entre productos, ni en la ficha, ni en la cotización.
  const liveBoard = board && !board.idle ? board : null;
  const percent = campaign?.live ? Number(campaign.selfPercent || 0) : 0;
  // Campaña cuyo descuento aplica el servidor al guardar (Navidad).
  const promoApplied = percent > 0 && Boolean(campaign?.applied);
  const progress = giftProgress(gift, totals.sf);
  const chosenGift = progress ? (progress.options.find((option) => option.sku === giftSku) || progress.options[0]) : null;
  const giftNote = !progress?.earned ? ''
    : gift.mode === 'eleccion' ? `Regalo elegido: ${chosenGift.name}` : `Regalo: ${progress.options.map((option) => option.name).join(' + ')}`;
  const message = buildMessage({ shipFee: localShip(cart)?.fee ?? null, intro: section?.message_intro, lines, invoice: cart.invoice, city: cart.city, place: cart.place, delivery: cart.delivery, reference: savedQuoteFor(cart)?.id || 0, name: cart.name, promoNote: board?.offer ? '' : (board?.title || ''), giftNote, percent, promoName: campaign?.name, allProducts: promoApplied && !campaign?.selfServeOnly });
  const waUrl = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
  const sheetItem = sheetSku ? all.find((item) => item.sku === sheetSku) : null;
  const helpUrl = `https://wa.me/${number}?text=${encodeURIComponent(helpMessage({ product: sheetItem, lines, promoTitle: board?.title || '' }))}`;

  // Guarda la cotización terminada en PCX. La clave del envío se conserva
  // con el pedido: si falla o se repite el toque, el reintento usa la misma
  // y el servidor no crea otra cotización.
  const saveQuote = async () => {
    if (preview || saving) return;
    const request = requestFor(cart, () => { try { return crypto.randomUUID(); } catch { return `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}${Math.random().toString(36).slice(2, 8)}`; } });
    // Lo que el cliente eligió o vio va primero (regalo, descuento); el título de la promo, al final, es lo único que podría recortarse.
    const essentials = [giftNote ? `${giftNote} (sin aplicar: ventas lo confirma)` : '', percent > 0 && !promoApplied ? `Descuento web mostrado: ${percent}% (${campaign?.name || 'promoción'}), sin aplicar al total guardado` : ''].filter(Boolean);
    const note = clientNote(essentials, board?.title ? `Promo vista: ${board.title}` : '');
    setCart((prev) => ({ ...prev, request }));
    setSaving(true); setSaveError('');
    try {
      const data = await apiRequest('/api/site/quotes', { method: 'POST', body: quotePayload(cart, request, note) });
      if (!Number.isInteger(data?.quote_id)) throw new Error('No se pudo guardar la cotización.');
      // Si el cliente cambió algo mientras se guardaba, la huella ya no coincide y se le pide guardar de nuevo.
      setCart((prev) => ({ ...prev, saved: { id: data.quote_id, sig: request.sig, total: Number(data.total) || 0, percent: Number(data.discount_percent) || 0, delivery: data.delivery_fee === null || data.delivery_fee === undefined ? null : Number(data.delivery_fee) } }));
    } catch (err) {
      setSaveError(String(err?.message || 'No se pudo guardar la cotización.').replace(/\.?$/, '.'));
    } finally { setSaving(false); }
  };

  const goToCatalog = () => document.getElementById('cotizar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const quoteFeatured = (sku) => { setQty(sku, Math.max(1, cart.qty[sku] || 0)); const item = all.find((it) => it.sku === sku); if (lineDef(item?.product_line)) setPickedLine(item.product_line); if (!(orderLine && item?.product_line && item.product_line !== orderLine)) setQuoteOpen(true); };

  // Línea a la vista: la que el visitante eligió; si no eligió, la de su
  // pedido o la primera. Cambiarla cambia tableros, combos y accesorios.
  const shownLine = pickedLine || orderLine || availableLines[0]?.key || '';
  const otherLine = availableLines.find((def) => def.key !== shownLine) || null;
  const searching = search.trim().length > 0;
  const matched = useMemo(() => (searching ? all.filter((item) => matchesSearch(item, search)) : []), [all, search, searching]);
  const found = useMemo(() => matched.filter((item) => inLine(item, shownLine)), [matched, shownLine]);
  // Lo que coincide en la otra línea se muestra debajo, sin un clic más.
  const foundElsewhere = useMemo(() => matched.filter((item) => !inLine(item, shownLine)), [matched, shownLine]);
  const boardGroups = useMemo(() => groupBoards(all, shownLine), [all, shownLine]);
  const accessories = useMemo(() => all.filter((item) => isAccessory(item) && inLine(item, shownLine)), [all, shownLine]);
  const combos = useMemo(() => all.filter((item) => item.is_combo && inLine(item, shownLine)), [all, shownLine]);
  const counts = { tablero: boardGroups.length, combo: combos.length, accesorio: accessories.length };
  const cardProps = { items: all, cart, onSet: setQty, onOpen: openSheet };
  const sizeKeys = useMemo(() => lineSizeKeys(all, shownLine).join(','), [all, shownLine]);
  useEffect(() => { onLineChange?.(shownLine, sizeKeys); }, [shownLine, sizeKeys, onLineChange]);

  // La elección de línea queda pegada bajo el encabezado: se mide su alto.
  const catalogRef = useRef(null);
  useEffect(() => {
    const nav = document.querySelector('.lp .landing-top');
    const node = catalogRef.current;
    if (!nav || !node) return undefined;
    const apply = () => node.style.setProperty('--shop-sticky-top', `${nav.offsetHeight}px`);
    apply();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(apply);
    observer.observe(nav);
    return () => observer.disconnect();
  }, []);

  // Pestañas: flechas, Inicio y Fin mueven entre Tableros, Combos y Accesorios.
  const onTabKey = (event) => {
    const index = TABS.findIndex((entry) => entry.key === tab);
    const next = event.key === 'ArrowRight' ? (index + 1) % TABS.length
      : event.key === 'ArrowLeft' ? (index + TABS.length - 1) % TABS.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    setTab(TABS[next].key);
    document.getElementById(`shop-tab-${TABS[next].key}`)?.focus();
  };
  const shownDef = lineDef(shownLine);

  return (
    <PromoPercent.Provider value={promoApplied ? percent : 0}>
      <section className="shop-home" id="comprar">
        {board && (board.idle
          ? <CalendarStrip board={board} onOpen={() => setPromoOpen(true)} />
          : board.offer && percent > 0
            ? <OfferBanner board={board} percent={percent} name={campaign?.name} onOpen={() => setPromoOpen(true)} />
            : <BillboardStrip board={board} onOpen={() => setPromoOpen(true)} />)}
        <div className="shop-home-inner">
          <div className="shop-home-copy">
            <p className="shop-eyebrow">Hecho en Bolivia</p>
            <h1>Tableros metálicos para organizar tu pared</h1>
            <p className="shop-home-sub">Elige un tablero y agrega ganchos o bandejas para tener todo a mano.</p>
            <button type="button" className="shop-btn is-red" onClick={goToCatalog}>Ver tableros y precios</button>
            <a className="shop-link is-help" data-tt-event="Contact" href={preview ? undefined : helpUrl} target="_blank" rel="noopener noreferrer">Necesito ayuda por WhatsApp</a>
          </div>
          <div className="shop-featured">
            {LINES.map((def) => {
              const item = items ? featuredBoard(all, def.key) : null;
              if (items && !item) return null;
              const photo = imageSrc(linePhoto(content, def.key));
              const size = item ? parseSize(item.name) : null;
              return (
                <article key={def.key} className="shop-feature">
                  <button type="button" className="shop-feature-photo" onClick={() => { if (item) { setPickedLine(def.key); openSheet(item.sku); } }} aria-label={`Ver detalles del tablero para ${def.use.toLowerCase()}`}>
                    {photo && <img src={photo} alt={def.photoAlt} />}
                    <span className="shop-feature-flag">Accesorios no incluidos</span>
                  </button>
                  <em className={`shop-line-tag is-${def.key}`}>{def.tag}</em>
                  <strong className="shop-feature-use">{def.use}</strong>
                  {item ? (
                    <>
                      <span className="shop-feature-size">{sizeLabel(size) || item.name}</span>
                      <span className="shop-feature-what">{[item.name.replace(/^.*?\d\s*[x×]\s*\d+\s*/i, ''), 'Solo tablero'].filter(Boolean).join(' · ')}</span>
                      <Prices item={item} className="is-strong" />
                      <button type="button" className="shop-btn is-dark" onClick={() => quoteFeatured(item.sku)}>Cotizar tablero</button>
                      <button type="button" className="shop-link" onClick={() => openSheet(item.sku)}>Ver detalles</button>
                    </>
                  ) : <span className="shop-feature-what">Cargando precios…</span>}
                </article>
              );
            })}
          </div>
        </div>
        <p className="shop-notice"><b>El precio es solo del tablero.</b> Los accesorios y objetos de las fotos se venden aparte.</p>
      </section>

      <section className={`shop-catalog ${shownLine ? `is-${shownLine}` : ''}`} id="cotizar" ref={catalogRef}>
        {/* A la izquierda en pantallas anchas; arriba, en una fila, en el celular. */}
        <aside className="shop-side" aria-label="Línea y cotización">
          {items && <LineSwitch lines={availableLines} value={shownLine} onPick={setPickedLine} />}
          <div className="shop-side-quote" role="region" aria-label="Mi cotización">
            <strong>Mi cotización</strong>
            {totals.units > 0 ? (
              <>
                <span><b>{totals.units} {totals.units === 1 ? 'producto' : 'productos'}</b> · {cart.invoice ? formatBs(withOff(cart.invoice === 'cf' ? totals.cf : totals.sf, promoApplied ? percent : 0)) : `desde ${formatBs(withOff(totals.sf, promoApplied ? percent : 0))}`}</span>
                <button type="button" className="shop-btn is-red is-small" onClick={() => setQuoteOpen(true)}>Ver mi cotización</button>
              </>
            ) : <span>Agrega un producto para verla aquí.</span>}
          </div>
        </aside>
        <div className="shop-main">
        <div className="shop-catalog-head">
          <h2>{searching ? 'Resultados' : `${TABS.find((entry) => entry.key === tab)?.label || 'Productos'} y precios`}{shownDef && !searching ? <small className={`shop-head-line is-${shownDef.key}`}> · {shownDef.short}</small> : null}</h2>
          <input type="search" className="shop-search" placeholder="Buscar por medida, p. ej. 94 x 95" aria-label="Buscar por medida, uso o código" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {error && <p className="shop-error">{error}. <a href={helpUrl} target="_blank" rel="noopener noreferrer">Pide tu cotización por WhatsApp</a>.</p>}
        {!items && !error && <p className="shop-loading">Cargando productos…</p>}

        {items && searching && (
          <div aria-live="polite">
            {found.length === 0
              ? <p className="shop-empty">No encontramos «{search.trim()}»{shownDef ? ` en ${shownDef.short}` : ''}. Prueba con la medida, por ejemplo 94 x 95.</p>
              : <ul className="shop-pgrid">{found.map((item) => <ProductCard key={item.sku} variants={[item]} {...cardProps} />)}</ul>}
            {otherLine && foundElsewhere.length > 0 && (
              <>
                <h3 className={`shop-other-line is-${otherLine.key}`}>También en {lineLabel(otherLine)}</h3>
                <ul className="shop-pgrid">{foundElsewhere.map((item) => <ProductCard key={item.sku} variants={[item]} {...cardProps} />)}</ul>
              </>
            )}
          </div>
        )}

        {items && !searching && (
          <>
            <div className="shop-tabs" role="tablist" aria-label="Tipo de producto" onKeyDown={onTabKey}>
              {TABS.map((entry) => (
                <button key={entry.key} type="button" role="tab" id={`shop-tab-${entry.key}`} aria-controls="shop-tabpanel" aria-selected={tab === entry.key} tabIndex={tab === entry.key ? 0 : -1} className={tab === entry.key ? 'is-on' : ''} onClick={() => setTab(entry.key)}>{entry.label} <small>{counts[entry.key]}</small></button>
              ))}
            </div>

            <div role="tabpanel" id="shop-tabpanel" aria-labelledby={`shop-tab-${tab}`} className="shop-tabpanel">
              {tab === 'tablero' && (
                <>
                  <p className="shop-hint"><strong>Compara las medidas en cm.</strong> Precios por tablero. Accesorios aparte.</p>
                  {liveBoard && <BillboardCard board={liveBoard} onOpen={() => setPromoOpen(true)} />}
                  {boardGroups.length === 0
                    ? <p className="shop-empty">Por ahora no hay tableros{shownDef ? ` de ${shownDef.short}` : ''}.</p>
                    : <ul className="shop-pgrid">{boardGroups.map((group) => <ProductCard key={group.key} variants={group.variants} {...cardProps} />)}</ul>}
                  <button type="button" className="shop-link is-center" onClick={() => document.getElementById('elegir')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>¿Qué tamaño necesito?</button>
                </>
              )}

              {tab === 'combo' && (
                combos.length === 0
                  ? <p className="shop-empty">Por ahora no hay combos{shownDef ? ` de ${shownDef.short}` : ''}.</p>
                  : <ul className="shop-pgrid is-wide">{combos.map((item) => <ProductCard key={item.sku} variants={[item]} {...cardProps} />)}</ul>
              )}

              {tab === 'accesorio' && (
                <>
                  {liveBoard && <BillboardLine board={liveBoard} gift={gift} sfTotal={totals.sf} onOpen={() => setPromoOpen(true)} />}
                  {accessories.length === 0
                    ? <p className="shop-empty">Por ahora no hay accesorios{shownDef ? ` de ${shownDef.short}` : ''}.</p>
                    : <ul className="shop-pgrid">{accessories.map((item) => <ProductCard key={item.sku} variants={[item]} {...cardProps} />)}</ul>}
                </>
              )}
            </div>
          </>
        )}
        {section?.note && <p className="shop-fine">{String(section.note).replace(/\s*sin factura/gi, '')}</p>}
        </div>
      </section>

      {/* Sin barra flotante: la cotización se abre desde el encabezado (siempre a la vista), la columna lateral y el cierre de la página. */}
      {sent && <p className="shop-sent" role="status">Se abrió WhatsApp con el aviso listo para que lo envíes. Tu cotización sigue guardada.</p>}

      {sheetItem && !quoteOpen && !promoOpen && (
        <ProductSheet item={sheetItem} items={all} cart={cart} board={liveBoard} gift={gift} sfTotal={totals.sf} onSet={setQty} onQuote={quoteFromSheet} onOpenPromo={() => setPromoOpen(true)} onClose={() => openSheet('')} helpUrl={helpUrl} preview={preview} />
      )}
      {quoteOpen && !promoOpen && (
        <QuoteSheet
          shipping={content?.shipping}
          lines={lines} totals={totals} cart={cart} setCart={setCart} board={liveBoard} gift={gift} giftSku={giftSku} setGiftSku={setGiftSku}
          message={message} waUrl={waUrl} number={number} percent={percent} promoApplied={promoApplied} promoName={campaign?.name || ''} onSet={setQty} onOpenPromo={() => setPromoOpen(true)}
          onSent={() => { setSent(true); track('send', { units: totals.units, total: cart.invoice === 'cf' ? totals.cf : totals.sf, line: orderLine }); }}
          onClose={() => setQuoteOpen(false)} preview={preview}
          saved={savedQuoteFor(cart)} saving={saving} saveError={saveError} onSave={saveQuote} helpUrl={helpUrl}
        />
      )}
      {promoOpen && board && <PromoSheet board={board} gift={gift} content={content} onClose={() => setPromoOpen(false)} />}
      {pending && (
        <Sheet label="Empezar otra cotización" onClose={() => setPending(null)} className="shop-switch">
          <p>Tu cotización es de la línea <b>{lineDef(orderLine)?.tag}</b>. Este producto es de <b>{lineDef(all.find((it) => it.sku === pending.sku)?.product_line)?.tag}</b> y sus accesorios no siempre sirven entre líneas.</p>
          <button type="button" className="shop-btn is-dark" onClick={confirmSwitch}>Empezar una cotización nueva</button>
          <button type="button" className="shop-link" onClick={() => setPending(null)}>Seguir con la que tengo</button>
        </Sheet>
      )}
    </PromoPercent.Provider>
  );
}
