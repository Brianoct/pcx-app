// Etiqueta de envío 70×40 mm. Un solo diseño (`layoutLabel`) para la vista
// previa, la impresión y el PDF: lo que se ve es lo que sale.
import jsPDF from 'jspdf';
import QRCode from 'qrcode';
import { deliveryInfo, labelNotes } from './pedidoRules';

const W = 70;
const H = 40;
const LEFT = 3.4;
const RIGHT = 66.6;
const PT = 25.4 / 72;
// WhatsApp de PCX publicado en el sitio: para un paquete perdido o devuelto.
const PCX_PHONE = '69618264';

// La letra del PDF no tiene emojis ni otros alfabetos.
const clean = (value) => String(value || '')
  .replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
  .replace(/[^\u0020-\u007e\u00a1-\u00ff]/g, ' ').replace(/\s+/g, ' ').trim();

export const labelData = (quote, origin = '') => {
  const city = clean(quote?.ciudad || quote?.provincia || quote?.department);
  const department = clean(quote?.department);
  return {
    id: quote?.id,
    name: clean(quote?.alternative_name) || clean(quote?.customer_name) || '-',
    phone: clean(quote?.alternative_phone) || clean(quote?.customer_phone) || '-',
    city: (city || '-').toUpperCase(),
    // Hay municipios con el mismo nombre en distintos departamentos.
    department: department && department.toLowerCase() !== city.toLowerCase() ? department.toUpperCase() : '',
    mode: (deliveryInfo(quote)?.text || '').toUpperCase(),
    from: clean(quote?.store_location),
    notes: clean(labelNotes(quote)),
    link: origin ? `${origin}/#/pedidos?n=${quote?.id}` : ''
  };
};

let ruler = null;
const measure = (text, size, bold) => {
  ruler = ruler || new jsPDF({ unit: 'mm' });
  ruler.setFont('helvetica', bold ? 'bold' : 'normal');
  ruler.setFontSize(size);
  return ruler.getTextWidth(text);
};

// La letra más grande que entra; si ni la mínima entra, se corta y se avisa.
const fitText = (text, width, max, min, bold = true) => {
  let size = max;
  while (size > min && measure(text, size, bold) > width) size = Math.max(min, size - 0.5);
  if (measure(text, size, bold) <= width) return { text, size, cut: false };
  let out = text;
  while (out && measure(`${out}...`, size, bold) > width) out = out.slice(0, -1);
  return { text: `${out.trimEnd()}...`, size, cut: true };
};

const wrapText = (text, width, size, maxLines) => {
  const lines = [];
  let rest = text;
  while (rest && lines.length < maxLines - 1 && measure(rest, size, true) > width) {
    let end = rest.length;
    while (end > 0 && measure(rest.slice(0, end), size, true) > width) {
      const space = rest.lastIndexOf(' ', end - 1);
      end = space > 0 ? space : 0;
    }
    if (end === 0) break;
    lines.push(rest.slice(0, end));
    rest = rest.slice(end).trim();
  }
  const last = fitText(rest, width, size, size);
  return { lines: [...lines, last.text], cut: last.cut };
};

