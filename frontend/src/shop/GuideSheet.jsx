// «No sé qué necesito»: el cliente toca lo que tiene y el tablero se arma solo.
// Trabaja sobre el mismo pedido: lo que elige aquí queda elegido al cerrar.
import { useState } from 'react';
import { needsFor, sameColor, shortSize, sizeHint, sizeKey, suggestedBoard, boardTitle, itemTitle, shownVariant } from '../siteOrder';
import { formatBs } from '../siteShop';
import { BuyBar, ColorPicker, Sheet, Thumb } from './ShopParts';
import { withOff } from './shopShared';

export default function GuideSheet({ items, lineTabs, line, board, groups, cart, off, summary, totals, disabled, onSet, onPickBoard, onPickColor, onBuy, onClose }) {
  // La medida se sugiere mientras el cliente no haya elegido una.
  const [auto, setAuto] = useState(!cart.board);
  const [suggested, setSuggested] = useState(false);
  const needs = needsFor(items, line);
  const picked = needs.filter((need) => need.variants.some((item) => cart.qty[item.sku] > 0)).length;
  const toggle = (need) => {
    const chosen = need.variants.filter((item) => cart.qty[item.sku] > 0);
    const on = chosen.length > 0;
    if (on) chosen.forEach((item) => onSet(item.sku, 0)); else onSet(shownVariant(need.variants, { board }).sku, 1);
    if (!auto || cart.noBoard) return;
    const next = suggestedBoard(items, line, picked + (on ? -1 : 1), board);
    if (next && board && next.sku !== board.sku) onPickBoard(next.sku);
    setSuggested(true);
  };
  const group = groups.find((entry) => entry.key === sizeKey(board || {}));
  const why = !auto ? 'La medida que elegiste.' : suggested && picked > 0 ? 'La medida sugerida para lo que elegiste. Puedes cambiarla.' : 'Una medida para empezar. Puedes ampliar después.';
  return (
    <Sheet label="¿Qué quieres ordenar?" onClose={onClose} className="so-guide" foot={<BuyBar summary={summary} totals={totals} percent={off} disabled={disabled} onBuy={onBuy} />}>
      <p className="so-lead">Toca lo que tienes. Nosotros armamos el tablero.</p>
      {lineTabs}
      <div className="so-needs">
        {needs.map((need) => {
          const item = shownVariant(need.variants, { qty: cart.qty, board });
          const on = cart.qty[item.sku] > 0;
          return (
            <button key={need.key} type="button" aria-pressed={on} onClick={() => toggle(need)}>
              <Thumb key={item.sku} item={item} />
              <b>{need.label}</b>
              <small>{itemTitle(item)} · {formatBs(withOff(item.price, off))}</small>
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
