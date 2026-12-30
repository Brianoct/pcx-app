// Piezas compartidas de la compra en el sitio: fotos, ventanas, cantidades y
// cartelera de promos.
import { useContext, useEffect, useRef, useState } from 'react';
import { GiftPromo } from '../HolidayHome';
import { colorInfo } from '../siteOrder';
import { colorOf, formatBs, giftProgress, isBoard, parseSize, promoCalendar, weekState } from '../siteShop';
import { PromoPercent, productImage, withOff } from './shopShared';

// Foto del producto. Si no tiene (o no carga), un tablero se dibuja con su
// medida y su color, y un accesorio muestra su código.
export function Thumb({ item, className = '', src = '', lazy = true }) {
  const [failed, setFailed] = useState([]);
  if (!item) return null;
  // Sin foto en el catálogo se prueba la que trae el sitio con ese código.
  const options = [src, productImage(item.image_url), item.is_combo ? '' : `/menu-images/${encodeURIComponent(item.sku)}.jpg`];
  const url = options.find((option) => option && !failed.includes(option));
  if (url) return <img className={`shop-thumb ${className}`} src={url} alt="" loading={lazy ? 'lazy' : 'eager'} onError={() => setFailed((prev) => [...prev, url])} />;
  if (isBoard(item)) {
    const size = parseSize(item.name);
    const { hex } = colorInfo(colorOf(item.name));
    return (
      <span className={`shop-thumb shop-draw ${className}`} aria-hidden="true">
        <i style={{ aspectRatio: size ? `${size.w} / ${size.h}` : '1', backgroundColor: hex || '#c3c8d0' }} className={hex === '#ffffff' ? 'is-light' : ''} />
      </span>
    );
  }
  return <span className={`shop-thumb shop-thumb-code ${className}`} aria-hidden="true">{item.is_combo ? 'COMBO' : item.sku}</span>;
}

export function Price({ item, cf = false }) {
  const percent = useContext(PromoPercent);
  const value = cf ? item.price_cf : item.price;
  return <>{percent > 0 && <s>{formatBs(value)}</s>} {formatBs(withOff(value, percent))}</>;
}

export function Stepper({ qty, name, onSet }) {
  return (
    <span className="so-stepper">
      <button type="button" onClick={() => onSet(qty - 1)} aria-label={`Quitar uno: ${name}`}>−</button>
      <b aria-live="polite">{qty}</b>
      <button type="button" onClick={() => onSet(qty + 1)} aria-label={`Agregar uno: ${name}`}>+</button>
    </span>
  );
}

// Colores y medidas del tablero: los mismos botones en el inicio y en la guía.
export function ColorPicker({ options, value, onPick }) {
  return (
    <div className="so-colors" role="group" aria-label="Color">
      {options.map((item) => {
        const color = colorInfo(colorOf(item.name));
        return (
          <button key={item.sku} type="button" aria-label={color.label} aria-pressed={item.sku === value.sku} onClick={() => onPick(item.sku)}>
            <span style={color.hex ? { background: color.hex } : undefined} />
          </button>
        );
      })}
      <b>{colorInfo(colorOf(value.name)).label}</b>
    </div>
  );
}

// Los dos precios son los dos botones: tocar uno ya responde si va con factura.
export function BuyBar({ summary, totals, percent, disabled = false, onBuy }) {
  const button = (key, label, className) => (
    <button type="button" className={className} disabled={disabled} onClick={() => onBuy(key)}>
      <span>{label}</span>
      <b>{formatBs(withOff(key === 'cf' ? totals.cf : totals.sf, percent))}</b>
    </button>
  );
  return (
    <div className="so-buy">
      <p aria-live="polite">{summary}{percent > 0 && !disabled && <strong> −{percent}% ya aplicado</strong>}</p>
      <div>{button('sf', 'Pedir sin factura', 'is-red')}{button('cf', 'Pedir con factura', 'is-ink')}</div>
    </div>
  );
}

// Ventana sobre la página: ficha, cotización y cartelera. Se cierra con
// Escape, con su botón o tocando fuera.
export function Sheet({ label, onClose, side = false, className = '', foot = null, children }) {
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
        {foot && <div className="shop-sheet-foot">{foot}</div>}
      </div>
    </div>
  );
}

// ── Cartelera de promos ────────────────────────────────────────────────────
// La misma promo en dos tamaños: franja (inicio) y línea personal (ficha y
// pedido). Tocarla abre el calendario completo.
function WeekDots({ board }) {
  if (!board.weeks) return null;
  return (
    <span className="shop-bb-dots" aria-hidden="true">
      {board.weeks.map((week, i) => <i key={week.tag} className={{ now: 'is-now', past: 'is-past', next: '' }[weekState(board, i)]} />)}
    </span>
  );
}

export function BillboardStrip({ board, onOpen }) {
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
export function CalendarStrip({ board, onOpen }) {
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
export function OfferBanner({ board, percent, name, onOpen }) {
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

// `extra`: lo que sumaría el producto que se está mirando (precio sin factura).
export function BillboardLine({ board, gift, sfTotal, extra = 0, onOpen, big = false }) {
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
