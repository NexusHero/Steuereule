// Web push of the reminders (ADR-0118 amendment 2026-12-04). The page registers this worker at the root scope.
// The text is neutral by contract: it passes through the browser vendor's push service, so the API sends a title and
// a body that name no amount, no tax year and no deadline. The worker shows what it is given and nothing else.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

/**
 * A link of a push message as a path on this origin, or '/' for anything else. The URL parser decides, not a prefix
 * check: browsers read a backslash as a slash, so '/\\evil.example' would leave the origin.
 */
function sameOriginPath(raw) {
  if (typeof raw !== 'string' || raw === '') return '/'
  try {
    const resolved = new URL(raw, self.location.origin)
    return resolved.origin === self.location.origin ? resolved.pathname + resolved.search + resolved.hash : '/'
  } catch {
    return '/'
  }
}

function messageOf(event) {
  try {
    const data = event.data ? event.data.json() : {}
    return {
      title: typeof data.title === 'string' && data.title !== '' ? data.title : 'SteuerEule',
      body: typeof data.body === 'string' ? data.body : '',
      // Only a path on this origin: a push message cannot send the click anywhere else.
      url: sameOriginPath(data.url),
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
  // Checked again at the click: a notification shown by an older worker carries a link this one never vetted.
  const target = new URL(sameOriginPath(event.notification.data?.url), self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin)
      if (open) return open.navigate(target).then((client) => (client ?? open).focus())
      return self.clients.openWindow(target)
    }),
  )
})
