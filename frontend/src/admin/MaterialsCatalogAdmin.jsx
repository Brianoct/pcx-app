import { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import jsPDF from 'jspdf';
import { apiRequest } from '../apiClient';
import AdminSheet, { Field, Search } from './AdminSheet';
import useAdminSave from './useAdminSave';
import { matchesText, materialPayload } from './adminRules';
import QrCode from '../ui/QrCode';

const buildScanUrl = (qrToken) => {
  if (!qrToken) return '';
  const origin = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';
  return `${origin}#/comprar/scan/${qrToken}`;
};

// ─── Restock QR labels (90×62mm) — bold, can't-miss-it bin labels ────────────

const LABEL_W = 90;
const LABEL_H = 62;

const fitText = (doc, text = '', maxWidth = 0, suffix = '…') => {
  const safe = String(text || '').trim();
  if (!safe) return '';
  if (doc.getTextWidth(safe) <= maxWidth) return safe;
  const suffixW = doc.getTextWidth(suffix);
  let out = safe;
  while (out.length > 0 && (doc.getTextWidth(out) + suffixW) > maxWidth) out = out.slice(0, -1);
  return `${out}${suffix}`;
};

// Draws one label with its top-left corner at (x, y).
const drawMaterialLabel = (doc, x, y, material, qrDataUrl) => {
  // Card outline
  doc.setDrawColor(28, 25, 23);
  doc.setLineWidth(0.4);
  doc.roundedRect(x, y, LABEL_W, LABEL_H, 2, 2);

  // Header band: brand red with an orange base stripe — visible across the room.
  doc.setFillColor(225, 29, 72);
  doc.rect(x + 0.2, y + 0.2, LABEL_W - 0.4, 13, 'F');
  doc.setFillColor(255, 127, 48);
  doc.rect(x + 0.2, y + 13.2, LABEL_W - 0.4, 1.6, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('¿SE ACABÓ?', x + 5, y + 9.4);
  doc.setFontSize(6.4);
  doc.text('PCX · COMPRAS', x + LABEL_W - 5, y + 5.4, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.text('Escanea y pedimos más', x + LABEL_W - 5, y + 9.6, { align: 'right' });

  // QR block (left) with quiet zone
  const qrSize = 34;
  const qrX = x + 5;
  const qrY = y + 19.5;
  doc.setFillColor(255, 255, 255);
  doc.rect(qrX - 1.5, qrY - 1.5, qrSize + 3, qrSize + 3, 'F');
  doc.setDrawColor(225, 29, 72);
  doc.setLineWidth(0.8);
  doc.roundedRect(qrX - 1.5, qrY - 1.5, qrSize + 3, qrSize + 3, 1.5, 1.5);
  doc.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);

  // Right column: material identity + instruction
  const rightX = x + qrSize + 10.5;
  const rightW = LABEL_W - qrSize - 15.5;
  doc.setTextColor(28, 25, 23);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  const nameLines = doc.splitTextToSize(String(material.name || '').trim(), rightW).slice(0, 2);
  nameLines.forEach((line, i) => doc.text(fitText(doc, line, rightW), rightX, y + 23.5 + i * 5.1));

  // Code chip
  const chipY = y + 23.5 + nameLines.length * 5.1 + 1.2;
  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  const codeText = String(material.code || '').toUpperCase();
  const chipW = Math.min(rightW, doc.getTextWidth(codeText) + 6);
  doc.setFillColor(245, 241, 236);
  doc.setDrawColor(214, 204, 192);
  doc.setLineWidth(0.25);
  doc.roundedRect(rightX, chipY, chipW, 6.4, 1.2, 1.2, 'FD');
  doc.setTextColor(28, 25, 23);
  doc.text(codeText, rightX + 3, chipY + 4.5);
  if (material.unit_measure) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 113, 108);
    doc.text(String(material.unit_measure), rightX + chipW + 3, chipY + 4.5);
  }

  // Instruction
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(87, 83, 78);
  const instr = doc.splitTextToSize('Apunta la cámara de tu celular al código y el material entra solo a la lista de compras.', rightW);
  instr.slice(0, 3).forEach((line, i) => doc.text(line, rightX, chipY + 11 + i * 3.4));

  // Footer strip
  doc.setFillColor(255, 127, 48);
  doc.rect(x + 0.2, y + LABEL_H - 2.6, LABEL_W - 0.4, 2.4, 'F');
  doc.setTextColor(28, 25, 23);
};

