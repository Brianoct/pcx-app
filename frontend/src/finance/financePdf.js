import jsPDF from 'jspdf';
import { monthName } from '../stats/statsRules';
import { bs, change, minus, monthTitle, statement, trendSeries } from './financeRules';

// El mismo resumen de la pantalla, en una hoja para mandar al grupo.
export const buildPdf = (data, trend, parts) => {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const left = 18;
  const right = 192;
  const before = monthName(data.before.month, true);
  let y = 22;
  const room = (needed) => { if (y + needed > 280) { doc.addPage(); y = 20; } };
  // La fuente del PDF no trae el signo menos largo.
  const text = (value, x, size, { bold = false, color = [27, 36, 51], align = 'left' } = {}) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...color);
    doc.text(typeof value === 'string' ? value.replace(/−/g, '-') : value, x, y, { align });
  };
  const muted = { color: [91, 102, 119] };
  const title = (value) => { room(22); y += 9; text(value, left, 12, { bold: true }); y += 6; };
  const table = (rows, total, label, show = bs) => {
    text('Este mes', 150, 8.5, { ...muted, align: 'right' }); text(before, right, 8.5, { ...muted, align: 'right' }); y += 2;
    for (const row of [...rows, { label, value: total[0], before: total[1], total: true }]) {
      room(8);
      doc.setDrawColor(...(row.total ? [27, 36, 51] : [223, 227, 233])); doc.line(left, y, right, y); y += 5;
      text(doc.splitTextToSize(row.label, 95)[0], left, 10, { bold: row.total });
      text(show(row.value ?? row.amount), 150, 10, { bold: row.total, align: 'right' }); text(bs(row.before), right, 10, { ...muted, align: 'right' }); y += 2.5;
    }
  };
  text('PCX, resumen del mes', left, 10, muted); y += 8;
  text(`${monthTitle(data.month)}${data.in_progress ? ' (en curso)' : ''}`, left, 20, { bold: true }); y += 11;

  const growth = data.in_progress ? '' : change(data.income, data.before.income);
  const heads = [
    parts.income && ['Entró', bs(data.income), `${data.orders} ventas${growth ? `, ${growth} contra ${before}` : ''}`],
    parts.expenses && !parts.result && ['Gastos', bs(data.expenses), `${before}: ${bs(data.before.expenses)}`],
    parts.result && ['Salió', bs(data.costs), `${before}: ${bs(data.before.costs)}`],
    parts.result && ['Quedó', bs(data.total), data.margin_pct === null ? '' : `${data.margin_pct.toLocaleString('es-BO')}% de lo que entró`]
  ].filter(Boolean);
  heads.forEach(([label, value, detail], i) => {
    const x = left + i * 58; const top = y;
    text(label, x, 9, muted); y += 6.5; text(value, x, 15, { bold: true }); y += 5; text(detail, x, 8.5, muted); y = top;
  });
  if (heads.length) y += 15;

  const { income, costs } = statement(data);
  if (parts.income) { title('Lo que entró'); table(income, [data.income, data.before.income], 'Total'); }
  if (parts.result) { title('Lo que salió'); table(costs, [data.costs, data.before.costs], 'Total', minus); }
  if (parts.expenses && data.expense_groups.length > 0) { title('Gastos por categoría'); table(data.expense_groups, [data.expenses, data.before.expenses], 'Total de gastos'); }
  if (parts.trend && trend?.length > 1) {
    const series = trendSeries(parts);
    const colors = { income: [42, 120, 214], costs: [235, 104, 52] };
    room(62); title('Últimos meses');
    if (series.length > 1) { let x = left; for (const [key, label] of [['income', 'Entró'], ['costs', 'Salió']]) { doc.setFillColor(...colors[key]); doc.rect(x, y - 2.6, 3, 3, 'F'); text(label, x + 4.5, 9, muted); x += 22; } y += 4; }
    const max = Math.max(1, ...trend.flatMap((row) => series.map((key) => row[key])));
    const slot = (right - left) / trend.length;
    const base = y + 34;
    trend.forEach((row, i) => {
      const width = series.length > 1 ? 7 : 11;
      const start = left + slot * i + (slot - width * series.length - (series.length - 1) * 0.8) / 2;
      series.forEach((key, k) => {
        const height = Math.max(0.4, (Math.max(0, row[key]) / max) * 28);
        doc.setFillColor(...colors[key]); doc.rect(start + k * (width + 0.8), base - height, width, height, 'F');
      });
      const mid = left + slot * (i + 0.5);
      if (series.length === 1) { y = base - Math.max(0.4, (Math.max(0, row.income) / max) * 28) - 1.5; text(bs(row.income), mid, 7.5, { ...muted, align: 'center' }); }
      y = base + 4.5; text(monthName(row.month, true), mid, 9, { align: 'center' });
      if (series.length > 1) { y = base + 9; text(`quedó ${bs(row.total)}`, mid, 7, { ...muted, align: 'center' }); }
    });
    y = base + 11;
  }
  if (parts.notes && data.notes) {
    title('Notas');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    for (const line of doc.splitTextToSize(data.notes, right - left)) { room(6); text(line, left, 10); y += 5; }
  }
  return doc;
};

// En el celular abre el menú de compartir; si no se puede, lo descarga.
export const sharePdf = async (data, trend, parts) => {
  const doc = buildPdf(data, trend, parts);
  const name = `PCX_resumen_${data.month}.pdf`;
  const file = new File([doc.output('blob')], name, { type: 'application/pdf' });
  if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: `PCX, ${monthName(data.month)}` }); return; } catch (err) { if (err?.name === 'AbortError') return; }
  }
  doc.save(name);
};
