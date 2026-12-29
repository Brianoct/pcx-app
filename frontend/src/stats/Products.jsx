import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import NavIcon from '../NavIcon';
import { bs, changeText } from '../home/homeRules';
import { PRODUCT_VIEWS, marginTone, productView, unitChange } from './statsRules';

const EMPTY = { margen: 'Ningún producto vendido deja menos de 20%.', sincosto: 'Todo lo del catálogo tiene su costo cargado.' };
// En el celular cada producto ocupa más alto: se muestran menos de entrada.
const SHORT = window.matchMedia?.('(max-width: 767px)').matches ? 5 : 10;
const COLOR = { N: '#1f2937', AM: '#eab308', AP: '#0f766e', PL: '#9ca3af', R: '#dc2626', B: '#ffffff' };

// Qué deja plata: ganancia real de cada producto en el periodo, ya con
// descuentos y comisiones. Tocar una fila abre su costo.
export default function Products({ products, lines, colors, against }) {
  const navigate = useNavigate();
  const [view, setView] = useState('ganancia');
  const [all, setAll] = useState(false);
  const rows = productView(products, view);
  const shown = all ? rows : rows.slice(0, SHORT);
  const catalog = view === 'catalogo';
  const count = { margen: productView(products, 'margen').length, sincosto: products.filter((p) => p.direct_cost === null && p.units > 0).length };
  const open = (sku) => navigate(sku.startsWith('COMBO_') ? '/combos' : `/admin?tab=estructura&sku=${encodeURIComponent(sku)}`);

  return (
    <section aria-labelledby="st-products">
      <h2 id="st-products">Qué deja ganancia</h2>
      <div className="hm-list">
        <div className="seg st-views" role="group" aria-label="Qué productos ver">
          {PRODUCT_VIEWS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => { setView(key); setAll(false); }}>
              {label}{count[key] > 0 && <span className="stage-tab-count">{count[key]}</span>}
            </button>
          ))}
        </div>
        {shown.length === 0 ? <p className="hm-empty">{EMPTY[view] || 'Sin ventas en el periodo.'}</p> : (
          <div className="hm-table-wrap">
            <table className="hm-table st-table">
              <thead><tr><th>Producto</th><th>Vendidos</th><th>Ventas</th><th>{catalog ? 'Precio SF' : 'Costo c/u'}</th><th>Ganancia</th><th>{catalog ? 'Margen de lista' : 'Margen'}</th></tr></thead>
              <tbody>
                {shown.map((p) => {
                  const margin = catalog ? p.list_margin_pct : p.margin_pct;
                  return (
                    <tr key={p.sku} onClick={() => open(p.sku)}>
                      <td><button type="button" onClick={(event) => { event.stopPropagation(); open(p.sku); }}>{p.name}</button></td>
                      <td data-l="Vendidos">{p.units} <small>{unitChange(p.units, p.prev_units)}</small></td>
                      <td data-l="Ventas">{bs(p.revenue)}</td>
                      <td className={catalog ? '' : 'st-extra'} data-l={catalog ? 'Precio SF' : 'Costo c/u'}>{catalog ? bs(p.list_price) : p.direct_cost === null ? <em>sin costo</em> : <>{bs(p.direct_cost)}{p.real_delta_pct !== null && Math.abs(p.real_delta_pct) >= 5 && <small> real {p.real_delta_pct > 0 ? '+' : '−'}{Math.abs(Math.round(p.real_delta_pct))}%</small>}</>}</td>
                      <td data-l="Ganancia">{p.profit === null ? '—' : bs(p.profit)}</td>
                      <td data-l="Margen" className={marginTone(margin)}>{margin === null ? '—' : `${Math.round(margin)}%`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > SHORT && <p className="hm-note"><button type="button" className="stk-link" onClick={() => setAll(!all)}>{all ? 'Ver menos' : `Ver los ${rows.length}`}</button></p>}
      </div>

      <div className="hm-lists hm-gap">
        <div className="hm-list">
          <h3><NavIcon name="package" /> Acero y Armonía</h3>
          <dl className="hm-bars st-shares">
            {lines.map((line) => (
              <div key={line.key}>
                <dt>{line.label}</dt>
                <dd><span className="hm-meter"><i style={{ width: `${Math.min(100, line.pct)}%` }} /></span><b>{bs(line.sales)}</b><small>{Math.round(line.pct)}%</small></dd>
                <p>{[`${line.units} piezas`, line.margin_pct !== null && `deja ${Math.round(line.margin_pct)}%`, changeText(line.sales, line.prev_sales, against)].filter(Boolean).join(' · ')}</p>
              </div>
            ))}
          </dl>
        </div>
        {colors.map((group) => (
          <div className="hm-list" key={group.base}>
            <h3><NavIcon name="factory" /> Colores de {group.name}</h3>
            <dl className="hm-bars st-colors">
              {group.colors.map((color) => (
                <div key={color.code}>
                  <dt><i style={{ background: COLOR[color.code] || '#cbd5e1' }} /> {color.label}</dt>
                  <dd><span className="hm-meter"><i style={{ width: `${(color.units / group.colors[0].units) * 100}%` }} /></span><b>{color.units}</b></dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
