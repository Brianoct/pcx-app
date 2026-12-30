// Lo que va debajo de la compra: medidas, lo que hay que saber antes de pedir
// y las tiendas. Los textos salen del contenido que se edita en Sitio web.
import { guideRowFits } from '../siteShop';

const filled = (list, key) => (Array.isArray(list) ? list : []).filter((row) => row && String(row[key] || '').trim());

const Rows = ({ rows }) => (
  <dl className="so-rows">{rows.map(([title, text], i) => <div key={i}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
);

// Qué línea y qué medida: las medidas de la línea que se está viendo van solas.
export function ShopGuide({ guide, line = '', sizeKeys = null, helpUrl = '' }) {
  const sizes = filled(guide?.sizes, 'place').filter((row) => guideRowFits(row.pick, sizeKeys)).map((row) => [row.place, row.pick]);
  const lines = [['Taller y garaje: PCX Acero', guide?.acero, 'acero'], ['Casa u oficina: PCX Armonía', guide?.armonia, 'armonia']]
    .filter(([, text]) => String(text || '').trim()).sort((a, b) => Number(b[2] === line) - Number(a[2] === line));
  return (
    <section className="so-below" id="elegir">
      <div className="so-wide">
        <h2>¿Cuál me conviene?</h2>
        <div className="so-two">
          <Rows rows={sizes} />
          <Rows rows={lines} />
        </div>
        {helpUrl && <a className="so-link" data-tt-event="Contact" href={helpUrl} target="_blank" rel="noopener noreferrer">Preguntar por WhatsApp</a>}
      </div>
    </section>
  );
}

export function BeforeBuying({ guide, info }) {
  const facts = filled(guide?.facts, 'title').map((row) => [row.title, row.text]);
  const rows = filled(info, 'q').map((row) => [row.q, row.a]);
  return (
    <section className="so-below is-plain" id="info">
      <div className="so-wide">
        <h2>Antes de pedir</h2>
        <div className="so-two"><Rows rows={facts} /><Rows rows={rows} /></div>
      </div>
    </section>
  );
}

export function ShopStores({ stores, hours }) {
  const places = (stores?.items || []).filter((store) => store && store.city);
  if (places.length === 0) return null;
  return (
    <section className="so-stores" id="tiendas">
      <div className="so-wide">
        <h2>Hecho en Bolivia. Ven a verlo.</h2>
        <div className="so-places">
          {places.map((store, i) => {
            const text = <><b>{[store.city, store.kind].filter(Boolean).join(', ')}</b><span>{store.address}</span></>;
            return store.maps
              ? <a key={i} href={store.maps} target="_blank" rel="noopener noreferrer">{text}<em>Ver en el mapa</em></a>
              : <div key={i}>{text}</div>;
          })}
          {filled(hours, 'days').length > 0 && (
            <div><b>Horario</b>{filled(hours, 'days').map((row, i) => <span key={i}>{row.days}, {row.hours}</span>)}</div>
          )}
        </div>
      </div>
    </section>
  );
}
