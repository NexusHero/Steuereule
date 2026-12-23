// BelegeScreen (Ticket 10, Phase 2 Slice 1) — the Beleg-Posteingang (ADR-007/008) against the
// real generated `useReceiptControllerList`/`useReceiptControllerSetAssignment` hooks
// (@steuereule/api-client) and the real `GET /v1/belege` + `POST /v1/belege/:id/zuordnung`
// wire, MSW-mocked to the contract. Proves: honest loading/empty/error states, the derived
// Zuordnung states render (ungebunden/vorgeschlagen/zugeordnet/konflikt) with art + dates, the
// suggestion is confirmed by a tap, a conflicting year is VISIBLE (ADR-008) instead of silently
// overwritten, and the upload affordance is the honest "Scan folgt" placeholder (ADR-032 §2).
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { Text } from 'react-native'
import { createAppI18n } from '../../i18n/app-i18n'
import { ReceiptsScreen } from './ReceiptsScreen'
import { server } from '../../../test/test-msw-server'
import { ShellStateProvider, useShellState } from '../../routing/ShellState'
import { resetCaseRevision, getCockpitControllerGetCockpitSummaryQueryKey, type AssignmentQuestionDto, type ParseReceiptResponseDto, type ReceiptResponseDto } from '@steuereule/api-client'
import { receiptInboxHandler, receiptPage } from '../../../test/test-receipt-inbox'
import { expectFailsClosed, failEveryRequest } from '../../../test/test-every-query-fails'
import { renderWithQuery } from '../../../test/test-render'

// The device reading (PDF text layer / OCR) is the one seam replaced here: everything after it is the real pipeline.
const { mockExtractDocumentText } = vi.hoisted(() => ({ mockExtractDocumentText: vi.fn() }))
vi.mock('../../lib/documentOcr', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/documentOcr')>()
  return { ...actual, extractDocumentTextOnDevice: mockExtractDocumentText }
})

// CASE_CHANGED blocks writes until this browser session is discarded.
afterEach(() => resetCaseRevision())

const RECEIPTS_URL = '*/v1/belege'

const UNBOUND: ReceiptResponseDto = {
  id: 'b-ungebunden',
  fileName: 'miete-januar.pdf',
  kind: null,
  belegdatum: null,
  zahlungsdatum: null,
  hasFile: false,
  holders: [],
  holderTaxYear: null,
  processing: { state: 'neu', reason: null, pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: true },
  filledFields: [],
  duplicateOf: null,
  mimeType: null,
  byteLength: null,
  assignment: { kind: 'ungebunden' },
}

const PROPOSED: ReceiptResponseDto = {
  id: 'b-vorschlag',
  fileName: 'rechnung-fortbildung.pdf',
  kind: 'Sonstiges',
  belegdatum: '2025-12-20',
  zahlungsdatum: '2026-01-15',
  hasFile: false,
  holders: [],
  holderTaxYear: null,
  processing: { state: 'neu', reason: null, pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: true },
  filledFields: [],
  duplicateOf: null,
  mimeType: null,
  byteLength: null,
  assignment: { kind: 'vorgeschlagen', taxYear: 2026, provenance: 'zahlungsdatum' },
}

const ASSIGNED: ReceiptResponseDto = {
  id: 'b-zugeordnet',
  fileName: 'lohnausweis-2026.pdf',
  kind: 'Lohnausweis',
  belegdatum: '2026-02-01',
  zahlungsdatum: null,
  hasFile: true,
  holders: [],
  holderTaxYear: null,
  processing: { state: 'neu', reason: null, pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: true },
  filledFields: [],
  duplicateOf: null,
  mimeType: 'application/pdf',
  byteLength: 1024,
  assignment: { kind: 'zugeordnet', taxYear: 2026 },
}

const CONFLICT: ReceiptResponseDto = {
  id: 'b-konflikt',
  fileName: 'spende-drk.pdf',
  kind: 'Sonstiges',
  belegdatum: '2026-01-02',
  zahlungsdatum: null,
  hasFile: false,
  holders: [],
  holderTaxYear: null,
  processing: { state: 'neu', reason: null, pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: true },
  filledFields: [],
  duplicateOf: null,
  mimeType: null,
  byteLength: null,
  assignment: { kind: 'konflikt', taxYear: 2025, proposalYear: 2026, provenance: 'belegdatum' },
}

function mockReceipts(data: ReceiptResponseDto[], status = 200) {
  server.use(status === 200 ? receiptInboxHandler(data) : http.get(RECEIPTS_URL, () => HttpResponse.json(data, { status })))
}

it('explains why the bank list owns the amount and holder without calling the receipt unusable', async () => {
  mockReceipts([{ ...ASSIGNED, id: 'taxbank', fileName: 'bank.pdf', kind: 'Steuerbescheinigung',
    assignment: { kind: 'zugeordnet', taxYear: 2025 },
    processing: { ...ASSIGNED.processing, state: 'nichts_verwertbar', reason: 'bankliste', open: false },
  }])
  renderReceipts()
  expect((await screen.findByTestId('receipt-taxbank-stand')).textContent).toBe('Steuerbescheinigung für die Bankliste erkannt')
  expect(screen.getByTestId('receipt-taxbank-grund').textContent).toContain('Bankbescheinigungen bearbeiten')
  expect(screen.getByText('Zugeordnet: 2025')).toBeTruthy()
  expect(screen.queryByTestId('beleg-inhaber-taxbank')).toBeNull()
})

it('offers one decision with two alternatives and keeps the existing value until a deliberate choice', async () => {
  const field = { screen: 'interview', field: 'spenden-betrag', person: 'A', taxYear: 2025, value: '170', instance: null, label: 'Spende', prior: '100', effect: null, period: null } as const
  const gift: ReceiptResponseDto = { ...ASSIGNED, id: 'gift', processing: { ...ASSIGNED.processing, state: 'vorschlaege', pending: 2, draftsTaxYear: 2025 }, assignment: { kind: 'zugeordnet', taxYear: 2025 }, pendingFields: [
    { ...field, actionId: 'addition', choice: 'add' }, { ...field, value: '70', actionId: 'correction', choice: 'replace' },
  ] }
  mockReceipts([gift])
  const writes: string[] = []
  server.use(http.post('*/v1/steuerjahre/:year/advisor/actions/:id/apply', ({ params }) => {
    writes.push(String(params.id))
    return HttpResponse.json({ code: 'CASE_CHANGED' }, { status: 409 })
  }))
  renderReceipts()
  fireEvent.click(await screen.findByTestId('receipt-decisions'))
  expect((await screen.findByTestId('decisions-count')).textContent).toContain('1')
  expect(await screen.findByTestId('choose-addition')).toBeTruthy()
  expect(writes).toEqual([])
  fireEvent.click(screen.getByTestId('choose-correction'))
  expect(await screen.findByTestId('decision-error')).toBeTruthy()
  expect(writes).toEqual(['correction'])
})

it('reviews consecutive workplaces, partner overlaps, family allowances and assignments without duplicating annual wages', async () => {
  const field = { actionId: 'wage', screen: 'lstb', field: 'bruttoarbeitslohn', person: 'A', taxYear: 2025, value: '37654.23', instance: null, label: 'Bruttolohn' } as const
  const current: ReceiptResponseDto = { ...ASSIGNED, assignment: { kind: 'zugeordnet', taxYear: 2025 }, holders: ['A'], holderTaxYear: 2025 }
  mockReceipts([
    current,
    { ...current, id: 'pension1', fileName: 'rente1.pdf', kind: 'Rentenbezugsmitteilung' },
    { ...current, id: 'pension2', fileName: 'rente2.pdf', kind: 'Rentenbezugsmitteilung' },
    ...[1, 2, 3].map(n => ({ ...current, id: 'prior' + n, fileName: 'alt' + n + '.pdf', holderTaxYear: 2024,
      kind: 'Rentenbezugsmitteilung' as const, assignment: { kind: 'zugeordnet' as const, taxYear: 2024 } })),
    { ...current, id: 'south', fileName: 'sued.pdf', kind: 'Steuerbescheinigung' },
    { ...current, id: 'gifts', fileName: 'spenden.pdf', kind: 'Sonstiges', filledFields: [
      { ...field, screen: 'interview', field: 'spenden-betrag', label: 'Spenden', value: '170' },
      { ...field, screen: 'interview', field: 'fortbildung-kosten', label: 'Fortbildung', value: '200' },
      { ...field, screen: 'interview', field: 'umzug-kosten', label: 'Umzug', value: '300' },
    ] },
    { ...current, id: 'a', fileName: 'erst.pdf', kind: 'Lohnsteuerbescheinigung', filledFields: [field] },
    { ...current, id: 'b', fileName: 'korrigiert.pdf', kind: 'Lohnsteuerbescheinigung', filledFields: [{ ...field, actionId: 'other', value: '38000' }] },
    { ...ASSIGNED, id: 'prev', fileName: 'alt.pdf', assignment: { kind: 'zugeordnet', taxYear: 2024 } },
  ])
  server.use(
    http.get('*/v1/steuerjahre/:year/kopplung', () => HttpResponse.json({ filingType: 'zusammen' })),
    http.get('*/v1/steuerjahre/:year/arbeitsweg', ({ request, params }) => HttpResponse.json({ inputs: {
      publicHolidayRegion: 'BW', periodTo: '31.10.' + params.year,
      secondFrom: (request.url.includes('person=B') ? '31.10.' : '01.11.') + params.year, secondPublicHolidayRegion: 'ZH',
    } })),
    http.get('*/v1/steuerjahre/:year/lstb', () => HttpResponse.json({ bruttoarbeitslohn: { kind: 'erfasst', value: 37654.23 } })),
    http.get('*/v1/steuerjahre/:year/ch-lohnausweis', () => HttpResponse.json({
      items: [{ kind: 'Bruttolohn', amountChf: 9221, amountEur: 9500, exchangeRate: { rate: 1.03 } }],
      nGre: { familienzulagenChf: 222.25, familienzulagenImBruttolohn: true },
    })),
    http.get('*/v1/steuerjahre/:year/interview', () => HttpResponse.json({ answers: {
      job: 'Angestellt', 'partner-job': 'Angestellt',
      spenden: 'Ja', 'spenden-betrag': '170', fortbildung: 'Nein', 'fortbildung-kosten': '200', umzug: 'Ja', 'umzug-kosten': '450',
    } })),
    http.get('*/v1/steuerjahre/:year/kapital', () => HttpResponse.json({ kapitalertraege: { kind: 'erfasst', value: 250 }, certificates: [
      { name: 'Süd', inhaber: 'A', kapitalertraege: 120, receiptId: 'south' }, { name: 'Nord', inhaber: 'B', kapitalertraege: 130 },
    ] })),
    http.get('*/v1/steuerjahre/:year/rente', () => HttpResponse.json({ jahresbetrag: { kind: 'offen' } })),
    http.get('*/v1/steuerjahre/:year/vermietung', () => HttpResponse.json({ properties: [] })),
  )
  renderReceipts()
  fireEvent.click(await screen.findByTestId('review-evidence'))
  await waitFor(()=> {
    expect(screen.getAllByText(/11 .*CH ZH/)).toHaveLength(2)
    expect(screen.getAllByText(/DE · Bruttolohn · 37\.654,23/)).toHaveLength(2)
    expect(screen.getAllByText(/222,25.*enthalten/)).toHaveLength(2)
  })
  expect(screen.getAllByText(/parallel.*1/)).toHaveLength(1)
  expect(await screen.findByText(/Süd · A · 120,00/)).toBeTruthy()
  expect(screen.getByText(/Nord · B · 130,00/)).toBeTruthy()
  expect(screen.getByText(/sued.pdf · Zuordnung prüfen/)).toBeTruthy()
  expect(screen.getAllByText(/Kein passender Nachweis · Beleg in der Bankliste/)).toHaveLength(1)
  expect(screen.getAllByText(/Jahresrente/)).toHaveLength(1)
  expect(screen.getByText('Rentenbeleg 1')).toBeTruthy()
  expect(screen.getByText('Rentenbeleg 2')).toBeTruthy()
  expect(screen.getByText(/Im Vorjahr waren 3 Rentenbelege zugeordnet, jetzt 2/)).toBeTruthy()
  expect(screen.getByText(/erst.pdf · Übernahme stimmt/)).toBeTruthy()
  expect(screen.getByText(/korrigiert.pdf · Feld nach Übernahme geändert/)).toBeTruthy()
  expect(screen.getByText(/Vorjahr prüfen.*alt.pdf/)).toBeTruthy()
  expect(screen.getByText(/spenden.pdf · Thema aktiv und Betrag übernommen/)).toBeTruthy()
  expect(screen.getByText(/spenden.pdf · Thema nicht aktiviert/)).toBeTruthy()
  expect(screen.getByText(/spenden.pdf · Feld nach Übernahme geändert/)).toBeTruthy()
  fireEvent.click(screen.getByTestId('evidence-focus-a'))
  expect(await screen.findByText('erst.pdf')).toBeTruthy()
  expect(screen.queryByText('korrigiert.pdf')).toBeNull()
  fireEvent.click(screen.getByTestId('evidence-reset'))
  expect(await screen.findByText('korrigiert.pdf')).toBeTruthy()
})

