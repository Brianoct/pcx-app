// Avisos de PCX con la aplicación cerrada (mensajes nuevos de WhatsApp).
// Este archivo no guarda páginas ni intercepta la navegación: solo muestra
// el aviso que manda el servidor y abre la bandeja al tocarlo.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const text = (value, fallback = '') => String(value || fallback);

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = text(data.title, 'PCX');
  const tag = text(data.tag, 'pcx');
  const url = text(data.url, '/#/whatsapp');

  // Llamada entrante: aviso fijo en pantalla, con vibración larga y botones.
  // El servidor lo repite cada pocos segundos mientras la llamada suena; cada
  // repetición reemplaza a la anterior y vuelve a sonar.
  if (data.kind === 'call') {
    const rejectUrl = /^https?:\/\//.test(text(data.reject_url)) ? text(data.reject_url) : '';
    event.waitUntil(self.registration.showNotification(title, {
      body: text(data.body, 'Llamada de WhatsApp'),
      tag,
      renotify: true,
      requireInteraction: true,
      vibrate: [500, 250, 500, 250, 500, 250, 500, 250, 500],
      icon: '/apple-touch-icon.png',
      badge: '/favicon-32.png',
      actions: [{ action: 'answer', title: 'Contestar' }, ...(rejectUrl ? [{ action: 'reject', title: 'Rechazar' }] : [])],
      data: { url, call: true, rejectUrl }
    }));
    return;
  }

  // Fin del timbre: reemplaza el aviso de llamada. Una llamada perdida queda
  // a la vista; «atendida» o «rechazada» se retira sola a los pocos segundos.
  if (data.kind === 'call_end') {
    const missed = data.outcome === 'missed';
    event.waitUntil((async () => {
      await self.registration.showNotification(title, {
        body: text(data.body), tag, renotify: false, silent: !missed, requireInteraction: false,
        icon: '/apple-touch-icon.png', badge: '/favicon-32.png', data: { url }
      });
      if (missed) return;
      await new Promise((resolve) => setTimeout(resolve, 3000));
      (await self.registration.getNotifications({ tag })).forEach((notification) => notification.close());
    })());
    return;
  }

  event.waitUntil(self.registration.showNotification(title, {
    body: text(data.body),
    tag,
    renotify: true,
    icon: '/apple-touch-icon.png',
    badge: '/favicon-32.png',
    data: { url }
  }));
});

const openApp = async (target) => {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
  if (open) {
    await open.focus().catch(() => {});
    if ('navigate' in open) await open.navigate(target).catch(() => {});
    return;
  }
  await self.clients.openWindow(target);
};

self.addEventListener('notificationclick', (event) => {
  const info = event.notification.data || {};
  event.notification.close();
  // Rechazar: se avisa al servidor sin abrir la aplicación.
  if (info.call && event.action === 'reject' && info.rejectUrl) {
    event.waitUntil(fetch(info.rejectUrl, { method: 'POST', mode: 'no-cors', keepalive: true }).catch(() => {}));
    return;
  }
  let target = new URL(info.url || '/#/whatsapp', self.location.origin).href;
  // Contestar: la bandeja se abre y toma la llamada sola.
  if (info.call && event.action === 'answer') target += `${target.includes('?') ? '&' : '?'}answer=1`;
  event.waitUntil(openApp(target));
});
