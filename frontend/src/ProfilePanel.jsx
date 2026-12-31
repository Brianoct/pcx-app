import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE } from './apiClient';
import { useAuth } from './authContext';
import AdminSheet, { Field } from './admin/AdminSheet';
import useAdminSave from './admin/useAdminSave';
import { jobLabel } from './admin/adminRules';
import NavIcon from './NavIcon';
import { shrinkPhoto } from './photo';
import { MONTHS, birthParts, birthText, birthValue, daysIn, initials, listText, missingData } from './profileRules';
import './stock.css';
import './crm.css';
import './admin/admin.css';
import './profile.css';

const assetUrl = (path) => {
  const raw = String(path || '').trim();
  if (!raw || raw.startsWith('http') || raw.startsWith('data:')) return raw;
  return `${String(API_BASE || '').replace(/\/+$/, '')}${raw}`;
};
const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 85 }, (_, i) => String(THIS_YEAR - 15 - i));
const digits = (value) => value.replace(/\D/g, '').slice(0, 8);

const GROUPS = {
  datos: { title: 'Mis datos', keys: ['display_name', 'national_id', 'birth_date'] },
  contacto: { title: 'Contacto', keys: ['email', 'phone', 'emergency_contact_name', 'emergency_contact_phone'] },
  pago: { title: 'Datos de la cuenta', keys: ['payment_info'] }
};