function mockReceiptsError() {
  server.use(http.get(RECEIPTS_URL, () => HttpResponse.error()))
}

function YearProbe() {
  return <Text testID="shell-year">{String(useShellState().taxYear)}</Text>
}

it('starts with the uploader when coming from the cockpit’s add action and keeps all receipts accessible', async () => {
  mockReceipts([ASSIGNED, UNBOUND])
  renderWithQuery(<ReceiptsScreen filterRequest={{ upload: true }} />)
  const add = await screen.findByTestId('belege-upload-cta')
  expect(add.compareDocumentPosition(screen.getByTestId('belege-ohne-jahr')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(await screen.findByText(ASSIGNED.fileName)).toBeTruthy()
  expect(screen.getByText(UNBOUND.fileName)).toBeTruthy()
})

it('shows only receipts without a confirmed year from the cockpit counter until the filter is cleared', async () => {
  mockReceipts([ASSIGNED, UNBOUND, CONFLICT])
  renderWithQuery(<ReceiptsScreen filterRequest={{ unassigned: true }} />)
  expect(await screen.findByText(UNBOUND.fileName)).toBeTruthy()
  expect(screen.getByText(CONFLICT.fileName)).toBeTruthy()
  expect(screen.queryByText(ASSIGNED.fileName)).toBeNull()
  expect(screen.queryByText(/^\d+ offen$/i)).toBeNull()
  fireEvent.click(screen.getByTestId('belege-ohne-jahr'))
  expect(await screen.findByText(ASSIGNED.fileName)).toBeTruthy()
})

function renderReceipts(opts: { lng?: 'de' | 'en'; shell?: boolean } = {}) {
  return renderWithQuery(
    opts.shell ? (
      <ShellStateProvider onRegister={() => {}} onLogin={() => {}} onSignedOut={() => {}}>
        <YearProbe />
        <ReceiptsScreen />
      </ShellStateProvider>
    ) : (
      <ReceiptsScreen />
    ),
    { language: opts.lng ?? 'de' },
  )
}

const PROCESSING_DONE = { state: 'uebernommen', reason: null, pending: 0, applied: 1, dismissed: 0, draftsTaxYear: 2025, open: false } as const

function parseResponse(overrides: Partial<ParseReceiptResponseDto> = {}): ParseReceiptResponseDto {
  return {
    mode: 'deterministic_fallback',
    securityBlocked: false,
    parsed: { vendorCategory: 'spende', receiptDate: null, amountEur: 50, suggestedScreen: null, suggestedField: null, suggestedValue: null, summary: 'Spende', taxYear: 2025 },
    stagedAction: null,
    assistantMessage: null,
    draftsTaxYear: null,
    filedInTaxYear: null,
    noValuesReason: null,
    duplicateOf: null,
    processing: null,
    ...overrides,
  }
}

describe('BelegeScreen', () => {
  beforeEach(() => {
    // Unless a test says otherwise, the device finds no text and the server records that.
    mockExtractDocumentText.mockReset()
    mockExtractDocumentText.mockResolvedValue({ kind: 'pdf', mimeType: 'application/pdf', text: '', usedOcrFallback: false, pagesProcessed: 1 })
    server.use(http.post('*/v1/belege/parse', () => HttpResponse.json(parseResponse(), { status: 200 })))
  })

  it('shows a real loading state while the inbox is fetched', async () => {
    mockReceipts([])
    renderReceipts()
    expect(screen.getByLabelText('Deine Belege werden geladen …')).toBeTruthy()
    await screen.findByText('Noch keine Belege.')
    expect(screen.queryByLabelText('Deine Belege werden geladen …')).toBeNull()
  })

  it('renders an honest empty state when the inbox is empty', async () => {
    mockReceipts([])
    renderReceipts()
    await screen.findByText('Noch keine Belege.')
    expect(
      screen.getByText('Belege kannst du das ganze Jahr über hochladen.'),
    ).toBeTruthy()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders the real encrypted PDF/photo upload card instead of a placeholder (#444)', async () => {
    mockReceipts([])
    renderReceipts()
    await screen.findByTestId('belege-upload-cta')
    expect(screen.getByTestId('belege-upload-card')).toBeTruthy()
    expect(screen.getByTestId('belege-upload-cta')).toBeTruthy()
    // No kind to pick any more: the reading recognises the document (ADR-0097 §4).
    expect(screen.queryByLabelText('Belegart')).toBeNull()
    expect(screen.queryByText(/folgt noch/)).toBeNull()
  })

  it('rejects an unsupported file format on upload without calling the API', async () => {
    mockReceipts([])
    let uploadCalls = 0
    server.use(
      http.post('*/v1/belege/upload', () => {
        uploadCalls += 1
        return HttpResponse.json(ASSIGNED, { status: 201 })
      }),
    )
    renderReceipts()
    await screen.findByTestId('belege-file-input')

    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    fireEvent.change(screen.getByTestId('belege-file-input'), { target: { files: [badFile] } })

    expect(await screen.findByText('Bitte wähle eine PDF-, JPEG-, PNG- oder WebP-Datei aus.')).toBeTruthy()
    expect(uploadCalls).toBe(0)
  })

  it('previews folder counts, limits a busy batch, resumes and verifies prior originals on re-selection',async()=>{
    const docs:ReceiptResponseDto[]=[]
    const files=['one','one','two','three','four'].map((key,i)=>new File(['%PDF-1.4 '+key],i+'.pdf',{type:'application/pdf'}))
    files.push(new File(['hello'],'skip.txt',{type:'text/plain'}))
    let writes=0
    mockExtractDocumentText.mockResolvedValue({ kind:'pdf',mimeType:'application/pdf',text:'Spendenbescheinigung 50,00 EUR',pagesProcessed:1 })
    server.use(receiptInboxHandler(()=>docs),http.post('*/v1/belege/upload',()=>{
      if(++writes===2) return HttpResponse.json({},{status:429})
      const doc:ReceiptResponseDto={...ASSIGNED,assignment:{kind:'zugeordnet',taxYear:writes===3?2024:2025},id:'item-'+writes,fileName:'doc'+writes+'.pdf',
        processing:{...ASSIGNED.processing,state:writes===1 ? 'neu' : 'uebernommen',applied:writes===1 ? 0 : 1,draftsTaxYear:writes===3 ? 2024 : 2025}}
      docs.push(doc)
      return HttpResponse.json(doc,{status:201})
    }),http.post('*/v1/belege/parse',()=>{
      docs[0]!.processing={...ASSIGNED.processing,state:'uebernommen',applied:1,draftsTaxYear:2025}
      return HttpResponse.json(parseResponse({draftsTaxYear:2025}))
    }))
    renderReceipts()
    const pick=()=>fireEvent.change(screen.getByTestId('folder-files-input'),{target:{files}})
    fireEvent.click(await screen.findByTestId('folder-toggle'))
    pick()
    await screen.findByTestId('folder-summary')
    expect(writes).toBe(0)
    expect(screen.getByTestId('folder-open').textContent).toContain('4')
    expect(screen.getByTestId('folder-duplicate').textContent).toContain('1')
    expect(screen.getByTestId('folder-excluded').textContent).toContain('1')
    fireEvent.click(screen.getByTestId('folder-excluded'))
    fireEvent.click(screen.getByText('Alle Dateien anzeigen'))
    fireEvent.click(screen.getByTestId('folder-start'))
    await waitFor(()=>expect(screen.getByTestId('folder-failed').textContent).toContain('1'))
    expect(writes).toBe(2)
    fireEvent.click(await screen.findByTestId('folder-start'))
    await waitFor(()=>expect(screen.getByTestId('folder-recognized').textContent).toContain('4'))
    expect(await screen.findByText(/Dieser Beleg gehört zu 2024/)).toBeTruthy()
    pick()
    await waitFor(()=>expect(screen.getByTestId('folder-recognized').textContent).toContain('4'))
    expect(writes).toBe(5)
  })

  it('uses the confirmed receipt references even after the annex disappears',async()=>{
    const doc = {...ASSIGNED,filledFields:[],processing:{...ASSIGNED.processing,state:'neu' as const}}
    mockReceipts([doc])
    server.use(http.get('*/v1/steuerjahre/:year/bestaetigung',()=>HttpResponse.json({
      receiptLinks:[{receiptId:doc.id,screen:'interview',field:'spenden-betrag',instance:null,confirmed:true}],annexes:[],tasks:[],
    })))
    renderReceipts()
    fireEvent.click(await screen.findByTestId('receipt-decisions'))
    expect((await screen.findByTestId('decisions-count')).textContent).toContain('0')
  })

  it('finishes reading the first receipt before starting the second upload', async () => {
    const order: string[] = []
    mockExtractDocumentText.mockResolvedValue({ kind: 'pdf', mimeType: 'application/pdf', text: 'Spendenbescheinigung 50,00 EUR', usedOcrFallback: false, pagesProcessed: 1 })
    server.use(
      receiptInboxHandler(() => []),
      http.post('*/v1/belege/upload', () => {
        order.push('upload')
        return HttpResponse.json({ ...ASSIGNED, id: 'file-' + order.length }, { status: 201 })
      }),
      http.post('*/v1/belege/parse', () => {
        order.push('parse')
        return HttpResponse.json(parseResponse({ draftsTaxYear: 2025 }))
      }),
    )
    renderReceipts()
    const files = ['first.pdf', 'second.pdf'].map((name) => new File(['%PDF-1.4'], name, { type: 'application/pdf' }))
    fireEvent.change(await screen.findByTestId('belege-file-input'), { target: { files } })
    await waitFor(() => expect(order).toEqual(['upload', 'parse', 'upload', 'parse']))
  })

  it('uploads a receipt and reads it right away with its drafts staged, like the chat (ADR-0097 §4)', async () => {
    let list: ReceiptResponseDto[] = []
    const parseBodies: unknown[] = []
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    mockExtractDocumentText.mockResolvedValue({ kind: 'pdf', mimeType: 'application/pdf', text: 'Spendenbescheinigung 50,00 EUR', usedOcrFallback: false, pagesProcessed: 1 })
    server.use(
      receiptInboxHandler(() => list),
      http.post('*/v1/belege/upload', () => {
        list = [ASSIGNED]
        return HttpResponse.json(ASSIGNED, { status: 201 })
      }),
      http.post('*/v1/belege/parse', async ({ request }) => {
        parseBodies.push(await request.json())
        list = [{ ...ASSIGNED, processing: { state: 'vorschlaege', reason: null, pending: 1, applied: 0, dismissed: 0, draftsTaxYear: 2025, open: true } }]
        return HttpResponse.json(parseResponse({ draftsTaxYear: 2025 }), { status: 200 })
      }),
    )
    renderReceipts()
    await screen.findByText('Noch keine Belege.')

    expect(screen.getByTestId('belege-file-input').hasAttribute('multiple')).toBe(true)
    const pdfFile = new File(['%PDF-1.4\ntest'], 'lohnausweis-2026.pdf', { type: 'application/pdf' })
    fireEvent.change(screen.getByTestId('belege-file-input'), { target: { files: [pdfFile] } })

    expect(await screen.findByText('Beleg gespeichert.')).toBeTruthy()
    expect(await screen.findByText('lohnausweis-2026.pdf')).toBeTruthy()
    expect(await screen.findByText('Beleg ansehen')).toBeTruthy()

    const uploadCall = fetchSpy.mock.calls.find(([url]) => String(url).endsWith('/v1/belege/upload'))
    expect(uploadCall).toBeTruthy()
    const body = uploadCall![1]?.body
    expect(body).toBeInstanceOf(FormData)
    expect((body as FormData).get('kind')).toBe('Sonstiges')
    const uploadedFile = (body as FormData).get('file')
    expect(uploadedFile).toBeInstanceOf(File)
    expect((uploadedFile as File).name).toBe('lohnausweis-2026.pdf')

    // Read once, with the stored Beleg and its drafts staged; no second upload.
    await waitFor(() => expect(parseBodies).toHaveLength(1))
    expect(parseBodies[0]).toMatchObject({ receiptId: ASSIGNED.id, stageDraft: true, fileName: 'lohnausweis-2026.pdf' })
    expect(fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/v1/belege/upload'))).toHaveLength(1)
    expect((await screen.findByTestId(`receipt-${ASSIGNED.id}-stand`)).textContent).toBe('1 Wert wartet auf dich')
  })

  it('records a file the device cannot read on its Beleg and offers to read it again', async () => {
    let list: ReceiptResponseDto[] = []
    const parseBodies: unknown[] = []
    mockExtractDocumentText.mockRejectedValue(new Error('Invalid PDF structure'))
    server.use(
      receiptInboxHandler(() => list),
      http.post('*/v1/belege/upload', () => {
        list = [ASSIGNED]
        return HttpResponse.json(ASSIGNED, { status: 201 })
      }),
      http.post('*/v1/belege/parse', async ({ request }) => {
        parseBodies.push(await request.json())
        const processing = { state: 'nicht_lesbar', reason: 'unlesbar', pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: true } as const
        list = [{ ...ASSIGNED, processing }]
        return HttpResponse.json(parseResponse({ processing }), { status: 200 })
      }),
    )
    renderReceipts()
    await screen.findByText('Noch keine Belege.')
    fireEvent.change(screen.getByTestId('belege-file-input'), { target: { files: [new File(['%PDF-1.4'], 'kaputt.pdf', { type: 'application/pdf' })] } })

    expect((await screen.findByTestId(`receipt-${ASSIGNED.id}-stand`, {}, { timeout: 5000 })).textContent).toBe('Nicht lesbar')
    await waitFor(() => expect(parseBodies).toEqual([expect.objectContaining({ receiptId: ASSIGNED.id, deviceReadFailure: 'read_failed' })]))
    expect(screen.getByTestId(`receipt-${ASSIGNED.id}-grund`).textContent).toContain('ließ sich auf deinem Gerät nicht öffnen')
    expect(screen.getByTestId(`receipt-eule-${ASSIGNED.id}`).textContent).toBe('Noch mal lesen')
  })

  it('asks for a fresh file if a network share is unavailable and never uploads the broken handle', async () => {
    mockReceipts([])
    let uploads = 0
    server.use(http.post('*/v1/belege/upload', () => { uploads++; return HttpResponse.json({}, { status: 500 }) }))
    renderReceipts()
    const file = new File(['%PDF'], 'Bu\u0308ro.pdf', { type: 'application/pdf' })
    vi.spyOn(file, 'slice').mockReturnValue(Object.assign(new Blob(), { arrayBuffer: async () => { throw new DOMException('unavailable', 'NotReadableError') } }))
    fireEvent.change(await screen.findByTestId('belege-file-input'), { target: { files: [file] } })
    expect(await screen.findByText(/Netzlaufwerk/)).toBeTruthy()
    expect(screen.queryByTestId('belege-upload-retry-1')).toBeNull()
    expect(uploads).toBe(0)
  })

  it.each([
    { ...ASSIGNED, assignment: { kind: 'zugeordnet', taxYear: 2024 }, holders: ['B'], holderTaxYear: 2024 },
    { ...UNBOUND, processing: { ...UNBOUND.processing, state: 'vorschlaege', pending: 1 } },
  ])('does not re-read an existing assigned or processed original on retry', async (original) => {
    mockReceipts([])
    let attempts = 0
    mockExtractDocumentText.mockClear()
    server.use(http.post('*/v1/belege/upload', () =>
      ++attempts === 1 ? HttpResponse.error() : HttpResponse.json(original, { status: 201 })))
    renderReceipts()
    const file = new File(['%PDF'], 'Spende.pdf', { type: 'application/pdf' })
    fireEvent.change(await screen.findByTestId('belege-file-input'), { target: { files: [file] } })
    fireEvent.click(await screen.findByTestId('belege-upload-retry-1'))
    expect(await screen.findByText('Beleg bereits vorhanden. Zuordnung und Angaben bleiben unverändert.')).toBeTruthy()
    expect(mockExtractDocumentText).not.toHaveBeenCalled()
  })

  it('retries only the failed member of a batch, even with equivalent Unicode filenames', async () => {
    mockReceipts([])
    const fetches = vi.spyOn(globalThis, 'fetch')
    let uploads = 0
    mockExtractDocumentText.mockResolvedValue({ kind: 'pdf', mimeType: 'application/pdf', text: 'Spende 55 EUR', usedOcrFallback: false, pagesProcessed: 1 })
    server.use(http.post('*/v1/belege/upload', () => {
      uploads += 1
      return uploads === 2 ? HttpResponse.json({}, { status: 500 }) : HttpResponse.json({ ...ASSIGNED, id: 's-' + uploads }, { status: 201 })
    }), http.post('*/v1/belege/parse', () => HttpResponse.json(parseResponse())))
    renderReceipts()
    const files = [new File(['%PDF-1.4'], 'Büro.pdf', { type: 'application/pdf' }), new File(['%PDF-1.4 xyz'], 'Bu\u0308ro.pdf', { type: 'application/pdf' })]
    fireEvent.change(await screen.findByTestId('belege-file-input'), { target: { files } })
    const retry = await screen.findByTestId('belege-upload-retry-2')
    expect(retry.textContent).toContain('Büro.pdf')
    expect(screen.getByTestId('belege-upload-status').textContent).toContain('2/2 · Büro.pdf')
    fireEvent.click(retry)
    await waitFor(() => expect(uploads).toBe(3))
    const bodies = fetches.mock.calls.filter(([url]) => String(url).endsWith('/v1/belege/upload')).map(([, init]) => init?.body as FormData)
    fetches.mockRestore()
    expect(bodies.map(body => (body.get('file') as File).size)).toEqual([8, 12, 12])
    expect(bodies.map(body => body.get('resume'))).toEqual([null, null, 'true'])
    await waitFor(() => expect(screen.queryByTestId('belege-upload-retry-2')).toBeNull())
  })

  it('shows an honest error when multipart upload fails on the server', async () => {
    mockReceipts([])
    server.use(http.post('*/v1/belege/upload', () => HttpResponse.json({ message: 'Server error' }, { status: 500 })))
    renderReceipts()
    await screen.findByTestId('belege-file-input')

    const imgFile = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'foto.jpg', { type: 'image/jpeg' })
    fireEvent.change(screen.getByTestId('belege-file-input'), { target: { files: [imgFile] } })

    // WEB-10: a 500 is the server's fault, not the connection.
    expect(await screen.findByText('Bei uns ist gerade etwas schiefgelaufen. Versuch es gleich noch mal.')).toBeTruthy()
  })

  it('opens ReceiptFileModal for PDF and image files and strictly revokes ObjectURLs on close', async () => {
    const IMAGE_RECEIPT: ReceiptResponseDto = {
      id: 'b-foto',
      fileName: 'quittung.png',
      kind: 'Sonstiges',
      belegdatum: null,
      zahlungsdatum: null,
      hasFile: true,
      holders: [],
      holderTaxYear: null,
      processing: { state: 'neu', reason: null, pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: true },
      filledFields: [],
      duplicateOf: null,
      mimeType: 'image/png',
      byteLength: 128,
      assignment: { kind: 'ungebunden' },
    }
    mockReceipts([ASSIGNED, IMAGE_RECEIPT])
    const createdUrls: string[] = []
    const revokedUrls: string[] = []
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    URL.createObjectURL = vi.fn(() => {
      const url = `blob:http://localhost/test-${createdUrls.length + 1}`
      createdUrls.push(url)
      return url
    })
    URL.revokeObjectURL = vi.fn((u: string) => {
      revokedUrls.push(u)
    })

    try {
      server.use(
        http.get('*/v1/belege/b-zugeordnet/datei', () => {
          return new HttpResponse(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
            status: 200,
            headers: { 'Content-Type': 'application/pdf' },
          })
        }),
        http.get('*/v1/belege/b-foto/datei', () => {
          return new HttpResponse(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
          })
        }),
      )

      renderReceipts()
      await screen.findByTestId('receipt-preview-b-zugeordnet')

      // Open PDF preview -> iframe + download link
      fireEvent.click(screen.getByTestId('receipt-preview-b-zugeordnet'))
      expect(await screen.findByTestId('receipt-file-modal')).toBeTruthy()
      expect(await screen.findByTitle('lohnausweis-2026.pdf')).toBeTruthy()
      expect(screen.getByText('Herunterladen')).toBeTruthy()

      // Close revokes first ObjectURL
      fireEvent.click(screen.getByTestId('receipt-file-close'))
      await waitFor(() => expect(revokedUrls).toContain('blob:http://localhost/test-1'))

      // Open PNG preview -> <img>
      fireEvent.click(screen.getByTestId('receipt-preview-b-foto'))
      expect(await screen.findByAltText('quittung.png')).toBeTruthy()

      // Close revokes second ObjectURL
      fireEvent.click(screen.getByTestId('receipt-file-close'))
      await waitFor(() => expect(revokedUrls).toContain('blob:http://localhost/test-2'))
    } finally {
      URL.createObjectURL = origCreate
      URL.revokeObjectURL = origRevoke
    }
  })

  it('shows an honest preview error when GET /v1/belege/:id/datei returns 404', async () => {
    mockReceipts([ASSIGNED])
    server.use(http.get('*/v1/belege/b-zugeordnet/datei', () => HttpResponse.json({ message: 'Not found' }, { status: 404 })))

    renderReceipts()
    await screen.findByTestId('receipt-preview-b-zugeordnet')
    fireEvent.click(screen.getByTestId('receipt-preview-b-zugeordnet'))

    expect(
      await screen.findByText('Die Originaldatei konnte nicht geladen werden (möglicherweise bereits gelöscht).'),
    ).toBeTruthy()
  })

  it('requires two-step inline confirmation before deleting a receipt and handles delete failure honestly', async () => {
    let list: ReceiptResponseDto[] = [ASSIGNED]
    let deleteCalls = 0
    let failDelete = true
    server.use(
      receiptInboxHandler(() => list),
      http.delete('*/v1/belege/b-zugeordnet', () => {
        deleteCalls += 1
        if (failDelete) {
          return HttpResponse.json({ message: 'fail' }, { status: 500 })
        }
        list = []
        return HttpResponse.json({ deleted: true }, { status: 200 })
      }),
    )

    renderReceipts()
    await screen.findByTestId('receipt-delete-b-zugeordnet')

    // Step 1: open confirm -> cancel -> 0 DELETE calls
    fireEvent.click(screen.getByTestId('receipt-delete-b-zugeordnet'))
    expect(await screen.findByText('Beleg endgültig löschen?')).toBeTruthy()
    fireEvent.click(screen.getByText('Abbrechen'))
    expect(deleteCalls).toBe(0)

    // Step 2: confirm when server fails -> shows error
    fireEvent.click(screen.getByTestId('receipt-delete-b-zugeordnet'))
    fireEvent.click(screen.getByTestId('receipt-delete-confirm-b-zugeordnet'))
    expect(await screen.findByText('Der Beleg konnte nicht gelöscht werden.')).toBeTruthy()
    expect(deleteCalls).toBe(1)

    // Step 3: confirm succeeds -> deletes and shows empty inbox
    failDelete = false
    fireEvent.click(screen.getByTestId('receipt-delete-confirm-b-zugeordnet'))
    await screen.findByText('Noch keine Belege.')
    expect(deleteCalls).toBe(2)
  })

  it('renders every Zuordnung state with its art and dates, from the API (never hard-coded)', async () => {
    mockReceipts([UNBOUND, PROPOSED, ASSIGNED, CONFLICT])
    renderReceipts()

    // ungebunden
    expect(await screen.findByText('miete-januar.pdf')).toBeTruthy()
    expect(screen.getByText('Unzugeordnet')).toBeTruthy()
    // vorgeschlagen: the suggestion + its origin chip, not a bare verdict
    expect(screen.getByText('rechnung-fortbildung.pdf')).toBeTruthy()
    expect(screen.getByText('Vorschlag: 2026')).toBeTruthy()
    // zugeordnet
    expect(screen.getByText('lohnausweis-2026.pdf')).toBeTruthy()
    expect(screen.getByText('Zugeordnet: 2026')).toBeTruthy()
    // konflikt: both years visible, amber, never a silent overwrite (ADR-008)
    expect(screen.getByText('spende-drk.pdf')).toBeTruthy()
    expect(screen.getByText('Zwei Jahre für diesen Beleg. Du entscheidest.')).toBeTruthy()
    expect(screen.getByText(/Zugeordnet: 2025 · Vorschlag: 2026/)).toBeTruthy()
  })

  it('renders the art discriminator: CH types map to labels, null is the generic receipt', async () => {
    mockReceipts([PROPOSED, ASSIGNED, UNBOUND])
    renderReceipts()
    await screen.findByText('rechnung-fortbildung.pdf')
    // `art: 'Lohnausweis'` → label; `art: null` → the generic "Beleg" (on the card badge; no kind to pick at the upload)
    expect(screen.getAllByText('Lohnausweis').length).toBe(1)
    expect(screen.getAllByText('Sonstiges').length).toBe(1)
    expect(screen.getByText('Beleg')).toBeTruthy()
  })

  it('counts "offen" as not fully processed (ADR-0097 §1), not as without a year', async () => {
    // ASSIGNED has its year but is not read yet: open. CONFLICT has no settled year but is done: not open.
    mockReceipts([UNBOUND, PROPOSED, ASSIGNED, { ...CONFLICT, processing: PROCESSING_DONE }])
    renderReceipts()
    await screen.findByText('rechnung-fortbildung.pdf')
    expect(screen.getByText('3 offen')).toBeTruthy()
  })

  it('confirms the suggestion with one tap: POST /v1/belege/:id/zuordnung with the suggested year, then shows the confirmed state', async () => {
    // Stateful GET+POST: the API's real behaviour — after a successful write, a re-read of the
    // inbox returns the updated Beleg, so a static `mockBelege([VORGESCHLAGEN])` would re-render
    // the old state and fail this assertion on the refetch.
    let list: ReceiptResponseDto[] = [PROPOSED]
    let posted: { id: string; body: unknown } | null = null
    server.use(
      receiptInboxHandler(() => list),
      http.post('*/v1/belege/:id/zuordnung', async ({ params, request }) => {
        posted = { id: String(params.id), body: await request.json() }
        list = [{ ...PROPOSED, assignment: { kind: 'zugeordnet', taxYear: 2026 } }]
        return HttpResponse.json(list[0], { status: 200 })
      }),
    )
    renderReceipts()

    await screen.findByText('Vorschlag: 2026')
    fireEvent.click(screen.getByText('Zuordnen zu 2026'))

    await screen.findByText('Zugeordnet: 2026')
    expect(posted).toEqual({ id: 'b-vorschlag', body: { taxYear: 2026, proposalDismissed: false } })
  })

  it('shows a CONFLICT (both years) when a different year is assigned, never a silent overwrite (ADR-008)', async () => {
    let list: ReceiptResponseDto[] = [PROPOSED]
    let posted: unknown = null
    server.use(
      receiptInboxHandler(() => list),
      http.post('*/v1/belege/:id/zuordnung', async ({ request }) => {
        posted = await request.json()
        // The API's real derived state: confirmed 2025 contradicts the date-derived 2026.
        list = [
          { ...PROPOSED, assignment: { kind: 'konflikt', taxYear: 2025, proposalYear: 2026, provenance: 'zahlungsdatum' } },
        ]
        return HttpResponse.json(list[0], { status: 200 })
      }),
    )
    renderReceipts()

    await screen.findByText('Vorschlag: 2026')
    fireEvent.click(screen.getByText('Anderes Jahr'))
    fireEvent.change(screen.getByLabelText('Steuerjahr'), { target: { value: '2025' } })
    fireEvent.click(screen.getByText('Diesem Jahr zuordnen'))

    await screen.findByText('Zwei Jahre für diesen Beleg. Du entscheidest.')
    expect(screen.getByText(/Zugeordnet: 2025 · Vorschlag: 2026/)).toBeTruthy()
    expect(posted).toEqual({ taxYear: 2025, proposalDismissed: false })
  })

  it('rejects a non-four-digit year in the manual override instead of POSTing it', async () => {
    mockReceipts([PROPOSED])
    let postCalls = 0
    server.use(
      http.post('*/v1/belege/:id/zuordnung', () => {
        postCalls += 1
        return HttpResponse.json(ASSIGNED, { status: 200 })
      }),
    )
    renderReceipts()

    await screen.findByText('Vorschlag: 2026')
    fireEvent.click(screen.getByText('Anderes Jahr'))
    fireEvent.change(screen.getByLabelText('Steuerjahr'), { target: { value: '2abc' } })
    expect(screen.getByText('Bitte ein Jahr mit vier Ziffern eingeben.')).toBeTruthy()
    // The confirm button is disabled; clicking it must not send a request.
    fireEvent.click(screen.getByText('Diesem Jahr zuordnen'))
    expect(postCalls).toBe(0)
  })

  it('resolves a conflict by adopting the suggestion (one explicit choice)', async () => {
    let list: ReceiptResponseDto[] = [CONFLICT]
    let posted: unknown = null
    server.use(
      receiptInboxHandler(() => list),
      http.post('*/v1/belege/:id/zuordnung', async ({ request }) => {
        posted = await request.json()
        list = [{ ...CONFLICT, assignment: { kind: 'zugeordnet', taxYear: 2026 } }]
        return HttpResponse.json(list[0], { status: 200 })
      }),
    )
    renderReceipts()

    await screen.findByText('Zwei Jahre für diesen Beleg. Du entscheidest.')
    fireEvent.click(screen.getByText('Vorschlag 2026 übernehmen'))
    await screen.findByText('Zugeordnet: 2026')
    expect(posted).toEqual({ taxYear: 2026, proposalDismissed: false })
  })

  it('resolves a conflict by keeping the user’s own year (ADR-008 "bei meinem Jahr bleiben" — no dead end)', async () => {
    let list: ReceiptResponseDto[] = [CONFLICT]
    let posted: unknown = null
    server.use(
      receiptInboxHandler(() => list),
      http.post('*/v1/belege/:id/zuordnung', async ({ request }) => {
        posted = await request.json()
        // The API's real derived state: dismissing the suggestion resolves to zugeordnet on the
        // user's own confirmed year (2025), the contradicting suggestion no longer a conflict.
        list = [{ ...CONFLICT, assignment: { kind: 'zugeordnet', taxYear: 2025 } }]
        return HttpResponse.json(list[0], { status: 200 })
      }),
    )
    renderReceipts()

    await screen.findByText('Zwei Jahre für diesen Beleg. Du entscheidest.')
    fireEvent.click(screen.getByText('Bei 2025 bleiben'))
    await screen.findByText('Zugeordnet: 2025')
    expect(posted).toEqual({ taxYear: 2025, proposalDismissed: true })
  })

  it('shows a retryable error state on a genuine network failure, and recovers on retry', async () => {
    mockReceiptsError()
    renderReceipts()

    await screen.findByText('Das konnte nicht geladen werden.')
    expect(screen.getByText('Keine Verbindung zum Server. Prüf dein Internet und versuch es noch mal.')).toBeTruthy()

    mockReceipts([ASSIGNED])
    fireEvent.click(screen.getByText('Noch mal versuchen'))
    await screen.findByText('Zugeordnet: 2026')
  })

  it('treats a non-200 response as an honest error, not a silent empty fallthrough', async () => {
    server.use(http.get(RECEIPTS_URL, () => HttpResponse.json([], { status: 500 })))
    renderReceipts()
    expect(await screen.findByText('Das konnte nicht geladen werden.')).toBeTruthy()
  })

  it('switches to English when the locale changes (ADR-0006)', async () => {
    mockReceipts([PROPOSED, CONFLICT, ASSIGNED])
    renderReceipts({ lng: 'en' })
    expect(await screen.findByText('Receipts')).toBeTruthy()
    expect(screen.getByText('Upload PDF or photo')).toBeTruthy()
    expect(screen.getByText('Suggestion: 2026')).toBeTruthy()
    expect(screen.getByText('Two years for this receipt. You decide.')).toBeTruthy()
    expect(screen.getByText('Adopt suggestion 2026')).toBeTruthy()
    expect(screen.getByText('Keep 2025')).toBeTruthy()
    expect(screen.getByText('View receipt')).toBeTruthy()
    expect(screen.getAllByText('Delete').length).toBe(3)
  })

  it('refetches the inbox after a successful assignment so the derived state never goes stale', async () => {
    let getCalls = 0
    server.use(
      http.get(RECEIPTS_URL, () => {
        getCalls += 1
        return HttpResponse.json(receiptPage(getCalls === 1 ? [PROPOSED] : [ASSIGNED]), { status: 200 })
      }),
      http.post('*/v1/belege/:id/zuordnung', () => HttpResponse.json(ASSIGNED, { status: 200 })),
    )
    renderReceipts()

    await screen.findByText('Vorschlag: 2026')
    fireEvent.click(screen.getByText('Zuordnen zu 2026'))
    await waitFor(() => expect(screen.getByText('Zugeordnet: 2026')).toBeTruthy())
    expect(getCalls).toBe(2)
  })

  describe('„für: <Name>“ (ADR-0092)', () => {
    function mockHousehold() {
      server.use(
        http.get('*/v1/profile', () => HttpResponse.json({ firstName: 'Elias', lastName: 'Sommer', steuerId: null, steuernummer: null })),
        http.get('*/v1/steuerjahre/2025/kopplung', () => HttpResponse.json({ filingType: 'zusammen', personBUserId: 'b1', personB: { firstName: 'Nora' } })),
        http.get('*/v1/steuerjahre/2025/kinder', () => HttpResponse.json({ kinder: [], count: 0, childBenefitSum: 0, totalAllowance: 0, swissFamilyAllowanceSum: 0 })),
      )
    }

    it('shows whose a document is and gives it to another person with its values', async () => {
      mockHousehold()
      let body: Record<string, unknown> | null = null
      server.use(
        http.post('*/v1/belege/b-lstb/inhaber', async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>
          return HttpResponse.json({ holders: ['B'], takenBack: 3, applied: 3, waiting: 1, parse: null })
        }),
      )
      mockReceipts([{ ...CONFLICT, id: 'b-lstb', fileName: 'lstb.pdf', holders: ['A'], holderTaxYear: 2025 }])
      renderReceipts()
      const chip = await screen.findByTestId('beleg-inhaber-b-lstb')
      await waitFor(() => expect(chip.textContent).toBe('für: Elias'))
      fireEvent.click(chip)
      fireEvent.click(await screen.findByTestId('beleg-inhaber-wahl-b-lstb-B'))
      const outcome = await screen.findByTestId('beleg-inhaber-ergebnis-b-lstb')
      expect(outcome.textContent).toContain('Der Beleg gehört jetzt Nora: 3 Werte übernommen, 3 bei der Person vorher zurückgenommen.')
      expect(outcome.textContent).toContain('1 Entwürfe warten')
      expect(body).toEqual({ taxYear: 2025, holder: 'B' })
    })

    it('says when nobody is chosen yet, and when giving it away failed', async () => {
      mockHousehold()
      server.use(http.post('*/v1/belege/b-offen/inhaber', () => HttpResponse.json({ code: 'X' }, { status: 400 })))
      mockReceipts([{ ...CONFLICT, id: 'b-offen', holders: [], holderTaxYear: 2025 }])
      renderReceipts()
      const chip = await screen.findByTestId('beleg-inhaber-b-offen')
      expect(chip.textContent).toBe('für: noch niemand')
      fireEvent.click(chip)
      fireEvent.click(await screen.findByTestId('beleg-inhaber-wahl-b-offen-A'))
      expect((await screen.findByTestId('beleg-inhaber-ergebnis-b-offen')).textContent).toContain('nicht geklappt')
    })

    it('NR-09: a household that did not load says so with a retry, never only "Person A"', async () => {
      server.use(
        http.get('*/v1/profile', () => HttpResponse.json({ firstName: 'Elias', lastName: 'Sommer', steuerId: null, steuernummer: null })),
        http.get('*/v1/steuerjahre/2025/kopplung', () => HttpResponse.json({ statusCode: 500 }, { status: 500 })),
        http.get('*/v1/steuerjahre/2025/kinder', () => HttpResponse.json({ kinder: [], count: 0, childBenefitSum: 0, totalAllowance: 0, swissFamilyAllowanceSum: 0 })),
      )
      mockReceipts([{ ...CONFLICT, id: 'b-offen', holders: [], holderTaxYear: 2025 }])
      renderReceipts()
      fireEvent.click(await screen.findByTestId('beleg-inhaber-b-offen'))
      expect(await screen.findByTestId('beleg-inhaber-ladefehler-b-offen')).toBeTruthy()
      expect(screen.queryByTestId('beleg-inhaber-wahl-b-offen-A')).toBeNull()
    })
  })

  describe('Smarte Ordner-Kategorisierung & Steuerbescheid-Abgleich (4.2 & 4.3)', () => {
    it('groups receipts into smart folders and filters by category', async () => {
      mockReceipts([ASSIGNED, PROPOSED])
      renderReceipts()

      await screen.findByText('lohnausweis-2026.pdf')
      expect(screen.getByTestId('receipt-folder-b-zugeordnet').textContent).toContain('2026 / Einkünfte & Lohn')
      expect(screen.getByTestId('belege-ordner-einkuenfte').textContent).toContain('(1)')

      // The server filters by folder: the other Beleg leaves once the folder's page has arrived.
      fireEvent.click(screen.getByTestId('belege-ordner-einkuenfte'))
      await waitFor(() => expect(screen.queryByText('rechnung-fortbildung.pdf')).toBeNull())
      expect(screen.getByText('lohnausweis-2026.pdf')).toBeTruthy()
      expect(screen.getByTestId('belege-ordner-weitere').textContent).toContain('(1)')
    })

    it('loads the Belege in pages and counts over all of them, not just the pages shown', async () => {
      const many = Array.from({ length: 31 }, (_, n) => ({ ...UNBOUND, id: `b-${n}`, fileName: `beleg-${n}.pdf` }))
      mockReceipts(many)
      renderReceipts()

      await screen.findByText('beleg-0.pdf')
      expect(screen.queryByText('beleg-30.pdf')).toBeNull()
      expect(screen.getByTestId('belege-ordner-alle').textContent).toContain('(31)')

      fireEvent.click(screen.getByTestId('belege-mehr-laden'))
      // jsdom has no layout. Give the virtual list a viewport and scroll to the new page.
      await waitFor(() => expect(screen.queryByTestId('belege-mehr-laden')).toBeNull())
      const list = screen.getByTestId('screen-container')
      Object.defineProperties(list, { offsetHeight: { value: 800 }, scrollHeight: { value: 12000 } })
      fireEvent.scroll(list, { target: { scrollTop: 11200 } })
      await screen.findByText('beleg-30.pdf')
      expect(screen.queryByTestId('belege-mehr-laden')).toBeNull()
    })

    it('imports a Steuerbescheid via BescheidCheckCard and shows the comparison status', async () => {
      mockReceipts([])
      server.use(
        http.post('*/v1/belege/upload', () =>
          HttpResponse.json({ ...ASSIGNED, id: 'b-bescheid', fileName: 'bescheid-2025.pdf', kind: 'Steuerbescheid' }, { status: 201 }),
        ),
      )
      renderReceipts()
      await screen.findByTestId('belege-bescheid-check-card')

      const pdfFile = new File(['%PDF-1.4\nbescheid'], 'bescheid-2025.pdf', { type: 'application/pdf' })
      fireEvent.change(screen.getByTestId('belege-bescheid-file-input'), { target: { files: [pdfFile] } })

      const status = await screen.findByTestId('belege-bescheid-check-status')
      expect(status.textContent).toContain('bescheid-2025.pdf')
      expect(status.textContent).toContain('gespeichert')
    })
  })
  describe('one tap for every proposal (UX review 2026-11)', () => {
    it('assigns all waiting proposals at once and leaves a conflict alone', async () => {
      const second = { ...PROPOSED, id: 'b-vorschlag-2', fileName: 'zweiter.pdf' }
      mockReceipts([PROPOSED, second, CONFLICT])
      const assigned: string[] = []
      server.use(
        http.post('*/v1/belege/:id/zuordnung', ({ params }) => {
          assigned.push(String(params.id))
          return HttpResponse.json({ ...ASSIGNED, id: String(params.id) }, { status: 200 })
        }),
      )
      renderReceipts()

      fireEvent.click(await screen.findByTestId('belege-alle-zuordnen'))

      await waitFor(() => expect(assigned.sort()).toEqual([PROPOSED.id, second.id].sort()))
    })

    it('offers no bulk action for a single proposal', async () => {
      mockReceipts([PROPOSED, ASSIGNED])
      renderReceipts()
      await screen.findByTestId('belege-ordner-filter')
      expect(screen.queryByTestId('belege-alle-zuordnen')).toBeNull()
    })

    it('no longer claims a sync with the chat that does not exist', async () => {
      mockReceipts([ASSIGNED])
      renderReceipts()
      expect((await screen.findByTestId(`receipt-folder-${ASSIGNED.id}`)).textContent).not.toContain('synchronisiert')
    })
  })

  // ADR-0097: every Beleg says what became of it, from the server's derived state.
  describe('what became of a Beleg (ADR-0097)', () => {
    const read = (id: string, fileName: string, processing: ReceiptResponseDto['processing'], extra: Partial<ReceiptResponseDto> = {}): ReceiptResponseDto => ({
      ...ASSIGNED,
      id,
      fileName,
      kind: 'Sonstiges',
      processing,
      ...extra,
    })
    const SPENDE_FIELD = { actionId: 'a-1', taxYear: 2025, screen: 'interview', field: 'spenden-betrag', instance: null, person: 'A', label: 'Spenden', value: '3135' } as const

    it('files a Beleg under the year its values went to, dates in German, and asks no year for nothing usable', async () => {
      mockReceipts([
        read('b-2024', 'spende-2024.pdf', { state: 'vorschlaege', reason: null, pending: 1, applied: 0, dismissed: 0, draftsTaxYear: 2024, open: true }, { assignment: { kind: 'ungebunden' }, holderTaxYear: null, belegdatum: '2025-07-16' }),
        read('b-waage', 'waage.pdf', { state: 'nichts_verwertbar', reason: 'nicht_absetzbar', pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: false }, { assignment: { kind: 'ungebunden' } }),
      ])
      renderReceipts()
      expect((await screen.findByTestId('receipt-folder-b-2024')).textContent).toMatch(/^2024 \//)
      expect(screen.getByText('16.07.2025')).toBeTruthy()
      expect(screen.queryByText('2025-07-16')).toBeNull()
      expect(screen.getByTestId('receipt-folder-b-waage').textContent).not.toMatch(/^\d{4} \//)
      // Only the Beleg with a value still waits for a year; the scale says nothing about years.
      expect(screen.getAllByText('Unzugeordnet')).toHaveLength(1)
    })

    it('says each state in plain words, with the reason and the way on', async () => {
      mockReceipts([
        read('b-wartet', 'spende.pdf', { state: 'vorschlaege', reason: null, pending: 2, applied: 0, dismissed: 0, draftsTaxYear: 2025, open: true }),
        read('b-fertig', 'arbeitsmittel.pdf', { state: 'uebernommen', reason: null, pending: 0, applied: 3, dismissed: 0, draftsTaxYear: 2025, open: false }),
        read('b-angebot', 'handwerker.pdf', { state: 'nichts_verwertbar', reason: 'keine_rechnung', pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: false }),
        read('b-abschlag', 'zahlung.pdf', { state: 'nichts_verwertbar', reason: 'abschlag_pruefen', pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: false }),
        read('b-leer', 'zettel.pdf', { state: 'nichts_verwertbar', reason: 'nichts_erkannt', pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: false }),
        read('b-weg', 'verworfen.pdf', { state: 'verworfen', reason: null, pending: 0, applied: 0, dismissed: 1, draftsTaxYear: 2025, open: false }),
        read('b-neu', 'neu.pdf', { state: 'neu', reason: 'entwuerfe_fehlen', pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: true }),
      ])
      renderReceipts()
      expect((await screen.findByTestId('receipt-b-wartet-stand')).textContent).toBe('2 Werte warten auf dich')
      expect(screen.getByTestId('receipt-b-fertig-stand').textContent).toBe('Gelesen · 3 Werte übernommen')
      expect(screen.getByTestId('receipt-b-angebot-stand').textContent).toBe('Nichts für die Erklärung: keine Rechnung')
      expect(screen.getByTestId('receipt-b-angebot-grund').textContent).toBe('Das ist eine Auftragsbestätigung oder ein Angebot. Es zählt erst die Rechnung.')
      expect(screen.getByTestId('receipt-b-abschlag-stand').textContent).toBe('Abschlag und Schlussrechnung gemeinsam prüfen')
      expect(screen.getByTestId('receipt-b-abschlag-grund').textContent).toContain('Arbeitslohn')
      expect(screen.getByTestId('receipt-b-leer-stand').textContent).toBe('Nichts erkannt')
      expect(screen.getByTestId('receipt-b-weg-stand').textContent).toBe('Gelesen · Vorschläge verworfen')
      expect(screen.getByTestId('receipt-b-neu-stand').textContent).toBe('Gelesen, aber die Vorschläge sind weg')
      // Only a Beleg that is not read, or failed, is read again from its card.
      expect(screen.getByTestId('receipt-eule-b-neu')).toBeTruthy()
      expect(screen.queryByTestId('receipt-eule-b-fertig')).toBeNull()
      expect(screen.getByText('2 offen')).toBeTruthy()
    })

    it('names a reason for every code in both languages', async () => {
      const codes = ['nichts_erkannt', 'betrag_pruefen', 'abschlag_pruefen', 'keine_rechnung', 'nicht_absetzbar', 'schon_gezaehlt', 'dublette', 'blockiert', 'kein_steuerjahr', 'anderes_konto', 'lesefehler', 'unlesbar', 'kein_text', 'nicht_unterstuetzt', 'entwuerfe_fehlen'] as const
      for (const lng of ['de', 'en'] as const) {
        const i18n = createAppI18n(lng)
        for (const code of codes) {
          expect(i18n.exists(`belege.grund.${code}`, { ns: 'app' }), `${lng} belege.grund.${code}`).toBe(true)
          expect(i18n.exists(`belege.grundSatz.${code}`, { ns: 'app' }), `${lng} belege.grundSatz.${code}`).toBe(true)
        }
      }
    })

    it('says when its drafts sit in another tax year and switches there, and leads to the drafts', async () => {
      sessionStorage.clear()
      mockReceipts([read('b-2024', 'spende-2024.pdf', { state: 'vorschlaege', reason: null, pending: 1, applied: 0, dismissed: 0, draftsTaxYear: 2020, open: true })])
      renderReceipts({ shell: true })
      expect((await screen.findByTestId('receipt-b-2024-jahr')).textContent).toBe('Liegt im Steuerjahr 2020')
      expect(screen.getByTestId('receipt-b-2024-zu-vorschlaegen').textContent).toBe('Zu den Vorschlägen')
      fireEvent.click(screen.getByTestId('receipt-b-2024-jahr-wechseln'))
      expect(screen.getByTestId('shell-year').textContent).toBe('2020')
      sessionStorage.clear()
    })

    it('names a duplicate upload with the first one', async () => {
      mockReceipts([
        read('b-doppelt', 'spende-2025 (1).pdf', { state: 'nichts_verwertbar', reason: 'dublette', pending: 0, applied: 0, dismissed: 0, draftsTaxYear: null, open: false }, {
          duplicateOf: { id: 'b-erst', fileName: 'spende-2025.pdf', uploadedAt: '2026-11-18T09:12:00.000Z' },
        }),
      ])
      renderReceipts()
      expect((await screen.findByTestId('receipt-b-doppelt-dublette')).textContent).toBe('Doppelt: schon am 18.11.2026 hochgeladen (spende-2025.pdf)')
    })

    it('lists the values it filled, with their amount and year', async () => {
      mockReceipts([read('b-spende', 'spende.pdf', { state: 'uebernommen', reason: null, pending: 0, applied: 1, dismissed: 0, draftsTaxYear: 2025, open: false }, { filledFields: [SPENDE_FIELD] })])
      renderReceipts()
      expect((await screen.findByTestId('receipt-b-spende-gefuellt')).textContent).toBe('Beim Import übernommen · Spenden 3.135\u00a0€ · Steuerjahr 2025')
    })

    it('asks once about the contribution when the other receipt remains', async () => {
      const field = { ...SPENDE_FIELD, label: 'Dieser Beleg 120\u00a0€ · Spendenbeleg', value: '200' }
      mockReceipts([read('b-share', 'anteil.pdf', { state: 'uebernommen', reason: null, pending: 0, applied: 1, dismissed: 0, draftsTaxYear: 2025, open: false }, { filledFields: [field] })])
      renderReceipts()
      fireEvent.click(await screen.findByTestId('receipt-delete-b-share'))
      const question = screen.getByTestId('receipt-delete-frage-b-share').textContent
      expect(question).not.toContain('Dieser Beleg hat Dieser Beleg')
      expect(question).toContain('Dieser Beleg 120\u00a0€ · Spendenbeleg 200\u00a0€ · Steuerjahr 2025. Werte auch entfernen? Die Beträge anderer Belege bleiben erhalten.')
    })

    it('asks on delete whether its values go too, „ja“ first, and says what was taken back', async () => {
      const receipt = read('b-spende', 'spende.pdf', { state: 'uebernommen', reason: null, pending: 0, applied: 1, dismissed: 0, draftsTaxYear: 2025, open: false }, { filledFields: [SPENDE_FIELD] })
      let list: ReceiptResponseDto[] = [receipt]
      const calls: string[] = []
      server.use(
        receiptInboxHandler(() => list),
        http.delete('*/v1/belege/b-spende', ({ request }) => {
          calls.push(new URL(request.url).searchParams.get('takeBackValues') ?? 'none')
          list = []
          return HttpResponse.json({ deleted: true, takenBack: 1, withdrawn: 0 }, { status: 200 })
        }),
      )
      renderReceipts()
      fireEvent.click(await screen.findByTestId('receipt-delete-b-spende'))
      expect(screen.getByTestId('receipt-delete-frage-b-spende').textContent).toContain('Spenden 3.135\u00a0€ · Steuerjahr 2025. Werte auch entfernen?')
      // „Ja, Werte entfernen“ is the primary choice; „Nur den Beleg löschen“ the other one.
      expect(screen.getByTestId('receipt-delete-werte-b-spende').textContent).toBe('Ja, Werte entfernen')
      expect(screen.getByTestId('receipt-delete-nur-beleg-b-spende').textContent).toBe('Nur den Beleg löschen')
      expect(screen.queryByTestId('receipt-delete-confirm-b-spende')).toBeNull()
      fireEvent.click(screen.getByTestId('receipt-delete-werte-b-spende'))
      expect((await screen.findByTestId('belege-delete-ergebnis')).textContent).toBe('„spende.pdf“ gelöscht. · 1 Wert entfernt')
      expect(calls).toEqual(['true'])
    })

    it('refreshes the reads of every year whose values a delete took back, and no other year', async () => {
      const field2023 = { ...SPENDE_FIELD, actionId: 'a-2', taxYear: 2023 }
      const receipt = read('b-alt', 'spende-alt.pdf', { state: 'uebernommen', reason: null, pending: 0, applied: 2, dismissed: 0, draftsTaxYear: 2023, open: false }, { filledFields: [SPENDE_FIELD, field2023] })
      server.use(
        receiptInboxHandler(() => [receipt]),
        http.delete('*/v1/belege/b-alt', () => HttpResponse.json({ deleted: true, takenBack: 2, withdrawn: 0 }, { status: 200 })),
      )
      const { client } = renderReceipts()
      const cockpit = (year: number) => getCockpitControllerGetCockpitSummaryQueryKey(year)
      for (const year of [2023, 2024, 2025]) client.setQueryData(cockpit(year), { data: {} })
      fireEvent.click(await screen.findByTestId('receipt-delete-b-alt'))
      fireEvent.click(screen.getByTestId('receipt-delete-werte-b-alt'))
      await screen.findByTestId('belege-delete-ergebnis')
      await waitFor(() => expect(client.getQueryState(cockpit(2023))?.isInvalidated).toBe(true))
      expect(client.getQueryState(cockpit(2025))?.isInvalidated).toBe(true)
      expect(client.getQueryState(cockpit(2024))?.isInvalidated).toBe(false)
    })

    it('deletes only the Beleg when asked so, and says that its values stay', async () => {
      const receipt = read('b-wartend', 'spende.pdf', { state: 'vorschlaege', reason: null, pending: 2, applied: 0, dismissed: 0, draftsTaxYear: 2025, open: true })
      const calls: string[] = []
      server.use(
        receiptInboxHandler(() => (calls.length > 0 ? [] : [receipt])),
        http.delete('*/v1/belege/b-wartend', ({ request }) => {
          calls.push(new URL(request.url).searchParams.get('takeBackValues') ?? 'none')
          return HttpResponse.json({ deleted: true, takenBack: 0, withdrawn: 0 }, { status: 200 })
        }),
      )
      renderReceipts()
      fireEvent.click(await screen.findByTestId('receipt-delete-b-wartend'))
      expect(screen.getByTestId('receipt-delete-frage-b-wartend').textContent).toContain('Von diesem Beleg warten noch 2 Vorschläge. Auch zurückziehen?')
      fireEvent.click(screen.getByTestId('receipt-delete-nur-beleg-b-wartend'))
      expect((await screen.findByTestId('belege-delete-ergebnis')).textContent).toBe('„spende.pdf“ gelöscht. Seine Werte bleiben in deiner Erklärung.')
      expect(calls).toEqual(['false'])
    })

    it('keeps the question whose a Beleg is on its card, and reads it for the answer', async () => {
      const question: AssignmentQuestionDto = { reason: 'which', options: [{ holder: 'A', name: 'Mia' }, { holder: 'B', name: 'Jonas' }], preselected: 'A', printedName: null, area: null, offerCreate: [] }
      let list: ReceiptResponseDto[] = []
      const parseBodies: { holder?: string }[] = []
      mockExtractDocumentText.mockResolvedValue({ kind: 'pdf', mimeType: 'application/pdf', text: 'Spendenbescheinigung Jonas 50 EUR', usedOcrFallback: false, pagesProcessed: 1 })
      server.use(
        receiptInboxHandler(() => list),
        http.post('*/v1/belege/upload', () => {
          list = [ASSIGNED]
          return HttpResponse.json(ASSIGNED, { status: 201 })
        }),
        http.post('*/v1/belege/parse', async ({ request }) => {
          const body = (await request.json()) as { holder?: string }
          parseBodies.push(body)
          return body.holder === undefined
            ? HttpResponse.json(parseResponse({ assignment: { holder: null, question, alsoFor: [] } }), { status: 200 })
            : HttpResponse.json(parseResponse({ assignment: { holder: { holder: 'B', name: 'Jonas' }, question: null, alsoFor: [] } }), { status: 200 })
        }),
      )
      renderReceipts()
      await screen.findByText('Noch keine Belege.')
      fireEvent.change(screen.getByTestId('belege-file-input'), { target: { files: [new File(['%PDF-1.4'], 'spende-jonas.pdf', { type: 'application/pdf' })] } })

      const card = await screen.findByTestId(`receipt-${ASSIGNED.id}-zuordnung`)
      expect(card.textContent).toContain('Für wen ist dieser Beleg?')
      expect(screen.getByTestId(`receipt-${ASSIGNED.id}-stand`).textContent).toBe('Wartet auf deine Antwort, für wen er ist')
      fireEvent.click(screen.getByTestId('beleg-zuordnung-fuer-B'))
      await waitFor(() => expect(parseBodies.map((b) => b.holder)).toEqual([undefined, 'B']))
      await waitFor(() => expect(screen.queryByTestId(`receipt-${ASSIGNED.id}-zuordnung`)).toBeNull())
    })

    it('reads the Steuerbescheid through the same pipeline', async () => {
      mockReceipts([])
      const parseBodies: unknown[] = []
      mockExtractDocumentText.mockResolvedValue({ kind: 'pdf', mimeType: 'application/pdf', text: 'Bescheid für 2025 über Einkommensteuer', usedOcrFallback: false, pagesProcessed: 1 })
      server.use(
        http.post('*/v1/belege/upload', () => HttpResponse.json({ ...ASSIGNED, id: 'b-bescheid', kind: 'Steuerbescheid' }, { status: 201 })),
        http.post('*/v1/belege/parse', async ({ request }) => {
          parseBodies.push(await request.json())
          return HttpResponse.json(parseResponse(), { status: 200 })
        }),
      )
      renderReceipts()
      await screen.findByTestId('belege-bescheid-check-card')
      fireEvent.change(screen.getByTestId('belege-bescheid-file-input'), { target: { files: [new File(['%PDF-1.4'], 'bescheid-2025.pdf', { type: 'application/pdf' })] } })
      expect((await screen.findByTestId('belege-bescheid-check-status')).textContent).toContain('nicht eindeutig')
      expect(parseBodies).toEqual([expect.objectContaining({ receiptId: 'b-bescheid', stageDraft: true })])
    })
  })
})

describe('BelegeScreen — failures say what happened (WEB-10, WEB-11, NR-08, WEB-28)', () => {
  function upload() {
    const pdfFile = new File(['%PDF-1.4\ntest'], 'beleg.pdf', { type: 'application/pdf' })
    fireEvent.change(screen.getByTestId('belege-file-input'), { target: { files: [pdfFile] } })
  }

  it('names the 10 MB limit before and after a 413', async () => {
    mockReceipts([])
    server.use(http.post('*/v1/belege/upload', () => HttpResponse.json({ statusCode: 413 }, { status: 413 })))
    renderReceipts()
    await screen.findByTestId('belege-file-input')
    expect(screen.getByTestId('belege-upload-grenze').textContent).toContain('10 MB')
    upload()
    expect(await screen.findByText('Die Datei ist zu groß. Erlaubt sind höchstens 10 MB.')).toBeTruthy()
  })

  it('reads Retry-After on a 429 (the guest quota) instead of blaming the connection', async () => {
    mockReceipts([])
    server.use(http.post('*/v1/belege/upload', () => HttpResponse.json({ statusCode: 429 }, { status: 429, headers: { 'Retry-After': '30' } })))
    renderReceipts()
    await screen.findByTestId('belege-file-input')
    upload()
    expect(await screen.findByText('Gerade kommen zu viele Anfragen. Versuch es in 30 Sekunden noch mal.')).toBeTruthy()
  })

  it('WEB-11: a guest whose upload is stored hears that reading needs an account', async () => {
    let list: ReceiptResponseDto[] = []
    mockExtractDocumentText.mockResolvedValue({ kind: 'pdf', mimeType: 'application/pdf', text: 'Spendenbescheinigung 50,00 EUR', usedOcrFallback: false, pagesProcessed: 1 })
    server.use(
      receiptInboxHandler(() => list),
      http.post('*/v1/belege/upload', () => {
        list = [ASSIGNED]
        return HttpResponse.json(ASSIGNED, { status: 201 })
      }),
      http.post('*/v1/belege/parse', () => HttpResponse.json({ statusCode: 403, code: 'ACCOUNT_REQUIRED' }, { status: 403 })),
    )
    renderReceipts()
    await screen.findByText('Noch keine Belege.')
    upload()
    expect(
      await screen.findByText('Der Beleg ist gespeichert. Auslesen lassen kannst du ihn mit einem kostenlosen Konto – oder du trägst die Beträge selbst ein.'),
    ).toBeTruthy()
  })

  it('NR-08: a failed year assignment is said on screen, not only a vibration', async () => {
    mockReceipts([PROPOSED])
    server.use(http.post('*/v1/belege/:id/zuordnung', () => HttpResponse.json({ statusCode: 500 }, { status: 500 })))
    renderReceipts()
    fireEvent.click(await screen.findByText('Zuordnen zu 2026'))
    expect((await screen.findByTestId('speichern-fehlgeschlagen')).textContent).toContain('Bei uns ist gerade etwas schiefgelaufen.')
  })

  it('fails closed: every request answering 500 shows a failure and sends no write', async () => {
    const failing = failEveryRequest()
    renderReceipts()
    await expectFailsClosed(failing)
  })
})

it.each([[true, false], [false, false], [true, true]])('reports a failed assignment (first fails: %s, folder switch: %s)', async (firstFails, switchFolder) => {
  const second = { ...PROPOSED, id: 'b-vorschlag-2', fileName: 'zweiter.pdf' }
  const rejected = firstFails ? PROPOSED.id : second.id
  mockReceipts([PROPOSED, second])
  const calls: string[] = []
  server.use(http.post('*/v1/belege/:id/zuordnung', ({ params }) => {
    calls.push(String(params.id))
    return params.id === rejected && calls.length <= 2
      ? HttpResponse.json({ statusCode: 500 }, { status: 500 })
      : HttpResponse.json({ ...ASSIGNED, id: params.id })
  }))
  renderReceipts()
  const submit = await screen.findByTestId('belege-alle-zuordnen')
  fireEvent.click(submit)
  fireEvent.click(submit)
  await screen.findByTestId('speichern-fehlgeschlagen')
  expect(calls).toEqual([PROPOSED.id, second.id])
  expect(screen.getByText('1 von 2 zugeordnet.')).toBeTruthy()
  const retry = screen.getByText('Erneut versuchen (1)')
  await waitFor(() => expect(retry.closest('button')?.disabled).toBe(false))
  expect(screen.getByTestId('assignment-failed-' + rejected)).toBeTruthy()
  if (switchFolder) {
    let finish!: () => void
    const pending = new Promise<void>(resolve => { finish = resolve })
    server.use(http.get('*/v1/belege', async () => {
      await pending
      return HttpResponse.json({ items: [], nextCursor: null, counts: { total: 0, open: 0, unassigned: 0, folders: {}, proposals: [] } })
    }))
    fireEvent.click(screen.getByTestId('belege-ordner-einkuenfte'))
    const action = screen.queryByText('Erneut versuchen (1)')
    finish()
    expect(action === null || action.closest('button')?.disabled).toBe(true)
    return
  }
  fireEvent.click(retry)
  await waitFor(() => expect(calls).toEqual([PROPOSED.id, second.id, rejected]))
  expect(screen.queryByTestId('speichern-fehlgeschlagen')).toBeNull()
})

it('explains an empty folder and offers a way back to all receipts', async () => {
  mockReceipts([UNBOUND])
  renderReceipts()
  fireEvent.click(await screen.findByTestId('belege-ordner-einkuenfte'))
  await screen.findByText('Keine Belege in diesem Ordner.')
  fireEvent.click(screen.getByText('Alle Ordner'))
  expect(await screen.findByText(UNBOUND.fileName)).toBeTruthy()
})

it.each([404, 409])('does not retry a stale proposal after HTTP %i', async (status) => {
  mockReceipts([PROPOSED, { ...PROPOSED, id: 'b-2' }])
  server.use(http.post('*/v1/belege/:id/zuordnung', () => HttpResponse.json({}, { status })))
  renderReceipts()
  fireEvent.click(await screen.findByTestId('belege-alle-zuordnen'))
  await screen.findByTestId('speichern-fehlgeschlagen')
  expect(screen.queryByText('Erneut versuchen (2)')).toBeNull()
})

it('renders two sources, one action, a single dismissal and the outstanding filing checks',async()=>{
  const candidate = {actionId:'sum',person:'A',field:'spenden-betrag',screen:'interview',instance:null,
    taxYear:2025,prior:null,value:'50',choice:'confirm',label:'Beide Spenden',period:'2025-03',effect:'10,25 €'} as const
  const docs = ['one','two'].map(id=>({...ASSIGNED,id,fileName:id+'.pdf',assignment:{kind:'zugeordnet' as const,taxYear:2025},
    processing:{...ASSIGNED.processing,state:'vorschlaege' as const,pending:1,draftsTaxYear:2025},pendingFields:[candidate]}))
  const dismissed=vi.fn()
  server.use(receiptInboxHandler(()=>dismissed.mock.calls.length ? [] : docs),
    http.get('*/v1/steuerjahre/:jahr/bestaetigung',()=>HttpResponse.json({annexes:[{unconfirmed:1}],tasks:[]})),
    http.get('*/v1/steuerjahre/:jahr/steuerschaetzung',()=>HttpResponse.json({result:{from:100,to:150}})),
    http.post('*/v1/steuerjahre/:year/advisor/actions/:id/dismiss',({params})=>{
      dismissed(params.id)
      return HttpResponse.json({})
    }))
  renderReceipts()
  fireEvent.click(await screen.findByTestId('receipt-decisions'))
  expect((await screen.findByTestId('decisions-count')).textContent).toMatch(/· 1$/)
  expect(screen.getAllByText('Beleg im Eingang prüfen')).toHaveLength(2)
  expect(screen.getAllByTestId('choose-sum')).toHaveLength(1)
  expect(screen.getByText(/Änderung im Saldo 10,25/)).toBeTruthy()
  fireEvent.click(screen.getByText('Berechnung, Ausdruck und Abgabe prüfen'))
  await screen.findByText(/Berechnung möglich .*Abgabe Pflichtbestätigungen prüfen/)
  fireEvent.click(screen.getByText('Vorschlag verwerfen'))
  await waitFor(()=>expect(screen.queryByTestId('choose-sum')).toBeNull())
  expect(dismissed.mock.calls).toEqual([['sum']])
})

it('recovers after missing confirmation records and displays unconfirmed links separately',async()=>{
  const doc = {...ASSIGNED,assignment:{kind:'zugeordnet' as const,taxYear:2025}}
  mockReceipts([doc])
  let failed=true
  server.use(http.get('*/v1/steuerjahre/:jahr/bestaetigung',()=>failed ? new HttpResponse(null,{status:503}) :
    HttpResponse.json({annexes:[],tasks:[],receiptLinks:[
      {confirmed:false,screen:'interview',field:'spenden-betrag',instance:null,receiptId:doc.id}
    ]})))
  renderReceipts()
  fireEvent.click(await screen.findByTestId('receipt-decisions'))
  const retry=await screen.findByText('Einige Angaben fehlen. Bitte später erneut prüfen.')
  failed=false
  fireEvent.click(retry)
  await screen.findByTestId('decisions-count')
  fireEvent.click(screen.getByText('Berechnung, Ausdruck und Abgabe prüfen'))
  await screen.findByText(/Berechnung .*Ausdruck .*Abgabe .*Abgabeweg separat prüfen/)
  expect(screen.queryByText(/Abgabe möglich/)).toBeNull()
  fireEvent.click(screen.getByText('Beleg im Eingang prüfen'))
  expect(screen.queryByTestId('decisions-count')).toBeNull()
})

it('checks bank ownership, rent per property, zero costs and the CHF source for a single filer',async()=>{
  const ref = {actionId:'row',person:'A',taxYear:2025,label:'Zeile',instance:null} as const
  const doc:ReceiptResponseDto={...ASSIGNED,assignment:{kind:'zugeordnet',taxYear:2025},holders:['A'],holderTaxYear:2025,
    filledFields:[{...ref,screen:'chLohnausweis',field:'bruttolohn-total',value:'1234.56'}]}
  mockReceipts([doc,{...doc,id:'rent',fileName:'rent.pdf',kind:'Sonstiges',filledFields:[
    {...ref,screen:'vermietung',field:'mieteinnahmen',value:'800',instance:'apartment'},
    {...ref,screen:'interview',field:'spenden-betrag',value:'0'},
    {...ref,screen:'rente',field:'jahresbetrag',value:'5100'},
  ]},{...doc,id:'copy',fileName:'copy.pdf',duplicateOf:{id:doc.id,fileName:doc.fileName,uploadedAt:'2026-03-04'}}])
  server.use(
    http.get('*/v1/steuerjahre/:jahr/kopplung',()=>HttpResponse.json({filingType:'einzeln'})),
    http.get('*/v1/steuerjahre/:jahr/interview',()=>HttpResponse.json({answers:{job:'Angestellt',ausland:'Ja, in die Schweiz',spenden:'Ja','spenden-betrag':'0'}})),
    http.get('*/v1/steuerjahre/:jahr/ch-lohnausweis',()=>HttpResponse.json({
      items:[{kind:'Bruttolohn',amountChf:1234.56,amountEur:1234.56,exchangeRate:{mode:'amtlich',month:'2025-01',rate:1}}],
      nGre:{familienzulagenChf:125,familienzulagenImBruttolohn:false},
    })),
    http.get('*/v1/steuerjahre/:jahr/rente',()=>HttpResponse.json({jahresbetrag:{kind:'erfasst',value:5100}})),
    http.get('*/v1/steuerjahre/:jahr/arbeitsweg',()=>HttpResponse.json({inputs:{periodFrom:'12.03.2025',periodTo:'30.11.2025'}})),
    http.get('*/v1/steuerjahre/:jahr/kapital',()=>HttpResponse.json({inhaber:'gemeinsam',kapitalertraege:{kind:'erfasst',value:90}})),
    http.get('*/v1/steuerjahre/:jahr/vermietung',()=>HttpResponse.json({properties:[
      {id:'apartment',strasse:'Musterweg',mieteinnahmen:{kind:'erfasst',value:800}},{id:'empty',strasse:''},
    ]})))
  renderReceipts()
  fireEvent.click(await screen.findByTestId('review-evidence'))
  await screen.findByText(/Mieteinnahmen · Musterweg/)
  await screen.findByText(/Rentenbeleg 1 · 5.100/)
  await screen.findByText(/separat ausgewiesen/)
  expect(screen.getByText(/Kapitalerträge · Gemeinsam/)).toBeTruthy()
  expect(screen.getByText(/Betrag null/)).toBeTruthy()
  expect(screen.getAllByTestId('locate-'+doc.id+'-bruttolohn-total')).toHaveLength(1)
})
