import { useCallback, useEffect, useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import { useNavigate } from 'react-router-dom';
import { apiRequest, API_BASE } from '../apiClient';
import RowMenu from '../RowMenu';
import AdminSheet, { Field, Search } from './AdminSheet';
import useAdminSave from './useAdminSave';
import { matchesText, productForm, productPayload } from './adminRules';

// Lista de precios en PDF: SKU, producto y precio FACTURADO de todo el
// catálogo activo, con los precios vigentes del sistema. Pensada para el
// registro de productos en Impuestos (SIAT): lo que dice este PDF es lo que
// imprimen las proformas, así la factura siempre cuadra.
const downloadPriceListPdf = (products) => {
  const rows = products
    .filter((row) => row.is_active)
    .map((row) => ({
      sku: String(row.sku || '').toUpperCase(),
      name: String(row.name || '').trim(),
      cf: Number(row.cf ?? row.cf_price ?? 0)
    }))
    .sort((a, b) => a.sku.localeCompare(b.sku));
  if (rows.length === 0) return 0;

  const doc = new jsPDF();
  const pageW = 210;
  const pageH = 297;
  const left = 14;
  const right = 196;
  const COL_SKU = left + 4;
  const COL_NAME = left + 38;
  const COL_PRICE = right - 4;
  const NAME_W = COL_PRICE - COL_NAME - 24;
  const dateLabel = new Date().toLocaleDateString('es-BO', { day: 'numeric', month: 'long', year: 'numeric' });

  let page = 1;
  const drawPageChrome = () => {
    doc.setFillColor(225, 29, 72);
    doc.rect(0, 0, pageW, 4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(28, 25, 23);
    doc.text('Lista de precios — Catálogo PCX', left, 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(120, 113, 108);
    doc.text(`Precio facturado (con factura) · ${rows.length} productos activos · generado el ${dateLabel}`, left, 19.5);
    doc.setFontSize(8);
    doc.text(`Página ${page}`, right, 19.5, { align: 'right' });
    // Encabezado de la tabla
    doc.setFillColor(28, 25, 23);
    doc.rect(left, 23, right - left, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(255, 255, 255);
    doc.text('SKU', COL_SKU, 27.8);
    doc.text('Producto', COL_NAME, 27.8);
    doc.text('Precio CF (Bs)', COL_PRICE, 27.8, { align: 'right' });
    return 30;
  };

  let y = drawPageChrome();
  rows.forEach((row, index) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const nameLines = doc.splitTextToSize(row.name || row.sku, NAME_W);
    const rowH = Math.max(6.4, nameLines.length * 4.4 + 2.4);
    if (y + rowH > pageH - 14) {
      page += 1;
      doc.addPage();
      y = drawPageChrome();
    }
    if (index % 2 === 1) {
      doc.setFillColor(245, 245, 244);
      doc.rect(left, y, right - left, rowH, 'F');
    }
    doc.setTextColor(28, 25, 23);
    doc.setFont('helvetica', 'bold');
    doc.text(row.sku, COL_SKU, y + 4.4);
    doc.setFont('helvetica', 'normal');
    doc.text(nameLines, COL_NAME, y + 4.4, { lineHeightFactor: 1.25 });
    doc.text(row.cf.toFixed(2), COL_PRICE, y + 4.4, { align: 'right' });
    y += rowH;
  });
  doc.setDrawColor(231, 224, 216);
  doc.line(left, y, right, y);

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`lista-precios-pcx-${stamp}.pdf`);
  return rows.length;
};

// Catalog images are relative capability URLs (/api/product-assets/...); the
// <img> tag needs the absolute backend origin.
const resolveImageUrl = (rawUrl = '') => {
  const value = String(rawUrl || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/')) return `${String(API_BASE || '').replace(/\/+$/, '')}${value}`;
  return value;
};

// Downscale on the client so uploads stay tens of KB — the catalog grid shows
// small cards, so 800px is plenty.
const downscaleImage = (file, { maxDim = 800, quality = 0.82 } = {}) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    img.src = String(reader.result || '');
  };
  reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
  reader.readAsDataURL(file);
});

