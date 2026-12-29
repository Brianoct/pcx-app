// Avisos con la aplicación cerrada (Web Push): activar y desactivar en este
// navegador o teléfono. El servidor decide a quién avisa.
import { apiRequest } from './apiClient';

export const pushSupported = () => typeof window !== 'undefined'
  && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// iPhone y iPad solo admiten avisos con la aplicación agregada a la pantalla de inicio.
export const needsHomeScreen = () => {
  if (typeof navigator === 'undefined') return false;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  return apple && !standalone;
};

// Llave pública del servidor (base64 de URL) a los bytes que pide el navegador.
export const keyToBytes = (base64Url = '') => {
  const padded = `${base64Url}${'='.repeat((4 - (base64Url.length % 4)) % 4)}`.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
};

const registration = () => navigator.serviceWorker.register('/sw.js');

export const withTimeout = (promise, ms, message) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(message)), ms);
  promise.then((value) => { clearTimeout(timer); resolve(value); }, (err) => { clearTimeout(timer); reject(err); });
});

// 'on' | 'off' | 'blocked' | 'unsupported'
export const pushState = async () => {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    return sub && Notification.permission === 'granted' ? 'on' : 'off';
  } catch { return 'off'; }
};

export const enablePush = async (token) => {
  if (!pushSupported()) throw new Error('Este navegador no admite avisos.');
  const config = await apiRequest('/api/push/config', { token });
  if (!config?.enabled || !config.public_key) throw new Error('Los avisos todavía no están disponibles en el servidor.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Los avisos quedaron bloqueados. Permítelos en los ajustes del navegador para este sitio.');
  const reg = await registration();
  await withTimeout(navigator.serviceWorker.ready, 20000, 'El navegador no pudo preparar los avisos. Vuelve a intentar.');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    // El registro depende del servicio de avisos del navegador: si no responde, no dejar el botón esperando.
    sub = await withTimeout(
      reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(config.public_key) }),
      20000,
      'El navegador no pudo registrar los avisos. Revisa la conexión y vuelve a intentar.'
    );
  }
  await apiRequest('/api/push/subscribe', { method: 'POST', token, body: { subscription: sub.toJSON() } });
  return 'on';
};

export const disablePush = async (token) => {
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (sub) {
    await apiRequest('/api/push/unsubscribe', { method: 'POST', token, body: { endpoint: sub.endpoint } }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  return 'off';
};
