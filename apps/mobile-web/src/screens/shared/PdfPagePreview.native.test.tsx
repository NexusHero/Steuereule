// The page preview of a stored PDF in the app: loading, error with retry, and the page with its paging.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderInApp } from '../../../test/test-render'

const preview = vi.hoisted(() => ({ state: { status: 'loading' } as Record<string, unknown>, goTo: vi.fn(), retry: vi.fn(), args: [] as unknown[] }))
vi.mock('./usePdfPagePreview', () => ({
  usePdfPagePreview: (...args: unknown[]) => {
    preview.args = args
    return { state: preview.state, goTo: preview.goTo, retry: preview.retry }
  },
}))
vi.mock('../../lib/native/pdfEngine/pdfEngine', () => ({ pdfEngine: { id: 'engine' } }))

import { PdfPagePreview } from './PdfPagePreview.native'

const show = () => renderInApp(<PdfPagePreview bytes={new Uint8Array([1])} title="Beleg" />)

describe('PdfPagePreview (native)', () => {
  it('says it is loading', () => {
    preview.state = { status: 'loading' }
    const { container } = show()
    expect(container.textContent).not.toBe('')
    expect(screen.queryByTestId('receipt-pdf-seite')).toBeNull()
  })

  it('says it could not draw the file and offers another try', () => {
    preview.state = { status: 'error' }
    show()
    expect(screen.getByTestId('receipt-pdf-error')).toBeTruthy()
    fireEvent.click(screen.getByTestId('receipt-pdf-retry'))
    expect(preview.retry).toHaveBeenCalled()
  })

  it('shows a one-page file without paging', () => {
    preview.state = { status: 'ready', image: 'data:image/png;base64,AA', page: 1, pages: 1, aspect: 1.4 }
    show()
    expect(screen.getByTestId('receipt-pdf-seite')).toBeTruthy()
    expect(screen.queryByTestId('receipt-pdf-weiter')).toBeNull()
    expect(preview.args[0]).toEqual({ id: 'engine' })
  })

  it('pages through a longer file and keeps the first and last page from stepping out', () => {
    preview.state = { status: 'ready', image: 'data:image/png;base64,AA', page: 1, pages: 3, aspect: 1.4 }
    const { rerender } = show()
    expect((screen.getByTestId('receipt-pdf-zurueck') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByTestId('receipt-pdf-weiter'))
    expect(preview.goTo).toHaveBeenCalledWith(2)
    preview.state = { status: 'ready', image: 'data:image/png;base64,AA', page: 3, pages: 3, aspect: 1.4 }
    rerender(<PdfPagePreview bytes={new Uint8Array([1])} title="Beleg" />)
    expect((screen.getByTestId('receipt-pdf-weiter') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByTestId('receipt-pdf-zurueck'))
    expect(preview.goTo).toHaveBeenCalledWith(2)
  })
})
