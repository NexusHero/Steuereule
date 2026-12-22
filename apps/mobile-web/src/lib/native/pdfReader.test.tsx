// The native reading of a PDF (ADR-0060, ADR-0122): the same order as the web's: embedded invoice, text layer, scan.
import { describe, expect, it, vi } from 'vitest'
import { ocrScaleOf, readPdfOnDevice, type PdfReaderDeps } from './pdfReader'
import { extractDocumentTextOnDevice, renderSourcePage } from '../documentOcr.native'
import { rememberFileUri } from './fileUris'
import type { PdfPageInfo, PdfTextLayer } from './pdfEngine/pdfEngine'
import type { OcrStage } from '../documentOcrCore'

const item = (str: string, y: number, x = 10) => ({ str, transform: [10, 0, 0, 10, x, y] })
const LONG_PAGE = [item('Lohnsteuerbescheinigung 2025', 800), item('Bruttoarbeitslohn', 700), item('48.000,00', 700, 300), item('Einbehaltene Lohnsteuer', 650)]

function setup({ layer, pages = 2, recognized = ['Gescannte Zeile'] }: { layer: PdfTextLayer; pages?: number; recognized?: string[] }) {
  const info: PdfPageInfo = { width: 595, height: 842, annotations: [] }
  const engine = {
    open: vi.fn(async () => ({ docId: 'd1', numPages: pages })),
    page: vi.fn(async () => info),
    render: vi.fn(async (_d: string, page: number, _scale: number) => `data:image/png;base64,P${page}`),
    text: vi.fn(async () => layer),
    close: vi.fn(async () => undefined),
  }
  const textRecognition = { isSupported: true, recognizeLines: vi.fn(async () => recognized) }
  const withPageImage = vi.fn(async (address: string, use: (uri: string) => Promise<unknown>) => use(`file:///cache/${address.slice(-2)}.png`))
  const deps = { engine, textRecognition, readBytes: vi.fn(async () => new Uint8Array([37, 80, 68, 70])), withPageImage } as unknown as PdfReaderDeps
  return { deps, engine, textRecognition, withPageImage }
}

