// «Tu pedido»: lo elegido, factura, entrega, nombre y celular, en una sola
// vista. Enviar lo guarda en PCX y avisa al vendedor que le toca; el cliente
// no tiene que escribir por WhatsApp para que ventas se entere.
import { useRef, useState } from 'react';
import { apiRequest } from '../apiClient';
import { boardTitle, colorInfo, itemTitle, orderMissing, shortSize } from '../siteOrder';
import { phoneCheck, readablePhone } from '../sitePhone';
import {
  CITIES, OTHER_CITY, STORE_CITIES, deliveryMode, deliveryNote, deliveryReady, formatBs, giftProgress, isBoard, lineDef, localShip
} from '../siteShop';
import { BillboardLine, Sheet, Stepper, Thumb } from './ShopParts';
import { withOff } from './shopShared';

// "30 a 65" y "40 a 60" → "Bs 30 a 65": el rango completo antes de elegir ciudad.
const shippingRange = (shipping) => {
  const numbers = [shipping?.local || '30 a 65', shipping?.national || '40 a 60'].flatMap((text) => (String(text).match(/\d+/g) || []).map(Number));
  return numbers.length ? `Bs ${Math.min(...numbers)} a ${Math.max(...numbers)}` : 'Costo aparte';
};

export function SentView({ saved, order, phone, waUrl, discountNote = '', onEdit, onRestart }) {
  return (
    <div className="so-sent">
      <svg aria-hidden="true" width="60" height="60" viewBox="0 0 60 60" fill="none"><circle cx="30" cy="30" r="30" fill="#c8142a" /><path d="M18 31l8 8 16-18" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <h2 role="status">Recibimos tu pedido</h2>
      <p>Un asesor te escribe por WhatsApp al {readablePhone(phone)}. Confirma disponibilidad y entrega, y te dice cómo pagar.</p>
      <dl>
        <div><dt>Pedido N.º {saved.id}</dt><dd>{formatBs(saved.total)}</dd></div>
        <div><dt>{saved.delivery !== null && saved.delivery !== undefined ? `Entrega en ${order.city}, envío incluido` : deliveryMode(order) === 'recojo' ? `Recojo en ${order.city}` : 'El envío se cobra aparte'}</dt><dd>{saved.percent > 0 ? `${saved.percent}% ya descontado` : ''}</dd></div>
      </dl>
      {discountNote && <p>{discountNote}</p>}
      <a className="so-btn is-white" data-after-order="1" href={waUrl} target="_blank" rel="noopener noreferrer">Escribir yo ahora</a>
      <div className="so-sent-more">
        <button type="button" onClick={onEdit}>Cambiar algo</button>
        <button type="button" onClick={onRestart}>Hacer otro pedido</button>
      </div>
      <small>Cotización válida por 7 días.</small>
    </div>
  );
}

