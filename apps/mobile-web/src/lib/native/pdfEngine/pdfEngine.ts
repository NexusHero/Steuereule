import type { PdfTextItem } from '../../documentOcrCore'

/** The geometry and the form fields of one page. Fields are in PDF user space (origin bottom left). */
export interface PdfPageInfo {
  readonly width: number
  readonly height: number
  readonly annotations: readonly { readonly fieldName: string; readonly rect: readonly [number, number, number, number]; readonly textAlignment?: number }[]
}

export interface PdfTextLayer {
  readonly pages: readonly (readonly PdfTextItem[])[]
  /** The XML files a PDF embeds (ZUGFeRD, Factur-X, XRechnung), decoded. */
  readonly attachments: readonly { readonly filename: string; readonly text: string }[]
}

/**
 * The PDF engine of the app (ADR-0122 rule 9): pdf.js in a web view. Documents go in as bytes and stay inside the
 * engine; what comes out is geometry, fields, text and rendered pages.
 */
export interface PdfEngine {
  readonly open: (bytes: Uint8Array) => Promise<{ readonly docId: string; readonly numPages: number }>
  readonly page: (docId: string, page: number) => Promise<PdfPageInfo>
  /** One page drawn at `scale` (1 is one pixel per PDF point) as a PNG data address. */
  readonly render: (docId: string, page: number, scale: number) => Promise<string>
  readonly text: (docId: string, maxPages: number) => Promise<PdfTextLayer>
  readonly close: (docId: string) => Promise<void>
}

export interface EngineTransport {
  /** Hands one JSON message to the page. */
  readonly send: (json: string) => void
}

interface Reply {
  readonly id: number
  readonly ok: boolean
  readonly result?: unknown
  readonly error?: string
}

/** The one place the bytes become base64: chunked, because one `apply` of a whole file overflows the argument stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(binary)
}

export class PdfEngineUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PdfEngineUnavailableError'
  }
}

export interface PdfEngineHub extends PdfEngine {
  /** The web view announced itself: from here on requests go to it. */
  readonly connect: (transport: EngineTransport) => void
  readonly disconnect: () => void
  /** A message of the page (`ready`, `fatal` or the reply to a request). */
  readonly receive: (json: string) => void
}

/**
 * The engine as seen from the app: requests wait for the page to be ready, are matched to their replies by id, and
 * fail with a message of their own when the page never comes up or goes away (`readyTimeoutMs`).
 */
export function createPdfEngine({ readyTimeoutMs = 15_000 }: { readonly readyTimeoutMs?: number } = {}): PdfEngineHub {
  let transport: EngineTransport | null = null
  let ready = false
  let failure: string | null = null
  let nextId = 0
  const waiting: { resolve: () => void; reject: (error: Error) => void }[] = []
  const pending = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>()

  function untilReady(): Promise<void> {
    if (failure !== null) return Promise.reject(new PdfEngineUnavailableError(failure))
    if (ready && transport !== null) return Promise.resolve()
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject }
      waiting.push(entry)
      setTimeout(() => {
        const at = waiting.indexOf(entry)
        if (at < 0) return
        waiting.splice(at, 1)
        reject(new PdfEngineUnavailableError('The PDF reader did not start.'))
      }, readyTimeoutMs)
    })
  }

  async function request<T>(message: Record<string, unknown>): Promise<T> {
    await untilReady()
    const id = ++nextId
    return new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (value: never) => void, reject })
      transport?.send(JSON.stringify({ ...message, id }))
    })
  }

  function failAll(reason: string): void {
    for (const entry of waiting.splice(0)) entry.reject(new PdfEngineUnavailableError(reason))
    for (const [id, entry] of pending) {
      pending.delete(id)
      entry.reject(new PdfEngineUnavailableError(reason))
    }
  }

  return {
    connect: (next) => {
      transport = next
      ready = false
      failure = null
    },
    disconnect: () => {
      transport = null
      ready = false
      failAll('The PDF reader went away.')
    },
    receive: (json) => {
      let message: Reply & { readonly type?: string }
      try {
        message = JSON.parse(json) as Reply & { readonly type?: string }
      } catch {
        return
      }
      if (message.type === 'ready') {
        ready = true
        for (const entry of waiting.splice(0)) entry.resolve()
        return
      }
      if (message.type === 'fatal') {
        failure = message.error ?? 'The PDF reader could not start.'
        failAll(failure)
        return
      }
      const entry = pending.get(message.id)
      if (entry === undefined) return
      pending.delete(message.id)
      if (message.ok) entry.resolve(message.result as never)
      else entry.reject(new Error(message.error ?? 'The PDF reader failed.'))
    },
    open: (bytes) => request({ type: 'open', data: bytesToBase64(bytes) }),
    page: (docId, page) => request({ type: 'page', docId, page }),
    render: async (docId, page, scale) => (await request<{ uri: string }>({ type: 'render', docId, page, scale })).uri,
    text: (docId, maxPages) => request({ type: 'text', docId, maxPages }),
    close: async (docId) => {
      await request({ type: 'close', docId }).catch(() => undefined)
    },
  }
}

/** The engine the running app uses; the web view host connects it. A browser never asks it (pdf.js runs in the page). */
export const pdfEngine = createPdfEngine()
