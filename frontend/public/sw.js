// Avisos de PCX con la aplicación cerrada (mensajes nuevos de WhatsApp).
// Este archivo no guarda páginas ni intercepta la navegación: solo muestra
// el aviso que manda el servidor y abre la bandeja al tocarlo.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = String(data.title || 'PCX');
  event.waitUntil(self.registration.showNotification(title, {
    body: String(data.body || ''),
    tag: String(data.tag || 'pcx'),
    renotify: true,
    icon: '/apple-touch-icon.png',
    badge: '/favicon-32.png',
    data: { url: String(data.url || '/#/whatsapp') }
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/#/whatsapp', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (open) {
      await open.focus();
      if ('navigate' in open) await open.navigate(target).catch(() => {});
      return;
    }
    await self.clients.openWindow(target);
  })());
});
