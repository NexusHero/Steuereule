import { recognizePhoto, type GrayImage, type RgbaImage } from './imagePreprocess'
import { ALLOWED_PDF_MIME, ALLOWED_XML_MIME, EMBEDDED_INVOICE_NAME, INVOICE_ROOT, MAX_PDF_OCR_PAGES, MAX_PDF_TEXT_PAGES, MIN_MEANINGFUL_TEXT_CHARS, countNonWhitespaceChars, detectDocumentMimeType, joinPdfTextItems, type PdfTextItem, type DocumentOcrResult, type OcrProgress, type OcrStage } from './documentOcrCore'

export { detectDocumentMimeType, joinPdfTextItems, type PdfTextItem, type DocumentOcrResult, type OcrProgress, type OcrStage }

/** Scanners store 300 dpi; at 144 dpi the OCR lost four of nine amounts of a certificate (real-data run, step 3a). */
const OCR_TARGET_DPI = 300
/** An A4 page at 300 dpi, and below the canvas limit of phone browsers (16.7 million pixels). */
const MAX_OCR_PIXELS = 9_000_000

/** The scale a PDF page (size in points) is rendered at for the OCR: 300 dpi, less for a page too large to hold. */
export function ocrRenderScale(widthPt: number, heightPt: number): number {
  const wanted = OCR_TARGET_DPI / 72
  const area = Math.max(1, widthPt * heightPt)
  return area * wanted * wanted <= MAX_OCR_PIXELS ? wanted : Math.sqrt(MAX_OCR_PIXELS / area)
}

export interface PdfJsLikePage {
  getTextContent(): Promise<{ readonly items: readonly PdfTextItem[] }>
  getViewport(params: { readonly scale: number }): { readonly width: number; readonly height: number; convertToViewportPoint?: (x: number, y: number) => number[] }
  render(params: {
    readonly canvasContext: CanvasRenderingContext2D
    readonly viewport: { readonly width: number; readonly height: number }
  }): { readonly promise: Promise<void> }
}

export interface PdfJsLikeDocument {
  readonly numPages: number
  getPage(pageNumber: number): Promise<PdfJsLikePage>
  /** pdf.js: the embedded files of the PDF (a ZUGFeRD invoice carries its XML here). */
  getAttachments?(): Promise<Readonly<Record<string, { readonly filename: string; readonly content: Uint8Array }>> | null>
  destroy?(): Promise<void>
}

export interface PdfJsLikeModule {
  getDocument(params: {
    readonly data: Uint8Array
    readonly disableAutoFetch?: boolean
    readonly isEvalSupported?: boolean
    /** Folder of pdf.js's WASM image decoders (JBIG2, JPEG 2000), with a trailing slash. */
    readonly wasmUrl?: string
  }): { readonly promise: Promise<PdfJsLikeDocument> }
}

/** A word tesseract found, with its box in pixels (y grows downwards). */
export interface OcrWord {
  readonly text: string
  readonly bbox: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }
}

export interface OcrBlock {
  readonly paragraphs?: readonly { readonly lines?: readonly { readonly words?: readonly OcrWord[] }[] }[]
}

export interface TesseractLikeWorker {
  recognize(
    image: Blob | HTMLCanvasElement,
    options?: Record<string, never>,
    output?: { readonly blocks: boolean },
  ): Promise<{ readonly data: { readonly text: string; readonly blocks?: readonly OcrBlock[] | null } }>
  setParameters?(params: { readonly tessedit_pageseg_mode: string }): Promise<unknown>
  terminate(): Promise<unknown>
}


/**
 * The rows of a scanned page, rebuilt from the boxes of its words: top to bottom, left to right. A word
 * joins a row when its vertical centre lies within half the taller of the two heights of the row's
 * centre — an amount in a larger font stays on the row of its small label. Tesseract's own layout
 * analysis loses the amount column of a ruled form (real-data run: a scanned Lohnsteuerbescheinigung
 * kept 4 of 8 amounts, read this way all 8).
 */
