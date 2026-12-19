import {
  EMBEDDED_INVOICE_NAME,
  INVOICE_ROOT,
  MAX_PDF_OCR_PAGES,
  MAX_PDF_TEXT_PAGES,
  MIN_MEANINGFUL_TEXT_CHARS,
  countNonWhitespaceChars,
  joinPdfTextItems,
  type DocumentOcrResult,
  type OcrProgress,
} from '../documentOcrCore'
import type { PdfEngine } from './pdfEngine/pdfEngine'
import type { TextRecognition } from './textRecognition'

/** The page is drawn at about 300 dpi for recognition, as on the web, within a pixel budget the device can hold. */
const OCR_DPI_SCALE = 300 / 72
const MAX_OCR_PIXELS = 9_000_000

export function ocrScaleOf(widthPt: number, heightPt: number): number {
  const area = widthPt * heightPt
  return area * OCR_DPI_SCALE * OCR_DPI_SCALE <= MAX_OCR_PIXELS ? OCR_DPI_SCALE : Math.sqrt(MAX_OCR_PIXELS / area)
}

export interface PdfReaderDeps {
  readonly engine: PdfEngine
  readonly textRecognition: TextRecognition
  /** The bytes of the file at `uri`. */
  readonly readBytes: (uri: string) => Promise<Uint8Array>
  /** Keeps a rendered page (PNG data address) as a file the system recognition can read, and removes it again. */
  readonly withPageImage: <T>(dataAddress: string, use: (uri: string) => Promise<T>) => Promise<T>
}

/**
 * The native reading of a PDF (ADR-0060, ADR-0122 rule 9), step for step the reading of the web: the XML a ZUGFeRD
 * PDF embeds beats everything; else the text layer, in reading order; and a page without one (a scan) is drawn by the
 * PDF engine and read by the system's text recognition. All on the device. The values found stay unconfirmed.
 */
export async function readPdfOnDevice(uri: string, onProgress: ((progress: OcrProgress) => void) | undefined, deps: PdfReaderDeps, onPages?: (pages: readonly string[], total: number) => void): Promise<DocumentOcrResult> {
  const mimeType = 'application/pdf'
  const bytes = await deps.readBytes(uri)
  const { docId, numPages } = await deps.engine.open(bytes)
  try {
    const textLimit = Math.min(numPages, MAX_PDF_TEXT_PAGES)
    onProgress?.({ stage: 'pdf_text', page: 1, totalPages: textLimit })
    const layer = await deps.engine.text(docId, textLimit)

    for (const file of layer.attachments) {
      const named = EMBEDDED_INVOICE_NAME.test(file.filename) || file.filename.toLowerCase().endsWith('.xml')
      const xml = file.text.replace(/^﻿/, '')
      if (named && INVOICE_ROOT.test(xml.slice(0, 4096))) {
        onProgress?.({ stage: 'done', progress: 1 })
        return { kind: 'pdf', mimeType, text: xml, usedOcrFallback: false, pagesProcessed: 0, einvoice: true }
      }
    }

    const pages = layer.pages.map(items => joinPdfTextItems(items))
    const combined = pages
      .filter((line) => line !== '')
      .join('\n')
      .trim()
    if (countNonWhitespaceChars(combined) >= MIN_MEANINGFUL_TEXT_CHARS) {
      onPages?.(pages, numPages)
      onProgress?.({ stage: 'done', progress: 1 })
      return { kind: 'pdf', mimeType, text: combined, usedOcrFallback: false, pagesProcessed: textLimit }
    }

    // A scan: draw the first pages and let the system read them.
    const ocrLimit = Math.min(numPages, MAX_PDF_OCR_PAGES)
    if (ocrLimit === 0 || !deps.textRecognition.isSupported) {
      onProgress?.({ stage: 'done', progress: 1 })
      return { kind: 'pdf', mimeType, text: combined, usedOcrFallback: false, pagesProcessed: 0 }
    }
    const chunks: string[] = []
    for (let page = 1; page <= ocrLimit; page++) {
      onProgress?.({ stage: 'pdf_ocr_render', page, totalPages: ocrLimit })
      const info = await deps.engine.page(docId, page)
      const image = await deps.engine.render(docId, page, ocrScaleOf(info.width, info.height))
      const lines = await deps.withPageImage(image, (imageUri) => deps.textRecognition.recognizeLines(imageUri))
      const text = lines.join('\n').trim()
      chunks.push(text)
    }
    onProgress?.({ stage: 'done', progress: 1 })
    onPages?.(chunks.some(Boolean) ? chunks : pages, numPages)
    return { kind: 'pdf', mimeType, text: chunks.filter(Boolean).join('\n').trim() || combined, usedOcrFallback: true, pagesProcessed: ocrLimit }
  } finally {
    await deps.engine.close(docId)
  }
}
