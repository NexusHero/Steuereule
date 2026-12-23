import { expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { ReceiptResponseDto } from '@steuereule/api-client'
import { server } from '../../../test/test-msw-server'
import { receiptInboxHandler } from '../../../test/test-receipt-inbox'
import { renderWithQuery } from '../../../test/test-render'
import { receiptForms } from '../../documents/ReceiptFormLinks'
import { DocumentReview } from './DocumentReview'

it('separates six sources, an amendment, an older year and the other person', async () => {
  const docs = Array.from({ length: 7 }, (_, index) => {
    const year = index === 6 ? 2024 : 2025
    return {
      id: String(index), fileName: 'Kurs-' + index + '.pdf', kind: 'Sonstiges', hasFile: true,
      mimeType: 'application/pdf', byteLength: 900, belegdatum: null, zahlungsdatum: null, duplicateOf: null,
      assignment: { kind: 'zugeordnet', taxYear: year }, holders: [], holderTaxYear: null,
      processing: { state: 'uebernommen', reason: null, pending: 0, applied: 1, dismissed: 0, draftsTaxYear: year, open: false },
      filledFields: index === 0 ? [{ actionId: 'a', person: 'A', instance: null, screen: 'interview', field: 'fortbildung-kosten', value: '300', label: 'Kurs', taxYear: year }] : [],
    } satisfies ReceiptResponseDto
  })
  const value = { instance: null, screen: 'interview', field: 'fortbildung-kosten', provenance: { kind: 'nutzer' } }
  server.use(receiptInboxHandler(docs), http.get('*/v1/steuerjahre/2025/bestaetigung', () => HttpResponse.json({
    annexes: [{ values: [{ ...value, person: 'B', value: '975' }, { ...value, person: 'A', value: '350' }] }],
  })))
  renderWithQuery(<DocumentReview year={2025} />)
  expect(await screen.findByText(/Von dir ergänzt oder korrigiert auf 350/)).toBeTruthy()
  expect(screen.getAllByTestId(/^review-file-/)).toHaveLength(6)
  expect(screen.queryByText(/975|Kurs-6/)).toBeNull()
})

it('offers one official form link per year and destination, including the invoice and donation forms', () => {
  const base = { actionId: 'a', person: 'A', instance: null, screen: 'interview', value: '350', label: 'Test', taxYear: 2025 } as const
  const forms = receiptForms([
    { ...base, field: 'haushalt-handwerker-betrag' }, { ...base, field: 'haushalt-handwerker-rechnungsbetrag' },
    { ...base, field: 'spenden-betrag' }, { ...base, field: 'spenden-betrag', taxYear: 2024 },
    { ...base, screen: 'commute', field: 'workEquipmentEur' }, { ...base, field: 'gesundheit-betrag' },
  ])
  expect([...forms.keys()]).toEqual(['2025-anlage-haushaltsnahe-aufwendungen', '2025-anlage-sonderausgaben',
    '2024-anlage-sonderausgaben', '2025-anlage-n', '2025-anlage-aussergewoehnliche-belastungen'])
})
