import { triggerBrowserDownload } from '../../lib/browserDownload'

export function downloadBytes(bytes: Uint8Array, mime: string, name: string) {
  triggerBrowserDownload(new Blob([new Uint8Array(bytes)], { type: mime }), name)
}

/** Fixed A4 pages in the same order as the preview. Keep long, unbroken references inside the margin. */
export function pageLines(lines: string[]) {
  const result: string[][] = [[]]
  for (const raw of lines) {
    for (const paragraph of raw.split(/\r?\n/)) {
      let text = paragraph
      do {
        const last = text.lastIndexOf(' ', 78)
        const cut = text.length <= 78 ? text.length : last > 32 ? last : 78
        if (result.at(-1)!.length >= 45) result.push([])
        result.at(-1)!.push(text.slice(0, cut))
        text = text.slice(cut).trimStart()
      } while (text.length)
    }
  }
  return result
}

export async function paperPdf(title: string, pages: string[][]) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Courier)
  const heading = await pdf.embedFont(StandardFonts.HelveticaBold)
  for (const [index, lines] of pages.entries()) {
    const page = pdf.addPage([595, 842])
    page.drawText(title, { x: 48, y: 792, font: heading, size: 15 })
    page.drawText((index + 1) + ' / ' + pages.length, { x: 490, y: 36, font: heading, size: 10 })
    for (const [i, line] of lines.entries()) page.drawText(line, { x: 48, y: 757 - i * 15, font, size: 10 })
  }
  return new Uint8Array(await pdf.save())
}
