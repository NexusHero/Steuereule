// „Dokument hochladen“ on the pension, capital and prepayment masks: the document goes through the one Beleg
// pipeline with the mask's kind, and the card says what came of it and what was not on it.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { TaxDocumentUpload } from './TaxDocumentUpload'

const { extract } = vi.hoisted(() => ({ extract: vi.fn() }))
vi.mock('../../lib/documentOcr', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/documentOcr')>()
  return { ...actual, extractDocumentTextOnDevice: extract }
})

const pdf = () => new File(['%PDF-1.4'], 'dok.pdf', { type: 'application/pdf' })

function parseBody(kind: string, notRead: string[], pending: number) {
  return {
    mode: 'deterministic_fallback',
    securityBlocked: false,
    parsed: { vendorCategory: 'sonstiges', receiptDate: null, amountEur: null, suggestedScreen: null, suggestedField: null, suggestedValue: null, summary: '', taxYear: 2025 },
    stagedAction: null,
    assistantMessage: null,
    draftsTaxYear: 2025,
    noValuesReason: null,
    duplicateOf: null,
    taxDocument: { kind, receiptId: 'rec-1', taxYearOnDocument: 2025, yearConflict: null, read: ['kapitalertraege'], notRead, stagedActionIds: Array.from({ length: pending }, (_, i) => `a${i}`) },
    processing: { state: 'vorschlaege', reason: null, pending, applied: 0, dismissed: 0, draftsTaxYear: 2025, open: true },
  }
}

afterEach(() => server.resetHandlers())

describe('TaxDocumentUpload', () => {
  it('names the document each mask reads', () => {
    renderWithQuery(
      <>
        <TaxDocumentUpload document="rentenbezug" taxYear={2025} testID="r" />
        <TaxDocumentUpload document="kapitalbescheinigung" taxYear={2025} testID="k" />
        <TaxDocumentUpload document="vorauszahlungsbescheid" taxYear={2025} testID="v" />
      </>,
    )
    expect(screen.getByText('Rentenbezugsmitteilung hochladen')).toBeTruthy()
    expect(screen.getByText('Steuerbescheinigung der Bank hochladen')).toBeTruthy()
    expect(screen.getByText('Vorauszahlungsbescheid hochladen')).toBeTruthy()
  })

  it('stores the certificate as a Steuerbescheinigung, reads it with its kind and says what was not on it', async () => {
    let stored: string | null = null
    let parsed: { kind?: string; mask?: string } | null = null
    server.use(
      http.post('*/v1/belege/upload', async ({ request }) => {
        stored = await request.text()
        return HttpResponse.json({ id: 'rec-1' }, { status: 201 })
      }),
      http.post('*/v1/belege/parse', async ({ request }) => {
        parsed = (await request.json()) as { kind?: string; mask?: string }
        return HttpResponse.json(parseBody('kapitalbescheinigung', ['kirchensteuer'], 4))
      }),
    )
    extract.mockResolvedValue({ kind: 'pdf', mimeType: 'application/pdf', text: 'Steuerbescheinigung 2025', usedOcrFallback: false, pagesProcessed: 1 })
    renderWithQuery(<TaxDocumentUpload document="kapitalbescheinigung" taxYear={2025} testID="k" />)
    fireEvent.change(screen.getByTestId('k-datei'), { target: { files: [pdf()] } })

    expect((await screen.findByTestId('k-nicht-gelesen')).textContent).toBe('1 Angabe stand nicht darauf. Trag sie selbst ein.')
    expect(screen.getByTestId('k-ergebnis-stand').textContent).toContain('4')
    expect(stored).toContain('Steuerbescheinigung')
    expect(parsed).toMatchObject({ kind: 'kapitalbescheinigung', mask: 'kapital' })
  })

  it('refuses a file type it cannot read', async () => {
    renderWithQuery(<TaxDocumentUpload document="vorauszahlungsbescheid" taxYear={2025} testID="v" />)
    fireEvent.change(screen.getByTestId('v-datei'), { target: { files: [new File(['x'], 'notiz.txt', { type: 'text/plain' })] } })
    expect((await screen.findByTestId('v-fehler')).textContent).toBe('Bitte wähle eine PDF-, JPEG-, PNG- oder WebP-Datei aus.')
  })
})