describe('reading a PDF on the device', () => {
  it('takes the embedded invoice XML before anything else (ZUGFeRD, Factur-X)', async () => {
    const { deps, engine, textRecognition } = setup({ layer: { pages: [LONG_PAGE], attachments: [{ filename: 'factur-x.xml', text: '﻿<rsm:CrossIndustryInvoice xmlns:rsm="x"/>' }] } })
    const result = await readPdfOnDevice('file:///a.pdf', undefined, deps)
    expect(result).toMatchObject({ kind: 'pdf', einvoice: true, usedOcrFallback: false, pagesProcessed: 0, text: '<rsm:CrossIndustryInvoice xmlns:rsm="x"/>' })
    expect(textRecognition.recognizeLines).not.toHaveBeenCalled()
    expect(engine.close).toHaveBeenCalledWith('d1')
  })

  it('ignores an attached XML that is no invoice', async () => {
    const { deps } = setup({ layer: { pages: [LONG_PAGE], attachments: [{ filename: 'notes.xml', text: '<notes>nothing</notes>' }] } })
    expect((await readPdfOnDevice('file:///a.pdf', undefined, deps)).einvoice).toBeUndefined()
  })

  it('reads the text layer in reading order: a label and its amount stand on one line', async () => {
    const { deps, textRecognition } = setup({ layer: { pages: [LONG_PAGE], attachments: [] }, pages: 1 })
    const result = await readPdfOnDevice('file:///a.pdf', undefined, deps)
    expect(result).toMatchObject({ kind: 'pdf', usedOcrFallback: false, pagesProcessed: 1 })
    expect(result.text).toBe('Lohnsteuerbescheinigung 2025\nBruttoarbeitslohn 48.000,00\nEinbehaltene Lohnsteuer')
    expect(textRecognition.recognizeLines).not.toHaveBeenCalled()
  })

  it('reads only the first twelve pages of the text layer', async () => {
    const { deps, engine } = setup({ layer: { pages: [LONG_PAGE], attachments: [] }, pages: 30 })
    await readPdfOnDevice('file:///a.pdf', undefined, deps)
    expect(engine.text).toHaveBeenCalledWith('d1', 12)
  })

  it('draws the pages of a scan at about 300 dpi and reads them with the system recognition, six pages at most', async () => {
    const { deps, engine, textRecognition, withPageImage } = setup({ layer: { pages: [[item('1', 5)]], attachments: [] }, pages: 9 })
    const stages: OcrStage[] = []
    const result = await readPdfOnDevice('file:///a.pdf', (p) => stages.push(p.stage), deps)
    expect(engine.render).toHaveBeenCalledTimes(6)
    expect(engine.render.mock.calls[0]![2]).toBeCloseTo(300 / 72, 5)
    expect(textRecognition.recognizeLines).toHaveBeenCalledTimes(6)
    expect(withPageImage).toHaveBeenCalledTimes(6)
    expect(result).toMatchObject({ kind: 'pdf', usedOcrFallback: true, pagesProcessed: 6 })
    expect(result.text.split('\n')).toHaveLength(6)
    expect(stages).toContain('pdf_ocr_render')
    expect(stages.at(-1)).toBe('done')
  })

  it('keeps the thin text layer when the device has no recognition', async () => {
    const { deps, engine } = setup({ layer: { pages: [[item('Seite 1', 5)]], attachments: [] } })
    ;(deps.textRecognition as { isSupported: boolean }).isSupported = false
    const result = await readPdfOnDevice('file:///a.pdf', undefined, deps)
    expect(result).toMatchObject({ text: 'Seite 1', usedOcrFallback: false, pagesProcessed: 0 })
    expect(engine.render).not.toHaveBeenCalled()
  })

  it('closes the document when reading fails, and says why', async () => {
    const { deps, engine } = setup({ layer: { pages: [], attachments: [] } })
    engine.text.mockRejectedValueOnce(new Error('broken file'))
    await expect(readPdfOnDevice('file:///a.pdf', undefined, deps)).rejects.toThrow('broken file')
    expect(engine.close).toHaveBeenCalledWith('d1')
  })

  it('shrinks the render of an oversized page to the pixel budget', () => {
    expect(ocrScaleOf(595, 842)).toBeCloseTo(300 / 72, 5)
    const scale = ocrScaleOf(2000, 3000)
    expect(2000 * scale * 3000 * scale).toBeLessThanOrEqual(9_000_001)
  })

  it('goes through the one call the capture uses', async () => {
    const { deps } = setup({ layer: { pages: [LONG_PAGE], attachments: [] }, pages: 1 })
    const file = new File(['%PDF-1.7'], 'lohn.pdf', { type: 'application/pdf' })
    rememberFileUri(file, 'file:///cache/lohn.pdf')
    const result = await extractDocumentTextOnDevice(file, { deps: { pdfReader: deps } })
    expect(result.kind).toBe('pdf')
    expect(result.text).toContain('Bruttoarbeitslohn 48.000,00')
  })
})

it('reads stored files without a picker URI and draws the matching line on the second PDF page',async()=>{
  const {deps,engine,withPageImage}=setup({layer:{pages:[LONG_PAGE,[item('Spende 50 EUR',500)]],attachments:[]}})
  const file=(type:string)=>Object.assign(new File(['x'],'doc',{type}),{arrayBuffer:async()=>new Uint8Array([37,80,68,70]).buffer})
  const pdf=file('application/pdf')
  const pages=vi.fn()
  await extractDocumentTextOnDevice(pdf,{deps:{pdfReader:deps},onPages:pages})
  expect(pages).toHaveBeenCalledWith([expect.stringContaining('Bruttoarbeitslohn'),'Spende 50 EUR'],2)
  expect(deps.readBytes).not.toHaveBeenCalled()
  const image=await extractDocumentTextOnDevice(file('image/png'),{deps:{pdfReader:deps,textRecognition:deps.textRecognition}})
  expect(image.text).toBe('Gescannte Zeile')
  expect(withPageImage).toHaveBeenCalledWith(expect.stringMatching(/^data:image\/png/),expect.any(Function))
  vi.doMock('./pdfEngine/pdfEngine',()=>({pdfEngine:engine}))
  try {
    expect(await renderSourcePage(pdf,2,'Spende 50 EUR')).toMatchObject({marked:true,overlay:{top:expect.stringMatching(/%$/)}})
    expect(await renderSourcePage(pdf,1,'Spende 50 EUR')).toMatchObject({marked:false})
    expect(engine.close).toHaveBeenCalledTimes(3)
  } finally {vi.doUnmock('./pdfEngine/pdfEngine')}
})
