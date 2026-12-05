// Web push of the reminders (ADR-0118 amendment 2026-12-04). The page registers this worker at the root scope.
// The text is neutral by contract: it passes through the browser vendor's push service, so the API sends a title and
// a body that name no amount, no tax year and no deadline. The worker shows what it is given and nothing else.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

function messageOf(event) {
  try {
    const data = event.data ? event.data.json() : {}
    return {
      title: typeof data.title === 'string' && data.title !== '' ? data.title : 'SteuerEule',
      body: typeof data.body === 'string' ? data.body : '',
      // Only a path on this origin: a push message cannot send the click anywhere else.
      url: typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/',
    }
  } catch {
    return { title: 'SteuerEule', body: '', url: '/' }
  }
}

self.addEventListener('push', (event) => {
  const { title, body, url } = messageOf(event)
  event.waitUntil(self.registration.showNotification(title, { body, data: { url }, tag: 'steuereule-reminder' }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url ?? '/', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin)
      if (open) return open.navigate(target).then((client) => (client ?? open).focus())
      return self.clients.openWindow(target)
    }),
  )
})
