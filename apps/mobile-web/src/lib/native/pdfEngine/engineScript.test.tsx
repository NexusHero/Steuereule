// The page of the PDF engine runs in a web view the tests do not have: its core is a string, run here against a
// stand-in for pdf.js with the shape of the real API, and the page it builds is checked for what it may not do.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { ENGINE_CORE, ENGINE_CSP, ENGINE_LIMITS, buildEngineHtml, isEngineAddress } from './engineScript'

type Reply = { id: number; ok: boolean; result?: any; error?: string }

function fakeLib() {
  const annotations = [
    { fieldName: 'Zeile_1', rect: [10, 20, 110, 40], textAlignment: 2 },
    { fieldName: '', rect: [0, 0, 1, 1] },
    { subtype: 'Link', rect: [0, 0, 1, 1] },
    { fieldName: 'ohneRechteck' },
  ]
  const destroyed: string[] = []
  const rendered: { width: number; height: number }[] = []
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale }),
    getAnnotations: async () => annotations,
    getTextContent: async () => ({ items: [{ str: 'Rechnung', hasEOL: true, transform: [1, 0, 0, 1, 10, 800], extra: 'dropped' }] }),
    render: ({ viewport }: { viewport: { width: number; height: number } }) => {
      rendered.push(viewport)
      return { promise: Promise.resolve() }
    },
  }
  const doc = {
    numPages: 3,
    getPage: async () => page,
    getAttachments: async () => ({
      a: { filename: 'factur-x.xml', content: new TextEncoder().encode('<Invoice/>') },
      b: { filename: 'photo.png', content: new Uint8Array([1]) },
    }),
    destroy: async () => void destroyed.push('d'),
  }
  return { lib: { getDocument: () => ({ promise: Promise.resolve(doc) }) }, destroyed, rendered }
}

type CreateEngine = (lib: unknown, post: (m: Reply) => void, doc: unknown) => (m: object) => Promise<void>

// The core is loaded as the module it would be on the page, from a file, so the test runs exactly the string the
// web view gets without evaluating code from a string.
let createEngine: CreateEngine
beforeAll(async () => {
  // Inside the project (node_modules/.cache, ignored by git) so the test runner may load it.
  const dir = join(__dirname, '../../../../node_modules/.cache/pdf-engine-test')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `engine-core-${process.pid}.mjs`)
  writeFileSync(file, `${ENGINE_CORE}\nexport { createEngine }\n`)
  createEngine = ((await import(/* @vite-ignore */ pathToFileURL(file).href)) as { createEngine: CreateEngine }).createEngine
})

function startEngine() {
  const { lib, destroyed, rendered } = fakeLib()
  const replies: Reply[] = []
  const canvas = { width: 0, height: 0, getContext: () => ({}), toDataURL: () => 'data:image/png;base64,AAAA' }
  const receive = createEngine(lib, (m) => replies.push(m), { createElement: () => canvas })
  return { receive, replies, destroyed, rendered, canvas }
}

