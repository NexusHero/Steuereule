import { apiFetch } from '../net/apiFetch'
import {
  ALLOWED_XML_MIME,
  detectDocumentMimeType,
  type DocumentOcrResult,
  type OcrProgress,
  type OcrStage,
} from './documentOcrCore'
import { fileUriOf } from './native/fileUris'
import { readPdfOnDevice, type PdfReaderDeps } from './native/pdfReader'
import { textRecognition, type TextRecognition } from './native/textRecognition'

export { detectDocumentMimeType, type DocumentOcrResult, type OcrProgress, type OcrStage }

export interface ExtractDocumentTextOptions {
  readonly onPages?: (pages: readonly string[], total: number) => void
  readonly mimeType?: string
  readonly fileName?: string
  readonly onProgress?: (progress: OcrProgress) => void
  readonly deps?: { readonly textRecognition?: TextRecognition; readonly readText?: (uri: string) => Promise<string>; readonly pdfReader?: PdfReaderDeps }
}

/**
 * The native counterpart of `documentOcr.ts` (ADR-0060 native slice): the same call, the same result, but a
 * photo is read by the system's text recognition (Apple Vision, ML Kit) instead of tesseract. Everything stays on
 * the device, and the values it finds stay unconfirmed for the parsers and the user, as on the web.
 *
 * A PDF is read by the PDF engine (pdf.js in a web view, `native/pdfReader.ts`): the XML of a ZUGFeRD invoice, else the
 * text layer, else its pages drawn and recognised like photos.
 */
export async function extractDocumentTextOnDevice(file: Blob, options: ExtractDocumentTextOptions = {}): Promise<DocumentOcrResult> {
  options.onProgress?.({ stage: 'detecting' })
  const fileName = options.fileName ?? (file as { name?: string }).name
  const mimeType = detectDocumentMimeType(new Uint8Array(0), options.mimeType ?? file.type, fileName)
  if (mimeType === null) {
    throw new Error('Unsupported document format: expected PDF, JPEG, PNG, WebP or an E-Rechnung (XML).')
  }

  const uri = fileUriOf(file)
  if (uri === null) throw new Error('The device location of the document is unknown.')

  if (mimeType === ALLOWED_XML_MIME) {
    const text = (await (options.deps?.readText ?? readLocalText)(uri)).replace(/^﻿/, '')
    options.onProgress?.({ stage: 'done', progress: 1 })
    return { kind: 'xml', mimeType, text, usedOcrFallback: false, pagesProcessed: 0, einvoice: true }
  }

  if (mimeType === 'application/pdf') return readPdfOnDevice(uri, options.onProgress, options.deps?.pdfReader ?? (await import('./native/pdfReaderDevice.native')).devicePdfReaderDeps, options.onPages)

  const recognition = options.deps?.textRecognition ?? textRecognition
  if (!recognition.isSupported) throw new Error('This device has no text recognition.')
  options.onProgress?.({ stage: 'image_ocr', progress: 0 })
  const lines = await recognition.recognizeLines(uri)
  options.onProgress?.({ stage: 'done', progress: 1 })
  return { kind: 'image', mimeType, text: lines.join('\n'), usedOcrFallback: true, pagesProcessed: 1 }
}

async function readLocalText(uri: string): Promise<string> {
  return (await apiFetch(uri)).text()
}