// Edita una parte y manda solo esa: lo demás no se pisa con datos viejos.
function EditSheet({ group, user, save, saving, toast, onClose, onUserUpdated }) {
  const { title, keys } = GROUPS[group];
  const [form, setForm] = useState(() => Object.fromEntries(keys.map((key) => [key, user?.[key] || ''])));
  const [birth, setBirth] = useState(() => birthParts(user?.birth_date));
  const [dirty, setDirty] = useState(false);
  const change = (patch) => { setForm((prev) => ({ ...prev, ...patch })); setDirty(true); };
  const changeBirth = (patch) => { setBirth((prev) => ({ ...prev, ...patch })); setDirty(true); };
  const input = (key) => ({ value: form[key], onChange: (event) => change({ [key]: event.target.value }) });

  const submit = async () => {
    const body = Object.fromEntries(keys.map((key) => [key, String(form[key]).trim() || null]));
    if (group === 'datos') {
      body.birth_date = birthValue(birth);
      if (body.birth_date === undefined) { toast.error('Completa el día, el mes y el año, o deja los tres vacíos.'); return; }
    }
    if (body.phone && body.phone.length !== 8) { toast.error('El celular debe tener 8 dígitos.'); return; }
    const res = await save({ path: '/api/me', body, label: 'Actualizar perfil', done: 'Perfil guardado' });
    if (!res) return;
    onUserUpdated(res.user || { ...user, ...body });
    onClose();
  };

  return (
    <AdminSheet title={title} dirty={dirty} onClose={onClose} onSubmit={submit} footer={<button type="submit" className="btn btn-primary crm-main-btn" disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>}>
      <div className="ad-fields">
        {group === 'datos' && (
          <>
            <Field label="Nombre" hint="Así te ve el equipo." wide><input type="text" autoComplete="name" {...input('display_name')} /></Field>
            <Field label="Carnet de identidad" wide><input type="text" placeholder="Ej.: 7654321 CB" {...input('national_id')} /></Field>
            <div className="ad-field is-wide">
              <span>Fecha de nacimiento</span>
              <div className="pf-birth">
                <select aria-label="Día" value={birth.d} onChange={(event) => changeBirth({ d: event.target.value })}><option value="">Día</option>{Array.from({ length: daysIn(birth) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
                <select aria-label="Mes" value={birth.m} onChange={(event) => changeBirth({ m: event.target.value })}><option value="">Mes</option>{MONTHS.map((month, i) => <option key={month} value={i + 1}>{month}</option>)}</select>
                <select aria-label="Año" value={birth.y} onChange={(event) => changeBirth({ y: event.target.value })}><option value="">Año</option>{YEARS.map((year) => <option key={year}>{year}</option>)}</select>
              </div>
            </div>
          </>
        )}
        {group === 'contacto' && (
          <>
            <Field label="Celular (8 dígitos)" wide><input type="tel" inputMode="numeric" value={form.phone} onChange={(event) => change({ phone: digits(event.target.value) })} /></Field>
            <Field label="Correo" hint="Con este correo entras a la app." wide><input type="email" required autoComplete="email" {...input('email')} /></Field>
            <Field label="En una emergencia, llamar a" wide><input type="text" placeholder="Nombre y parentesco" {...input('emergency_contact_name')} /></Field>
            <Field label="Su celular" wide><input type="tel" inputMode="tel" {...input('emergency_contact_phone')} /></Field>
          </>
        )}
        {group === 'pago' && <Field label="Banco, número de cuenta y titular" hint="Por si el QR no funciona." wide><textarea rows={4} maxLength={200} {...input('payment_info')} /></Field>}
      </div>
    </AdminSheet>
  );
}

function PasswordSheet({ save, saving, toast, onClose }) {
  const { renewSession } = useAuth();
  const [form, setForm] = useState({ current: '', next: '' });
  const [show, setShow] = useState(false);
  const type = show ? 'text' : 'password';
  const submit = async () => {
    if (form.current === form.next) { toast.error('La contraseña nueva debe ser distinta.'); return; }
    // Nunca en cola: quedaría escrita en el equipo hasta volver el internet.
    const res = await save({ path: '/api/me/password', body: { current_password: form.current, new_password: form.next }, queue: false, done: 'Contraseña cambiada. Se cerró tu sesión en los demás equipos.' });
    if (!res) return;
    renewSession(res.token, res.user);
    onClose();
  };
  return (
    <AdminSheet title="Cambiar contraseña" subtitle="Se cierra tu sesión en los demás equipos" dirty={Boolean(form.current || form.next)} onClose={onClose} onSubmit={submit} footer={<button type="submit" className="btn btn-primary crm-main-btn" disabled={saving}>{saving ? 'Cambiando…' : 'Cambiar contraseña'}</button>}>
      <div className="ad-fields">
        <Field label="Contraseña actual" wide><input type={type} required autoComplete="current-password" value={form.current} onChange={(event) => setForm({ ...form, current: event.target.value })} /></Field>
        <Field label="Contraseña nueva" hint="Mínimo 6 caracteres." wide><input type={type} required minLength={6} autoComplete="new-password" value={form.next} onChange={(event) => setForm({ ...form, next: event.target.value })} /></Field>
      </div>
      <button type="button" className="stk-link" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Ocultar contraseñas' : 'Ver lo que escribo'}</button>
    </AdminSheet>
  );
}

const Row = ({ label, value, empty = 'Falta', note }) => (
  <div><dt>{label}</dt><dd className={value ? '' : 'is-empty'}>{value || empty}{note && <small>{note}</small>}</dd></div>
);

export default function ProfilePanel({ token, user, onUserUpdated }) {
  const { save, saving, toast } = useAdminSave(token);
  const [open, setOpen] = useState('');
  const [uploading, setUploading] = useState('');
  const faceInput = useRef(null);
  const qrInput = useRef(null);
  const face = assetUrl(user?.avatar_url);
  const qr = assetUrl(user?.payment_qr_url);
  const missing = missingData(user);
  const since = user?.created_at ? new Date(user.created_at).toLocaleDateString('es-BO', { month: 'long', year: 'numeric' }) : '';

  const sendImage = async (kind, body, done) => {
    const res = await save({ path: '/api/me/asset', method: 'POST', body: { kind, ...body }, queue: false, done });
    if (res?.user) onUserUpdated(res.user);
  };
  const upload = async (kind, event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(kind);
    try {
      // El QR va en PNG: con los bordes nítidos se puede escanear.
      const data = await shrinkPhoto(file, kind === 'qr' ? { maxDim: 1000, type: 'image/png' } : { maxDim: 640, type: 'image/jpeg', quality: 0.85 });
      await sendImage(kind, { data_url: data }, kind === 'qr' ? 'QR guardado' : 'Foto guardada');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading('');
    }
  };
  const remove = (kind) => {
    if (window.confirm(kind === 'qr' ? '¿Quitar tu QR de pago? Administración no podrá pagarte con él.' : '¿Quitar tu foto?')) sendImage(kind, { clear: true }, kind === 'qr' ? 'QR quitado' : 'Foto quitada');
  };
  const edit = (group) => <button type="button" className="stk-link" onClick={() => setOpen(group)}>Editar</button>;

  return (
    <div className="pf">
      <div className="pf-head">
        <button type="button" className={`pf-face ${uploading === 'avatar' ? 'is-busy' : ''}`} aria-label="Cambiar foto" disabled={Boolean(uploading)} onClick={() => faceInput.current?.click()}>
          {face ? <img src={face} alt="" /> : initials(user?.display_name, user?.email)}
          <span><NavIcon name="plus" size={16} /></span>
        </button>
        <div>
          <h2>{user?.display_name || user?.email}</h2>
          <p>{[jobLabel(user), user?.city, since && `desde ${since}`].filter(Boolean).join(' · ')}</p>
          {face && <button type="button" className="stk-link" onClick={() => remove('avatar')}>Quitar foto</button>}
        </div>
        <input ref={faceInput} type="file" accept="image/*" hidden aria-label="Foto de perfil" onChange={(event) => upload('avatar', event)} />
      </div>
      {missing.length > 0 && <p className="ad-note is-warn">Te falta {listText(missing)}.</p>}

      <div className="pf-grid">
        <section className="pf-card">
          <header><h3>Cómo te pagamos</h3></header>
          {qr ? (
            <div className="pf-qr">
              <img src={qr} alt="Tu QR de pago" />
              <div>
                <button type="button" className="crm-second-btn" disabled={Boolean(uploading)} onClick={() => qrInput.current?.click()}>{uploading === 'qr' ? 'Subiendo…' : 'Cambiar QR'}</button>
                <button type="button" className="stk-link" onClick={() => remove('qr')}>Quitar</button>
              </div>
            </div>
          ) : (
            <>
              <p>Descarga tu QR de cobro en la app de tu banco, sin monto fijo, y súbelo aquí. Con él te pagan la comisión a fin de mes.</p>
              <div className="pf-qr"><button type="button" className="btn btn-primary crm-main-btn" disabled={Boolean(uploading)} onClick={() => qrInput.current?.click()}>{uploading === 'qr' ? 'Subiendo…' : 'Subir mi QR'}</button></div>
            </>
          )}
          <input ref={qrInput} type="file" accept="image/*" hidden aria-label="QR de pago" onChange={(event) => upload('qr', event)} />
          <p><Link className="stk-link" to="/mi-comision">Ver mi comisión y cómo se calcula</Link></p>
          <header><h3>Datos de la cuenta</h3>{edit('pago')}</header>
          <p style={{ whiteSpace: 'pre-line' }}>{user?.payment_info || 'Opcional, por si el QR no funciona.'}</p>
        </section>

        <div className="pf-grid" style={{ gridTemplateColumns: 'minmax(0, 1fr)', marginTop: 0 }}>
          <section className="pf-card">
            <header><h3>Contacto</h3>{edit('contacto')}</header>
            <dl>
              <Row label="Celular" value={user?.phone} />
              <Row label="Correo" value={user?.email} />
              <Row label="En una emergencia" value={user?.emergency_contact_name} note={user?.emergency_contact_phone} />
            </dl>
          </section>
          <section className="pf-card">
            <header><h3>Mis datos</h3>{edit('datos')}</header>
            <dl>
              <Row label="Nombre" value={user?.display_name} />
              <Row label="Carnet" value={user?.national_id} />
              <Row label="Nacimiento" value={birthText(user?.birth_date)} empty="Sin fecha" />
              <Row label="Ciudad" value={user?.city} note="La cambia Admin." />
            </dl>
          </section>
          <section className="pf-card">
            <header><h3>Contraseña</h3><button type="button" className="stk-link" onClick={() => setOpen('clave')}>Cambiar</button></header>
          </section>
        </div>
      </div>

      {GROUPS[open] && <EditSheet key={open} group={open} user={user} save={save} saving={saving} toast={toast} onClose={() => setOpen('')} onUserUpdated={onUserUpdated} />}
      {open === 'clave' && <PasswordSheet save={save} saving={saving} toast={toast} onClose={() => setOpen('')} />}
    </div>
  );
}