const generateQrDataUrl = (url) => QRCode.toDataURL(url, { width: 512, margin: 0, errorCorrectionLevel: 'M' });

const EMPTY = { code: '', name: '', unit_measure: '', unit_cost_bs: '', waste_pct: '', reorder_qty: '', supplier: '', notes: '' };
const number = (value) => Number(value || 0).toLocaleString('es-BO', { maximumFractionDigits: 2 });

function MaterialSheet({ row, token, onClose, onSaved, onPrint }) {
  const { save, saving, toast } = useAdminSave(token);
  const [form, setForm] = useState({ ...EMPTY, ...Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value ?? ''])) });
  const [dirty, setDirty] = useState(false);
  const isNew = !row.id;
  const set = (key) => (event) => { setForm((prev) => ({ ...prev, [key]: key === 'code' ? event.target.value.toUpperCase() : event.target.value })); setDirty(true); };

  const send = async (active, done) => {
    let body;
    try { body = materialPayload(form); } catch (err) { toast.error(err.message); return; }
    const res = await save({
      path: isNew ? '/api/admin/materiales' : `/api/admin/materiales/${row.id}`, method: isNew ? 'POST' : 'PATCH',
      body: isNew ? body : { ...body, is_active: active }, label: `Material ${body.code}`, done
    });
    if (res) { onSaved(); onClose(); }
  };
  const deactivate = async () => {
    if (!window.confirm(`¿Desactivar ${row.name}?`)) return;
    const res = await save({ path: `/api/admin/materiales/${row.id}`, method: 'DELETE', label: `Desactivar ${row.code}`, done: 'Material desactivado' });
    if (res) { onSaved(); onClose(); }
  };

  return (
    <AdminSheet
      title={isNew ? 'Nuevo material' : row.name} subtitle={isNew ? null : row.code} dirty={dirty} onClose={onClose}
      onSubmit={() => send(isNew || row.is_active, 'Material guardado')}
      footer={<>
        <button type="submit" className="btn btn-primary crm-main-btn" disabled={saving}>{saving ? 'Guardando…' : isNew ? 'Agregar material' : 'Guardar'}</button>
        {!isNew && (row.is_active
          ? <button type="button" className="crm-second-btn is-danger" disabled={saving} onClick={deactivate}>Desactivar</button>
          : <button type="button" className="crm-second-btn" disabled={saving} onClick={() => send(true, 'Material reactivado')}>Reactivar</button>)}
      </>}
    >
      <div className="ad-fields">
        <Field label="Nombre" wide><input type="text" required value={form.name} onChange={set('name')} /></Field>
        <Field label="Código"><input type="text" required value={form.code} onChange={set('code')} /></Field>
        <Field label="Unidad" hint="kg, m2, unidad"><input type="text" required value={form.unit_measure} onChange={set('unit_measure')} /></Field>
        <Field label="Costo por unidad (Bs)"><input type="number" min="0" step="0.01" value={form.unit_cost_bs} onChange={set('unit_cost_bs')} /></Field>
        <Field label="Merma (%)" hint="Lo que se pierde al cortar"><input type="number" min="0" max="100" step="0.01" value={form.waste_pct} onChange={set('waste_pct')} /></Field>
        <Field label="Compra cada vez" hint="Lo pide el QR de reposición"><input type="number" min="0" step="0.01" value={form.reorder_qty} onChange={set('reorder_qty')} /></Field>
        <Field label="Proveedor"><input type="text" value={form.supplier} onChange={set('supplier')} /></Field>
        <Field label="Notas" wide><input type="text" value={form.notes} onChange={set('notes')} /></Field>
      </div>
      {row.qr_token && (
        <details className="ad-fold">
          <summary>QR de reposición</summary>
          <div className="ad-qr">
            <QrCode value={buildScanUrl(row.qr_token)} size={180} alt={`QR ${row.code}`} />
            <button type="button" className="crm-second-btn" onClick={() => onPrint(row)}>Descargar etiqueta</button>
          </div>
        </details>
      )}
    </AdminSheet>
  );
}