const money = (value) => Number(value || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const LINES = { acero: 'Acero', armonia: 'Armonía' };
const VIEWS = [
  { key: 'activos', label: 'Activos', test: (row) => row.is_active },
  { key: 'sinfoto', label: 'Sin foto', test: (row) => row.is_active && !row.image_url },
  { key: 'inactivos', label: 'Inactivos', test: (row) => !row.is_active }
];

function ProductSheet({ row, token, onClose, onSaved, onImage }) {
  const { save, saving, toast } = useAdminSave(token);
  const navigate = useNavigate();
  const [form, setForm] = useState(() => productForm(row));
  const [dirty, setDirty] = useState(false);
  const [image, setImage] = useState(row.image_url || null);
  const [imageBusy, setImageBusy] = useState(false);
  const isNew = !row.sku;
  const path = `/api/product-catalog/${encodeURIComponent(row.sku || '')}`;
  const set = (key) => (event) => { setForm((prev) => ({ ...prev, [key]: key === 'sku' ? event.target.value.toUpperCase() : event.target.value })); setDirty(true); };

  const send = async (active, done) => {
    let body;
    try { body = productPayload(form); } catch (err) { toast.error(err.message); return false; }
    const res = await save(isNew
      ? { path: '/api/product-catalog', method: 'POST', body: { ...body, sku: form.sku.trim() }, label: `Producto ${form.sku}`, done }
      : { path, body: { ...body, is_active: active }, label: `Producto ${row.sku}`, done });
    if (res) onSaved();
    return Boolean(res);
  };
  const submit = async () => { if (await send(isNew || row.is_active, 'Producto guardado')) onClose(); };
  // Desactivar pasa por su propia ruta: el servidor no lo permite si el producto está en un combo.
  const deactivate = async () => {
    if (!window.confirm(`¿Desactivar ${row.name}? Deja de aparecer al cotizar.`)) return;
    const res = await save({ path, method: 'DELETE', label: `Desactivar ${row.sku}`, done: 'Producto desactivado' });
    if (res) { onSaved(); onClose(); }
  };
  const reactivate = async () => { if (await send(true, 'Producto reactivado')) onClose(); };
  const openCost = () => {
    if (dirty && !window.confirm('Hay cambios sin guardar. ¿Ir a Estructura igual?')) return;
    navigate(`/admin?tab=estructura&sku=${encodeURIComponent(row.sku)}`);
  };

  const changeImage = async (file) => {
    if (!file && !window.confirm(`¿Quitar la foto de ${row.name}?`)) return;
    setImageBusy(true);
    try {
      const res = await apiRequest(`${path}/image`, file
        ? { method: 'POST', token, body: { data_url: await downscaleImage(file) }, timeoutMs: 30000, retries: 0 }
        : { method: 'DELETE', token, retries: 0 });
      const next = file ? res.image_url : null;
      setImage(next);
      onImage(row.sku, next);
      toast.success(file ? 'Foto guardada' : 'Foto quitada');
    } catch (err) {
      toast.error(err.message || 'No se pudo cambiar la foto');
    } finally {
      setImageBusy(false);
    }
  };

  return (
    <AdminSheet
      title={isNew ? 'Nuevo producto' : row.name} subtitle={isNew ? null : row.sku} dirty={dirty} onClose={onClose} onSubmit={submit}
      footer={<>
        <button type="submit" className="btn btn-primary crm-main-btn" disabled={saving}>{saving ? 'Guardando…' : isNew ? 'Agregar producto' : 'Guardar'}</button>
        {!isNew && (row.is_active
          ? <button type="button" className="crm-second-btn is-danger" disabled={saving} onClick={deactivate}>Desactivar</button>
          : <button type="button" className="crm-second-btn" disabled={saving} onClick={reactivate}>Reactivar</button>)}
      </>}
    >
      {!isNew && (
        <div className="ad-photo">
          {image ? <img src={resolveImageUrl(image)} alt={row.name} /> : <span>Sin foto</span>}
          <div>
            <label className="crm-second-btn">
              {imageBusy ? 'Subiendo…' : image ? 'Cambiar foto' : 'Subir foto'}
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={imageBusy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) changeImage(file); }} />
            </label>
            {image && <button type="button" className="stk-link" disabled={imageBusy} onClick={() => changeImage(null)}>Quitar</button>}
            <button type="button" className="stk-link" onClick={openCost}>Ver estructura y costo</button>
          </div>
        </div>
      )}
      <div className="ad-fields">
        {isNew && <Field label="SKU" wide><input type="text" required value={form.sku} onChange={set('sku')} /></Field>}
        <Field label="Nombre" wide><input type="text" required value={form.name} onChange={set('name')} /></Field>
        <Field label="Precio sin factura (Bs)"><input type="number" required min="0" step="0.01" value={form.sf} onChange={set('sf')} /></Field>
        <Field label="Precio con factura (Bs)"><input type="number" required min="0" step="0.01" value={form.cf} onChange={set('cf')} /></Field>
        <Field label="Para qué sirve" hint="La IA lo usa para recomendar" wide><textarea rows={3} value={form.description} onChange={set('description')} /></Field>
        <Field label="Línea">
          <select value={form.product_line} onChange={set('product_line')}><option value="">Sin línea</option><option value="acero">Acero</option><option value="armonia">Armonía</option></select>
        </Field>
        <Field label="Tipo">
          <select value={form.product_type} onChange={set('product_type')}><option value="">Automático</option><option value="tablero">Tablero</option><option value="accesorio">Accesorio</option><option value="combo">Combo</option></select>
        </Field>
        <Field label="Material">
          <select value={form.material} onChange={set('material')}><option value="">Sin material</option><option value="metal">Metal</option><option value="plastico">Plástico</option><option value="mixto">Mixto</option></select>
        </Field>
      </div>
    </AdminSheet>
  );
}