export function joinOcrWords(words: readonly OcrWord[]): string {
  const placed = words
    .filter((w) => w.text.trim() !== '')
    .map((w) => ({ text: w.text.trim(), x: w.bbox.x0, centre: (w.bbox.y0 + w.bbox.y1) / 2, height: Math.max(1, w.bbox.y1 - w.bbox.y0) }))
    .sort((a, b) => a.centre - b.centre)
  const rows: { centre: number; height: number; words: typeof placed }[] = []
  for (const w of placed) {
    const row = rows.at(-1)
    if (row !== undefined && Math.abs(w.centre - row.centre) <= 0.5 * Math.max(w.height, row.height)) {
      row.words.push(w)
      row.centre += (w.centre - row.centre) / row.words.length
      row.height += (w.height - row.height) / row.words.length
    } else rows.push({ centre: w.centre, height: w.height, words: [w] })
  }
  return rows.map((row) => [...row.words].sort((a, b) => a.x - b.x).map((w) => w.text).join(' ')).join('\n')
}

/** Reads one scanned page: by word boxes where the engine hands them out, else its plain text. */
async function recognizePage(worker: TesseractLikeWorker, image: HTMLCanvasElement): Promise<string> {
  const { data } = await worker.recognize(image, {}, { blocks: true })
  const words = (data.blocks ?? []).flatMap((block) => (block.paragraphs ?? []).flatMap((p) => (p.lines ?? []).flatMap((line) => line.words ?? [])))
  return words.length > 0 ? joinOcrWords(words) : data.text
}

export interface OcrDependencies {
  readonly loadPdfJs?: () => Promise<PdfJsLikeModule>
  readonly createTesseractWorker?: (
    langs: string,
    options?: { readonly logger?: (msg: { readonly status?: string; readonly progress?: number }) => void },
  ) => Promise<TesseractLikeWorker>
  readonly createCanvas?: (width: number, height: number) => HTMLCanvasElement
  /** Decodes a photo into pixels for the preprocessing; null where the device cannot. */
  readonly decodeImage?: (file: Blob) => Promise<RgbaImage | null>
}

export interface ExtractDocumentTextOptions {
  readonly onPages?: (pages: readonly string[], total: number) => void
  readonly mimeType?: string
  readonly fileName?: string
  readonly onProgress?: (progress: OcrProgress) => void
  readonly deps?: OcrDependencies
}

/** The XML a ZUGFeRD / Factur-X PDF embeds, when it is an invoice; null otherwise. */
async function embeddedInvoiceXml(doc: PdfJsLikeDocument): Promise<string | null> {
  if (typeof doc.getAttachments !== 'function') return null
  try {
    const attachments = await doc.getAttachments()
    for (const file of Object.values(attachments ?? {})) {
      if (!EMBEDDED_INVOICE_NAME.test(file.filename) && !file.filename.toLowerCase().endsWith('.xml')) continue
      const text = new TextDecoder('utf-8').decode(file.content).replace(/^\uFEFF/, '')
      if (INVOICE_ROOT.test(text.slice(0, 4096))) return text
    }
  } catch {
    // A broken attachment table is no reason to stop reading the visible text.
  }
  return null
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    const buffer = await blob.arrayBuffer()
    return new Uint8Array(buffer)
  }
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => resolve(reader.result as ArrayBuffer), { once: true })
    reader.addEventListener('error', () => reject(reader.error ?? new Error('Failed to read document bytes.')), {
      once: true,
    })
    reader.readAsArrayBuffer(blob)
  })
  return new Uint8Array(buffer)
}

