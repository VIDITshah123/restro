self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || '/kds/pin';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes('/kds') || client.url.includes('/kitchen')) {
          return client.focus();
        }
      }
      if (clientList.length > 0) {
        return clientList[0].focus();
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
