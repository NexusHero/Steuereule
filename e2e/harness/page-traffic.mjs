// What a page was doing on the network when a step failed. „The next step did not appear“ has two very
// different causes: the click never started a request, or a request it started is still running or came back
// with an error. The text and the screenshot of the page do not tell them apart; this record does.
const KEPT = 30

/** The path of a request without its query: an address may carry a token or an e-mail address. */
export function withoutQuery(url) {
  try {
    const { origin, pathname } = new URL(url)
    return `${origin}${pathname}`
  } catch {
    return String(url).split('?')[0]
  }
}

/** The requests of one page: those still running, those that failed or were refused, and the console's errors. */
export class TrafficLog {
  #running = new Map()
  #failed = []
  #errors = []

  started(key, method, url, at) {
    this.#running.set(key, { method, url: withoutQuery(url), at })
  }

  /** `status` is undefined for a request that never got an answer (aborted, connection lost). */
  ended(key, status, reason) {
    const request = this.#running.get(key)
    if (request === undefined) return
    this.#running.delete(key)
    if (status === undefined || status >= 400) this.#keep(this.#failed, `${request.method} ${request.url} -> ${status ?? reason ?? 'no answer'}`)
  }

  consoleError(text) {
    this.#keep(this.#errors, String(text).slice(0, 300))
  }

  #keep(list, entry) {
    list.push(entry)
    if (list.length > KEPT) list.shift()
  }

  /** Readable lines; „nothing“ is said too, because that is the finding when a click started no request. */
  report(now) {
    const running = [...this.#running.values()].map((r) => `  ${r.method} ${r.url} (running for ${Math.round((now - r.at) / 100) / 10} s)`)
    return [
      `requests still running: ${running.length === 0 ? 'none' : `\n${running.join('\n')}`}`,
      `requests that failed or were refused: ${this.#failed.length === 0 ? 'none' : `\n${this.#failed.map((f) => `  ${f}`).join('\n')}`}`,
      `console errors: ${this.#errors.length === 0 ? 'none' : `\n${this.#errors.map((e) => `  ${e}`).join('\n')}`}`,
    ].join('\n')
  }
}

const logs = new WeakMap()

/** Starts the record of a page; a second call for the same page changes nothing. */
export function recordTraffic(page) {
  if (logs.has(page)) return
  const log = new TrafficLog()
  logs.set(page, log)
  page.on('request', (request) => log.started(request, request.method(), request.url(), Date.now()))
  page.on('response', (response) => log.ended(response.request(), response.status()))
  page.on('requestfailed', (request) => log.ended(request, undefined, request.failure()?.errorText))
  page.on('console', (message) => {
    if (message.type() === 'error') log.consoleError(message.text())
  })
  page.on('pageerror', (error) => log.consoleError(error.message))
}

/** Records every page a browser opens from now on, in every context. */
export function recordTrafficOfBrowser(browser) {
  const newContext = browser.newContext.bind(browser)
  browser.newContext = async (...args) => {
    const context = await newContext(...args)
    context.on('page', recordTraffic)
    return context
  }
  // `browser.newPage()` opens its own context without going through `newContext`.
  const newPage = browser.newPage.bind(browser)
  browser.newPage = async (...args) => {
    const page = await newPage(...args)
    recordTraffic(page)
    return page
  }
  return browser
}

/** The record of a page as text, or null for a page nobody recorded. */
export function trafficReport(page, now = Date.now()) {
  return logs.get(page)?.report(now) ?? null
}
