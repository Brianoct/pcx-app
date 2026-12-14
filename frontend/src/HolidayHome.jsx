// Inicio de Navidad y Año Nuevo: portada, promo de la semana, calendario de
// promos y las dos líneas con su foto. Reemplaza a "Compra tu tablero como
// prefieras" mientras dura la campaña (ver holidays.js).
import { imageSrc } from './siteMedia';
import { giftPromoTitle, holidayPromo, linePhoto } from './holidays';

const FLAKES = [
  [4, 5, 0.5, 11, 0], [11, 3, 0.35, 15, 3], [19, 6, 0.45, 9, 6], [27, 4, 0.3, 13, 1],
  [36, 5, 0.5, 12, 8], [44, 3, 0.35, 16, 4], [52, 6, 0.4, 10, 2], [61, 4, 0.5, 14, 7],
  [69, 5, 0.3, 11, 5], [77, 3, 0.45, 15, 9], [84, 6, 0.4, 12, 3], [91, 4, 0.5, 10, 6],
  [96, 5, 0.3, 14, 1], [15, 4, 0.4, 17, 10], [58, 3, 0.5, 18, 11], [73, 5, 0.35, 13, 12]
];

function Snow() {
  return (
    <div className="lp-fx-snow" aria-hidden="true">
      {FLAKES.map(([left, size, opacity, duration, delay], i) => (
        <span
          key={i}
          style={{ left: `${left}%`, width: size, height: size, opacity, animationDuration: `${duration}s`, animationDelay: `-${delay}s` }}
        />
      ))}
    </div>
  );
}