// Detalles de todo el catálogo en un archivo: se baja, se completa y se vuelve a subir.
function CsvSheet({ token, onClose, onApplied }) {
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [names, setNames] = useState(false);
  const [descriptions, setDescriptions] = useState(false);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (task) => {
    setBusy(true);
    setError('');
    try { await task(); } catch (err) { setError(err.message || 'No se pudo procesar'); } finally { setBusy(false); }
  };
  const download = () => run(async () => {
    const data = await apiRequest('/api/product-catalog/export', { token, timeoutMs: 30000 });
    const url = URL.createObjectURL(new Blob([typeof data === 'string' ? data : ''], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'products-enrichment.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  });
  const send = (text, options, commit) => run(async () => {
    if (!commit) setPreview(null);
    const res = await apiRequest('/api/product-catalog/import', {
      method: 'POST', token, timeoutMs: 60000, retries: 0,
      body: { csv: text, commit, update_names: options.names, sync_description: options.descriptions }
    });
    setPreview(res);
    if (commit) onApplied();
  });
  const readFile = async (file) => {
    setFileName(file.name);
    const text = await file.text();
    setCsv(text);
    send(text, { names, descriptions }, false);
  };
  const option = (change) => {
    const next = { names, descriptions, ...change };
    setNames(next.names);
    setDescriptions(next.descriptions);
    if (csv) send(csv, next, false);
  };

  return (
    <AdminSheet
      title="Detalles en CSV" subtitle="Medidas, color, materiales y compatibilidad de todo el catálogo" onClose={onClose}
      onSubmit={() => send(csv, { names, descriptions }, true)}
      footer={preview && !preview.applied && preview.counts.to_update > 0
        ? <button type="submit" className="btn btn-primary crm-main-btn" disabled={busy}>Aplicar {preview.counts.to_update} {preview.counts.to_update === 1 ? 'cambio' : 'cambios'}</button> : null}
    >
      <ol className="ad-steps">
        <li>Descarga el archivo y complétalo en Excel o Google Sheets.<button type="button" className="crm-second-btn" disabled={busy} onClick={download}>Descargar CSV</button></li>
        <li>
          Súbelo de nuevo. Primero verás qué cambiaría.
          <label className="crm-second-btn">Elegir archivo<input type="file" accept=".csv,text/csv" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) readFile(file); }} /></label>
          {fileName && <small>{fileName}</small>}
        </li>
      </ol>
      <label className="ad-check"><input type="checkbox" checked={names} onChange={(event) => option({ names: event.target.checked })} />Cambiar también los nombres</label>
      <label className="ad-check"><input type="checkbox" checked={descriptions} onChange={(event) => option({ descriptions: event.target.checked })} />Copiar la descripción larga al menú</label>
      {busy && <p className="ad-note">Procesando…</p>}
      {error && <p className="ad-note is-warn">{error}</p>}
      {preview && (
        <div className={`ad-note ${preview.applied ? 'is-ok' : ''}`}>
          {preview.applied ? 'Aplicado. ' : 'Todavía no se aplicó nada. '}{preview.counts.to_update} con cambios, {preview.counts.skipped} iguales, {preview.counts.unknown} SKU desconocidos.
          {preview.unknown?.length > 0 && <p>Se omiten: {preview.unknown.join(', ')}</p>}
          {(preview.warnings || []).map((warning) => <p key={warning}>{warning}</p>)}
        </div>
      )}
    </AdminSheet>
  );
}

export default function ProductCatalogAdmin({ token }) {
  const { toast } = useAdminSave(token);
  const [products, setProducts] = useState(null);
  const [query, setQuery] = useState('');
  const [view, setView] = useState('activos');
  const [line, setLine] = useState('');
  const [open, setOpen] = useState(null);
  const [csvOpen, setCsvOpen] = useState(false);

  const load = useCallback(() => apiRequest('/api/product-catalog?include_inactive=1', { token })
    .then((data) => setProducts(Array.isArray(data) ? data : []))
    .catch((err) => { toast.error(err.message || 'No se pudieron cargar los productos'); setProducts((prev) => prev || []); }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [token]);
  useEffect(() => { load(); }, [load]);

  const count = (item) => (products || []).filter(item.test).length;
  const rows = useMemo(() => {
    const { test } = VIEWS.find((item) => item.key === view);
    return (products || []).filter((row) => test(row) && (!line || row.product_line === line) && matchesText(row, query, ['sku', 'name']));
  }, [products, view, line, query]);

  const priceList = () => {
    const total = downloadPriceListPdf(products);
    if (total > 0) toast.success(`Lista de precios con ${total} productos`); else toast.error('No hay productos activos para listar');
  };

  if (!products) return <p className="ad-loading">Cargando productos…</p>;
  return (
    <>
      <div className="ad-toolbar">
        <Search value={query} onChange={setQuery} placeholder="Buscar por nombre o SKU" />
        <select value={line} onChange={(event) => setLine(event.target.value)} aria-label="Línea">
          <option value="">Las dos líneas</option>
          {Object.entries(LINES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <div className="seg" role="group" aria-label="Mostrar">
          {VIEWS.filter((item) => item.key === 'activos' || item.key === view || count(item) > 0).map((item) => (
            <button key={item.key} type="button" aria-pressed={view === item.key} onClick={() => setView(item.key)}>{item.label} {count(item)}</button>
          ))}
        </div>
        <button type="button" className="btn btn-primary ad-add" onClick={() => setOpen({})}>Agregar producto</button>
        <RowMenu
          label="Más acciones del catálogo"
          items={[
            { key: 'pdf', icon: '', label: 'Lista de precios en PDF', onClick: priceList },
            { key: 'csv', icon: '', label: 'Detalles en CSV', onClick: () => setCsvOpen(true) }
          ]}
        />
      </div>
      <ul className="ad-list">
        {rows.map((row) => (
          <li key={row.sku}>
            <button type="button" className="ad-row ad-row-product" onClick={() => setOpen(row)}>
              {row.image_url ? <img src={resolveImageUrl(row.image_url)} alt="" loading="lazy" /> : <span className="ad-nophoto">Sin foto</span>}
              <span className="ad-name"><strong>{row.name}</strong><small>{[row.sku, LINES[row.product_line]].filter(Boolean).join(' · ')}</small></span>
              <b className="ad-amount">{money(row.sf ?? row.sf_price)}<small>sin factura</small></b>
              <b className="ad-amount">{money(row.cf ?? row.cf_price)}<small>con factura</small></b>
            </button>
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="stk-empty">Ningún producto coincide.</p>}
      {open && (
        <ProductSheet
          key={open.sku || 'nuevo'} row={open} token={token} onClose={() => setOpen(null)} onSaved={load}
          onImage={(sku, url) => setProducts((prev) => prev.map((item) => (item.sku === sku ? { ...item, image_url: url } : item)))}
        />
      )}
      {csvOpen && <CsvSheet token={token} onClose={() => setCsvOpen(false)} onApplied={load} />}
    </>
  );
}
