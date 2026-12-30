// Compra en el sitio público con la menor fricción posible. El tablero que se
// ve arriba ya es el pedido: se cambia de color o medida con un toque, se le
// suman accesorios y se pide con uno de los dos botones de precio, que además
// responden si va con factura. Quien no sabe qué necesita abre la guía, que
// trabaja sobre el mismo pedido.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from './apiClient';
import { linePhoto } from './holidays';
import { trackEvent } from './publicEvents';
import { imageSrc } from './siteMedia';
import {
  addAnotherBoard, addBoardBack, currentBoard, currentLine, familyTitle, groupAccessories, itemColor, itemTitle, matchBoardColor, orderQty, orderSummary,
  orderedAccessories, pickBoard, sameColor, setItemQty, shownVariant, tidyCart, shortSize, sizeHint, sizeKey, stashedUnits, switchLine
} from './siteOrder';
import {
  LINES, buildMessage, cartLines, cartTotals, clientNote, emptyCart, formatBs, giftProgress, groupBoards, helpMessage, inLine,
  isAccessory, isBoard, lineSizeKeys, loadCart, localShip, matchesSearch, productsJsonLd, quotePayload, requestFor, saveCart, savedQuoteFor
} from './siteShop';
import { track } from './siteTrack';
import GuideSheet from './shop/GuideSheet';
import OrderSheet, { SentView } from './shop/OrderSheet';
import ProductSheet from './shop/ProductSheet';
import { BillboardStrip, BuyBar, CalendarStrip, ColorPicker, OfferBanner, PromoSheet, Sheet, Stepper, Thumb } from './shop/ShopParts';
import { PromoPercent, productImage, withOff } from './shop/shopShared';
import './shop/shop.css';

const FIRST_ACCESSORIES = 8;
const newKey = () => { try { return crypto.randomUUID(); } catch { return `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}${Math.random().toString(36).slice(2, 8)}`; } };

function LineTabs({ lines, value, onPick }) {
  if (lines.length < 2) return null;
  return (
    <div className="so-tabs" role="group" aria-label="Para dónde es">
      {lines.map((def) => <button key={def.key} type="button" aria-pressed={value === def.key} onClick={() => onPick(def.key)}>{def.use}</button>)}
    </div>
  );
}

// Accesorio, combo o tablero encontrado: foto, precio y un solo botón. Un
// accesorio en varios colores es una sola tarjeta con sus colores.
function ItemCard({ variants, item, order, off, onSet, onOpen, onPick, onColor }) {
  const name = itemTitle(item);
  const qty = order[item.sku] || 0;
  const others = variants.filter((entry) => entry.sku !== item.sku && order[entry.sku] > 0);
  return (
    <li className="so-card">
      <button type="button" className="so-card-photo" onClick={onOpen} aria-label={`Ver ${name}`}><Thumb key={item.sku} item={item} /></button>
      <span className="so-card-name">
        {familyTitle(variants)}{variants.some((entry) => entry.best_seller_rank > 0) && <em>Más vendido</em>}
        {others.length > 0 && <small>En tu pedido: {others.map((entry) => `${order[entry.sku]} ${itemColor(entry).label.toLowerCase()}`).join(', ')}</small>}
      </span>
      {variants.length > 1 && <ColorPicker options={variants} value={item} onPick={onColor} />}
      {onPick ? <button type="button" className="so-add" onClick={onPick}>Elegir · {formatBs(withOff(item.price, off))}</button>
        : qty > 0 ? <Stepper qty={qty} name={name} onSet={(n) => onSet(item.sku, n)} />
          : <button type="button" className="so-add" onClick={() => onSet(item.sku, 1)} aria-label={`Agregar ${name}`}>Agregar · {formatBs(withOff(item.price, off))}</button>}
    </li>
  );
}

