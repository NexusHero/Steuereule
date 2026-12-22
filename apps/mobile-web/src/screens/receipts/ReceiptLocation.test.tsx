import { beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { ReceiptResponseDto } from '@steuereule/api-client'
import { renderWithQuery } from '../../../test/test-render'
import { ReceiptLocation } from './ReceiptLocation'

const { file, extract, renderPage } = vi.hoisted(() => ({ file:vi.fn(), extract:vi.fn(), renderPage:vi.fn() }))
vi.mock('../../lib/receipts/storedReceiptFile', () => ({ storedReceiptFile:file }))
vi.mock('../../lib/documentOcr', () => ({ extractDocumentTextOnDevice:extract, renderSourcePage:renderPage }))

const original = new File(['%PDF-1.4'], 'ausweis.pdf', { type:'application/pdf' })
const wage = '8. Bruttolohn 12’345.03'
const gift = ['Bestätigung über Geldzuwendungen im Sinne des § 10b EStG', 'Name: Verein Beispiel e.V.', 'Betrag der Zuwendung - in Ziffern - 50,00 €', 'Tag der Zuwendung: 03.03.2025'].join('\n')
const doc = { id:'receipt' } as ReceiptResponseDto
function show(field='bruttolohn-total', year=2025) {
  renderWithQuery(<ReceiptLocation doc={doc} field={field} year={year} value="12345.03" person="B" />)
  const button = screen.getByTestId('locate-receipt-'+field)
  fireEvent.click(button)
  return button
}
beforeEach(() => {
  file.mockReset().mockResolvedValue(original)
  renderPage.mockReset().mockRejectedValue(new Error('no canvas'))
  extract.mockReset().mockResolvedValue({text:gift})
})

it('shows only the page for the requested person, then clears the source on close', async () => {
  extract.mockImplementation(async (_,opts) => {
    opts.onPages(['Person A\n'+wage,'Person B\n'+wage],2)
    return {text:wage}
  })
  const toggle = show()
  expect((await screen.findByTestId('source-quote')).textContent).toBe(wage)
  await waitFor(() => expect(renderPage).toHaveBeenCalledWith(original,2,wage))
  fireEvent.click(toggle)
  expect(screen.queryByTestId('source-quote')).toBeNull()
})

it('uses the single receipt even when the interview contains a sum',async () => {
  show('spenden-betrag')
  expect((await screen.findByText(/Originalwert/)).textContent).toContain('50,00')
})

it.each(['absent','partial','error','foreign','ambiguous','xml','invoice'])('keeps guesses out of the evidence for %s',async mode => {
  if (mode==='absent') file.mockResolvedValue(null)
  if (mode==='error') extract.mockRejectedValue(new Error('offline'))
  if (mode==='xml') extract.mockResolvedValue({kind:'xml'})
  if (mode==='invoice') extract.mockResolvedValue({einvoice:true})
  if (mode==='partial' || mode==='ambiguous') extract.mockImplementation(async (_,opts) => {
    opts.onPages([wage,wage],mode==='partial'?3:2)
    return {text:wage}
  })
  if (mode==='foreign') show('spenden-betrag',2024)
  else show()
  await screen.findByRole('alert')
  expect(renderPage).not.toHaveBeenCalled()
})
