// Reglas de la pantalla de ingreso (sin React, para probarlas).
const STORAGE_KEY = 'pcx_accounts';
const MAX_ACCOUNTS = 5;
export const MIN_PASSWORD = 6;

export const cleanEmail = (value) => String(value || '').trim().toLowerCase();
export const firstName = (account) => (String(account?.name || '').trim() || String(account?.email || '').split('@')[0]).split(/\s+/)[0];

// Quiénes entraron en este equipo: solo nombre y correo, nunca la contraseña.
export const parseAccounts = (raw) => {
  try {
    const list = JSON.parse(raw || '[]');
    if (!Array.isArray(list)) return [];
    return list.filter((row) => row && typeof row.email === 'string' && row.email.includes('@')).slice(0, MAX_ACCOUNTS)
      .map((row) => ({ email: cleanEmail(row.email), name: String(row.name || '') }));
  } catch { return []; }
};
// El último que entró va primero.
export const withAccount = (accounts, user) => {
  const email = cleanEmail(user?.email);
  if (!email) return accounts;
  return [{ email, name: String(user.display_name || '') }, ...accounts.filter((row) => row.email !== email)].slice(0, MAX_ACCOUNTS);
};
export const withoutAccount = (accounts, email) => accounts.filter((row) => row.email !== cleanEmail(email));
export const readAccounts = () => { try { return parseAccounts(localStorage.getItem(STORAGE_KEY)); } catch { return []; } };
export const saveAccounts = (accounts) => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts)); } catch { /* modo privado */ } };

// Un error que la persona pueda entender y resolver.
export const loginError = (err, online = true) => {
  if (!online) return 'No hay internet. Revisa tu conexión e intenta de nuevo.';
  if (typeof err?.status === 'number') return err.status >= 500 ? 'El sistema no responde. Intenta de nuevo en un minuto.' : err.message;
  if (err?.code === 'TIMEOUT') return 'El sistema tardó demasiado. Intenta de nuevo.';
  return 'No se pudo conectar con el sistema. Revisa tu internet e intenta de nuevo.';
};

export const checkNewPassword = (next, current) => {
  if (next.length < MIN_PASSWORD) return `Usa al menos ${MIN_PASSWORD} caracteres.`;
  if (next === current) return 'Elige una distinta de la temporal.';
  return '';
};

// Mensaje listo para pasar la contraseña temporal por WhatsApp.
export const passwordMessage = (name, password) => `Hola ${firstName({ name })}. Tu contraseña temporal para entrar a PCX es: ${password}\nEntra en ${typeof window === 'undefined' ? '' : window.location.origin}/#/login y elige la tuya.`;