/** Render only the selected page, on device. Never mark a repeated or inferred row. */
export async function renderSourcePage(file: File, number: number, line?: string, deps: OcrDependencies = {}) {
  const pdf = await (deps.loadPdfJs ?? defaultLoadPdfJs)()
  const doc = await pdf.getDocument({
    data: await readBlobBytes(file), isEvalSupported: false, disableAutoFetch: true,
    wasmUrl: selfHostedPdfWasmUrl(globalThis.location?.origin ?? ''),
  }).promise
  try {
    const page = await doc.getPage(number)
    const base = page.getViewport({ scale: 1 })
    const scale = Math.min(2, 1600 / Math.max(1, base.width, base.height))
    const viewport = page.getViewport({ scale })
    const canvas = (deps.createCanvas ?? defaultCreateCanvas)(Math.ceil(viewport.width), Math.ceil(viewport.height))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    await page.render({ canvasContext: ctx, viewport }).promise
    const hits: { y: number; height: number }[] = []
    const normalize = (s: string) => s.normalize('NFC').trim().replace(/\s+/gu, ' ')
    if (line) joinPdfTextItems((await page.getTextContent()).items, (row, y, height) => {
      const baseline = viewport.convertToViewportPoint?.(0, y)[1]
      if (baseline != null && normalize(row) === normalize(line)) hits.push({ y: baseline, height: height * scale })
    })
    if (hits.length === 1) {
      const hit = hits[0]!
      ctx.fillStyle = 'rgba(255,201,0,0.38)'
      ctx.fillRect(0, hit.y - hit.height, canvas.width, hit.height * 1.35)
    }
    return { uri: canvas.toDataURL(), aspectRatio: canvas.width / canvas.height, marked: hits.length === 1 }
  } finally { await doc.destroy?.() }
}

async function defaultLoadPdfJs(): Promise<PdfJsLikeModule> {
  const workerMod = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs')
  ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = workerMod
  const pdfMod = await import('pdfjs-dist/legacy/build/pdf.min.mjs')
  return pdfMod as unknown as PdfJsLikeModule
}

/**
 * Same-origin paths of the self-hosted OCR assets (ADR-0060, scripts/ocr-assets.mjs). Without
 * them tesseract.js would download worker, WASM core and language data from a public CDN.
 */
export function selfHostedOcrPaths(origin: string): { workerPath: string; corePath: string; langPath: string } {
  const base = `${origin.replace(/\/$/, '')}/ocr`
  return { workerPath: `${base}/worker.min.js`, corePath: `${base}/core`, langPath: `${base}/lang` }
}

/**
 * Same-origin folder of pdf.js's WASM image decoders (ADR-0060). A scanner's PDF often holds its page as
 * JBIG2 or JPEG 2000; without the decoder pdf.js renders an empty page and the OCR reads nothing
 * (real-data run: „Text nicht lesbar“).
 */
export function selfHostedPdfWasmUrl(origin: string): string {
  return `${origin.replace(/\/$/, '')}/ocr/pdf/`
}

async function defaultCreateTesseractWorker(
  langs: string,
  options?: { readonly logger?: (msg: { readonly status?: string; readonly progress?: number }) => void },
): Promise<TesseractLikeWorker> {
  const tesseractMod = await import('tesseract.js')
  const worker = await tesseractMod.createWorker(langs, 1, {
    ...selfHostedOcrPaths(globalThis.location?.origin ?? ''),
    gzip: true,
    workerBlobURL: false,
    ...(options?.logger ? { logger: options.logger } : {}),
  })
  return worker as unknown as TesseractLikeWorker
}

function defaultCreateCanvas(width: number, height: number): HTMLCanvasElement {
  if (typeof document === 'undefined') {
    throw new Error('On-device PDF OCR canvas rendering requires a browser document.')
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(width))
  canvas.height = Math.max(1, Math.floor(height))
  return canvas
}

async function defaultDecodeImage(file: Blob): Promise<RgbaImage | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = defaultCreateCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(bitmap, 0, 0)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    return { data: pixels.data, width: pixels.width, height: pixels.height }
  } finally {
    bitmap.close()
  }
}

