import jsPDF from 'jspdf';

// Tickets físicos para el sorteo en vivo (TikTok): un talón recortable por
// ticket PAGADO — el código con 4 tickets sale 4 veces en la urna, igual que
// en el sorteo automático ponderado.
export const printSorteoTickets = (tool, codes) => {
  const slips = [];
  codes
    .filter((code) => Number(code.tickets || 0) > 0)
    .forEach((code) => {
      for (let n = 1; n <= Number(code.tickets); n += 1) {
        slips.push({ ...code, slipNumber: n });
      }
    });
  if (slips.length === 0) return 0;

  const doc = new jsPDF();
  const cols = 2;
  const rows = 7;
  const colW = 92;
  const rowH = 38;
  const marginX = 9;
  const marginY = 11;
  const perPage = cols * rows;

  slips.forEach((slip, idx) => {
    const pos = idx % perPage;
    if (idx > 0 && pos === 0) doc.addPage();
    const x = marginX + (pos % cols) * (colW + 6);
    const y = marginY + Math.floor(pos / cols) * rowH;

    doc.setDrawColor(180, 83, 9);
    doc.setLineDashPattern([1.6, 1.4], 0);
    doc.roundedRect(x, y, colW, rowH - 5, 2, 2, 'D');
    doc.setLineDashPattern([], 0);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(180, 83, 9);
    doc.text(String(tool.name || 'SORTEO').toUpperCase(), x + 5, y + 7);

    doc.setFontSize(17);
    doc.setTextColor(30, 41, 59);
    doc.text(String(slip.code || ''), x + 5, y + 16.5);
    doc.setFontSize(9);
    doc.setTextColor(120, 113, 108);
    doc.text(`Ticket ${slip.slipNumber} de ${slip.tickets}`, x + colW - 5, y + 16.5, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(68, 64, 60);
    doc.text(String(slip.customer_name || 'Cliente'), x + 5, y + 23.5);
    doc.setFontSize(8.5);
    doc.setTextColor(120, 113, 108);
    doc.text(`Tel: ${slip.customer_phone || ''}`, x + 5, y + 28.5);
  });

  const safeName = String(tool.name || 'sorteo').trim().replace(/\s+/g, '_');
  doc.save(`tickets_${safeName}.pdf`);
  return slips.length;
};
