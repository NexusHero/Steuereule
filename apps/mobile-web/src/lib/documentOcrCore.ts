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
  if (isWebP(bytes)) return 'image/webp'

  if (looksLikeInvoiceXml(bytes)) return ALLOWED_XML_MIME

  return mimeFromMetadata(fallbackMimeType, fileName)
}

/** The first bytes are an XML document whose root is an invoice (no BOM, or a UTF-8 one). */
function looksLikeInvoiceXml(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false
  const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 4096)).replace(/^\uFEFF/, '').trimStart()
  return head.startsWith('<') && INVOICE_ROOT.test(head)
}


/* What the reading of a PDF shares between the web (pdf.js in the page) and the app (pdf.js in a web view). */
/** The names ZUGFeRD / Factur-X / XRechnung give the XML they embed in a PDF/A-3. */
export const EMBEDDED_INVOICE_NAME = /(factur-x|zugferd|xrechnung)[\w-]*\.xml$/i
/** A text layer costs nothing to read; a certificate with its supplementary sheets has more than five pages. */
export const MAX_PDF_TEXT_PAGES = 12
/** A scanned Lohnausweis with its Beiblatt has five pages (real-data run); each page costs seconds of OCR. */
export const MAX_PDF_OCR_PAGES = 6
export const MIN_MEANINGFUL_TEXT_CHARS = 40

/** The part of a pdf.js text item the line reconstruction needs (`transform[5]` is the baseline). */
export interface PdfTextItem {
  readonly str?: string
  readonly hasEOL?: boolean
  readonly transform?: readonly number[]
}

/** In stream order: a line ends at pdf.js's own end-of-line mark or when the baseline moves by more than a pixel or two. */
function joinInStreamOrder(items: readonly PdfTextItem[]): string {
  const lines: string[] = []
  let current = ''
  let baseline: number | null = null
  const flush = () => {
    if (current.trim() !== '') lines.push(current.trim())
    current = ''
  }
  for (const item of items) {
    const y = item.transform?.[5] ?? null
    if (current !== '' && baseline !== null && y !== null && Math.abs(y - baseline) > 2) flush()
    if (item.str !== undefined && item.str !== '') current += (current === '' || current.endsWith(' ') ? '' : ' ') + item.str
    if (y !== null) baseline = y
    if (item.hasEOL === true) flush()
  }
  flush()
  return lines.join('\n')
}

interface PlacedItem {
  readonly str: string
  readonly x: number
  readonly y: number
  readonly size: number
}

/**
 * The text of a page in reading order: top to bottom, left to right. A form (the Swiss Lohnausweis) holds
 * its labels and its amounts in separate blocks of the content stream; read in stream order no amount
 * stands on the line of its label (real-data run, step 3a). Items whose baselines lie within a fraction
 * of the smaller font size share a line: an amount is set in a larger font than its label. A page
 * without positions, or one whose text is turned, keeps the stream order.
 */
export function joinPdfTextItems(items: readonly PdfTextItem[], onLine?: (text: string, y: number, height: number) => void): string {
  const placed: PlacedItem[] = []
  let turned = 0
  for (const item of items) {
    if (item.str === undefined || item.str === '') continue
    const t = item.transform
    if (t === undefined || t.length < 6) return joinInStreamOrder(items)
    if (Math.abs(t[1]!) > Math.abs(t[0]!)) turned++
    placed.push({ str: item.str, x: t[4]!, y: t[5]!, size: Math.hypot(t[2]!, t[3]!) || Math.hypot(t[0]!, t[1]!) })
  }
  if (placed.length === 0 || turned * 2 > placed.length) return joinInStreamOrder(items)

  // PDF coordinates grow upwards: the highest baseline is the first line. The sort is stable.
  const byHeight = [...placed].sort((a, b) => b.y - a.y)
  const lines: PlacedItem[][] = []
  for (const item of byHeight) {
    const line = lines.at(-1)
    const anchor = line?.[0]
    if (line !== undefined && anchor !== undefined && anchor.y - item.y <= Math.max(2, 0.4 * Math.min(anchor.size, item.size))) line.push(item)
    else lines.push([item])
  }
  return lines
    .map((line) => {
      const row = [...line]
        .sort((a, b) => a.x - b.x)
        .reduce((text, item) => text + (text === '' || text.endsWith(' ') ? '' : ' ') + item.str, '')
        .trim()
      onLine?.(row, line[0]!.y, Math.max(...line.map(item => item.size)))
      return row
    })
    .filter((line) => line !== '')
    .join('\n')
}


export function countNonWhitespaceChars(text: string): number {
  return text.replace(/\s+/g, '').length
}

function mimeFromMetadata(fallbackMimeType?: string, fileName?: string): string | null {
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

function isWebP(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
}