/** Paints a grey image onto a canvas, the input tesseract takes. */
function grayToCanvas(img: GrayImage, createCanvas: (width: number, height: number) => HTMLCanvasElement): HTMLCanvasElement {
  const canvas = createCanvas(img.width, img.height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not obtain 2D canvas context for photo OCR.')
  const out = ctx.createImageData(img.width, img.height)
  for (let i = 0; i < img.data.length; i++) {
    const v = img.data[i]!
    out.data[i * 4] = v
    out.data[i * 4 + 1] = v
    out.data[i * 4 + 2] = v
    out.data[i * 4 + 3] = 255
  }
  ctx.putImageData(out, 0, 0)
  return canvas
}

/** The pixels of a rendered page; null where the canvas cannot hand them out. */
function canvasPixels(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement): RgbaImage | null {
  if (typeof ctx.getImageData !== 'function') return null
  try {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    return { data: pixels.data, width: pixels.width, height: pixels.height }
  } catch {
    return null
  }
}


/**
 * Extracts text strictly on-device (no image or PDF ever leaves the browser for OCR):
 * - PDF: reads text layer via pdfjs-dist (up to 12 pages, in reading order); if sparse (< 40 chars,
 *   scanned PDF), renders pages (up to 6) at 300 dpi to <canvas>, prepares them like a photo and OCRs
 *   locally via tesseract.js (deu+eng).
 * - Image (JPEG/PNG/WebP): prepares the photo (imagePreprocess.ts) and runs local WASM OCR via
 *   tesseract.js (deu+eng).
 */
export async function extractDocumentTextOnDevice(
  file: Blob,
  options: ExtractDocumentTextOptions = {},
): Promise<DocumentOcrResult> {
  options.onProgress?.({ stage: 'detecting' })
  const bytes = await readBlobBytes(file)
  const inferredName = options.fileName ?? (typeof File !== 'undefined' && file instanceof File ? file.name : undefined)
  const mimeType = detectDocumentMimeType(bytes, options.mimeType ?? file.type, inferredName)

  if (mimeType === null) {
    throw new Error('Unsupported document format: expected PDF, JPEG, PNG, WebP or an E-Rechnung (XML).')
  }

  // An XRechnung is the invoice itself: its XML goes to the reader as it is, no OCR (ADR-0101 §22).
  if (mimeType === ALLOWED_XML_MIME) {
    options.onProgress?.({ stage: 'done', progress: 1 })
    const text = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '')
    return { kind: 'xml', mimeType, text, usedOcrFallback: false, pagesProcessed: 0, einvoice: true }
  }

  const createWorker = options.deps?.createTesseractWorker ?? defaultCreateTesseractWorker

  if (mimeType === ALLOWED_PDF_MIME) {
    const readPdf = async (): Promise<DocumentOcrResult> => {
      const loadPdfJs = options.deps?.loadPdfJs ?? defaultLoadPdfJs
      const createCanvas = options.deps?.createCanvas ?? defaultCreateCanvas
      const pdfjs = await loadPdfJs()
      const pdfDoc = await pdfjs.getDocument({
        data: bytes,
        disableAutoFetch: true,
        isEvalSupported: false,
        ...(globalThis.location?.origin ? { wasmUrl: selfHostedPdfWasmUrl(globalThis.location.origin) } : {}),
      }).promise

      try {
        // ZUGFeRD / Factur-X: the structured invoice beats any text read off the page.
        const embedded = await embeddedInvoiceXml(pdfDoc)
        if (embedded !== null) {
          options.onProgress?.({ stage: 'done', progress: 1 })
          return { kind: 'pdf', mimeType, text: embedded, usedOcrFallback: false, pagesProcessed: 0, einvoice: true }
        }
        const totalPages = Math.max(0, pdfDoc.numPages)
        const textLimit = Math.min(totalPages, MAX_PDF_TEXT_PAGES)
        const pageTexts: string[] = []

        for (let pageNo = 1; pageNo <= textLimit; pageNo++) {
          options.onProgress?.({ stage: 'pdf_text', page: pageNo, totalPages: textLimit })
          const page = await pdfDoc.getPage(pageNo)
          const content = await page.getTextContent()
          const line = joinPdfTextItems(content.items)
          pageTexts.push(line)
        }

        const combinedText = pageTexts.filter(Boolean).join('\n').trim()
        if (countNonWhitespaceChars(combinedText) >= MIN_MEANINGFUL_TEXT_CHARS) {
          options.onPages?.(pageTexts, totalPages)
          options.onProgress?.({ stage: 'done', progress: 1 })
          return {
            kind: 'pdf',
            mimeType,
            text: combinedText,
            usedOcrFallback: false,
            pagesProcessed: textLimit,
          }
        }

        // Scanned / image-only PDF: render up to MAX_PDF_OCR_PAGES and OCR on-device
        const ocrLimit = Math.min(totalPages, MAX_PDF_OCR_PAGES)
        if (ocrLimit === 0) {
          options.onProgress?.({ stage: 'done', progress: 1 })
          return { kind: 'pdf', mimeType, text: combinedText, usedOcrFallback: false, pagesProcessed: 0 }
        }

        const ocrChunks: string[] = []
        const worker = await createWorker('deu+eng', {
          logger: (msg) => {
            if (typeof msg.progress === 'number') {
              options.onProgress?.({ stage: 'pdf_ocr_render', progress: msg.progress })
            }
          },
        })
        try {
          // Tesseract's own page segmentation stays on: „sparse text“ dropped leading digits behind dot
          // leaders („5.214,00“ read as „214,00“, scan corpus) and gained nothing on the real scans.
          for (let pageNo = 1; pageNo <= ocrLimit; pageNo++) {
            options.onProgress?.({ stage: 'pdf_ocr_render', page: pageNo, totalPages: ocrLimit })
            const page = await pdfDoc.getPage(pageNo)
            const size = page.getViewport({ scale: 1 })
            const viewport = page.getViewport({ scale: ocrRenderScale(size.width, size.height) })
            const canvas = createCanvas(viewport.width, viewport.height)
            const ctx = canvas.getContext('2d')
            if (!ctx) {
              throw new Error('Could not obtain 2D canvas context for PDF OCR.')
            }
            await page.render({ canvasContext: ctx, viewport }).promise
            // A scanned page is a photo of paper: flattened, turned upright, straightened and binarised like one.
            const pixels = canvasPixels(ctx, canvas)
            const text = (
              pixels === null ? await recognizePage(worker, canvas) : await recognizePhoto(pixels, (prepared) => recognizePage(worker, grayToCanvas(prepared, createCanvas)))
            ).trim()
            ocrChunks.push(text)
          }
        } finally {
          await worker.terminate().catch(() => {})
        }

        options.onProgress?.({ stage: 'done', progress: 1 })
        options.onPages?.(ocrChunks.some(Boolean) ? ocrChunks : pageTexts, totalPages)
        return {
          kind: 'pdf',
          mimeType,
          text: ocrChunks.filter(Boolean).join('\n').trim() || combinedText,
          usedOcrFallback: true,
          pagesProcessed: ocrLimit,
        }
      } finally {
        await pdfDoc.destroy?.().catch(() => {})
      }
    }
    return readPdf()
  }

  // Raster image (JPEG, PNG, WebP): run local WASM OCR via tesseract.js
  options.onProgress?.({ stage: 'image_ocr', progress: 0 })
  const worker = await createWorker('deu+eng', {
    logger: (msg) => {
      if (typeof msg.progress === 'number') {
        options.onProgress?.({ stage: 'image_ocr', progress: msg.progress })
      }
    },
  })
  try {
    // #450 D3: flatten, turn upright, straighten and binarise the photo first (imagePreprocess.ts).
    // A device that cannot decode the photo into pixels still gets the plain OCR of the file.
    const decodeImage = options.deps?.decodeImage ?? defaultDecodeImage
    const createCanvas = options.deps?.createCanvas ?? defaultCreateCanvas
    const pixels = await decodeImage(file).catch(() => null)
    const text =
      pixels === null
        ? (await worker.recognize(file)).data.text
        : await recognizePhoto(pixels, async (prepared) => (await worker.recognize(grayToCanvas(prepared, createCanvas))).data.text)
    options.onProgress?.({ stage: 'done', progress: 1 })
    return {
      kind: 'image',
      mimeType,
      text: text.trim(),
      usedOcrFallback: false,
      pagesProcessed: 1,
    }
  } finally {
    await worker.terminate().catch(() => {})
  }
}
