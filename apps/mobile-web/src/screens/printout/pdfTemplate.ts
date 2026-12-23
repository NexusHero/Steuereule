/** One form field of a template page, in PDF user space. */
export interface AcroAnnotationBox {
  readonly fieldName: string
  readonly rect: readonly [number, number, number, number]
  readonly textAlignment?: number | undefined
}

export interface PdfPageViewport {
  readonly width: number
  readonly height: number
  convertToViewportRectangle(rect: readonly [number, number, number, number]): readonly [number, number, number, number]
}

export interface PdfRenderTask {
  readonly promise: Promise<void>
  /** pdf.js stops a render that is no longer wanted; a canvas takes one render at a time. */
  cancel?(): void
}

export interface PdfPageProxy {
  getViewport(params: { readonly scale: number }): PdfPageViewport
  render(params: { readonly canvasContext: CanvasRenderingContext2D; readonly viewport: PdfPageViewport }): PdfRenderTask
  getAnnotations(): Promise<readonly AcroAnnotationBox[]>
  /** The app has no canvas: its PDF engine draws the page and hands back an image address (PNG) of it at `scale`. */
  renderToImage?(scale: number): Promise<string>
}

export interface PdfDocumentProxy {
  readonly numPages: number
  getPage(pageNumber: number): Promise<PdfPageProxy>
}

/** Loads the empty official template of one Vordruck as a parsed PDF document. A seam for tests. */
export interface AcroFormPdfLoader {
  loadTemplate(year: number, formular: string): Promise<PdfDocumentProxy>
}
