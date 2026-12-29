import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../apiClient';
import logo from '../assets/logo.png';
import { getDeviceId } from '../deviceId';
import { addManifest } from '../installApp';
import NavIcon from '../NavIcon';
import { checkNewPassword, cleanEmail, firstName, loginError, readAccounts, saveAccounts, withAccount, withoutAccount } from './loginRules';
import './login.css';

// La imagen es frontend/src/assets/login-art.jpg (o .png/.webp): para cambiarla
// se reemplaza ese archivo. El patrón tolera «login-art.jpg.jpg», que es como
// queda cuando Windows esconde la extensión. Sin archivo, queda el fondo oscuro.
const art = Object.values(import.meta.glob('../assets/login-art*.{jpg,jpeg,png,webp}', { eager: true, query: '?url', import: 'default' }))[0] || null;
const CUSTOMER_WHATSAPP = `https://wa.me/59169618264?text=${encodeURIComponent('Hola PCX, quiero ayuda con mi pedido.')}`;
const SLOW_MS = 4000;
const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

const endedSession = () => {
  try {
    if (sessionStorage.getItem('pcx.sessionExpired') !== '1') return '';
    sessionStorage.removeItem('pcx.sessionExpired');
    return 'Tu sesión terminó. Ingresa de nuevo; tu cotización en curso quedó guardada como borrador.';
  } catch { return ''; }
};

const Avatar = ({ account }) => <span className="lg-avatar" aria-hidden="true">{firstName(account).charAt(0).toUpperCase()}</span>;

function PasswordField({ id, label, value, onChange, autoComplete, hint, focus = true }) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const watchCaps = (event) => setCaps(Boolean(event.getModifierState?.('CapsLock')));
  return (
    <div className="lg-field">
      <label htmlFor={id}>{label}</label>
      <div className="lg-password">
        <input id={id} type={show ? 'text' : 'password'} value={value} required autoFocus={focus} autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false}
          onChange={(event) => onChange(event.target.value)} onKeyDown={watchCaps} onKeyUp={watchCaps} aria-describedby={caps || hint ? `${id}-hint` : undefined} />
        <button type="button" onClick={() => setShow((prev) => !prev)} aria-pressed={show} aria-label="Mostrar contraseña">{show ? 'Ocultar' : 'Mostrar'}</button>
      </div>
      {(caps || hint) && <small id={`${id}-hint`} className={caps ? 'is-warn' : ''}>{caps ? 'Tienes las mayúsculas activadas.' : hint}</small>}
    </div>
  );
}