// Otro tablero además del elegido: medida y color en dos toques.
function AnotherBoard({ groups, onAdd }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="so-link" onClick={() => setOpen(true)}>+ Otro tablero</button>;
  return (
    <div className="so-another">
      {groups.map((group) => (
        <div key={group.key}>
          <b>{shortSize(group.variants[0])}</b>
          <span className="so-colors">
            {group.variants.map((item) => {
              const color = colorInfo(item.color);
              return (
                <button key={item.sku} type="button" aria-label={`Agregar ${boardTitle(item)}`} title={color.label} onClick={() => { onAdd(item.sku); setOpen(false); }}>
                  <span style={color.hex ? { background: color.hex } : undefined} />
                </button>
              );
            })}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function OrderSheet({
  order, setCart, lines, totals, off = 0, percent = 0, promoName = '', shipping, boardGroups, board = null, gift, giftSku, setGiftSku,
  otherUnits = 0, preview, saving, saveError, helpUrl, onSet, onAddBoard, onOpenPromo, onSave, onClose, onEmpty, onMore
}) {
  const [tried, setTried] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locateNote, setLocateNote] = useState('');
  const body = useRef(null);
  const line = lineDef(lines.map((entry) => entry.item.product_line).find(Boolean));
  const mode = deliveryMode(order);
  const ship = localShip(order);
  const canLocate = mode === 'entrega' && STORE_CITIES.includes(order.city);
  const progress = giftProgress(gift, totals.sf);
  const goods = withOff(order.invoice === 'cf' ? totals.cf : totals.sf, off);
  const total = Math.round((goods + (ship ? ship.fee : 0)) * 100) / 100;
  const missing = orderMissing(order);
  const need = (field) => (tried && missing?.field === field ? <p className="so-need" role="alert">{missing.text}</p> : null);
  const patch = (value) => setCart((prev) => ({ ...prev, ...value }));

  const locate = () => {
    if (preview || locating) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) { setLocateNote('Tu navegador no comparte la ubicación. Tu asesor te confirma el costo del envío.'); return; }
    setLocating(true); setLocateNote('');
    const city = order.city;
    navigator.geolocation.getCurrentPosition(async (position) => {
      try {
        const lat = Math.round(position.coords.latitude * 1e6) / 1e6;
        const lng = Math.round(position.coords.longitude * 1e6) / 1e6;
        const data = await apiRequest('/api/site/delivery-quote', { method: 'POST', body: { lat, lng, city } });
        if (data?.available && data.in_range && Number.isFinite(Number(data.price_bs))) {
          patch({ ship: { lat, lng, city, fee: Number(data.price_bs), km: Number(data.distance_km) } });
        } else {
          patch({ ship: null });
          setLocateNote(data?.available
            ? `Estás a ${data.distance_km} km de la tienda de ${city}, fuera de la zona de entrega local. Tu asesor te confirma el costo.`
            : 'Ahora no se puede calcular el envío aquí. Tu asesor te confirma el costo.');
        }
      } catch {
        setLocateNote('No se pudo calcular el envío. Tu asesor te confirma el costo.');
      } finally { setLocating(false); }
    }, () => {
      setLocating(false);
      setLocateNote('No pudimos leer tu ubicación. Puedes seguir sin ella: tu asesor te confirma el costo del envío.');
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  };

  // El botón nunca está apagado: si falta algo, lo dice y lleva hasta ahí.
  const submit = (event) => {
    event.preventDefault();
    if (saving) return;
    if (missing) {
      setTried(true);
      const node = body.current?.querySelector(`[data-field="${missing.field}"]`);
      node?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      node?.querySelector('input, select')?.focus({ preventScroll: true });
      return;
    }
    if (!preview) onSave();
  };

  if (lines.length === 0) {
    return (
      <Sheet label="Tu pedido" onClose={onEmpty} side className="so-order">
        <p className="so-empty">Tu pedido está vacío.</p>
        <button type="button" className="so-btn is-ink" onClick={onEmpty}>Elegir un tablero</button>
      </Sheet>
    );
  }

  const hows = [
    ...STORE_CITIES.map((city) => ({ key: `recojo-${city}`, label: `Recojo en ${city}`, cost: 'Sin costo', on: mode === 'recojo' && order.city === city, pick: () => patch({ delivery: 'recojo', city, place: '' }) })),
    { key: 'entrega', label: 'Que me lo envíen', cost: shippingRange(shipping), on: mode === 'entrega', pick: () => patch({ delivery: 'entrega', city: mode === 'entrega' ? order.city : '' }) }
  ];
  const phone = phoneCheck(order.phone);
  const phoneOnly = missing?.field === 'phone' || missing?.field === 'name';

  return (
    <Sheet
      label="Tu pedido" onClose={onClose} side className="so-order"
      foot={(
        <>
          {saveError && <p className="so-error" role="alert">{saveError} Tu pedido sigue aquí. Intenta otra vez o <a data-tt-event="Contact" href={preview ? undefined : helpUrl} target="_blank" rel="noopener noreferrer">pide ayuda por WhatsApp</a>.</p>}
          <button type="submit" form="so-form" className="so-btn is-red is-big" aria-disabled={saving}>
            {saving ? 'Enviando…' : `Enviar pedido · ${formatBs(total)}`}
          </button>
          <p className="so-foot-note">Todavía no pagas. Un asesor te escribe por WhatsApp para confirmar el total y la entrega.</p>
        </>
      )}
    >
      <form id="so-form" ref={body} noValidate onSubmit={submit}>
        {order.saved && (
          <p className="so-note">Esto cambia tu pedido N.º {order.saved.id}. <button type="button" className="so-link" onClick={() => patch({ saved: null, request: null })}>Es otro pedido aparte</button></p>
        )}
        <ul className="so-lines">
          {lines.map((entry) => {
            const name = itemTitle(entry.item);
            const list = entry.qty * (order.invoice === 'cf' ? entry.cf : entry.sf);
            return (
              <li key={entry.sku}>
                <Thumb item={entry.item} />
                <span><b>{name}</b><small>{off > 0 && <s>{formatBs(list)}</s>} {formatBs(withOff(list, off))}</small></span>
                <Stepper qty={entry.qty} name={name} onSet={(n) => onSet(entry.sku, n)} />
              </li>
            );
          })}
        </ul>
        <div className="so-more">
          <AnotherBoard groups={boardGroups} onAdd={onAddBoard} />
          <button type="button" className="so-link" onClick={onMore}>+ Accesorios</button>
        </div>
        {!lines.some((entry) => isBoard(entry.item) || entry.item.is_combo) && <p className="so-note">Tu pedido va sin tablero.</p>}
        {otherUnits > 0 && <p className="so-note">También elegiste productos de {line?.key === 'armonia' ? 'Taller y garaje' : 'Casa u oficina'}. Van en otro pedido: siguen guardados ahí.</p>}

        <div className="so-seg" role="radiogroup" aria-label="Factura" data-field="invoice">
          {[['sf', 'Sin factura', totals.sf], ['cf', 'Con factura', totals.cf]].map(([key, label, amount]) => (
            <label key={key} className={order.invoice === key ? 'is-on' : ''}>
              <input type="radio" name="so-factura" checked={order.invoice === key} onChange={() => patch({ invoice: key })} />
              {label} <b>{formatBs(withOff(amount, off))}</b>
            </label>
          ))}
        </div>
        {need('invoice')}

        <fieldset className="so-how" data-field="how">
          <legend>¿Cómo lo recibes?</legend>
          {hows.map((how) => (
            <label key={how.key} className={how.on ? 'is-on' : ''}>
              <input type="radio" name="so-entrega" checked={how.on} onChange={how.pick} />
              <span>{how.label}</span><small>{how.cost}</small>
            </label>
          ))}
          {need('how')}
        </fieldset>
        {mode === 'entrega' && (
          <label className="so-field" data-field="city"><span>¿A qué ciudad?</span>
            <select value={order.city} onChange={(event) => patch({ city: event.target.value, place: '' })}>
              <option value="">Elige tu ciudad</option>
              {CITIES.map((city) => <option key={city} value={city}>{city}</option>)}
            </select>
            {need('city')}
          </label>
        )}
        {mode === 'entrega' && order.city === OTHER_CITY && (
          <label className="so-field" data-field="place"><span>Nombre de la ciudad o localidad</span>
            <input type="text" placeholder="Ej.: Uyuni" maxLength={40} autoComplete="address-level2" value={order.place || ''} onChange={(event) => patch({ place: event.target.value })} />
            {need('place')}
          </label>
        )}
        {deliveryReady(order) && <p className="so-hint">{deliveryNote(order, shipping)}</p>}
        {canLocate && (
          <div className="so-locate">
            {ship
              ? <button type="button" className="so-link" onClick={() => { setLocateNote(''); patch({ ship: null }); }}>Quitar mi ubicación</button>
              : <button type="button" className="so-link" onClick={locate} aria-disabled={locating}>{locating ? 'Calculando…' : 'Calcular el costo exacto con mi ubicación'}</button>}
            {locateNote && <p className="so-hint" role="status">{locateNote}</p>}
          </div>
        )}

        <div className="so-contact">
          <label className="so-field" data-field="name"><span>Nombre</span><input type="text" autoComplete="name" maxLength={120} value={order.name || ''} onChange={(event) => patch({ name: event.target.value })} /></label>
          <label className="so-field" data-field="phone"><span>Celular</span><input type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="8 dígitos" value={order.phone || ''} onChange={(event) => patch({ phone: event.target.value })} /></label>
          {tried && phoneOnly && need(missing.field)}
          {phone && !phone.ok && <p className="so-hint is-warn" role="status">{phone.text}</p>}
        </div>

        {board && !board.offer && <BillboardLine board={board} gift={gift} sfTotal={totals.sf} onOpen={onOpenPromo} big />}
        {progress?.earned && (
          <div className="so-gift">
            {progress.choice ? (
              <label className="so-field"><span>Elige tu regalo</span>
                <select value={giftSku || progress.options[0].sku} onChange={(event) => setGiftSku(event.target.value)}>
                  {progress.options.map((option) => <option key={option.sku} value={option.sku}>{option.name}</option>)}
                </select>
              </label>
            ) : `Tu regalo: ${gift.mode === 'eleccion' ? progress.options[0].name : progress.options.map((option) => option.name).join(' + ')}`}
            <small>Tu asesor lo confirma. Se reserva al pagar.</small>
          </div>
        )}
        {off > 0 && <p className="so-hint">Incluye {off}% de descuento de {promoName || 'la promoción'} en todos los productos.</p>}
        {off === 0 && percent > 0 && <p className="so-hint">Tu asesor aplica al confirmar el {percent}% de descuento por armar tu pedido aquí. El total de abajo es a precio de lista.</p>}
      </form>
    </Sheet>
  );
}
