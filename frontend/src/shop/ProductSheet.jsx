// Ficha de un accesorio o combo: foto grande, dos precios y agregar.
import { itemTitle, variantsOf } from '../siteOrder';
import { comboContents } from '../siteShop';
import { ColorPicker, Price, Sheet, Stepper, Thumb } from './ShopParts';

export default function ProductSheet({ item, items, qty, onSet, onPick, onClose, helpUrl, preview }) {
  const contents = item.is_combo ? comboContents(item, items) : [];
  const name = itemTitle(item);
  const variants = variantsOf(items, item);
  return (
    <Sheet
      label={name} onClose={onClose} className="so-product"
      foot={qty > 0
        ? <div className="so-product-in"><span>En tu pedido</span><Stepper qty={qty} name={name} onSet={(n) => onSet(item.sku, n)} /></div>
        : <button type="button" className="so-btn is-red is-big" onClick={() => { onSet(item.sku, 1); onClose(); }}>Agregar a mi pedido</button>}
    >
      <Thumb key={item.sku} item={item} className="is-photo" lazy={false} />
      {variants.length > 1 && <ColorPicker options={variants} value={item} onPick={onPick} />}
      <dl className="so-prices">
        <div><dt>Sin factura</dt><dd><Price item={item} /></dd></div>
        <div><dt>Con factura</dt><dd><Price item={item} cf /></dd></div>
      </dl>
      {item.is_combo && (
        <div className="so-contents">
          <b>Qué incluye</b>
          {contents.length > 0 ? <ul>{contents.map((part, i) => <li key={i}>{part.qty} × {part.name}</li>)}</ul> : <p>Pregunta el contenido por WhatsApp.</p>}
        </div>
      )}
      <p className="so-hint">{item.is_combo ? 'No incluye tornillos ni tarugos.' : `Código ${item.sku}.`} No incluye los objetos de la foto.</p>
      <a className="so-link" data-tt-event="Contact" href={preview ? undefined : helpUrl} target="_blank" rel="noopener noreferrer">Preguntar por WhatsApp</a>
    </Sheet>
  );
}
