/**
 * What the web and the native reading of a document share (ADR-0122): which stages the reader reports, what it
 * returns, and how a file's type is told. The web reads with pdf.js and tesseract (`documentOcr.ts`); the native
 * app reads with the system's text recognition (`documentOcr.native.ts`).
 */
export const ALLOWED_PDF_MIME = 'application/pdf'
export const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp'])
/** An E-Rechnung as XRechnung file (ADR-0101 §22). */
export const ALLOWED_XML_MIME = 'application/xml'
export const INVOICE_ROOT = /<(?:[A-Za-z][\w.-]*:)?(Invoice|CreditNote|CrossIndustryInvoice)[\s>]/

export type OcrStage = 'detecting' | 'pdf_text' | 'pdf_ocr_render' | 'image_ocr' | 'done'

export interface OcrProgress {
  readonly stage: OcrStage
  readonly page?: number
  readonly totalPages?: number
  readonly progress?: number
}

export interface DocumentOcrResult {
  readonly kind: 'pdf' | 'image' | 'xml'
  readonly mimeType: string
  readonly text: string
  readonly usedOcrFallback: boolean
  readonly pagesProcessed: number
  /** `text` is the XML of an E-Rechnung (an XRechnung file or the XML a ZUGFeRD PDF embeds). */
  readonly einvoice?: boolean
}

export function detectDocumentMimeType(
  bytes: Uint8Array,
  fallbackMimeType?: string,
  fileName?: string,
): string | null {
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return ALLOWED_PDF_MIME
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }

  if (looksLikeInvoiceXml(bytes)) return ALLOWED_XML_MIME

  const normalizedMime = fallbackMimeType?.split(';')[0]?.trim().toLowerCase()
  if (normalizedMime === ALLOWED_XML_MIME || normalizedMime === 'text/xml') return ALLOWED_XML_MIME
  if (normalizedMime === ALLOWED_PDF_MIME || (normalizedMime && ALLOWED_IMAGE_MIMES.has(normalizedMime))) {
    return normalizedMime
  }

  const lowerName = fileName?.trim().toLowerCase() ?? ''
  if (lowerName.endsWith('.pdf')) return ALLOWED_PDF_MIME
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg'
  if (lowerName.endsWith('.png')) return 'image/png'
  if (lowerName.endsWith('.webp')) return 'image/webp'
  if (lowerName.endsWith('.xml')) return ALLOWED_XML_MIME
  return null
}

/** The first bytes are an XML document whose root is an invoice (no BOM, or a UTF-8 one). */
function looksLikeInvoiceXml(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false
  const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 4096)).replace(/^\uFEFF/, '').trimStart()
  return head.startsWith('<') && INVOICE_ROOT.test(head)
}

