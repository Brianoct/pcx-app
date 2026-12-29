// Instalar la app del equipo en el celular. El navegador ofrece instalar toda
// página que declare el manifiesto: por eso solo lo llevan el ingreso y la app,
// nunca la tienda (index.html decide al cargar; esto cubre lo que cambia después).
import { useSyncExternalStore } from 'react';

const INSTALLED_KEY = 'pcx_app_installed';
const LATER_KEY = 'pcx_install_later';
const read = (key) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
const write = (key, on) => { try { if (on) localStorage.setItem(key, '1'); else localStorage.removeItem(key); } catch { /* modo privado */ } };

let promptEvent = null;
let version = 0;
const listeners = new Set();
const changed = () => { version += 1; listeners.forEach((listener) => listener()); };
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };

export const addManifest = () => {
  if (document.querySelector('link[rel="manifest"]')) return;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: '/manifest.webmanifest' }));
};

const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

// El aviso del navegador llega una sola vez y temprano: se guarda para el botón.
export const watchInstall = () => {
  if (isStandalone()) write(INSTALLED_KEY, true);
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    promptEvent = event;
    write(INSTALLED_KEY, false); // lo ofrece solo si no está instalada
    changed();
  });
  window.addEventListener('appinstalled', () => { promptEvent = null; write(INSTALLED_KEY, true); changed(); });
};

// 'iphone' | 'android' | 'other' | '' (nada que ofrecer)
export const installKind = ({ userAgent = '', touchMac = false, standalone = false, installed = false, canPrompt = false }) => {
  if (standalone || (installed && !canPrompt)) return '';
  if (/iPhone|iPad|iPod/.test(userAgent) || touchMac) return 'iphone';
  if (/Android/.test(userAgent)) return 'android';
  return canPrompt ? 'other' : '';
};

export const INSTALL_STEPS = {
  iphone: 'Toca el botón Compartir del navegador y elige «Agregar a inicio». Luego abre PCX desde el ícono e ingresa una vez.',
  android: 'Abre el menú ⋮ del navegador y toca «Instalar app» o «Agregar a pantalla principal».'
};

export const setInstallLater = (later) => { write(LATER_KEY, later); changed(); };

// true si el navegador mostró su propia ventana; false si hay que explicar los pasos.
export const askInstall = async () => {
  if (!promptEvent) return false;
  const event = promptEvent;
  promptEvent = null;
  try { await event.prompt(); await event.userChoice; } catch { return false; }
  changed();
  return true;
};

export const useInstall = () => {
  useSyncExternalStore(subscribe, () => version);
  return {
    kind: installKind({
      userAgent: navigator.userAgent,
      touchMac: navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1,
      standalone: isStandalone(),
      installed: read(INSTALLED_KEY),
      canPrompt: Boolean(promptEvent)
    }),
    canPrompt: Boolean(promptEvent),
    later: read(LATER_KEY)
  };
};
