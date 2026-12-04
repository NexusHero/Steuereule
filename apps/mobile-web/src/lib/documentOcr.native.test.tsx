// ADR-0060 native slice: the photo is read by the system's recognition behind the same call as the web's.
import { describe, expect, it, vi } from 'vitest'
import { extractDocumentTextOnDevice } from './documentOcr.native'
import { rememberFileUri } from './native/fileUris'
import type { OcrStage } from './documentOcrCore'

function photo(name = 'beleg.jpg', type = 'image/jpeg'): File {
  const file = new File(['x'], name, { type })
  rememberFileUri(file, `file:///cache/${name}`)
  return file
}

const recognition = (lines: string[], isSupported = true) => ({ isSupported, recognizeLines: vi.fn(async () => lines) })

describe('reading a document on the native device', () => {
  it('reads a photo through the system recognition and joins the lines', async () => {
    const rec = recognition(['Rechnung', 'Summe 119,00 EUR'])
    const stages: OcrStage[] = []
    const result = await extractDocumentTextOnDevice(photo(), { deps: { textRecognition: rec }, onProgress: (p) => stages.push(p.stage) })
    expect(rec.recognizeLines).toHaveBeenCalledWith('file:///cache/beleg.jpg')
    expect(result).toMatchObject({ kind: 'image', mimeType: 'image/jpeg', text: 'Rechnung\nSumme 119,00 EUR', usedOcrFallback: true })
    expect(stages[0]).toBe('detecting')
    expect(stages.at(-1)).toBe('done')
  })

  it('reads an E-Rechnung file as its XML, without recognition', async () => {
    const file = photo('rechnung.xml', 'application/xml')
    const rec = recognition([])
    const result = await extractDocumentTextOnDevice(file, { deps: { textRecognition: rec, readText: async () => '﻿<Invoice/>' } })
    expect(result).toMatchObject({ kind: 'xml', einvoice: true, text: '<Invoice/>' })
    expect(rec.recognizeLines).not.toHaveBeenCalled()
  })

  it('fails honestly for a PDF, which the app cannot render yet', async () => {
    await expect(extractDocumentTextOnDevice(photo('a.pdf', 'application/pdf'), { deps: { textRecognition: recognition([]) } })).rejects.toThrow(/PDF/)
  })

  it('fails for an unsupported format and for a file without a device location', async () => {
    await expect(extractDocumentTextOnDevice(photo('a.docx', 'application/msword'))).rejects.toThrow(/Unsupported/)
    await expect(extractDocumentTextOnDevice(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))).rejects.toThrow(/location/)
  })

  it('fails where the device has no recognition', async () => {
    await expect(extractDocumentTextOnDevice(photo(), { deps: { textRecognition: recognition([], false) } })).rejects.toThrow(/recognition/)
  })
})
