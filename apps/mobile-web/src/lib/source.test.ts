import { describe, expect, it, vi } from 'vitest'
import { locateReceiptLine } from './source'
import { renderSourcePage } from './documentOcr'

describe('local source drill-down', () => {
  const wage = '8. Bruttolohn 12’345.03'
  const pages = ['Person A\n' + wage, 'Person B\n' + wage]
  it('only locates a unique original for the chosen person and field', () => {
    expect(locateReceiptLine(pages, 'bruttolohn-total', '12345.03', 'B')).toEqual({ page: 2, line: wage })
    expect(locateReceiptLine(pages, 'bruttolohn-total', '12345.03', 'A')).toEqual({ page: 1, line: wage })
    expect(locateReceiptLine([wage, wage], 'bruttolohn-total', '12345.03', 'B')).toBeNull()
    expect(locateReceiptLine(pages, 'bruttolohn-total', '12345.04', 'B')).toBeNull()
    expect(locateReceiptLine(['Spende 12,45 EUR'], 'spenden-betrag', '12.45')).toEqual({ page: 1, line: 'Spende 12,45 EUR' })
    expect(locateReceiptLine(['Spende 12,45 EUR\nZuwendung 12,45 EUR'], 'spenden-betrag', '12.45')).toEqual({ page: 1 })
    expect(locateReceiptLine(['Spende 112,45 EUR'], 'spenden-betrag', '12.45')).toBeNull()
  })
  it('paints exactly one matching line on the original page and disposes the document', async () => {
    const destroy = vi.fn()
    const ctx = { fillRect: vi.fn() }
    const canvas = { width: 100, height: 200, getContext: () => ctx, toDataURL: () => 'data:' }
    const page = {
      getTextContent: async () => ({ items: [{ str: wage, transform: [10, 0, 0, 10, 20, 40] }] }),
      getViewport: () => ({ width: 100, height: 200, convertToViewportPoint: () => [20, 160] }),
      render: () => ({ promise: Promise.resolve() }),
    }
    const getPage = vi.fn(async () => page)
    const deps = {
      loadPdfJs: async () => ({ getDocument: () => ({ promise: Promise.resolve({ numPages: 2, getPage, destroy }) }) }),
      createCanvas: () => canvas as unknown as HTMLCanvasElement,
    }
    const file = new File(['%PDF-1.4'], 'test.pdf')
    expect(await renderSourcePage(file, 2, wage, deps)).toMatchObject({ marked: true })
    expect(getPage).toHaveBeenCalledWith(2)
    expect(await renderSourcePage(file, 1, 'other', deps)).toMatchObject({ marked: false })
    expect(ctx.fillRect).toHaveBeenCalledTimes(1)
    expect(destroy).toHaveBeenCalledTimes(2)
  })
})

it('does not highlight a year, date, percentage or amount in a different currency', () => {
  expect(locateReceiptLine(['Spende 2025','Spende 2.025,00 EUR'],'spenden-betrag','2025')).toMatchObject({page:2})
  expect(locateReceiptLine(['Spende 50 % von 100 EUR'],'spenden-betrag','50')).toBeNull()
  expect(locateReceiptLine(['Spende 12 USD'],'spenden-betrag','12')).toBeNull()
})
