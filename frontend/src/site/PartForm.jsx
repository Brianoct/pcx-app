import { HOLIDAY_WEEKS } from '../holidays';
import { Field, Switch } from '../admin/AdminSheet';
import { Items, Photo, Text } from './Fields';
import { SHOWN_OPINIONS, sectionOf, videoOk } from './editorRules';

// Los campos de cada parte del sitio. `set(ruta, valor)` cambia el contenido;
// `setIn(sección, ruta, valor)`, una sección.
const FORMS = {
  whatsapp: ({ content, set }) => (
    <div className="ad-fields">
      <Text label="Número que recibe a los clientes" hint="Con 591 adelante. Es el mismo en todo el sitio y en Contacto." inputMode="numeric" value={content.whatsapp?.number} onChange={(v) => set(['whatsapp', 'number'], v.replace(/\D/g, '').slice(0, 13))} />
      <Text label="Mensaje con el que empieza el chat" hint="Durante una campaña se usa el de la campaña." multiline value={content.whatsapp?.message} onChange={(v) => set(['whatsapp', 'message'], v)} />
      <Text label="Texto del pie de página" value={content.footer?.text} onChange={(v) => set(['footer', 'text'], v)} />
    </div>
  ),
  holidays: ({ content, set }) => (
    <>
      <p className="ad-hint">Un descuento programado en Campañas reemplaza a la promo escrita aquí mientras dura.</p>
      {HOLIDAY_WEEKS.map((week, i) => (
        <div key={week.tag} className="ad-fields se-block">
          <Text label={`${week.tag}: ${week.dates}`} value={content.holidays?.weeks?.[i]?.title} placeholder="Ej.: 15% en tableros Acero" onChange={(v) => set(['holidays', 'weeks', i, 'title'], v)} />
          <Text label="Condiciones" value={content.holidays?.weeks?.[i]?.detail} onChange={(v) => set(['holidays', 'weeks', i, 'detail'], v)} />
        </div>
      ))}
    </>
  ),
  quote: ({ content, set, setIn, token }) => {
    const quote = sectionOf(content, 'quote');
    return (
      <>
        <div className="se-switch"><span>Mostrar los combos</span><Switch on={quote.show_combos !== false} label="Mostrar los combos" onChange={() => setIn('quote', ['show_combos'], quote.show_combos === false)} /></div>
        <div className="ad-fields">
          <Text label="Primera línea del mensaje de WhatsApp" hint="Después va la lista de productos y el total." value={quote.message_intro} onChange={(v) => setIn('quote', ['message_intro'], v)} />
          <Text label="Nota debajo de los productos" value={quote.note} onChange={(v) => setIn('quote', ['note'], v)} />
          <Photo label="Foto de «En mi taller»" hint="Reemplaza la que trae el sitio. Cuadrada." value={content.holidays?.acero_image} token={token} onChange={(v) => set(['holidays', 'acero_image'], v)} />
          <Photo label="Foto de «En mi casa u oficina»" hint="Reemplaza la que trae el sitio. Cuadrada." value={content.holidays?.armonia_image} token={token} onChange={(v) => set(['holidays', 'armonia_image'], v)} />
        </div>
      </>
    );
  },
  guide: ({ content, set }) => (
    <>
      <div className="ad-fields">
        <Text label="Para qué es PCX Acero" multiline value={content.guide?.acero} onChange={(v) => set(['guide', 'acero'], v)} />
        <Text label="Para qué es PCX Armonía" multiline value={content.guide?.armonia} onChange={(v) => set(['guide', 'armonia'], v)} />
      </div>
      <Items label="¿Qué tamaño necesito?" hint="Escribe las medidas como 94x95. En cada línea solo se ven las medidas que esa línea tiene." items={content.guide?.sizes} max={8} add="Agregar tamaño"
        blank={{ place: '', pick: '' }} title={(row) => row.place} onChange={(v) => set(['guide', 'sizes'], v)}>
        {(row, change) => <><Text label="Espacio" value={row.place} onChange={(place) => change({ place })} /><Text label="Recomendación" value={row.pick} onChange={(pick) => change({ pick })} /></>}
      </Items>
      <Items label="Datos importantes" items={content.guide?.facts} max={6} add="Agregar dato" blank={{ title: '', text: '' }} title={(row) => row.title} onChange={(v) => set(['guide', 'facts'], v)}>
        {(row, change) => <><Text label="Título" value={row.title} onChange={(title) => change({ title })} /><Text label="Texto" value={row.text} onChange={(text) => change({ text })} /></>}
      </Items>
    </>
  ),
  video: ({ content, setIn }) => {
    const video = sectionOf(content, 'video');
    const put = (key) => (value) => setIn('video', [key], value);
    return (
      <div className="ad-fields">
        <Text label="Enlace de YouTube o TikTok" hint={video.url && !videoOk(video) ? 'Ese enlace no es de YouTube ni de TikTok.' : 'Sin enlace, la sección no se ve.'} value={video.url} placeholder="https://www.youtube.com/watch?v=…" onChange={put('url')} />
        <Text label="Título" value={video.title} onChange={put('title')} />
        <Text label="Etiqueta sobre el título" value={video.badge} onChange={put('badge')} />
        <Text label="Introducción" value={video.intro} onChange={put('intro')} />
        <Text label="Qué explica" hint="Un punto por línea." multiline value={(video.bullets || []).join('\n')} onChange={(v) => setIn('video', ['bullets'], v.split('\n'))} />
        <Text label="Frase debajo del video" value={video.caption} onChange={put('caption')} />
      </div>
    );
  },
  gallery: ({ content, setIn, token }) => {
    const gallery = sectionOf(content, 'gallery');
    return (
      <>
        <div className="ad-fields">
          <Text label="Título" value={gallery.title} onChange={(v) => setIn('gallery', ['title'], v)} />
          <Text label="Subtítulo" value={gallery.subtitle} onChange={(v) => setIn('gallery', ['subtitle'], v)} />
        </div>
        <Items label="Talleres" hint="Con una sola foto se muestra esa. Usa fotos de clientes que dieron su permiso." items={gallery.items} add="Agregar taller" blank={{ before: '', after: '', caption: '' }} title={(row) => row.caption || (row.before || row.after ? 'Taller sin pie de foto' : '')} onChange={(v) => setIn('gallery', ['items'], v)}>
          {(row, change) => <><Photo label="Antes" value={row.before} token={token} onChange={(before) => change({ before })} /><Photo label="Después" value={row.after} token={token} onChange={(after) => change({ after })} /><Text label="Pie de foto" value={row.caption} onChange={(caption) => change({ caption })} /></>}
        </Items>
      </>
    );
  },
  info: ({ content, set }) => (
    <>
      <div className="ad-fields">
        <Field label="Envío nacional, Bs" hint="Se ve al elegir la entrega."><input type="text" value={content.shipping?.national ?? ''} onChange={(event) => set(['shipping', 'national'], event.target.value)} /></Field>
        <Field label="Entrega local, Bs" hint="Si no comparte su ubicación."><input type="text" value={content.shipping?.local ?? ''} onChange={(event) => set(['shipping', 'local'], event.target.value)} /></Field>
      </div>
      <Items label="Preguntas y respuestas" hint="Si cambias un costo arriba, revisa también las respuestas que lo nombran." items={content.info} max={12} add="Agregar pregunta" blank={{ q: '', a: '' }} title={(row) => row.q} onChange={(v) => set(['info'], v)}>
        {(row, change) => <><Text label="Pregunta" value={row.q} onChange={(q) => change({ q })} /><Text label="Respuesta" multiline value={row.a} onChange={(a) => change({ a })} /></>}
      </Items>
    </>
  ),
  stores: ({ content, set, setIn }) => (
    <>
      <p className="ad-hint">Se ven en el inicio y en Contacto.</p>
      <Items label="Tiendas" items={sectionOf(content, 'facts').stores?.items} max={5} add="Agregar tienda" blank={{ city: '', kind: 'Tienda', address: '', maps: '', image: '' }} title={(row) => row.city} onChange={(v) => setIn('facts', ['stores', 'items'], v)}>
        {(row, change) => (
          <>
            <Text label="Ciudad" value={row.city} onChange={(city) => change({ city })} />
            <Text label="Qué es" value={row.kind} placeholder="Fábrica, tienda…" onChange={(kind) => change({ kind })} />
            <Text label="Dirección" value={row.address} onChange={(address) => change({ address })} />
            <Text label="Enlace de Google Maps" hint="En Google Maps: Compartir, Copiar enlace." value={row.maps} placeholder="https://maps.app.goo.gl/…" onChange={(maps) => change({ maps })} />
          </>
        )}
      </Items>
      <Items label="Horario" items={content.hours} max={7} add="Agregar horario" blank={{ days: '', hours: '' }} title={(row) => [row.days, row.hours].filter(Boolean).join(': ')} onChange={(v) => set(['hours'], v)}>
        {(row, change) => <><Text label="Días" value={row.days} onChange={(days) => change({ days })} /><Text label="Horas" value={row.hours} onChange={(hours) => change({ hours })} /></>}
      </Items>
    </>
  ),
  testimonials: ({ content, setIn, token }) => {
    const section = sectionOf(content, 'testimonials');
    return (
      <>
        <div className="ad-fields"><Text label="Título" value={section.title} onChange={(v) => setIn('testimonials', ['title'], v)} /></div>
        <Items label="Opiniones" hint={`El sitio muestra las ${SHOWN_OPINIONS} primeras. Usa solo opiniones reales de clientes.`} items={section.items} max={9} add="Agregar opinión" blank={{ quote: '', name: '', role: '', city: '', stars: 5, photo: '' }} title={(row) => row.name} onChange={(v) => setIn('testimonials', ['items'], v)}>
          {(row, change) => (
            <>
              <Text label="Comentario" multiline value={row.quote} onChange={(quote) => change({ quote })} />
              <Text label="Nombre" value={row.name} onChange={(name) => change({ name })} />
              <Field label="Ocupación"><input type="text" value={row.role ?? ''} onChange={(event) => change({ role: event.target.value })} /></Field>
              <Field label="Ciudad"><input type="text" value={row.city ?? ''} onChange={(event) => change({ city: event.target.value })} /></Field>
              <Field label="Estrellas"><select value={Number(row.stars) || 5} onChange={(event) => change({ stars: Number(event.target.value) })}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
              <Photo label="Foto" value={row.photo} token={token} onChange={(photo) => change({ photo })} />
            </>
          )}
        </Items>
      </>
    );
  }
};

export default function PartForm({ part, ...props }) {
  const Form = FORMS[part.key];
  const section = sectionOf(props.content, part.key);
  return (
    <>
      {part.canHide && <div className="se-switch"><span>Mostrar en el sitio</span><Switch on={section.enabled !== false} label="Mostrar en el sitio" onChange={() => props.setIn(part.key, ['enabled'], section.enabled === false)} /></div>}
      <Form {...props} />
    </>
  );
}