export const layoutLabel = (data, { copy = 1, total = 1, logo = null } = {}) => {
  const ops = [];
  const cut = [];
  const text = (value, x, y, size, { bold = true, align = 'left', color = '#000000' } = {}) => {
    ops.push({ type: 'text', text: value, x, y, size, bold, align, color, width: measure(value, size, bold) });
  };
  const rect = (x, y, w, h) => ops.push({ type: 'rect', x, y, w, h });

  // Encabezado: logo, cómo se entrega y N.º de pedido.
  const logoW = logo ? Math.min(14, 4.8 * logo.ratio) : 0;
  if (logo) ops.push({ type: 'image', src: logo.dataUrl, x: LEFT, y: 2.3, w: logoW, h: logoW / logo.ratio });
  const number = `#${data.id}`;
  text(number, RIGHT, 6.7, 15, { align: 'right' });
  if (data.mode) {
    const from = LEFT + logoW + 1.5;
    const to = RIGHT - measure(number, 15, true) - 1.5;
    const mode = fitText(data.mode, to - from, 9, 6);
    text(mode.text, (from + to) / 2, 6.3, mode.size, { align: 'center' });
  }
  rect(LEFT, 8, RIGHT - LEFT, 0.3);

  // QR: abre el pedido en Pedidos. Módulos de 0,375 mm = 3 puntos de una
  // impresora térmica de 203 dpi.
  let nameWidth = RIGHT - LEFT;
  if (data.link) {
    const { modules } = QRCode.create(data.link, { errorCorrectionLevel: 'L' });
    const size = Math.min(0.375, 11.3 / modules.size);
    const side = size * modules.size;
    const x0 = RIGHT - side;
    const y0 = 8.3 + (21.6 - 8.3 - side) / 2;
    for (let row = 0; row < modules.size; row += 1) {
      for (let col = 0; col < modules.size; col += 1) {
        if (!modules.get(row, col)) continue;
        let end = col;
        while (end < modules.size && modules.get(row, end)) end += 1;
        rect(x0 + col * size, y0 + row * size, (end - col) * size, size);
        col = end;
      }
    }
    nameWidth -= side + 2;
  }

  const name = fitText(data.name, nameWidth, 13, 8);
  if (name.cut) cut.push('El nombre');
  text(name.text, LEFT, 13.8, name.size);
  const phone = fitText(data.phone, nameWidth, 12.5, 8);
  text(phone.text, LEFT, 19.4, phone.size);

  // Destino en negativo, para clasificar de un vistazo.
  rect(LEFT - 0.6, 21.6, RIGHT - LEFT + 1.2, 9.4);
  const city = fitText(data.city, 60.5, 18, 9);
  if (city.cut) cut.push('La ciudad');
  const cityY = data.department ? 25.1 : 26.3;
  text(city.text, W / 2, cityY + city.size * PT * 0.36, city.size, { align: 'center', color: '#ffffff' });
  if (data.department) {
    const department = fitText(data.department, 60, 7.5, 6);
    text(department.text, W / 2, 30.2, department.size, { align: 'center', color: '#ffffff' });
  }

  // Pie: nota y remitente a la izquierda, bulto a la derecha.
  const bulto = `BULTO ${copy}/${total}`;
  text(bulto, RIGHT, 37.2, 12, { align: 'right' });
  const footWidth = RIGHT - LEFT - measure(bulto, 12, true) - 2;
  const sender = fitText(`Remite: PCX${data.from ? ` ${data.from}` : ''} - ${PCX_PHONE}`, footWidth, 6.6, 5.5, false);
  const note = data.notes ? wrapText(data.notes, footWidth, 7, 2) : { lines: [], cut: false };
  if (note.cut) cut.push('La nota');
  const [first, step] = [[37, 0], [34.7, 2.7], [33.4, 2.4]][note.lines.length];
  note.lines.forEach((line, i) => text(line, LEFT, first + i * step, 7));
  text(sender.text, LEFT, first + note.lines.length * step, sender.size, { bold: false });
  return { ops, cut };
};

const escapeXml = (value) => String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const mm = (value) => Number(value.toFixed(3));

export const labelSvg = (ops) => {
  const body = ops.map((op) => {
    if (op.type === 'rect') return `<rect x="${mm(op.x)}" y="${mm(op.y)}" width="${mm(op.w)}" height="${mm(op.h)}" shape-rendering="crispEdges"/>`;
    if (op.type === 'image') return `<image href="${escapeXml(op.src)}" x="${mm(op.x)}" y="${mm(op.y)}" width="${mm(op.w)}" height="${mm(op.h)}"/>`;
    const anchor = { left: 'start', center: 'middle', right: 'end' }[op.align];
    // `textLength`: mismo ancho que en el PDF, aunque el equipo no tenga Arial.
    return `<text x="${mm(op.x)}" y="${mm(op.y)}" font-size="${mm(op.size * PT)}" font-weight="${op.bold ? 700 : 400}" fill="${op.color}" text-anchor="${anchor}" textLength="${mm(op.width)}" lengthAdjust="spacingAndGlyphs">${escapeXml(op.text)}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, 'Liberation Sans', sans-serif">${body}</svg>`;
};

const pages = (data, total, logo) => Array.from({ length: total }, (_, i) => layoutLabel(data, { copy: i + 1, total, logo }).ops);

export const labelPdf = (data, total, logo) => {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [W, H] });
  pages(data, total, logo).forEach((ops, index) => {
    if (index > 0) doc.addPage([W, H], 'landscape');
    doc.setFillColor(0);
    for (const op of ops) {
      if (op.type === 'rect') doc.rect(op.x, op.y, op.w, op.h, 'F');
      else if (op.type === 'image') doc.addImage(op.src, 'PNG', op.x, op.y, op.w, op.h);
      else {
        doc.setFont('helvetica', op.bold ? 'bold' : 'normal');
        doc.setFontSize(op.size);
        doc.setTextColor(op.color);
        doc.text(op.text, op.x, op.y, { align: op.align });
      }
    }
  });
  return doc;
};

export const labelPrintHtml = (data, total, logo) => `<!doctype html><html><head><meta charset="utf-8"><title>Etiqueta ${data.id}</title><style>
@page { size: ${W}mm ${H}mm; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
svg { display: block; width: ${W}mm; height: ${H - 0.1}mm; break-after: page; break-inside: avoid; }
svg:last-child { break-after: auto; }
</style></head><body>${pages(data, total, logo).map(labelSvg).join('')}</body></html>`;

// Abre la ventana de impresión con las etiquetas, sin salir de Pedidos.
export const printLabels = (data, total, logo) => new Promise((resolve, reject) => {
  document.getElementById('pcx-label-print')?.remove();
  const frame = document.createElement('iframe');
  frame.id = 'pcx-label-print';
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
  frame.onload = () => {
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
      resolve();
    } catch (err) {
      reject(err);
    }
  };
  frame.srcdoc = labelPrintHtml(data, total, logo);
  document.body.appendChild(frame);
});
