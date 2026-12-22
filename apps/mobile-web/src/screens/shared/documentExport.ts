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
  const { PDFDocument, StandardFonts } = await import('pdf-lib/dist/pdf-lib.esm.min.js')
  const pdf = await PDFDocument.create()
  let font = await pdf.embedFont(StandardFonts.Courier)
  const supported = new Set(font.getCharacterSet())
  if (pages.some(lines => lines.some(line => [...line].some(c => !supported.has(c.codePointAt(0)!))))) {
    const [{default:fontkit},{default:source},{Asset},{apiFetch}] = await Promise.all([
      import('@pdf-lib/fontkit'),import('@expo-google-fonts/geist-mono/400Regular/GeistMono_400Regular.ttf'),import('expo-asset'),import('../../net/apiFetch'),
    ])
    const asset = Asset.fromModule(source)
    await asset.downloadAsync()
    pdf.registerFontkit(fontkit)
    font = await pdf.embedFont(await (await apiFetch(asset.localUri ?? asset.uri)).arrayBuffer(),{subset:true})
    const glyphs = new Set(font.getCharacterSet())
    if (pages.some(lines => lines.some(line => [...line].some(c => !glyphs.has(c.codePointAt(0)!))))) throw new Error('unsupported glyph')
  }
  const heading = await pdf.embedFont(StandardFonts.HelveticaBold)
  for (const [index, lines] of pages.entries()) {
    const page = pdf.addPage([595, 842])
    page.drawText(title, { x: 48, y: 792, font: heading, size: 15 })
    page.drawText((index + 1) + ' / ' + pages.length, { x: 490, y: 36, font: heading, size: 10 })
    for (const [i, line] of lines.entries()) page.drawText(line, { x: 48, y: 757 - i * 15, font, size: 10 })
  }
  return new Uint8Array(await pdf.save())
}