describe('the engine page', () => {
  it('opens a document and answers with its id and page count', async () => {
    const { receive, replies } = startEngine()
    await receive({ id: 1, type: 'open', data: btoa('%PDF-1.7') })
    expect(replies).toEqual([{ id: 1, ok: true, result: { docId: 'd1', numPages: 3 } }])
  })

  it('gives the page size and only the named form fields that have a rectangle', async () => {
    const { receive, replies } = startEngine()
    await receive({ id: 1, type: 'open', data: btoa('x') })
    await receive({ id: 2, type: 'page', docId: 'd1', page: 1 })
    expect(replies[1]!.result).toEqual({ width: 595, height: 842, annotations: [{ fieldName: 'Zeile_1', rect: [10, 20, 110, 40], textAlignment: 2 }] })
  })

  it('draws a page at the scale asked and hands it back as a PNG address', async () => {
    const { receive, replies, rendered, canvas } = startEngine()
    await receive({ id: 1, type: 'open', data: btoa('x') })
    await receive({ id: 2, type: 'render', docId: 'd1', page: 1, scale: 2 })
    expect(replies[1]!.result).toEqual({ uri: 'data:image/png;base64,AAAA' })
    expect(rendered[0]).toEqual({ width: 1190, height: 1684 })
    expect(canvas.width).toBe(0)
  })

  it('caps the pixels of a page so a huge scale cannot exhaust the device', async () => {
    const { receive, rendered } = startEngine()
    await receive({ id: 1, type: 'open', data: btoa('x') })
    await receive({ id: 2, type: 'render', docId: 'd1', page: 1, scale: 50 })
    expect(rendered[0]!.width * rendered[0]!.height).toBeLessThanOrEqual(ENGINE_LIMITS.maxPixels)
  })

  it('reads the text items of the first pages and the XML files a PDF embeds, not its other attachments', async () => {
    const { receive, replies } = startEngine()
    await receive({ id: 1, type: 'open', data: btoa('x') })
    await receive({ id: 2, type: 'text', docId: 'd1', maxPages: 2 })
    expect(replies[1]!.result).toEqual({
      pages: [[{ str: 'Rechnung', hasEOL: true, transform: [1, 0, 0, 1, 10, 800] }], [{ str: 'Rechnung', hasEOL: true, transform: [1, 0, 0, 1, 10, 800] }]],
      attachments: [{ filename: 'factur-x.xml', text: '<Invoice/>' }],
    })
  })

  it('closes a document and then no longer knows it', async () => {
    const { receive, replies, destroyed } = startEngine()
    await receive({ id: 1, type: 'open', data: btoa('x') })
    await receive({ id: 2, type: 'close', docId: 'd1' })
    await receive({ id: 3, type: 'page', docId: 'd1', page: 1 })
    expect(destroyed).toHaveLength(1)
    expect(replies[2]).toEqual({ id: 3, ok: false, error: 'unknown document' })
  })

  it('answers an unknown request with an error, never silence', async () => {
    const { receive, replies } = startEngine()
    await receive({ id: 1, type: 'eval', code: 'alert(1)' })
    expect(replies).toEqual([{ id: 1, ok: false, error: 'unknown request' }])
  })

  it('refuses a document over the size limit', async () => {
    const { receive, replies } = startEngine()
    await receive({ id: 1, type: 'open', data: 'A'.repeat(Math.ceil(((ENGINE_LIMITS.maxBytes + 10) * 4) / 3)) })
    expect(replies[0]).toEqual({ id: 1, ok: false, error: 'document too large' })
  })
})

describe('the page the web view loads', () => {
  const html = buildEngineHtml({ main: 'export const a = 1', worker: 'export const b = 2' })

  it('carries pdf.js as text and loads nothing from anywhere', () => {
    expect(html).toContain('<script type="text/plain" id="pdfjs-main">export const a = 1</script>')
    expect(html).toContain('<script type="text/plain" id="pdfjs-worker">export const b = 2</script>')
    expect(html).not.toMatch(/\bsrc=|href=|https?:\/\//)
  })

  it('locks what the page may do: no network, no frames, no forms', () => {
    expect(html).toContain(`content="${ENGINE_CSP}"`)
    expect(ENGINE_CSP).toContain("default-src 'none'")
    expect(ENGINE_CSP).not.toMatch(/https?:|\*/)
    expect(ENGINE_CSP).toContain("form-action 'none'")
  })

  it('refuses a source that would end its own script tag', () => {
    expect(() => buildEngineHtml({ main: 'x</script><script>alert(1)', worker: '' })).toThrow('script end tag')
  })
})

describe('where the web view may navigate', () => {
  it('only to its own document and to blob modules', () => {
    expect(isEngineAddress('about:blank')).toBe(true)
    expect(isEngineAddress('blob:null/1234')).toBe(true)
    expect(isEngineAddress('https://evil.example/')).toBe(false)
    expect(isEngineAddress('file:///etc/passwd')).toBe(false)
    expect(isEngineAddress('steuereule://app')).toBe(false)
  })
})
