import type { PdfEngine } from '../../lib/native/pdfEngine/pdfEngine'
import type { AcroFormPdfLoader, PdfDocumentProxy, PdfPageProxy } from './useAcroFormTemplate'

/**
 * The template of a Vordruck as a document of the app's PDF engine (pdf.js in a web view): the same shape the
 * viewer already uses on the web, with the page drawn into an image instead of a canvas. `fetchBytes` is the call
 * that fails with the shared ApiError on a refusal.
 */
export function createEngineLoader(engine: PdfEngine, fetchBytes: (year: number, formular: string) => Promise<Uint8Array>): AcroFormPdfLoader {
  return {
    async loadTemplate(year, formular): Promise<PdfDocumentProxy> {
      const { docId, numPages } = await engine.open(await fetchBytes(year, formular))
      return {
        numPages,
        async getPage(pageNumber): Promise<PdfPageProxy> {
          const info = await engine.page(docId, pageNumber)
          return {
            getViewport: ({ scale }) => ({
              width: info.width * scale,
              height: info.height * scale,
              convertToViewportRectangle: (rect) => rect,
            }),
            getAnnotations: async () => info.annotations,
            // The canvas path is the web's; the engine draws pages through `renderToImage`.
            render: () => ({ promise: Promise.resolve() }),
            renderToImage: (scale) => engine.render(docId, pageNumber, scale),
          }
        },
      }
    },
  }
}