function TreeScene() {
  return (
    <svg className="lp-fx-scene" viewBox="0 0 320 250" role="img" aria-label="Árbol de Navidad y muñeco de nieve">
      <path d="M0 214 C70 190 150 196 210 206 C260 214 300 206 320 198 L320 250 L0 250 Z" fill="#141d3a" />
      <g fill="#11301f" stroke="#f2cf73" strokeWidth="2.5" strokeLinejoin="round">
        <path d="M110 70 L146 118 L74 118 Z" />
        <path d="M110 100 L156 158 L64 158 Z" />
        <path d="M110 138 L166 204 L54 204 Z" />
      </g>
      <rect x="102" y="204" width="16" height="16" fill="#3b2a1a" stroke="#f2cf73" strokeWidth="2" />
      <path d="M110 42 L115 56 L130 57 L118 66 L122 81 L110 72 L98 81 L102 66 L90 57 L105 56 Z" fill="#f2cf73" />
      <g fill="#e11d2e"><circle cx="98" cy="112" r="4" /><circle cx="128" cy="148" r="4" /><circle cx="84" cy="190" r="4" /></g>
      <g fill="#f4f1e8"><circle cx="120" cy="110" r="3" /><circle cx="92" cy="150" r="3" /><circle cx="138" cy="188" r="3" /><circle cx="110" cy="176" r="3" /></g>
      <g fill="#f4f1e8" stroke="#c9cee0" strokeWidth="2">
        <circle cx="240" cy="190" r="30" />
        <circle cx="240" cy="144" r="21" />
      </g>
      <path d="M224 126 L256 126" stroke="#46527f" strokeWidth="4" strokeLinecap="round" />
      <rect x="229" y="106" width="22" height="20" fill="#46527f" />
      <rect x="229" y="119" width="22" height="5" fill="#f2cf73" />
      <g fill="#0b1226"><circle cx="233" cy="140" r="2.4" /><circle cx="247" cy="140" r="2.4" /><circle cx="240" cy="180" r="2.6" /><circle cx="240" cy="194" r="2.6" /></g>
      <path d="M240 146 L256 150 L240 153 Z" fill="#f59e0b" />
      <path d="M222 160 C234 168 248 168 259 160 L259 166 C248 174 234 174 222 166 Z M250 166 L256 186 L247 186 L244 168 Z" fill="#e11d2e" />
      <path d="M219 150 L200 134 M261 150 L282 136" stroke="#8a6a44" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function Nativity() {
  return (
    <svg className="lp-fx-nativity" viewBox="0 0 360 150" role="img" aria-label="Nacimiento">
      <g fill="none" stroke="#f2cf73" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M180 6 L184 18 L196 22 L184 26 L180 38 L176 26 L164 22 L176 18 Z" fill="#f2cf73" />
        <path d="M180 42 L180 54" />
        <path d="M70 92 L180 50 L290 92" />
        <path d="M90 86 L90 140 M270 86 L270 140" />
        <path d="M40 140 L320 140" />
        <path d="M160 140 L200 118 M200 140 L160 118" />
        <path d="M156 118 C168 128 192 128 204 118 Z" fill="#141d3a" />
        <circle cx="180" cy="110" r="6" fill="#f4f1e8" stroke="#f4f1e8" />
        <circle cx="180" cy="110" r="11" strokeWidth="1.5" />
        <circle cx="132" cy="92" r="8" />
        <path d="M132 100 C116 106 114 124 116 140 L148 140 C150 126 146 108 132 100 Z" fill="#141d3a" />
        <circle cx="230" cy="82" r="8" />
        <path d="M230 90 C214 98 212 120 214 140 L246 140 C248 120 246 98 230 90 Z" fill="#141d3a" />
        <path d="M250 96 L250 140" />
        <path d="M290 126 C290 118 306 118 306 126 C312 126 312 136 306 136 L290 136 C284 136 284 126 290 126 Z M294 136 L294 140 M302 136 L302 140" stroke="#c9cee0" />
      </g>
    </svg>
  );
}

const goToQuote = () => document.getElementById('cotizar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
const goToChoose = () => document.getElementById('elegir-lugar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
// Abre el pedido ya en la línea elegida (PublicQuote escucha este aviso).
const goToLine = (line) => {
  window.dispatchEvent(new CustomEvent('pcx:line', { detail: line }));
  goToQuote();
};

const LINES = [
  { key: 'acero', tag: 'Línea PCX Acero', title: 'Para mi taller, fábrica o garaje', text: 'Un taller donde todo se encuentra. Para herramientas y trabajo pesado.', cta: 'Es para mi taller', alt: 'Tablero PCX Acero en un taller', main: true },
  { key: 'armonia', tag: 'Línea PCX Armonía', title: 'Para mi casa u oficina', text: 'Una casa sin cosas tiradas. Para escritorio, cocina, entrada y lavandería.', cta: 'Es para mi casa u oficina', alt: 'Tablero PCX Armonía en casa', main: false }
];

// Explica la promo de regalo: qué se regala, con qué compra y cuántos quedan.
// Los datos salen de Promos (Regalo por compra); solo las ventas pagadas
// descuentan del contador.
export function GiftPromo({ gift }) {
  if (!gift || !Array.isArray(gift.gifts) || gift.gifts.length === 0) return null;
  const choice = gift.mode === 'eleccion' && gift.gifts.length > 1;
  return (
    <div className="lp-fx-gift" id="regalo">
      <div className="lp-fx-head">
        <h2>{choice ? 'Elige tu regalo' : 'Tu regalo'}</h2>
        <p>
          Con tu compra desde <strong>{gift.min_total} Bs</strong> en precio sin factura{choice ? `, te llevas uno de estos ${gift.gifts.length} regalos. Tú eliges.` : ', te llevas este regalo.'}
        </p>
      </div>
      <ul className="lp-fx-gifts">
        {gift.gifts.map((item) => {
          const out = item.remaining === 0;
          const photo = imageSrc(item.image_url);
          return (
            <li key={item.sku} className={`lp-fx-gift-card ${out ? 'is-out' : ''}`}>
              {photo && <img src={photo} alt={item.name} loading="lazy" />}
              <div className="lp-fx-gift-body">
                <strong>{item.qty > 1 ? `${item.qty} × ` : ''}{item.name}</strong>
                {item.remaining == null ? (
                  <span className="lp-fx-gift-left">Disponible</span>
                ) : out ? (
                  <span className="lp-fx-gift-left">Agotado</span>
                ) : (
                  <>
                    <span className="lp-fx-gift-left">Quedan {item.remaining} de {item.limit}</span>
                    <span className="lp-fx-gift-bar" aria-hidden="true"><span style={{ width: `${Math.round((item.remaining / item.limit) * 100)}%` }} /></span>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <ol className="lp-fx-gift-steps">
        <li><strong>1.</strong> Arma un pedido desde {gift.min_total} Bs.</li>
        <li><strong>2.</strong> {choice ? 'Elige tu regalo al enviar el pedido.' : 'Envía tu pedido.'}</li>
        <li><strong>3.</strong> Paga y lo recibes junto con tu compra.</li>
      </ol>
      <p className="lp-fx-gift-note">Un regalo por pedido. Se entregan por orden de pago, hasta agotar: cotizar no aparta el regalo.</p>
    </div>
  );
}

export function HolidayTop({ holiday, content, preview, assistedUrl, gift = null }) {
  const { index, week, weeks, christmas } = holiday;
  const written = holidayPromo(content, index);
  // Sin texto escrito para la semana, la portada anuncia la promo de regalo.
  const promo = written.title || !gift
    ? written
    : { title: giftPromoTitle(gift), detail: gift.mode === 'eleccion' && gift.gifts.length > 1 ? `Elige 1 de ${gift.gifts.length} regalos. Hasta agotar.` : 'Hasta agotar.' };
  const next = weeks[index + 1] || null;
  const deadline = String(content?.holidays?.christmas_deadline || '').trim();
  return (
    <section className="lp-fx" id="comprar">
      <Snow />
      <div className="lp-fx-inner">
        <div className="lp-fx-hero">
          <div className="lp-fx-hero-text">
            <p className="lp-fx-eyebrow">Navidad y Año Nuevo PCX</p>
            <h1 className="lp-fx-title">Cierra el año en orden. <span>Empieza 2027 con todo en su lugar.</span></h1>
            <p className="lp-fx-sub">Tableros organizadores para tu taller, tu casa o tu oficina. Una promoción nueva cada lunes hasta el 10 de enero.</p>
          </div>
          {christmas ? <TreeScene /> : <p className="lp-fx-year" aria-hidden="true">2027</p>}
        </div>

        <div className="lp-fx-promo" id="promo">
          <div className="lp-fx-promo-text">
            <p className="lp-fx-promo-week">Semana {index + 1} de {weeks.length} · {week.dates}</p>
            <h2 className="lp-fx-promo-title">{promo.title || 'Promo de la semana'}</h2>
            {(promo.detail || !promo.title) && (
              <p className="lp-fx-promo-detail">{promo.detail || 'Pregúntala por WhatsApp o al enviar tu pedido.'}</p>
            )}
            <div className="lp-fx-progress" role="img" aria-label={`Semana ${index + 1} de ${weeks.length}`}>
              {weeks.map((w, i) => <span key={w.tag} className={i <= index ? 'is-done' : ''} />)}
            </div>
            <p className="lp-fx-promo-until">
              Vale hasta el {week.until}.{next ? ` El ${next.reveal} llega la promo de ${next.tag}.` : ''}
            </p>
          </div>
          <div className="lp-fx-promo-actions">
            {/* Lleva a elegir dónde lo va a usar: es el primer paso del pedido. */}
            <button type="button" className="lp-fx-btn is-main" onClick={goToChoose}>Armar mi pedido</button>
            <a
              className="lp-fx-btn"
              data-tt-event="Contact"
              href={preview ? undefined : assistedUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Que un asesor me ayude
            </a>
          </div>
        </div>

        <GiftPromo gift={gift} />

        <div className="lp-fx-head">
          <h2>Calendario de promos</h2>
          <p>Una por semana, de lunes a domingo.</p>
        </div>
        <ol className="lp-fx-weeks">
          {weeks.map((w, i) => {
            const state = i < index ? 'past' : i === index ? 'now' : 'next';
            const title = i === index ? promo.title : holidayPromo(content, i).title;
            return (
              <li key={w.tag} className={`lp-fx-week is-${state}`}>
                <span className="lp-fx-week-tag">{state === 'now' ? 'Esta semana' : w.tag}</span>
                <span className="lp-fx-week-dates">{w.dates}</span>
                <strong>
                  {state === 'next' ? `Se revela el ${w.reveal}` : (title || 'Promo de la semana')}
                  {state === 'past' && <em> · Terminó</em>}
                </strong>
              </li>
            );
          })}
        </ol>

        <div className="lp-fx-head" id="elegir-lugar">
          <h2>¿Dónde lo vas a usar?</h2>
          <p>Tu propósito de año nuevo empieza por elegir el lugar.</p>
        </div>
        <div className="lp-fx-lines">
          {LINES.map((line) => {
            const photo = imageSrc(linePhoto(content, line.key));
            return (
              <article key={line.key} className="lp-fx-line">
                {photo && <img src={photo} alt={line.alt} loading="lazy" />}
                <div className="lp-fx-line-body">
                  <span className={`lp-fx-line-tag ${line.main ? 'is-main' : ''}`}>{line.tag}</span>
                  <h3>{line.title}</h3>
                  <p>{line.text}</p>
                  <button type="button" className={`lp-fx-btn ${line.main ? 'is-gold' : 'is-ghost'}`} onClick={() => goToLine(line.key)}>{line.cta}</button>
                </div>
              </article>
            );
          })}
        </div>

        <dl className="lp-fx-notes">
          <div><dt>Envíos a toda Bolivia</dt><dd>La mayoría llega al día siguiente.</dd></div>
          {christmas && deadline && <div><dt>Para Navidad</dt><dd>Pide antes del {deadline}.</dd></div>}
          <div><dt>Pago por QR o efectivo</dt><dd>Con o sin factura.</dd></div>
        </dl>
      </div>
    </section>
  );
}

export function HolidayGreeting({ holiday }) {
  return (
    <section className="lp-fx lp-fx-greeting" aria-label="Saludo de fiestas">
      <div className="lp-fx-inner">
        {holiday.christmas && <Nativity />}
        <div>
          <p className="lp-fx-greeting-title">{holiday.christmas ? 'Feliz Navidad y próspero 2027' : 'Feliz y próspero 2027'}</p>
          <p className="lp-fx-greeting-sub">De parte de todo el equipo PCX.</p>
        </div>
      </div>
    </section>
  );
}
