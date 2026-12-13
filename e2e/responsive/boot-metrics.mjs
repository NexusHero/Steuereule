// Laboratory observations for one navigation, never field Core Web Vitals.
export async function collectBootMetrics(page) {
  await page.addInitScript(() => {
    const metrics = { lcpMs: null, cls: 0, slowestInteractionMs: null }
    window.bootMetrics = metrics
    function observe(type, record) {
      if (!PerformanceObserver.supportedEntryTypes.includes(type)) throw new Error('Unsupported metric ' + type)
      new PerformanceObserver(list => list.getEntries().forEach(record)).observe(
        type === 'event' ? { type, buffered: true, durationThreshold: 16 } : { type, buffered: true },
      )
    }
    observe('largest-contentful-paint', entry => { metrics.lcpMs = entry.startTime })
    let start = 0
    let last = 0
    let sum = 0
    observe('layout-shift', entry => {
      if (entry.hadRecentInput) return
      if (!last || entry.startTime - last >= 1000 || entry.startTime - start >= 5000) {
        start = entry.startTime
        sum = 0
      }
      last = entry.startTime
      sum += entry.value
      metrics.cls = Math.max(metrics.cls, sum)
    })
    observe('event', entry => {
      if (entry.interactionId) metrics.slowestInteractionMs = Math.max(metrics.slowestInteractionMs ?? 0, entry.duration)
    })
  })
}

export async function reportBootMetrics(page) {
  const metrics = await page.evaluate(() => window.bootMetrics)
  if (!Number.isFinite(metrics.lcpMs)) throw new Error('Missing largest contentful paint')
  console.log('[boot-lab]', JSON.stringify(metrics))
  if (metrics.lcpMs > 2500 || metrics.cls > 0.1 || metrics.slowestInteractionMs > 200) {
    console.warn('[boot-lab] Repeat on a reserved runner before acceptance')
  }
}
