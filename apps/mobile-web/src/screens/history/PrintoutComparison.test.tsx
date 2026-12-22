import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithQuery } from '../../../test/test-render'
import { PrintoutComparison } from './PrintoutComparison'

const read = vi.hoisted(() => vi.fn())
vi.mock('../../lib/documentOcr', () => ({ extractDocumentTextOnDevice: read }))

function upload(name: string, column = 'advisor') {
  const file = new File(['%PDF-1.4'], name, { type: 'application/pdf' })
  fireEvent.change(screen.getByTestId('compare-' + column + '-input'), { target: { files: [file] } })
}

function openComparison() {
  renderWithQuery(<PrintoutComparison year={2025} filingType="einzel" person="B" declaredPrepayments={413.05} />)
  fireEvent.click(screen.getByTestId('compare-open'))
}

type Pagination = { onPages: (pages: string[], length: number) => void }
const tax = 'Bescheid für 2025\nLohnsteuer 900,05\nAnrechenbare Steuern 950,10'

describe('local printout selection', () => {
  it('switches sources, exposes the original line and drops the preview on reset', async () => {
    openComparison()
    for (const [source, credit, paid, refund] of [['advisor', 250, 90, 40], ['office', 370, 0, 70]] as const) {
      read.mockResolvedValueOnce({ kind: 'pdf', text: 'Steuerjahr 2025\nAnrechenbare Steuern ' + credit + '\nVorauszahlungen ' + paid + '\nErstattung ' + refund })
      upload(source + '.pdf', source)
      fireEvent.click(await screen.findByText(/· Ich habe/))
    }
    fireEvent.click(screen.getByTestId('bridge-advisor-office'))
    expect(screen.getByTestId('bridge-result').textContent).toMatch(/30,00.*30,00.*0,00/)
    fireEvent.click(screen.getByTestId('source-office-anrechnung'))
    expect(screen.getByTestId('source-quote').textContent).toBe('Anrechenbare Steuern 370')
    fireEvent.click(screen.getByTestId('bridge-reverse'))
    expect(screen.getByTestId('bridge-result').textContent).toContain('-30,00')
    fireEvent.click(screen.getByText('Auswahl zurücksetzen'))
    expect(screen.queryByTestId('source-quote')).toBeNull()
  })
  it('requires confirmation, keeps wage tax separate from all credits and restores the filed values on reset', async () => {
    openComparison()
    expect(screen.getByTestId('compare-vorauszahlungen').textContent).toContain('413,05')
    read.mockResolvedValueOnce({ kind: 'pdf', text: tax })
    upload('entwurf.pdf')
    fireEvent.click(await screen.findByText('Datei verwerfen'))
    expect(screen.queryByTestId('compare-lohnsteuer')).toBeNull()
    read.mockImplementationOnce(async (_: File, { onPages }: Pagination) => {
      onPages([tax, 'Nachzahlung 15,47\nVorauszahlungen 413,04'], 2)
      return { kind: 'pdf', text: '' }
    })
    upload('kanzlei.pdf')
    expect(await screen.findByText(/4 Werte erkannt/)).toBeTruthy()
    expect(screen.queryByTestId('compare-anrechnung')).toBeNull()
    fireEvent.click(screen.getByText(/Steuerberatung · Ich habe/))
    expect(screen.getByTestId('compare-lohnsteuer').textContent).toMatch(/Einbehaltene Lohnsteuer.*900,05/)
    expect(screen.getByTestId('compare-anrechnung').textContent).toMatch(/Anrechenbare Steuern insgesamt.*950,10/)
    expect(screen.getByTestId('compare-erstattung').textContent).toMatch(/S. 2.*[−-]15,47/)
    expect(screen.getByTestId('compare-vorauszahlungen').textContent).toMatch(/Abweichung.*413,05.*413,04/)
    expect(screen.getByText('kanzlei.pdf')).toBeTruthy()
    fireEvent.click(screen.getByText('Auswahl zurücksetzen'))
    expect(screen.queryByTestId('compare-lohnsteuer')).toBeNull()
    expect(screen.getByTestId('compare-vorauszahlungen').textContent).not.toContain('413,04')
  })

  it('refuses truncated files, mismatched years and invoice data without overwriting the previous selection', async () => {
    openComparison()
    read.mockResolvedValueOnce({ kind: 'pdf', text: tax })
    upload('amt.pdf', 'office')
    fireEvent.click(await screen.findByText(/Finanzamt · Ich habe/))
    read.mockImplementationOnce(async (_: File, { onPages }: Pagination) => {
      onPages([tax], 3)
      return { kind: 'pdf', text: tax }
    })
    upload('teil.pdf', 'office')
    expect(await screen.findByText(/Nur 1 von 3 Seiten gelesen/)).toBeTruthy()
    read.mockResolvedValueOnce({ kind: 'pdf', text: 'Bescheid für 2024\nLohnsteuer 222' })
    upload('vorjahr.pdf', 'office')
    expect(await screen.findByText(/Das Jahr 2025 muss/)).toBeTruthy()
    read.mockResolvedValueOnce({ kind: 'xml', text: tax })
    upload('rechnung.pdf', 'office')
    expect(await screen.findByText(/Die Datei ließ sich nicht lesen/)).toBeTruthy()
    expect(screen.getByText('amt.pdf')).toBeTruthy()
    expect(screen.getByTestId('compare-lohnsteuer').textContent).toContain('900,05')
  })
})
