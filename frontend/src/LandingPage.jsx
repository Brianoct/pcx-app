// Página de inicio pública (pcxind.com). El diseño (grilla, colores,
// tipografía) vive aquí; el contenido —textos, fotos, precios, orden y
// visibilidad de secciones— llega de /api/site/home y lo edita Marketing
// desde la app sin tocar código. Mientras carga (o si la API falla) se
// muestra el contenido inicial embebido, así el visitante nunca ve una
// página en blanco.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import PublicNav from './PublicNav';
import { apiRequest } from './apiClient';
import { DEFAULT_HOME } from './siteDefaults';
import { imageSrc, videoEmbedUrl } from './siteMedia';
import PublicQuote from './PublicQuote';
import { campaignFromServer, getCampaign, getEndedOffer, getEndedOffers } from './cyberMonday';
import { getHolidays, giftPromoTitle, holidayPromo } from './holidays';
import { GiftPromo, HolidayGreeting, HolidayTop } from './HolidayHome';
import { track } from './siteTrack';
import TeamLink from './TeamLink';
import SiteShop from './SiteShop';
import { boardCalendar, guideRowFits, lineDef, lineLabel, newShopEnabled, promoBoard } from './siteShop';

const waUrl = (whatsapp) => {
  const number = String(whatsapp?.number || '').replace(/\D/g, '');
  const message = String(whatsapp?.message || '');
  return `https://wa.me/${number}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
};

const waLink = (whatsapp, message) => {
  const number = String(whatsapp?.number || '').replace(/\D/g, '');
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
};

const assistedMessage = (campaign) => (campaign.live && campaign.assistedPercent > 0
  ? `Hola PCX, quiero que un asesor me ayude con mi pedido de ${campaign.name} (${campaign.assistedPercent}% de descuento${campaign.selfPercent === campaign.assistedPercent ? '' : ' con asesor'}).`
  : 'Hola PCX, quiero que un asesor me ayude a armar mi pedido.');

// Franja superior: anuncia la oferta antes de que empiece y mientras dura.
function CampaignStrip({ campaign }) {
  // Black Friday tiene su propio banner grande debajo del menú.
  if (campaign.key === 'bf') return null;
  if (!campaign.live && !campaign.teaser) return null;
  const samePercent = campaign.selfPercent === campaign.assistedPercent;
  return (
    <div className={`lp-cm-strip ${campaign.live ? 'is-live' : ''} ${campaign.key === 'bf' ? 'is-bf' : ''}`} role="note">
      {!campaign.live
        ? <><strong>{campaign.name}</strong> · {campaign.datesLabel} · hasta {campaign.selfPercent}% de descuento</>
        : samePercent
          ? <><strong>{campaign.name}</strong> · {campaign.selfPercent}% de descuento en todos los productos · {campaign.endsLabel}</>
          : campaign.assistedPercent > 0
            ? <><strong>{campaign.name}</strong> · {campaign.selfPercent}% armando tu pedido aquí · {campaign.assistedPercent}% con un asesor · {campaign.endsLabel}</>
            : <><strong>{campaign.name}</strong> · {campaign.selfPercent}% de descuento armando tu pedido aquí · {campaign.endsLabel}</>}
    </div>
  );
}

// Banner de Black Friday: bloque grande de campaña, lo primero de la página.
// Reemplaza a la franja delgada mientras dura la promoción.
function PromoBanner({ campaign, content, preview }) {
  if (!campaign.live || campaign.key !== 'bf') return null;
  const goToQuote = () => document.getElementById('cotizar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <section className="lp-bf" aria-label="Promoción Black Friday">
      <div className="lp-bf-inner">
        <div className="lp-bf-brand">
          <span className="lp-bf-tag">Oferta especial</span>
          <p className="lp-bf-title"><span>Black</span><span>Friday</span></p>
        </div>
        <div className="lp-bf-offer">
          <p className="lp-bf-percent">{campaign.selfPercent}%<small>de descuento</small></p>
          <p className="lp-bf-line">En todos los productos</p>
          <p className="lp-bf-dates">Hasta el domingo 29 de noviembre</p>
          <div className="lp-bf-actions">
            <button type="button" className="lp-bf-btn is-main" onClick={goToQuote}>Ver productos</button>
            <a
              className="lp-bf-btn"
              data-tt-event="Contact"
              href={preview ? undefined : waLink(content.whatsapp, assistedMessage(campaign))}
              target="_blank"
              rel="noopener noreferrer"
            >
              Hablar con un asesor
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

// Las dos formas de comprar: con un asesor por WhatsApp o armando el pedido
// uno mismo. Es lo primero que ve el visitante.
function Doors({ campaign, content, preview }) {
  const goToQuote = () => document.getElementById('cotizar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <section className="lp-cm" id="comprar">
      <div className="lp-cm-head">
        <p className="lp-eyebrow">{campaign.live ? `${campaign.name} · ${campaign.datesLabel}` : 'Tableros organizadores PCX'}</p>
        <h2 className="lp-cm-title">Compra tu tablero como prefieras.</h2>
        <p className="lp-cm-sub">
          {campaign.live
            ? (campaign.selfPercent === campaign.assistedPercent
              ? `${campaign.selfPercent}% de descuento en todos los productos, armes tu pedido aquí o con ayuda de un asesor.`
              : campaign.assistedPercent > 0
                ? `Arma tu pedido aquí y llévate ${campaign.selfPercent}% de descuento, o pídele ayuda a un asesor y llévate ${campaign.assistedPercent}%.`
                : `Arma tu pedido aquí y llévate ${campaign.selfPercent}% de descuento. Con un asesor el precio es el normal.`)
            : 'Te ayuda un asesor por WhatsApp, o armas tu pedido tú mismo y lo envías a ventas.'}
          {' '}En los dos casos confirmamos envío y forma de pago antes de cobrar.
        </p>
      </div>
      <div className="lp-cm-doors">
        <article className="lp-cm-door">
          {campaign.live && campaign.assistedPercent > 0 && <span className="lp-cm-badge is-soft">{campaign.assistedPercent}% de descuento</span>}
          <h3>Que un asesor me ayude</h3>
          <p>Cuéntanos qué quieres ordenar y te armamos el pedido.</p>
          <ul>
            <li>Te recomienda medida, color y accesorios</li>
            <li>Te envía la cotización lista</li>
          </ul>
          <a
            className="lp-btn lp-cm-btn-wa"
            data-tt-event="Contact"
            href={preview ? undefined : waLink(content.whatsapp, assistedMessage(campaign))}
            target="_blank"
            rel="noopener noreferrer"
          >
            Hablar por WhatsApp
          </a>
        </article>
        <article className="lp-cm-door is-main">
          {campaign.live && <span className="lp-cm-badge">{campaign.selfPercent}% de descuento</span>}
          <h3>Armar mi pedido</h3>
          <p>Mira los productos con precio, elige y envía el pedido a ventas.</p>
          <ul>
            <li>Precios a la vista</li>
            <li>Eliges tableros y accesorios a tu ritmo</li>
          </ul>
          <button type="button" className="lp-btn lp-cm-btn-main" onClick={goToQuote}>Ver productos</button>
        </article>
      </div>
    </section>
  );
}

// ── Lo que el cliente necesita saber para decidir ─────────────────────────
// Datos del negocio (no del editor del sitio): si cambian, se cambian aquí.
const GUIDE_LINES = [
  { key: 'acero', name: 'PCX Acero', text: 'Para herramientas: talleres mecánicos, garajes, carpinterías y fábricas.' },
  { key: 'armonia', name: 'PCX Armonía', text: 'Para la casa y la oficina: escritorio y home office, cocina, entrada con llaves y bolsos, manualidades y costura, cuarto de los niños, baño y lavandería.' }
];
const GUIDE_SIZES = [
  { place: 'Garaje de casa', pick: '1 tablero grande (94x95 cm) o 2 medianos (61x95 cm)' },
  { place: 'Taller pequeño', pick: '2 tableros grandes (94x95 cm)' },
  { place: 'Escobas, trapeadores, trapos o mochilas', pick: 'El tablero angosto (10x99 cm)' }
];
const GUIDE_FACTS = [
  { title: 'Se montan uno al lado del otro', text: 'Puedes cubrir toda una pared y ampliar más adelante.' },
  { title: 'Cada tablero soporta de 30 a 40 kg', text: 'Acero al carbono con pintura electrostática.' },
  { title: 'No incluye tornillos ni tarugos', text: 'Dependen del tipo de pared. Los consigues en cualquier ferretería.' }
];
const INFO_ITEMS = [
  { q: '¿Hacen envíos?', a: 'A toda Bolivia. La mayoría llega al día siguiente. El envío lo paga el cliente y suele costar entre 40 y 60 Bs.' },
  { q: '¿Puedo recoger o pedir entrega en mi ciudad?', a: 'En Cochabamba y Santa Cruz puedes recoger tu pedido o pedir entrega dentro de la ciudad, que cuesta entre 30 y 65 Bs.' },
  { q: '¿Cómo pago?', a: 'Con QR o en efectivo. El pago se hace antes del envío.' },
  { q: '¿Dan factura?', a: 'Sí. Al armar tu pedido eliges primero si la necesitas y ves el precio que corresponde, con o sin factura.' },
  { q: '¿Y si algo llega dañado?', a: 'Te enviamos la pieza nueva.' }
];

const scrollToId = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

// Guía para elegir. Con la compra nueva sigue a la línea elegida arriba: su
// descripción va primero y la tabla de tamaños muestra solo las filas cuyas
// medidas existen en esa línea (según el catálogo, sin adivinar).
function Guide({ line = '', sizeKeys = null, helpUrl = '' }) {
  const def = lineDef(line);
  const lines = def ? [...GUIDE_LINES].sort((a, b) => Number(b.key === line) - Number(a.key === line)) : GUIDE_LINES;
  const sizes = def ? GUIDE_SIZES.filter((row) => guideRowFits(row.pick, sizeKeys)) : GUIDE_SIZES;
  return (
    <section className={`lp-sell ${def ? `is-line-${line}` : ''}`} id="elegir">
      <div className="lp-section-head">
        <h2>Cómo elegir</h2>
        <p>{def ? <>Guía para <b className={`lp-guide-line is-${line}`}>{lineLabel(def)}</b>, la línea que estás viendo.</> : 'Lo que necesitas saber antes de comprar.'}</p>
      </div>
      <div className="lp-guide-top">
      <div className="lp-sell-grid is-two">
        {lines.map((entry) => (
          <article key={entry.name} className={`lp-sell-card ${def && entry.key === line ? `is-current is-${line}` : ''}`}>
            <h3>{entry.name}{def && entry.key === line && <small> · la que estás viendo</small>}</h3>
            <p>{entry.text}</p>
          </article>
        ))}
      </div>
      {sizes.length > 0 ? (
        <div className="lp-sell-sizes">
          <h3>¿Qué tamaño necesito?{def ? ` (${def.short})` : ''}</h3>
          <dl>
            {sizes.map((row) => (
              <div key={row.place}><dt>{row.place}</dt><dd>{row.pick}</dd></div>
            ))}
          </dl>
        </div>
      ) : (
        <p className="lp-guide-ask">
          Para {def.short} todavía no hay una tabla de tamaños. {helpUrl
            ? <a href={helpUrl} target="_blank" rel="noopener noreferrer" data-tt-event="Contact">Pregunta por WhatsApp qué medida te conviene</a>
            : 'Pregunta por WhatsApp qué medida te conviene'}.
        </p>
      )}
      </div>
      <div className="lp-sell-grid lp-guide-facts">
        {GUIDE_FACTS.map((fact) => (
          <article key={fact.title} className="lp-sell-card">
            <h3>{fact.title}</h3>
            <p>{fact.text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

// Índice de la parte baja de la página: guía de la línea, envíos y pagos,
// opiniones y contacto. Son botones (la app usa # para sus rutas).
function ShopIndex({ line, hasOpinions }) {
  const def = lineDef(line);
  return (
    <nav className="shop-index" aria-label="Más información">
      <h2>Antes de cotizar</h2>
      <ul>
        <li><button type="button" onClick={() => scrollToId('elegir')}><b>Cómo elegir</b><span>{def ? `Guía para ${lineLabel(def)}` : 'Tamaños y usos'}</span></button></li>
        <li><button type="button" onClick={() => scrollToId('info')}><b>Envíos y pagos</b><span>Igual para las dos líneas</span></button></li>
        {hasOpinions && <li><button type="button" onClick={() => scrollToId('testimonios')}><b>Opiniones</b><span>Lo que dicen los clientes</span></button></li>}
        <li><Link to="/contacto"><b>Contacto</b><span>Tiendas y teléfonos</span></Link></li>
      </ul>
    </nav>
  );
}

// Cierre de la página: el resumen de la cotización y cómo seguir.
function ShopClosing({ units, onOpenQuote, helpUrl, preview }) {
  return (
    <section className="shop-closing" aria-label="Tu cotización">
      <div>
        <h2>Tu cotización</h2>
        <p role="status">{units > 0
          ? `Tienes ${units} ${units === 1 ? 'producto' : 'productos'} en tu cotización. Revísala, guárdala y avisa a ventas cuando quieras.`
          : 'Todavía no agregaste productos. Elige tu línea y agrega un tablero para ver tu cotización.'}</p>
      </div>
      <div className="shop-closing-actions">
        {units > 0
          ? <button type="button" className="shop-btn is-red" onClick={onOpenQuote}>Ver mi cotización</button>
          : <button type="button" className="shop-btn is-red" onClick={() => scrollToId('cotizar')}>Ver tableros y precios</button>}
        <a className="shop-link" data-tt-event="Contact" href={preview ? undefined : helpUrl} target="_blank" rel="noopener noreferrer">Necesito ayuda por WhatsApp</a>
      </div>
    </section>
  );
}

function Info({ stores }) {
  const places = (stores?.items || []).filter((store) => store && store.city);
  return (
    <section className="lp-sell" id="info">
      <div className="lp-section-head">
        <h2>Envíos, pagos y entregas</h2>
      </div>
      <dl className="lp-info-list">
        {INFO_ITEMS.map((item) => (
          <div key={item.q}><dt>{item.q}</dt><dd>{item.a}</dd></div>
        ))}
      </dl>
      {places.length > 0 && (
        <p className="lp-info-places" id="tiendas">
          <strong>Dónde estamos:</strong>{' '}
          {places.map((store, i) => (
            <span key={i}>
              {i > 0 && ' · '}
              {/* Toda la dirección es el enlace: abre el punto en Google Maps. */}
              {store.maps
                ? (
                  <a href={store.maps} target="_blank" rel="noopener noreferrer" title={`Abrir ${store.city} en Google Maps`}>
                    {store.city}{store.address ? `, ${store.address}` : ''}
                  </a>
                )
                : `${store.city}${store.address ? `, ${store.address}` : ''}`}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

// Menú corto: solo lo que ayuda a comprar.
const SELL_NAV = [
  { label: 'Productos', target: 'cotizar' },
  { label: 'Cómo elegir', target: 'elegir' },
  { label: 'Talleres reales', target: 'galeria' },
  { label: 'Envíos y pagos', target: 'info' },
  { label: 'Contacto', to: '/contacto' }
];
// Con la compra nueva el menú es más corto: productos, ayuda para elegir y envíos.
const SHOP_NAV = [
  { label: 'Productos', target: 'cotizar' },
  { label: 'Cómo elegir', target: 'elegir' },
  { label: 'Envíos y pagos', target: 'info' },
  { label: 'Opiniones', target: 'testimonios' },
  { label: 'Contacto', to: '/contacto' }
];

const Stars = ({ count }) => (
  <span className="lp-stars" aria-label={`${count} estrellas`}>{'★'.repeat(Math.max(0, Math.min(5, Number(count) || 5)))}</span>
);

function Video({ section }) {
  const embed = videoEmbedUrl(section.url);
  if (!embed) return null;
  return (
    <section className="lp-video" id="video">
      <div className="lp-video-copy">
        {section.badge && <span className="lp-badge">{section.badge}</span>}
        <h2>{section.title}</h2>
        {section.intro && <p>{section.intro}</p>}
        {Array.isArray(section.bullets) && section.bullets.length > 0 && (
          <ul className="lp-check-list">{section.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>
        )}
      </div>
      <div className="lp-video-frame">
        <iframe src={embed} title={section.title || 'Video PCX'} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
        {section.caption && <p className="lp-video-caption">{section.caption}</p>}
      </div>
    </section>
  );
}

function Gallery({ section }) {
  const items = (section.items || []).filter((it) => it.before || it.after || it.image);
  if (items.length === 0) return null;
  return (
    <section className="lp-gallery" id="galeria">
      <div className="lp-section-head">
        <h2>{section.title}</h2>
        {section.subtitle && <p>{section.subtitle}</p>}
      </div>
      <div className="lp-gallery-grid">
        {items.map((item, i) => (
          <figure key={i} className="lp-gallery-item">
            {item.before && item.after ? (
              <div className="lp-before-after">
                <div><img src={imageSrc(item.before)} alt="Antes" loading="lazy" /><span>Antes</span></div>
                <div><img src={imageSrc(item.after)} alt="Después" loading="lazy" /><span>Después</span></div>
              </div>
            ) : (
              <img src={imageSrc(item.after || item.before || item.image)} alt={item.caption || ''} loading="lazy" />
            )}
            {item.caption && <figcaption>{item.caption}</figcaption>}
          </figure>
        ))}
      </div>
    </section>
  );
}

function Testimonials({ section }) {
  const items = section.items || [];
  const rowRef = useRef(null);
  const [current, setCurrent] = useState(0);
  if (items.length === 0) return null;
  // En el celular las opiniones van en una fila: se deslizan con el dedo o
  // con los botones Anterior y Siguiente, que dicen cuál se está viendo.
  const cards = () => [...(rowRef.current?.children || [])];
  const onScroll = () => {
    const row = rowRef.current;
    if (!row) return;
    const left = row.getBoundingClientRect().left;
    const nearest = cards().reduce((best, card, i) => (Math.abs(card.getBoundingClientRect().left - left) < Math.abs(cards()[best].getBoundingClientRect().left - left) ? i : best), 0);
    // Al final del recorrido la última tarjeta es la que se ve entera.
    setCurrent(row.scrollLeft + row.clientWidth >= row.scrollWidth - 2 ? items.length - 1 : nearest);
  };
  const go = (index) => {
    const row = rowRef.current;
    const card = cards()[index];
    if (!row || !card) return;
    row.scrollTo({ left: row.scrollLeft + card.getBoundingClientRect().left - row.getBoundingClientRect().left - parseFloat(getComputedStyle(row).paddingLeft || 0), behavior: 'smooth' });
    setCurrent(index);
  };
  return (
    <section className="lp-testimonials" id="testimonios">
      <div className="lp-section-head">
        <h2>{section.title}</h2>
      </div>
      {items.length > 1 && (
        <div className="lp-testimonial-nav">
          <button type="button" onClick={() => go(current - 1)} disabled={current === 0} aria-label="Opinión anterior">‹ Anterior</button>
          <span aria-live="polite">Opinión {current + 1} de {items.length}</span>
          <button type="button" onClick={() => go(current + 1)} disabled={current === items.length - 1} aria-label="Opinión siguiente">Siguiente ›</button>
        </div>
      )}
      <div className="lp-testimonial-grid" role="group" aria-label="Opiniones de clientes" ref={rowRef} onScroll={onScroll}>
        {items.map((t, i) => (
          <blockquote key={i} className="lp-testimonial">
            <Stars count={t.stars} />
            <p>“{t.quote}”</p>
            <footer>
              {t.photo ? <img src={imageSrc(t.photo)} alt="" loading="lazy" /> : <span className="lp-avatar" aria-hidden="true">{String(t.name || '?').slice(0, 1)}</span>}
              <span>
                <strong>{t.name}</strong>
                <small>{[t.role, t.city].filter(Boolean).join(' · ')}</small>
              </span>
            </footer>
          </blockquote>
        ))}
      </div>
    </section>
  );
}

const Quote = ({ section, content, preview, campaign, promoNote, lineFromTop, gift }) => <PublicQuote section={section} whatsapp={content.whatsapp} preview={preview} campaign={campaign} promoNote={promoNote} lineFromTop={lineFromTop} linePhotos={content.holidays} gift={gift} />;

// Render puro del contenido: lo usa la página pública y también la vista
// previa del editor de Marketing (con el borrador en vez de lo publicado).
export function LandingContent({ content, preview = false }) {
  // Las campañas escritas en el código mandan en sus fechas; en las demás, la
  // que Marketing programó en la app.
  const local = useMemo(() => getCampaign(), []);
  const [planned, setPlanned] = useState(null);
  useEffect(() => {
    let alive = true;
    apiRequest('/api/site/campaign')
      .then((data) => { if (alive) setPlanned(campaignFromServer(data?.campaign)); })
      .catch(() => { /* sin campaña programada */ });
    return () => { alive = false; };
  }, []);
  const campaign = local.live || !planned ? local : planned;
  // Navidad y Año Nuevo: en la vista previa del editor se muestra siempre,
  // para que Marketing vea sus promos antes de la fecha.
  const holiday = useMemo(() => getHolidays(undefined, { force: preview }), [preview]);
  // Promo de regalo vigente (Promos → Regalo por compra), con lo que queda.
  const [activeGift, setGift] = useState(null);
  useEffect(() => {
    let alive = true;
    apiRequest('/api/site/gift-promo')
      .then((data) => { if (alive) setGift(data?.promo || null); })
      .catch(() => { /* sin promo de regalo */ });
    return () => { alive = false; };
  }, []);
  // Oferta de campaña con título propio (Navidad: 15 % en todo). Mientras
  // dura reemplaza al regalo y a la promo escrita de la semana: no se suman.
  const offer = campaign.live && campaign.title ? campaign : null;
  const endedOffer = useMemo(() => (offer ? null : getEndedOffer()), [offer]);
  const pastOffers = useMemo(() => getEndedOffers(), []);
  const gift = offer?.replacesGift ? null : activeGift;
  const promoTitle = offer ? offer.title : ((holiday ? holidayPromo(content, holiday.index).title : '') || giftPromoTitle(gift));
  // Compra nueva (tableros y precios en la primera pantalla). Es la de todos;
  // ?compra=actual muestra la anterior.
  const [newShop] = useState(() => !preview && typeof window !== 'undefined'
    && newShopEnabled(`${window.location.search}&${String(window.location.hash).split('?')[1] || ''}`, window.sessionStorage));
  const [cartUnits, setCartUnits] = useState(0);
  const [openQuoteTick, setOpenQuoteTick] = useState(0);
  // Línea elegida en la compra nueva y sus medidas: la guía de abajo la sigue.
  const [shopLine, setShopLine] = useState({ line: '', sizes: '' });
  const onLineChange = useCallback((line, sizes) => setShopLine({ line, sizes }), []);
  // Cartelera: la promo escrita para la semana o, si no hay, la de regalo.
  const board = useMemo(() => {
    const written = holiday ? holidayPromo(content, holiday.index) : { title: '', detail: '' };
    const detail = written.title ? written.detail
      : gift ? (gift.mode === 'eleccion' && gift.gifts.length > 1 ? `Elige 1 de ${gift.gifts.length} regalos. Hasta agotar.` : 'Hasta agotar.') : '';
    // Si la oferta de Navidad ya terminó, su casilla del calendario lo dice.
    return promoBoard({ holiday, offer, endedOffer, pastOffers, title: promoTitle, detail });
  }, [promoTitle, holiday, content, gift, offer, endedOffer, pastOffers]);
  // Calendario de la compra anterior: las mismas casillas, haya o no cartelera.
  const calendar = useMemo(() => boardCalendar(holiday, { offer, endedOffer, pastOffers }), [holiday, offer, endedOffer, pastOffers]);
  const holidayMessage = promoTitle
    ? `Hola PCX, quiero que un asesor me ayude con mi pedido. Vi la promo de la semana: ${promoTitle}.`
    : 'Hola PCX, quiero que un asesor me ayude a armar mi pedido y conocer la promo de la semana.';
  // Durante la oferta, todo botón genérico de WhatsApp es la vía con asesor.
  const whatsappUrl = holiday
    ? waLink(content.whatsapp, holidayMessage)
    : campaign.live ? waLink(content.whatsapp, assistedMessage(campaign)) : waUrl(content.whatsapp);
  // El inicio vende: dos puertas, catálogo, cómo elegir, talleres reales,
  // envíos y pagos, y testimonios. Del contenido que edita Marketing se usan
  // solo esas secciones; el resto (portada, rangos de precio, cierre) ya no
  // se muestra.
  const enabled = (content.sections || []).filter((s) => s && s.enabled !== false);
  const pick = (type) => enabled.find((s) => s.type === type) || null;
  const quote = pick('quote');
  const video = pick('video');
  const gallery = pick('gallery');
  const testimonialsRaw = pick('testimonials');
  const testimonials = testimonialsRaw ? { ...testimonialsRaw, items: (testimonialsRaw.items || []).slice(0, 3) } : null;
  const stores = pick('facts')?.stores || null;
  // La galería no se dibuja sin fotos: su enlace del menú tampoco.
  const hasGallery = Boolean(gallery && (gallery.items || []).some((it) => it.before || it.after || it.image));
  const hasOpinions = Boolean(testimonials && (testimonials.items || []).length > 0);
  const navLinks = newShop ? SHOP_NAV.filter((link) => link.target !== 'testimonios' || hasOpinions) : SELL_NAV.filter((link) => link.target !== 'galeria' || hasGallery);
  // Con productos elegidos, el botón del encabezado abre la cotización en vez
  // de un chat vacío.
  const onNavCta = newShop ? (event) => { if (cartUnits > 0) { event.preventDefault(); setOpenQuoteTick((n) => n + 1); } } : undefined;
  // En fiestas la línea se elige arriba, en las tarjetas con foto. Quien llega
  // al pedido sin haber elegido ve la pregunta ahí: nadie se la salta.
  const shared = { content, whatsappUrl, preview, campaign, promoNote: promoTitle, gift };
  return (
    <div className={`lp ${holiday ? 'is-fiestas' : ''} ${campaign.live && campaign.key === 'nav' ? 'is-navidad' : ''} ${campaign.live && campaign.key === 'anio' ? 'is-navidad is-anio' : ''} ${newShop ? 'is-shop' : ''}`}>
      {/* La oferta con título propio ya va en la cartelera: sin franja repetida. */}
      {!board?.offer && <CampaignStrip campaign={campaign} />}
      <PublicNav dark links={navLinks} whatsappUrl={whatsappUrl} ctaLabel={newShop && cartUnits > 0 ? `Ver mi cotización (${cartUnits})` : 'Cotizar por WhatsApp'} onCtaClick={onNavCta} />
      <main>
        {newShop ? (
          <SiteShop content={content} section={quote} preview={preview} campaign={campaign} board={board} gift={gift} openQuoteTick={openQuoteTick} onCartChange={setCartUnits} onLineChange={onLineChange} />
        ) : (
          <>
            <PromoBanner campaign={campaign} content={content} preview={preview} />
            {holiday
              ? <HolidayTop holiday={holiday} content={content} preview={preview} assistedUrl={whatsappUrl} gift={gift} offer={board?.offer ? board : null} calendar={calendar} />
              : <Doors campaign={campaign} content={content} preview={preview} />}
            {/* Fuera de fiestas, la promo de regalo se explica justo antes del pedido. */}
            {!holiday && gift && (
              <section className="lp-fx lp-fx-giftonly" aria-label="Promoción de regalo">
                <div className="lp-fx-inner"><GiftPromo gift={gift} /></div>
              </section>
            )}
            {quote && <Quote section={quote} {...shared} />}
          </>
        )}
        {newShop && <ShopIndex line={shopLine.line} hasOpinions={hasOpinions} />}
        {newShop
          ? <Guide line={shopLine.line} sizeKeys={shopLine.sizes ? shopLine.sizes.split(',') : null} helpUrl={preview ? '' : whatsappUrl} />
          : <Guide />}
        {video && <Video section={video} {...shared} />}
        {gallery && <Gallery section={gallery} {...shared} />}
        <Info stores={stores} />
        {testimonials && <Testimonials section={testimonials} {...shared} />}
        {holiday && <HolidayGreeting holiday={holiday} />}
        {newShop && <ShopClosing units={cartUnits} onOpenQuote={() => setOpenQuoteTick((n) => n + 1)} helpUrl={whatsappUrl} preview={preview} />}
      </main>
      <footer className="lp-footer">
        <span>{content.footer?.text || 'PCX · Hecho en Bolivia'}</span>
        <nav className="lp-footer-links">
          <Link to="/contacto">Contacto</Link>
          <Link to="/carreras">Trabaja con nosotros</Link>
          <a href="/privacidad/">Privacidad</a>
          <TeamLink className="lp-footer-login" />
        </nav>
      </footer>
    </div>
  );
}

export default function LandingPage() {
  const [content, setContent] = useState(null);

  useEffect(() => {
    let alive = true;
    apiRequest('/api/site/home')
      .then((data) => { if (alive && data?.content) setContent(data.content); })
      .catch(() => { /* se queda el contenido inicial */ });
    return () => { alive = false; };
  }, []);

  // Estadísticas: una visita por sesión, y quien toca cualquier enlace a
  // WhatsApp que no sea el envío del pedido (botón del encabezado incluido).
  useEffect(() => {
    track('visit', {}, { once: true });
    const onClick = (event) => {
      const link = event.target.closest?.('[data-tt-event="Contact"], a[href*="wa.me"]');
      if (link && link.getAttribute('data-tt-event') !== 'SubmitForm') track('assist', {}, { once: true });
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  const resolved = useMemo(() => content || DEFAULT_HOME, [content]);
  return <LandingContent content={resolved} />;
}