// `board`: cartelera del inicio (promoBoard en siteShop.js) o null.
export default function SiteShop({ content, section, preview = false, campaign = null, board: promo = null, gift = null, onLineChange = null }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [cart, setCart] = useState(() => (preview || typeof window === 'undefined' ? emptyCart() : loadCart(window.localStorage)));
  const [view, setView] = useState(''); // '' | 'order' | 'guide' | 'promo'
  const [editing, setEditing] = useState(false);
  const [sheetSku, setSheetSku] = useState('');
  const [colors, setColors] = useState({}); // color elegido en cada tarjeta
  const [showAll, setShowAll] = useState(false);
  const [search, setSearch] = useState('');
  const [giftSku, setGiftSku] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const openSheet = useCallback((sku) => {
    setSheetSku(sku);
    if (preview) return;
    const url = new URL(window.location.href);
    if (sku) url.searchParams.set('p', sku); else url.searchParams.delete('p');
    window.history.replaceState(window.history.state, '', url);
  }, [preview]);

  useEffect(() => {
    let alive = true;
    apiRequest('/api/site/products')
      .then((data) => {
        if (!alive) return;
        const combos = section?.show_combos === false ? [] : (data?.combos || []);
        const all = [...(data?.products || []), ...combos].map((item) => ({ ...item, sku: String(item.sku || '').toUpperCase(), price_cf: item.price_cf ?? item.price }));
        setItems(all);
        // Enlace directo a un producto (anuncios): ?p=T9495N deja elegido ese
        // tablero; un accesorio o combo abre su ficha.
        const asked = String(new URLSearchParams(window.location.search).get('p') || '').toUpperCase();
        const wanted = asked ? all.find((item) => item.sku === asked) || all.find((item) => item.replaces === asked) : null;
        if (all.length > 0) setCart((prev) => tidyCart(prev, all));
        if (!wanted) return;
        setCart((prev) => {
          const from = currentLine(prev, all);
          const moved = wanted.product_line && wanted.product_line !== from ? switchLine(prev, from, wanted.product_line) : prev;
          return isBoard(wanted) ? pickBoard(moved, currentBoard(moved, all, currentLine(moved, all)), wanted.sku) : moved;
        });
        if (!isBoard(wanted)) setSheetSku(wanted.sku);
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

  const all = useMemo(() => items || [], [items]);
  const line = currentLine(cart, all);
  const board = currentBoard(cart, all, line);
  const availableLines = useMemo(() => LINES.filter((def) => all.some((item) => item.product_line === def.key)), [all]);
  const groups = useMemo(() => groupBoards(all, line), [all, line]);
  const accessories = useMemo(() => groupAccessories(orderedAccessories(all, line)), [all, line]);
  const combos = useMemo(() => all.filter((item) => item.is_combo && inLine(item, line)), [all, line]);
  // Buscar un color muestra ese color; los otros siguen en la misma tarjeta.
  const found = useMemo(() => {
    if (!search.trim()) return null;
    const matches = (item) => matchesSearch(item, search);
    return groupAccessories([...accessories.flatMap((group) => group.variants), ...all.filter((item) => !isAccessory(item) && inLine(item, line))])
      .map((group) => ({ ...group, match: group.variants.find(matches) })).filter((group) => group.match);
  }, [all, accessories, line, search]);
  // Lo que se pide: lo agregado más el tablero elegido.
  const order = useMemo(() => ({ ...cart, qty: orderQty(cart, board) }), [cart, board]);
  const lines = useMemo(() => cartLines(order, all).sort((a, b) => Number(isBoard(b.item)) - Number(isBoard(a.item))), [order, all]);
  const totals = useMemo(() => cartTotals(lines), [lines]);
  const summary = orderSummary(lines);

  const sizeKeys = useMemo(() => lineSizeKeys(all, line).join(','), [all, line]);
  useEffect(() => { onLineChange?.(line, sizeKeys); }, [line, sizeKeys, onLineChange]);

  // Estadísticas: «empezó a elegir» una vez, y la línea una vez por línea.
  const seenLines = useRef(new Set());
  const noteChoice = (key = line) => {
    if (preview) return;
    track('order_start', {}, { once: true });
    if (!key || seenLines.current.has(key)) return;
    seenLines.current.add(key);
    track('line', { line: key });
  };

  const pickLine = (key) => { noteChoice(key); setSearch(''); setShowAll(false); setCart((prev) => switchLine(prev, currentLine(prev, all), key)); };
  const chooseBoard = (sku) => { noteChoice(); setCart((prev) => pickBoard(prev, currentBoard(prev, all, currentLine(prev, all)), sku)); };
  const setQty = (sku, qty) => {
    const item = all.find((entry) => entry.sku === sku);
    if (!item) return;
    noteChoice();
    if (!preview && qty > 0 && !(order.qty[sku] > 0)) track('add', { sku, line: item.product_line || line });
    setCart((prev) => setItemQty(prev, all, currentBoard(prev, all, currentLine(prev, all)), sku, qty));
  };
  const addBoard = (sku) => setCart((prev) => addAnotherBoard(prev, currentBoard(prev, all, currentLine(prev, all)), sku));

  // Tocar un precio abre el pedido y ya responde la factura.
  const buy = (invoice) => {
    if (lines.length === 0) return;
    noteChoice();
    if (!preview) {
      track('add', { sku: lines[0].sku, line }, { once: true });
      track('invoice', {}, { once: true });
    }
    setCart((prev) => ({ ...prev, invoice }));
    setEditing(false);
    setSaveError('');
    setView('order');
  };
  const goTo = (id) => { setView(''); setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); };

  const number = String(content?.whatsapp?.number || '').replace(/\D/g, '');
  const livePromo = promo && !promo.idle ? promo : null;
  const percent = campaign?.live ? Number(campaign.selfPercent || 0) : 0;
  // Campaña cuyo descuento aplica el servidor al guardar: los precios se ven
  // ya rebajados. Otro descuento web se muestra a precio de lista y se avisa.
  const promoApplied = percent > 0 && Boolean(campaign?.applied);
  const off = promoApplied ? percent : 0;
  const progress = giftProgress(gift, totals.sf);
  const chosenGift = progress ? (progress.options.find((option) => option.sku === giftSku) || progress.options[0]) : null;
  const giftNote = !progress?.earned ? ''
    : gift.mode === 'eleccion' ? `Regalo elegido: ${chosenGift.name}` : `Regalo: ${progress.options.map((option) => option.name).join(' + ')}`;
  const saved = savedQuoteFor(order);
  const message = buildMessage({ shipFee: localShip(order)?.fee ?? null, intro: section?.message_intro, lines, invoice: order.invoice, city: order.city, place: order.place, delivery: order.delivery, reference: saved?.id || 0, name: order.name, promoNote: promo?.offer ? '' : (promo?.title || ''), giftNote, percent, promoName: campaign?.name, allProducts: promoApplied && !campaign?.selfServeOnly });
  const waUrl = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
  const sheetItem = sheetSku ? all.find((item) => item.sku === sheetSku) : null;
  const helpUrl = `https://wa.me/${number}?text=${encodeURIComponent(helpMessage({ product: sheetItem, lines, promoTitle: promo?.title || '' }))}`;

  // El color tocado en la ficha queda también en su tarjeta.
  const pickSheetColor = (sku) => {
    const group = accessories.find((entry) => entry.variants.some((item) => item.sku === sku));
    if (group) setColors((prev) => ({ ...prev, [group.key]: sku }));
    openSheet(sku);
  };

  // Envía el pedido: queda guardado en PCX con vendedor y aviso. La clave se
  // conserva con el pedido: si falla o se repite el toque, el reintento usa la
  // misma y el servidor no crea otro.
  const send = async () => {
    if (preview || saving) return;
    const request = requestFor(order, newKey);
    // Lo que el cliente eligió o vio va primero (regalo, descuento); el título de la promo, al final, es lo único que podría recortarse.
    const essentials = [giftNote ? `${giftNote} (sin aplicar: ventas lo confirma)` : '', percent > 0 && !promoApplied ? `Descuento web mostrado: ${percent}% (${campaign?.name || 'promoción'}), sin aplicar al total guardado` : ''].filter(Boolean);
    const note = clientNote(essentials, promo?.title ? `Promo vista: ${promo.title}` : '');
    setCart((prev) => ({ ...prev, request }));
    setSaving(true); setSaveError('');
    try {
      const data = await apiRequest('/api/site/quotes', { method: 'POST', body: quotePayload(order, request, note) });
      if (!Number.isInteger(data?.quote_id)) throw new Error('No se pudo enviar el pedido.');
      setCart((prev) => ({ ...prev, saved: { id: data.quote_id, sig: request.sig, total: Number(data.total) || 0, percent: Number(data.discount_percent) || 0, delivery: data.delivery_fee === null || data.delivery_fee === undefined ? null : Number(data.delivery_fee) } }));
      setEditing(false);
      track('send', { units: totals.units, total: Number(data.total) || 0, line });
      trackEvent('SubmitForm', { content_name: 'Pedido web' });
    } catch (err) {
      setSaveError(String(err?.message || 'No se pudo enviar el pedido.').replace(/\.?$/, '.'));
    } finally { setSaving(false); }
  };
  const restart = () => {
    setCart((prev) => ({ ...emptyCart(), line, name: prev.name, phone: prev.phone, city: prev.city, place: prev.place, delivery: prev.delivery }));
    setView('');
    window.scrollTo({ top: 0 });
  };

  const buyBar = { summary, totals, percent: off, disabled: lines.length === 0, onBuy: buy };
  const tabs = <LineTabs lines={availableLines} value={line} onPick={pickLine} />;
  const group = board ? groups.find((entry) => entry.key === sizeKey(board)) : null;
  // Sin foto propia, un tablero de color negro de Armonía usa la foto de la
  // línea; los demás se dibujan con su medida y color.
  const reference = board && !board.image_url && line === 'armonia' && /negro/i.test(board.name) ? imageSrc(linePhoto(content, line)) : '';
  const shownAccessories = showAll ? accessories : accessories.slice(0, FIRST_ACCESSORIES);
  const card = ({ key, variants, match = null }) => {
    const only = match && !variants.every((entry) => matchesSearch(entry, search)) ? match.sku : '';
    const item = shownVariant(variants, { picked: colors[key] || only, qty: order.qty, board });
    return (
      <ItemCard
        key={variants[0].sku} variants={variants} item={item} order={order.qty} off={off} onSet={setQty}
        onColor={(sku) => setColors((prev) => ({ ...prev, [key]: sku }))}
        onOpen={() => (isBoard(item) ? (chooseBoard(item.sku), goTo('cotizar')) : openSheet(item.sku))}
        onPick={isBoard(item) ? () => { chooseBoard(item.sku); goTo('cotizar'); } : null}
      />
    );
  };

  return (
    <PromoPercent.Provider value={off}>
      {promo && (promo.idle
        ? <CalendarStrip board={promo} onOpen={() => setView('promo')} />
        : promo.offer && percent > 0
          ? <OfferBanner board={promo} percent={percent} name={campaign?.name} onOpen={() => setView('promo')} />
          : <BillboardStrip board={promo} onOpen={() => setView('promo')} />)}

      <section className="so-hero" id="cotizar">
        <div className="so-hero-in">
          <div className="so-hero-head">
            <h1>Tableros metálicos para ordenar tu pared</h1>
            {tabs}
            {board && (
              <button type="button" className="so-unsure" onClick={() => { noteChoice(); setView('guide'); }}>
                <b>¿No sabes qué necesitas?</b> <span>Te lo armamos</span>
              </button>
            )}
          </div>
          <div className="so-photo">
            {board && <Thumb key={board.sku} item={board} src={reference} lazy={false} />}
            {reference && <span>Accesorios no incluidos</span>}
            {!items && !error && <p className="so-empty">Cargando productos…</p>}
          </div>
          <div className="so-choose">
            {error && <p className="so-error">{error}. <a data-tt-event="Contact" href={helpUrl} target="_blank" rel="noopener noreferrer">Pide por WhatsApp</a>.</p>}
            {board && (
              <>
                {group && <ColorPicker options={group.variants} value={board} onPick={chooseBoard} />}
                <div className="so-sizes" role="group" aria-label="Medida">
                  {groups.map((entry) => {
                    const item = sameColor(entry, board);
                    return (
                      <button key={entry.key} type="button" aria-pressed={entry.key === sizeKey(board)} onClick={() => chooseBoard(item.sku)}>
                        <b>{shortSize(item)}</b>
                        <span>{off > 0 && <s>{formatBs(item.price)}</s>} {formatBs(withOff(item.price, off))}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="so-hint">Medidas en cm. {sizeHint(board)}</p>
                {cart.noBoard && <p className="so-note">Tu pedido va sin este tablero. <button type="button" className="so-link" onClick={() => setCart((prev) => addBoardBack(prev, board))}>Agregarlo</button></p>}
              </>
            )}
          </div>
        </div>
      </section>

      {accessories.length > 0 && (
        <section className="so-extras" id="accesorios">
          <div className="so-wide">
            <h2>Agrega los accesorios</h2>
            <p>Elige solo los que necesitas.</p>
            {showAll && <input type="search" className="so-search" placeholder="Buscar, por ejemplo martillo" aria-label="Buscar productos" value={search} onChange={(event) => setSearch(event.target.value)} />}
            {found
              ? found.length === 0
                ? <p className="so-empty">No encontramos «{search.trim()}».</p>
                : <ul className="so-cards is-grid">{found.map(card)}</ul>
              : <ul className={`so-cards ${showAll ? 'is-grid' : ''}`}>{shownAccessories.map(card)}</ul>}
            {!showAll && accessories.length > FIRST_ACCESSORIES && <button type="button" className="so-link" onClick={() => setShowAll(true)}>Ver los {accessories.length} accesorios</button>}
          </div>
        </section>
      )}
      {combos.length > 0 && (
        <section className="so-extras is-combos" id="combos">
          <div className="so-wide">
            <h2>Combos ya armados</h2>
            <p>Tablero y accesorios en un solo precio.</p>
            <ul className="so-cards">{combos.map((item) => card({ key: item.sku, variants: [item] }))}</ul>
          </div>
        </section>
      )}

      {items && <div className="so-bar"><BuyBar {...buyBar} /></div>}

      {sheetItem && !view && (
        <ProductSheet item={sheetItem} items={all} qty={order.qty[sheetItem.sku] || 0} onSet={setQty} onPick={pickSheetColor} onClose={() => openSheet('')} helpUrl={helpUrl} preview={preview} />
      )}
      {view === 'guide' && (
        <GuideSheet
          key={line} items={all} lineTabs={tabs} line={line} board={board} groups={groups} cart={cart} off={off} summary={summary} totals={totals}
          disabled={lines.length === 0} onSet={setQty} onPickBoard={chooseBoard} onBuy={buy} onClose={() => setView('')}
          onPickColor={(sku) => { chooseBoard(sku); setCart((prev) => matchBoardColor(prev, all, all.find((item) => item.sku === sku))); }}
        />
      )}
      {view === 'order' && (saved && !editing ? (
        <Sheet label="Pedido enviado" onClose={() => setView('')} side className="so-order is-sent">
          <SentView
            saved={saved} order={order} phone={order.phone} waUrl={waUrl} onEdit={() => setEditing(true)} onRestart={restart}
            discountNote={percent > 0 && !promoApplied ? `Tu asesor aplica al confirmar el ${percent}% de descuento.` : ''}
          />
        </Sheet>
      ) : (
        <OrderSheet
          order={order} setCart={setCart} lines={lines} totals={totals} off={off} percent={percent} promoName={campaign?.name || ''} shipping={content?.shipping}
          boardGroups={groups} board={livePromo} gift={gift} giftSku={giftSku} setGiftSku={setGiftSku} otherUnits={stashedUnits(cart, line)}
          preview={preview} saving={saving} saveError={saveError} helpUrl={helpUrl} onSet={setQty} onAddBoard={addBoard} onOpenPromo={() => setView('promo')}
          onSave={send} onClose={() => setView('')} onMore={() => goTo('accesorios')}
          onEmpty={() => { setCart((prev) => addBoardBack(prev, board)); setView(''); }}
        />
      ))}
      {view === 'promo' && promo && <PromoSheet board={promo} gift={gift} content={content} onClose={() => setView('')} />}
    </PromoPercent.Provider>
  );
}