export default function MaterialsCatalogAdmin({ token }) {
  const { toast } = useAdminSave(token);
  const [rows, setRows] = useState(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(true);
  const [open, setOpen] = useState(null);

  const load = useCallback(() => apiRequest('/api/admin/materiales?include_inactive=1', { token })
    .then((data) => setRows(Array.isArray(data) ? data : []))
    .catch((err) => { toast.error(err.message || 'No se pudieron cargar los materiales'); setRows((prev) => prev || []); }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [token]);
  useEffect(() => { load(); }, [load]);
  const shown = useMemo(() => (rows || []).filter((row) => Boolean(row.is_active) === active && matchesText(row, query, ['code', 'name', 'supplier'])), [rows, active, query]);
  const inactive = (rows || []).filter((row) => !row.is_active).length;

  // One label per PDF page (90×62mm) — for sticker/label printers.
  const printLabel = async (row) => {
    try {
      const qrDataUrl = await generateQrDataUrl(buildScanUrl(row.qr_token));
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [LABEL_W, LABEL_H] });
      drawMaterialLabel(doc, 0, 0, row, qrDataUrl);
      doc.save(`qr_${String(row.code || 'material').toLowerCase()}.pdf`);
    } catch {
      toast.error('No se pudo generar la etiqueta QR');
    }
  };

  // All active materials on A4 sheets, 8 labels per page (2×4), ready to cut.
  const printAllLabels = async () => {
    const printable = (rows || []).filter((row) => row.is_active && row.qr_token);
    if (printable.length === 0) {
      toast.error('No hay materiales activos con QR para imprimir');
      return;
    }
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const cols = 2;
      const rowsPerPage = 4;
      const x0 = 10;
      const y0 = 12;
      const gapX = 8;
      const gapY = 8;
      for (let i = 0; i < printable.length; i++) {
        const slot = i % (cols * rowsPerPage);
        if (i > 0 && slot === 0) doc.addPage('a4', 'portrait');
        const col = slot % cols;
        const rowIdx = Math.floor(slot / cols);
        const qrDataUrl = await generateQrDataUrl(buildScanUrl(printable[i].qr_token));
        drawMaterialLabel(doc, x0 + col * (LABEL_W + gapX), y0 + rowIdx * (LABEL_H + gapY), printable[i], qrDataUrl);
      }
      doc.save('qr_materiales_pcx.pdf');
    } catch {
      toast.error('No se pudieron generar las etiquetas QR');
    }
  };

  if (!rows) return <p className="ad-loading">Cargando materiales…</p>;
  return (
    <>
      <div className="ad-toolbar">
        <Search value={query} onChange={setQuery} placeholder="Buscar material o proveedor" />
        {inactive > 0 && (
          <div className="seg" role="group" aria-label="Estado">
            <button type="button" aria-pressed={active} onClick={() => setActive(true)}>Activos</button>
            <button type="button" aria-pressed={!active} onClick={() => setActive(false)}>Inactivos {inactive}</button>
          </div>
        )}
        <button type="button" className="crm-second-btn" onClick={printAllLabels} title="PDF en hojas A4, 8 etiquetas por hoja">Etiquetas QR</button>
        <button type="button" className="btn btn-primary ad-add" onClick={() => setOpen({})}>Agregar material</button>
      </div>
      <ul className="ad-list">
        {shown.map((row) => (
          <li key={row.id}>
            <button type="button" className="ad-row ad-row-material" onClick={() => setOpen(row)}>
              <span className="ad-name"><strong>{row.name}</strong><small>{row.code}</small></span>
              <span className="ad-soft">{row.supplier || 'Sin proveedor'}</span>
              <span className="ad-soft">{Number(row.waste_pct || 0) > 0 ? `${number(row.waste_pct)}% merma` : ''}</span>
              {Number(row.unit_cost_bs || 0) > 0
                ? <b className="ad-amount">{number(row.unit_cost_bs)} Bs<small>por {row.unit_measure}</small></b>
                : <span className="ad-tags"><em className="is-warn">Falta el costo</em></span>}
            </button>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="stk-empty">{query ? 'Ningún material coincide.' : 'Todavía no hay materiales.'}</p>}
      {open && <MaterialSheet key={open.id || 'nuevo'} row={open} token={token} onClose={() => setOpen(null)} onSaved={load} onPrint={printLabel} />}
    </>
  );
}
