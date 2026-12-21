// Service worker for push notifications (push_subscriptions). It only shows notifications: no caching.
self.addEventListener('push', event => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch (err) { data = { body: event.data ? event.data.text() : '' }; }
    event.waitUntil(self.registration.showNotification(data.title || 'ตลาดใจ', {
        body: data.body || '',
        icon: '/images/taladjai-mark.svg',
        badge: '/images/taladjai-mark.svg',
        lang: 'th',
        data: { url: data.url || '/' }
    }));
});

// Opens the page the notification is about. Only paths on this site, never another address.
self.addEventListener('notificationclick', event => {
    event.notification.close();
    const path = String(event.notification.data?.url || '/');
    const url = new URL(/^\/(?!\/)/.test(path) ? path : '/', self.location.origin).href;
    event.waitUntil((async () => {
        const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
        const open = windows.find(w => w.url === url);
        if (open) return open.focus();
        return clients.openWindow(url);
    })());
});
