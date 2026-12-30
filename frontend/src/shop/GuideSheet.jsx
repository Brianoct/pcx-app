// «No sé qué necesito»: el cliente toca lo que tiene y el tablero se arma solo.
// Trabaja sobre el mismo pedido: lo que elige aquí queda elegido al cerrar.
import { useState } from 'react';
import { familyTitle, needsFor, placesFor, sameColor, shortSize, sizeHint, sizeKey, suggestedBoard, boardTitle, shownVariant } from '../siteOrder';
import { formatBs } from '../siteShop';
import { BuyBar, ColorPicker, Sheet, Thumb } from './ShopParts';
import { withOff } from './shopShared';

export default function GuideSheet({ items, lineTabs, line, board, groups, cart, off, summary, totals, disabled, onSet, onPickBoard, onPickColor, onBuy, onClose }) {
  // La medida se sugiere mientras el cliente no haya elegido una.
  const [auto, setAuto] = useState(!cart.board);
  const [suggested, setSuggested] = useState(false);
  const needs = needsFor(items, line);
  const picked = needs.filter((need) => need.variants.some((item) => cart.qty[item.sku] > 0)).length;
  // Lugar elegido y lo que se agregó por él: al cambiar de lugar se quita solo
  // eso, no lo que el cliente ya tenía.
  const [place, setPlace] = useState({ key: '', added: [] });
  const places = placesFor(needs, line);
  const chosenOf = (need) => need.variants.filter((item) => cart.qty[item.sku] > 0);
  const suggest = (count) => {
    if (!auto || cart.noBoard) return;
    const next = suggestedBoard(items, line, count, board);
    if (next && board && next.sku !== board.sku) onPickBoard(next.sku);
    setSuggested(true);
  };
  const add = (need) => onSet(shownVariant(need.variants, { board }).sku, 1);
  const drop = (need) => chosenOf(need).forEach((item) => onSet(item.sku, 0));
  const toggle = (need) => {
    const on = chosenOf(need).length > 0;
    if (on) drop(need); else add(need);
    setPlace((prev) => ({ ...prev, added: prev.added.filter((key) => key !== need.key) }));
    suggest(picked + (on ? -1 : 1));
  };
  const pickPlace = (next) => {
    const wanted = next.key === place.key ? [] : next.needs;
    const gone = needs.filter((need) => place.added.includes(need.key) && !wanted.includes(need.key) && chosenOf(need).length > 0);
    const fresh = needs.filter((need) => wanted.includes(need.key) && chosenOf(need).length === 0);
    gone.forEach(drop);
    fresh.forEach(add);
    setPlace({ key: wanted.length > 0 ? next.key : '', added: [...place.added.filter((key) => wanted.includes(key)), ...fresh.map((need) => need.key)] });
    suggest(picked - gone.length + fresh.length);
  };
  const group = groups.find((entry) => entry.key === sizeKey(board || {}));
  const why = !auto ? 'La medida que elegiste.' : suggested && picked > 0 ? 'La medida sugerida para lo que elegiste. Puedes cambiarla.' : 'Una medida para empezar. Puedes ampliar después.';
  return (
    <Sheet label="¿Qué quieres ordenar?" onClose={onClose} className="so-guide" foot={<BuyBar summary={summary} totals={totals} percent={off} disabled={disabled} onBuy={onBuy} />}>
      <p className="so-lead">{places.length > 0 ? 'Elige el lugar y te sugerimos qué llevar, o toca lo que tienes.' : 'Toca lo que tienes. Nosotros armamos el tablero.'}</p>
      {lineTabs}
      {places.length > 0 && (
        <div className="so-rooms" role="group" aria-label="Lugar">
          {places.map((entry) => <button key={entry.key} type="button" aria-pressed={entry.key === place.key} onClick={() => pickPlace(entry)}>{entry.label}</button>)}
        </div>
      )}
      <div className="so-needs">
        {needs.map((need) => {
          const item = shownVariant(need.variants, { qty: cart.qty, board });
          const on = cart.qty[item.sku] > 0;
          return (
            <button key={need.key} type="button" aria-pressed={on} onClick={() => toggle(need)}>
              <Thumb key={item.sku} item={item} />
              <b>{need.label}</b>
              <small>{need.named ? '' : `${familyTitle(need.variants)} · `}<span>{formatBs(withOff(item.price, off))}</span></small>
              {on && <span className="so-tick" aria-hidden="true">✓</span>}
            </button>
          );
        })}
      </div>
      {board && !cart.noBoard && (
        <section className="so-yours">
          <h3>Tu tablero</h3>
          <div className="so-yours-row">
            <Thumb item={board} />
            <div>
              <b>{boardTitle(board)}</b>
              <p>{why}</p>
              {group && <ColorPicker options={group.variants} value={board} onPick={onPickColor} />}
            </div>
          </div>
          <div className="so-sizes" role="group" aria-label="Medida">
            {groups.map((entry) => {
              const item = sameColor(entry, board);
              return (
                <button key={entry.key} type="button" aria-pressed={entry.key === sizeKey(board)} onClick={() => { setAuto(false); onPickBoard(item.sku); }}>
                  <b>{shortSize(item)}</b><span>{formatBs(withOff(item.price, off))}</span>
                </button>
              );
            })}
          </div>
          <p className="so-hint">Medidas en cm. {sizeHint(board)}</p>
        </section>
      )}
    </Sheet>
  );
}