export default function Login({ onLogin }) {
  const [accounts, setAccounts] = useState(readAccounts);
  // Una sola persona en este equipo: se va directo a su contraseña.
  const [account, setAccount] = useState(() => (accounts.length === 1 ? accounts[0] : null));
  const [step, setStep] = useState(() => (accounts.length > 1 ? 'pick' : 'enter')); // pick · enter · help · sent · new
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [session, setSession] = useState(null); // entró con una temporal: falta elegir la suya
  const [next, setNext] = useState('');
  const [notice, setNotice] = useState(endedSession);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    // Quien llega desde la tienda trae los rastreadores de publicidad ya
    // cargados: se recarga para que no vean lo que se escribe aquí.
    if (window.fbq || window.ttq) { window.location.reload(); return; }
    addManifest();
  }, []);
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [busy]);

  const knownDevice = accounts.length > 0;
  const who = account?.email || cleanEmail(email);
  const go = (name) => { setStep(name); setError(''); setNotice(''); setPassword(''); };
  const choose = (row) => { setAccount(row); setEmail(''); go('enter'); };
  const forget = (row) => {
    const left = withoutAccount(accounts, row.email);
    setAccounts(left);
    saveAccounts(left);
    if (left.length === 0) choose(null);
  };
  const enter = (token, user) => {
    if (account || remember) saveAccounts(withAccount(accounts, user));
    onLogin(token, user);
  };
  const run = async (work) => {
    if (busy) return;
    setError('');
    setBusy(true);
    try { await work(); } catch (err) { setError(loginError(err, isOnline())); } finally { setBusy(false); }
  };

  const submit = (event) => {
    event.preventDefault();
    run(async () => {
      const deviceId = getDeviceId();
      const data = await apiRequest('/api/login', { method: 'POST', body: { email: who, password }, headers: deviceId ? { 'X-PCX-Device': deviceId } : {}, retries: 0, timeoutMs: 30000 });
      if (!data.must_change_password) { enter(data.token, data.user); return; }
      setSession(data);
      setNotice('');
      setStep('new');
    });
  };
  const askHelp = (event) => {
    event.preventDefault();
    run(async () => {
      await apiRequest('/api/login/help', { method: 'POST', body: { email: who }, retries: 0, timeoutMs: 30000 });
      setStep('sent');
    });
  };
  const saveNew = (event) => {
    event.preventDefault();
    const problem = checkNewPassword(next, password);
    if (problem) { setError(problem); return; }
    run(async () => {
      const data = await apiRequest('/api/me/password', { method: 'PATCH', token: session.token, body: { current_password: password, new_password: next }, retries: 0, timeoutMs: 30000 });
      enter(data.token, data.user);
    });
  };

  const title = {
    pick: '¿Quién va a entrar?',
    enter: account ? `Hola, ${firstName(account)}` : 'Ingreso del equipo',
    help: '¿Olvidaste tu contraseña?',
    sent: 'Aviso enviado',
    new: 'Elige tu contraseña'
  }[step];
  const emailField = (
    <div className="lg-field">
      <label htmlFor="login-email">Correo</label>
      <input id="login-email" type="email" inputMode="email" value={email} required autoFocus autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(event) => setEmail(event.target.value)} />
    </div>
  );
  const chosen = account && (
    <div className="lg-chosen">
      <Avatar account={account} />
      <span><b>{account.name || firstName(account)}</b><small>{account.email}</small></span>
      <button type="button" className="lg-link" onClick={() => (accounts.length > 1 ? (setAccount(null), go('pick')) : choose(null))}>Cambiar</button>
    </div>
  );

  return (
    <div className="lg">
      <div className="lg-art" style={art ? { backgroundImage: `url(${art})` } : undefined} aria-hidden="true"><p>Hecho a mano. Hecho para durar.</p></div>
      <main className="lg-pane">
        <div className="lg-box">
          <img src={logo} alt="PCX" className="lg-logo" />
          <p className="lg-team">Solo para quienes trabajan en PCX</p>
          <h1>{title}</h1>
          {notice && <p className="lg-note" role="status">{notice}</p>}
          {error && <p className="lg-note is-bad" role="alert">{error}</p>}

          {step === 'pick' && (
            <>
              <ul className="lg-accounts">
                {accounts.map((row) => (
                  <li key={row.email}>
                    <button type="button" className="lg-account" onClick={() => choose(row)}><Avatar account={row} /><span><b>{row.name || firstName(row)}</b><small>{row.email}</small></span></button>
                    <button type="button" className="lg-forget" onClick={() => forget(row)} aria-label={`Quitar a ${row.name || row.email} de este equipo`} title="Quitar de este equipo"><NavIcon name="close" size={16} /></button>
                  </li>
                ))}
              </ul>
              <button type="button" className="lg-second" onClick={() => choose(null)}>Entrar con otro correo</button>
            </>
          )}

          {step === 'enter' && (
            <form onSubmit={submit}>
              {account ? <>{chosen}<input type="email" className="lg-hidden" value={account.email} readOnly tabIndex={-1} aria-hidden="true" autoComplete="username" /></> : emailField}
              <PasswordField key={account?.email || 'otra'} id="login-password" label="Contraseña" value={password} onChange={setPassword} autoComplete="current-password" focus={Boolean(account)} />
              {!account && <label className="lg-check"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />Recordar mi correo en este equipo</label>}
              <button type="submit" className="lg-main" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
              {slow && <p className="lg-slow" role="status">Está tardando más de lo normal. Espera un momento…</p>}
              <button type="button" className="lg-link" onClick={() => go('help')}>Olvidé mi contraseña</button>
              {!account && accounts.length > 0 && <button type="button" className="lg-link" onClick={() => (accounts.length > 1 ? go('pick') : choose(accounts[0]))}>Volver</button>}
            </form>
          )}

          {step === 'help' && (
            <form onSubmit={askHelp}>
              <p>Avisamos a tu administrador para que te dé una contraseña temporal.</p>
              {account ? chosen : emailField}
              <button type="submit" className="lg-main" disabled={busy}>{busy ? 'Enviando…' : 'Pedir contraseña nueva'}</button>
              <button type="button" className="lg-link" onClick={() => go('enter')}>Volver</button>
            </form>
          )}

          {step === 'sent' && (
            <>
              <p>Si <b>{who}</b> tiene una cuenta, tu administrador ya lo ve en sus avisos. Cuando te pase la contraseña temporal, entra con ella y elige la tuya.</p>
              <button type="button" className="lg-main" onClick={() => go('enter')}>Ya tengo mi contraseña</button>
            </>
          )}

          {step === 'new' && (
            <form onSubmit={saveNew}>
              <p>Entraste con una contraseña temporal. Desde ahora usarás la que elijas aquí.</p>
              <input type="email" className="lg-hidden" value={who} readOnly tabIndex={-1} aria-hidden="true" autoComplete="username" />
              <PasswordField id="login-new" label="Tu contraseña nueva" value={next} onChange={setNext} autoComplete="new-password" hint="Mínimo 6 caracteres. Solo tú debes saberla." />
              <button type="submit" className="lg-main" disabled={busy}>{busy ? 'Guardando…' : 'Guardar y entrar'}</button>
            </form>
          )}
          {/* En un equipo donde ya entró alguien de PCX no hace falta. */}
          {!knownDevice && step !== 'new' && (
            <section className="lg-customer" aria-label="Clientes">
              <p><b>¿Eres cliente?</b> No necesitas una cuenta para comprar.</p>
              <div><Link to="/">Armar mi pedido</Link><a href={CUSTOMER_WHATSAPP} target="_blank" rel="noopener noreferrer">Escribirnos</a></div>
            </section>
          )}
        </div>
        {knownDevice && <Link to="/" className="lg-site">Ir a la página de PCX</Link>}
      </main>
    </div>
  );
}
