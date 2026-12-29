import NavIcon from '../NavIcon';
import { useToast } from '../ui/toastContext';
import { shortDate } from './marketingRules';

// En Cotizar: qué decir de cada campaña y el mensaje listo para mandar. Las
// que empiezan en los próximos días salen antes, para que nadie llegue de sorpresa.
export default function CampaignGuides({ guides }) {
  const toast = useToast();
  const rows = guides.filter((guide) => guide.seller_note || guide.customer_message || (!guide.live && guide.kind !== 'live'));
  const copy = (text) => navigator.clipboard.writeText(text).then(() => toast.success('Mensaje copiado'), () => toast.error('No se pudo copiar'));
  return rows.map((guide) => (
    <details key={guide.id} className="qt-guide">
      <summary><NavIcon name="megaphone" size={16} /><span><strong>{guide.name}</strong> {guide.live ? `hasta el ${shortDate(guide.end_date)}` : `empieza el ${shortDate(guide.start_date)}`}</span></summary>
      {!guide.live && guide.discount_percent > 0 && <p className="qt-guide-soon">{guide.discount_percent}% de descuento desde el {shortDate(guide.start_date)}. Hoy se cotiza a precio normal.</p>}
      {guide.seller_note ? <p>{guide.seller_note}</p> : !guide.customer_message && <p>Marketing todavía no escribió el guion.</p>}
      {guide.customer_message && <button type="button" onClick={() => copy(guide.customer_message)}>Copiar mensaje para el cliente</button>}
    </details>
  ));
}
