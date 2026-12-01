/* MVT CHAT Service Worker — Official iOS / Web Push (APNs & FCM) */
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = { title: 'MVT CHAT', body: 'Bạn có thông báo mới', tag: 'mvt-msg', url: '/' };
  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch (_) {
      data.body = event.data.text() || data.body;
    }
  }

  const options = {
    body: data.body || 'Bạn có tin nhắn mới trong MVT CHAT',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || ('mvt-' + Date.now()),
    renotify: true,
    requireInteraction: !!data.urgent,
    vibrate: data.urgent ? [300, 120, 300, 120, 400] : [180, 80, 180],
    data: {
      url: data.url || '/',
    },
  };

  event.waitUntil(self.registration.showNotification(data.title || 'MVT CHAT', options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
