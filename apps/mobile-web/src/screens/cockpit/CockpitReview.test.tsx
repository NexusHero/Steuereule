import { getReceiptControllerListQueryKey } from '@steuereule/api-client'
import { describe, expect, it, vi } from 'vitest'
import { act, screen, fireEvent, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { CockpitScreen } from './CockpitScreen'

const year = 2025
const api = '*/v1/steuerjahre/2025/'
const get = (path: string, value: object) => http.get(api + path, () => HttpResponse.json(value, { headers: { 'x-case-revision': 'v1' } }))
const estimate = { kind: 'spanne', result: { from: 426, to: 497 } }
const setup = (extra: Parameters<typeof server.use>, swiss = false) => {
  const sources = vi.fn()
  server.use(
    ...extra,
    get('cockpit', { taxYear: year, status: { kind: 'bestimmt', value: 52000 }, openItems: 0, submission: null }),
    get('steuerschaetzung', estimate),
    get('interview', { answers: { job: 'Angestellt', ausland: swiss ? 'Ja, in die Schweiz' : 'Nein', kinder: 'Nein', familienstand: 'Ledig' }, nextStep: { kind: 'done' }, openItems: 0 }),
  )
  const { client } = renderWithQuery(<CockpitScreen taxYear={year} onOpenReceipts={sources} onOpenSubmission={() => {}} />)
  return Object.assign(sources, { client })
}

describe('Cockpit review and preview', () => {
  it('lets the user review a saved calendar difference, leave it open and return without silently replacing a day', async () => {
    const row = { job: 1, country: 'DE', kind: 'office', returned: true, night: false, origin: 'ics', separate: false }
    const saved = vi.fn()
    const sources = setup([
      get('arbeitsweg', { inputs: { travelDays: 1, oneWayKm: 35, workdays: [1,2,3,4,5] } }),
      get('entwurf/calendar', { revision: 1, payload: { days: ['2025-01-02','2025-01-03'].map(date => ({...row,date})), applied: null } }),
      http.put(api + 'arbeitsweg', () => { saved(); return HttpResponse.json({}) }),
    ])
    const review = await screen.findByTestId('cockpit-review-now')
    expect(screen.getByText(/1 Tag Unterschied/)).toBeTruthy()
    fireEvent.click(review)
    expect(screen.getByTestId('cockpit-review-editor').textContent).toMatch(/1 Fahrtag.*2 Fahrtage/)
    fireEvent.click(screen.getByTestId('cockpit-review-later'))
    fireEvent.click(screen.getByTestId('cockpit-read'))
    expect(screen.getByTestId('cockpit-reading').textContent).toContain('1 Fahrtag')
    fireEvent.click(screen.getByTestId('cockpit-sources'))
    expect(sources).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByTestId('review-days-A-1'))
    expect(screen.getByTestId('cockpit-review-editor')).toBeTruthy()
    expect(saved).not.toHaveBeenCalled()
  })

  it('previews without a write, confirms the exact selection and only undoes its own revision', async () => {
    const saved: unknown[] = []
    let current = 195
    const reply = (data: object) => HttpResponse.json(data, { headers: { 'x-case-revision': 'v' + (saved.length + 1) } })
    const data = () => ({ inputs: { workdays: [1, 2, 3, 4, 5], travelDays: current, oneWayKm: 35, homeOfficeDays: 12 } })
    setup([
      http.get(api + 'arbeitsweg', () => reply(data())),
      get('entwurf/calendar', { revision: 1, payload: null }),
      get('steuerschaetzung', { ...estimate, churchTaxOpen: true }),
      http.post(api + 'steuerschaetzung/vorschau', () => reply({ kind: 'spanne', churchTaxOpen: true, result: { from: 482, to: 553 } })),
      http.put(api + 'arbeitsweg', async ({ request }) => {
        const input = await request.json() as { travelDays: number }
        saved.push([request.headers.get('x-case-revision'), input])
        current = input.travelDays
        return reply(data())
      }),
    ])
    fireEvent.click(await screen.findByTestId('cockpit-read'))
    fireEvent.click(await screen.findByTestId('review-days-A-1'))
    fireEvent.click(screen.getByTestId('review-custom'))
    const field = screen.getByTestId('review-number')
    fireEvent.change(field, { target: { value: '210.7' } })
    expect(screen.queryByTestId('review-impact')).toBeNull()
    fireEvent.change(field, { target: { value: '210' } })
    expect((await screen.findByTestId('review-impact')).textContent).toMatch(/482.*553/)
    expect(screen.getAllByText('Kirchensteuer noch nicht eingerechnet')).toHaveLength(1)
    expect(saved).toEqual([])
    fireEvent.click(screen.getByTestId('review-accept'))
    fireEvent.click(await screen.findByTestId('review-undo'))
    await waitFor(() => expect(saved).toEqual([
      ['v1', expect.objectContaining({ travelDays: 210, homeOfficeDays: 12 })],
      ['v2', expect.objectContaining({ travelDays: 195, homeOfficeDays: 12 })],
    ]))
  })

  it('keeps an unanswered allowance open and submits a deliberate no for the correct person', async () => {
    const saved = vi.fn()
    const nGre = { familienzulagenChf: 2400, familienzulagenImBruttolohn: null }
    setup([
      get('ch-lohnausweis', { fields: [{ id: 'bruttolohn', digit: '8', kind: 'erfasst', value: 90000 }], nGre }),
      http.post(api + 'steuerschaetzung/vorschau', () => HttpResponse.json({ kind: 'offen' }, { headers: { 'x-case-revision': 'v1' } })),
      http.put(api + 'ch-lohnausweis/n-gre', async ({ request }) => {
        saved(new URL(request.url).searchParams.get('person'), await request.json())
        return HttpResponse.json({})
      }),
    ], true)
    fireEvent.click(await screen.findByTestId('cockpit-review-now'))
    expect(screen.getByTestId('cockpit-review-editor').textContent).toMatch(/2.400.*CHF/)
    expect(saved).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByTestId('review-extra'))
    await screen.findByTestId('review-impact')
    fireEvent.click(screen.getByTestId('review-accept'))
    await waitFor(() => expect(saved).toHaveBeenCalledWith('A', { familienzulagenImBruttolohn: false }))
  })

  it('recomputes a draft against a new assessment revision without changing what was entered', async () => {
    let version = 1
    const reply = (amount: number) => HttpResponse.json({ kind: 'spanne', result: { from: amount, to: amount } },
      { headers: { 'x-case-revision': 'v' + version } })
    const { client } = setup([
      get('vermietung', { properties: [{ id: 'one', mieteinnahmen: { kind: 'erfasst', value: 14400 } }], status: { kind: 'bestimmt' } }),
      http.get(api + 'steuerschaetzung', () => reply(version * 100)),
      http.post(api + 'steuerschaetzung/vorschau', () => reply(version * 110)),
    ])
    fireEvent.click(await screen.findByTestId('cockpit-read'))
    fireEvent.click(await screen.findByTestId('review-rent-one'))
    fireEvent.change(await screen.findByTestId('review-rent'), { target: { value: '13100' } })
    expect((await screen.findByTestId('review-impact')).textContent).toContain('110')
    version++
    await act(async () => { await client.invalidateQueries({ queryKey: ['/v1/steuerjahre/2025/steuerschaetzung'] }) })
    await waitFor(() => expect(screen.getByTestId('review-impact').textContent).toContain('220'))
    expect((screen.getByTestId('review-rent') as HTMLInputElement).value).toBe('13100')
  })

  it('converts rent only for the months selected, leaves cents intact, and keeps a later change on undo', async () => {
    const saved: unknown[] = []
    const properties = [{ id: 'one', mieteinnahmen: { kind: 'erfasst', value: 14400 } }]
    const preview = vi.fn()
    setup([
      http.get(api + 'vermietung', () => HttpResponse.json({ properties, status: { kind: 'bestimmt' } }, { headers: { 'x-case-revision': saved.length ? 'later-edit' : 'v1' } })),
      http.post(api + 'steuerschaetzung/vorschau', async ({ request }) => {
        preview(await request.json())
        return HttpResponse.json({ kind: 'spanne', result: { from: -36, to: 58 } }, { headers: { 'x-case-revision': 'v1' } })
      }),
      http.put(api + 'vermietung/objekte/one/mieteinnahmen', async ({ request }) => {
        saved.push(await request.json())
        return HttpResponse.json({}, { headers: { 'x-case-revision': 'v2' } })
      }),
    ])
    fireEvent.click(await screen.findByTestId('cockpit-read'))
    fireEvent.click(await screen.findByTestId('review-rent-one'))
    fireEvent.click(await screen.findByTestId('review-monthly'))
    const field = screen.getByTestId('review-rent')
    fireEvent.change(field, { target: { value: '800,99' } })
    fireEvent.change(screen.getByTestId('review-months'), { target: { value: '8' } })
    expect(screen.getByTestId('review-invalid')).toBeTruthy()
    fireEvent.change(field, { target: { value: '800,25' } })
    expect((await screen.findByTestId('review-impact')).textContent).toMatch(/36.*Nachzahlung.*58.*Erstattung/)
    expect(preview).toHaveBeenCalledWith({ person: 'A', propertyId: 'one', annualRent: 6402 })
    fireEvent.click(screen.getByTestId('review-accept'))
    fireEvent.click(await screen.findByTestId('review-undo'))
    await screen.findByText(/Der Stand hat sich geändert/)
    expect(saved).toEqual([{ kind: 'erfasst', value: 6402 }])
  })

  it('lets the reader reopen a real gross wage and continue to the print checks', async () => {
    const open = vi.fn()
    const print = vi.fn()
    const captured = { kind: 'erfasst', value: 52000.25 }
    server.use(
      get('cockpit', { taxYear: year, status: { kind: 'bestimmt', value: 52000.25 }, openItems: 0, submission: null }),
      get('steuerschaetzung', estimate),
      get('interview', { answers: { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein' }, nextStep: { kind: 'done' }, openItems: 0 }),
      get('lstb', { bruttoarbeitslohn: captured, lohnsteuer: captured, sozialversicherung: captured }),
    )
    renderWithQuery(<CockpitScreen taxYear={year} onOpenTile={open} onOpenSubmission={print} />)
    const overview = await screen.findByTestId('summary-lstb-A')
    expect(overview.textContent).toContain('52.000,25')
    fireEvent.click(overview)
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'lstb' }), true)
    open.mockClear()
    fireEvent.click(await screen.findByTestId('cockpit-read'))
    const salary = await screen.findByTestId('review-lstb-A')
    expect(salary.textContent).toMatch(/52.000,25/)
    fireEvent.click(salary)
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'lstb' }), true)
    fireEvent.click(screen.getByTestId('cockpit-reading-print'))
    expect(print).toHaveBeenCalledWith(year)
  })

  it('puts the reading path before secondary details and offers the opposite colour mode', async () => {
    setup([])
    const read = await screen.findByTestId('cockpit-read')
    const income = await screen.findByTestId('cockpit-einkommen')
    expect(read.compareDocumentPosition(income) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('cockpit-theme').getAttribute('aria-label')).toBe('Dunkler Modus')
  })

  it('only offers linked evidence for this person and this rental property', async () => {
    const link = { screen: 'vermietung', field: 'mieteinnahmen', instance: 'one', confirmed: true, receiptId: 'original' }
    setup([
      get('vermietung', { properties: [{ id: 'one', mieteinnahmen: { kind: 'erfasst', value: 14400 } }], status: { kind: 'bestimmt' } }),
      get('bestaetigung', { annexes: [], tasks: [], receiptLinks: [
        link, { ...link, instance: 'two', receiptId: 'other' }, { ...link, person: 'B', receiptId: 'partner' }, link,
      ] }),
    ])
    fireEvent.click(await screen.findByTestId('cockpit-read'))
    fireEvent.click(await screen.findByTestId('review-rent-one'))
    expect(await screen.findAllByTestId('review-evidence')).toHaveLength(1)
  })

  it.each([['familienzulagenChf', '2400.01'], ['bruttolohn-total', '79999.99']])('flags a mismatched %s in the scan, independently of inclusion', async (field, value) => {
    const gross = { id: 'bruttolohn-total', kind: 'erfasst', value: 80000 }
    const { client } = setup([
      get('ch-lohnausweis', { fields: [gross], nGre: { familienzulagenChf: 2400, familienzulagenImBruttolohn: true } }),
      http.get('*/v1/belege/prueffelder/2025', () => HttpResponse.json([{ id: 'scan', pendingFields: [
        { screen: 'chLohnausweis', field, value, taxYear: year, person: 'A', instance: null },
      ], hasFile: true }])),
    ], true)
    fireEvent.click(await screen.findByTestId('cockpit-review-now'))
    expect(await screen.findByTestId('review-scan-warning')).toBeTruthy()
    fireEvent.click(screen.getByTestId('review-included'))
    fireEvent.click(screen.getByTestId('review-accept'))
    await screen.findByText('Bisherige Angabe bestätigt')
    fireEvent.click(screen.getByText('Zum Cockpit'))
    expect(screen.queryByTestId('cockpit-review-now')).toBeNull()
    gross.value += 1
    await act(async () => { await client.invalidateQueries() })
    expect(await screen.findByTestId('cockpit-review-now')).toBeTruthy()
  })

  it('preserves the monthly draft through rotation and a background evidence check', async () => {
    const { client } = setup([get('vermietung', { properties: [{ id: 'one', mieteinnahmen: { kind: 'erfasst', value: 14400 } }], status: { kind: 'bestimmt' } })])
    fireEvent.click(await screen.findByTestId('cockpit-read'))
    fireEvent.click(await screen.findByTestId('review-rent-one'))
    fireEvent.click(await screen.findByTestId('review-monthly'))
    const field = screen.getByTestId('review-rent') as HTMLInputElement
    fireEvent.change(field, { target: { value: '800,25' } })
    let finish!: () => void
    const pause = new Promise<void>(resolve => { finish = resolve })
    server.use(http.get('*/v1/belege/prueffelder/2025', async () => { await pause; return HttpResponse.json([]) }))
    try {
      Object.defineProperty(document.documentElement, 'clientWidth', { value: 1440, configurable: true })
      act(() => { window.dispatchEvent(new Event('resize')) })
      await screen.findByTestId('cockpit-beside')
      expect(screen.getByTestId('review-rent')).toBe(field)
      void client.invalidateQueries({ queryKey: getReceiptControllerListQueryKey() })
      await screen.findByTestId('review-refreshing')
      expect(screen.getByTestId('review-rent')).toBe(field)
      expect(field.value).toBe('800,25')
    } finally {
      finish()
      Reflect.deleteProperty(document.documentElement, 'clientWidth')
      act(() => { window.dispatchEvent(new Event('resize')) })
    }
    await waitFor(() => expect(screen.queryByTestId('review-refreshing')).toBeNull())
    expect(screen.getByTestId('review-rent')).toBe(field)
  })

  it('leaves a contradictory Swiss payslip open and never proposes the opposite assignment', async () => {
    const preview = vi.fn()
    const field = { screen: 'chLohnausweis', field: 'familienzulagenImBruttolohn', value: 'true', taxYear: year, person: 'A', instance: null }
    setup([
      get('ch-lohnausweis', { fields: [], nGre: { familienzulagenChf: 2400, familienzulagenImBruttolohn: null } }),
      http.get('*/v1/belege/prueffelder/2025', () => HttpResponse.json([{ id: 'pay', filledFields: [field], hasFile: true }])),
      http.post(api + 'steuerschaetzung/vorschau', () => { preview(); return HttpResponse.json({ kind: 'offen' }) }),
    ], true)
    fireEvent.click(await screen.findByTestId('cockpit-review-now'))
    fireEvent.click(await screen.findByTestId('review-extra'))
    await screen.findByTestId('review-conflict')
    expect(screen.queryByTestId('review-accept')).toBeNull()
    expect(preview).not.toHaveBeenCalled()
  })

  it('flags a stored rental disagreement but lets the owner verify an annual correction', async () => {
    const field = { screen: 'vermietung', field: 'mieteinnahmen', value: '1200', taxYear: year, person: 'A', instance: 'one' }
    setup([
      get('vermietung', { properties: [{ id: 'one', mieteinnahmen: { kind: 'erfasst', value: 14400 } }], status: { kind: 'bestimmt' } }),
      http.get('*/v1/belege/prueffelder/2025', () => HttpResponse.json([{ id: 'contract', pendingFields: [field], hasFile: true }])),
      http.post(api + 'steuerschaetzung/vorschau', () => HttpResponse.json(estimate, { headers: { 'x-case-revision': 'v1' } })),
    ])
    fireEvent.click(await screen.findByTestId('cockpit-review-now'))
    fireEvent.change(await screen.findByTestId('review-rent'), { target: { value: '10800' } })
    expect(await screen.findByTestId('review-rent-warning')).toBeTruthy()
    expect(await screen.findByTestId('review-impact')).toBeTruthy()
    expect(screen.getByTestId('review-accept').hasAttribute('disabled')).toBe(false)
  })

  it('asks again if another conflicting receipt arrives after confirming the annual rent', async () => {
    const field = { screen: 'vermietung', field: 'mieteinnahmen', value: '1200', taxYear: year, person: 'A', instance: 'one' }
    const items = [{ id: 'initial', pendingFields: [{ ...field, actionId: 'old' }], hasFile: true }]
    const { client } = setup([
      get('vermietung', { properties: [{ id: 'one', mieteinnahmen: { kind: 'erfasst', value: 14400 } }], status: { kind: 'bestimmt' } }),
      http.get('*/v1/belege/prueffelder/2025', () => HttpResponse.json(items)),
    ])
    fireEvent.click(await screen.findByTestId('cockpit-review-now'))
    fireEvent.click(await screen.findByTestId('review-accept'))
    await screen.findByText('Bisherige Angabe bestätigt')
    fireEvent.click(screen.getByText('Zum Cockpit'))
    expect(screen.queryByTestId('cockpit-review-now')).toBeNull()
    items.push({ id: 'late', pendingFields: [{ ...field, actionId: 'new' }], hasFile: true })
    await act(async () => { await client.invalidateQueries({ queryKey: getReceiptControllerListQueryKey() }) })
    expect(await screen.findByTestId('cockpit-review-now')).toBeTruthy()
  })

  it.each([
    [null, 'bleibt offen'], [true, 'im Bruttolohn enthalten'], [false, 'kommt zum Bruttolohn hinzu'],
  ] as const)('reads the actual Swiss allowance answer (%s) apart from the gross wage', async (answer, line) => {
    setup([get('ch-lohnausweis', {
      fields: [{ id: 'bruttolohn-total', kind: 'erfasst', value: 36000 }],
      nGre: { familienzulagenChf: 2400, familienzulagenImBruttolohn: answer },
    })], true)
    if (answer === null) await screen.findByTestId('cockpit-review-now')
    fireEvent.click(await screen.findByTestId('cockpit-read'))
    expect((await screen.findByTestId('review-allowance-A')).textContent).toContain(line)
    expect(screen.getByTestId('review-ch-A').textContent).toMatch(/36.000.*CHF/)
    fireEvent.click(screen.getByTestId('review-allowance-A'))
    expect(screen.getByTestId('cockpit-review-editor').textContent).toContain('2.400')
  })

  it('keeps rent, expenses, interest and capital income separate, including an unresolved second property', async () => {
    const captured = (value: number) => ({ kind: 'erfasst', value })
    setup([
      get('vermietung', { properties: [
        { id: 'one', strasse: 'Testweg', hausnummer: '7', mieteinnahmen: captured(14400), werbungskosten: captured(620), schuldzinsen: '310' },
        { id: 'two', mieteinnahmen: { kind: 'unklar' }, schuldzinsen: null },
      ], status: { kind: 'offen' } }),
      get('kapital', { kapitalertraege: captured(8000), status: { kind: 'bestimmt' } }),
    ])
    await screen.findByTestId('cockpit-review-now')
    fireEvent.click(screen.getByTestId('cockpit-read'))
    expect((await screen.findByTestId('review-rent-one')).textContent).toMatch(/Testweg 7.*14.400/)
    expect(screen.getByTestId('review-cost-rent-one').textContent).toMatch(/620.*Werbungskosten/)
    expect(screen.getByTestId('review-interest-rent-one').textContent).toMatch(/310.*Schuldzinsen/)
    expect(screen.getByTestId('review-rent-two').textContent).toContain('Die Jahreskaltmiete ist Unklar.')
    expect(screen.queryByTestId('review-interest-rent-two')).toBeNull()
    expect((await screen.findByTestId('review-kapital-A')).textContent).toContain('8.000')
  })

  it('distinguishes tax due from withheld tax and shows range, zero and prepayments', async () => {
    setup([get('steuerschaetzung', {
      kind: 'spanne', result: { from: -45, to: -35 }, taxableIncome: { from: 36000, to: 36500 }, incomeTax: { from: 4800, to: 4800 },
      solidaritaetszuschlag: { from: 0, to: 0 }, anrechnung: 4250, prepayments: 550,
      churchTax: { kind: 'spanne', due: { from: 380, to: 390 }, withheld: 345 },
    })])
    fireEvent.click(await screen.findByRole('button', { name: 'Rechenweg' }))
    const text = (await screen.findByTestId('cockpit-rechenweg')).textContent
    expect(text).toMatch(/36.000.*36.500.*4.800.*0.*Kirchensteuer.*380.*390.*Einbehaltene Kirchensteuer.*345/)
    expect(text).toMatch(/Angerechnete Steuer.*4.250.*Vorauszahlungen.*550.*Nachzahlung.*35.*45/)
  })

  it('retries a missing preview revision without saving and keeps the two-cent difference visible', async () => {
    const saved = vi.fn()
    let attempts = 0
    setup([
      get('steuerschaetzung', { kind: 'spanne', result: { from: 100.51, to: 100.51 } }),
      get('arbeitsweg', { inputs: { workdays: [1, 2, 3, 4, 5], travelDays: 210, oneWayKm: 35 } }),
      http.post(api + 'steuerschaetzung/vorschau', () => HttpResponse.json(
        { kind: 'spanne', result: { from: 100.49, to: 100.49 } },
        { headers: ++attempts === 1 ? {} : { 'x-case-revision': 'v1' } },
      )),
      http.put(api + 'arbeitsweg', () => { saved(); return HttpResponse.json({}) }),
    ])
    fireEvent.click(await screen.findByTestId('cockpit-read'))
    fireEvent.click(await screen.findByTestId('review-days-A-1'))
    fireEvent.click(await screen.findByTestId('review-custom'))
    fireEvent.change(screen.getByTestId('review-number'), { target: { value: '195' } })
    const retry = await screen.findByText('Erneut versuchen')
    expect(screen.queryByTestId('review-accept')).toBeNull()
    fireEvent.click(retry)
    expect((await screen.findByTestId('review-impact')).textContent).toMatch(/0,02.*zu deinen Lasten/)
    expect(saved).not.toHaveBeenCalled()
  })

  it('keeps the first route open and associates calendar dates only with the second job', async () => {
    const day = { date: '2025-09-10', job: 2, country: 'DE', kind: 'office', returned: true, night: false, origin: 'ics', separate: false }
    setup([
      get('arbeitsweg', { inputs: { workdays: [1,2,3,4,5], periodTo: '31.08.2025', secondFrom: '01.09.2025', secondOneWayKm: 70, secondTravelDays: 2 } }),
      get('entwurf/calendar', { revision: 1, payload: { days: [day], applied: null } }),
    ])
    fireEvent.click(await screen.findByTestId('cockpit-review-later'))
    expect((await screen.findByTestId('summary-days-A-1')).textContent).toContain('Noch offen')
    fireEvent.click(screen.getByTestId('cockpit-read'))
    expect(screen.getByTestId('review-days-A-1').textContent).toContain('noch offen')
    fireEvent.click(screen.getByTestId('review-days-A-1'))
    expect(screen.queryByText('Tagesliste')).toBeNull()
    expect(screen.getByTestId('cockpit-review-editor').textContent).not.toContain('10.09.2025')
    fireEvent.click(screen.getByText('Zum Cockpit'))
    fireEvent.click(screen.getByTestId('cockpit-read'))
    const second = screen.getByTestId('review-days-A-2')
    expect(second.textContent).toMatch(/2 Fahrtage.*70.*km/)
    fireEvent.click(second)
    fireEvent.click(screen.getByText('Tagesliste'))
    expect(screen.getByTestId('cockpit-review-editor').textContent).toContain('10.09.2025')
  })

  it('keeps a failed inbox visible and withholds the Swiss choice until the retry succeeds', async () => {
    let unavailable = true
    setup([
      get('ch-lohnausweis', { fields: [], nGre: { familienzulagenChf: 2400, familienzulagenImBruttolohn: null } }),
      http.get('*/v1/belege/prueffelder/2025', () => unavailable ? HttpResponse.json({}, { status: 503 }) :
        HttpResponse.json([])),
    ], true)
    fireEvent.click(await screen.findByTestId('cockpit-review-now'))
    const retry = await screen.findByText('Erneut versuchen')
    expect(screen.queryByTestId('review-included')).toBeNull()
    unavailable = false
    fireEvent.click(retry)
    expect(await screen.findByTestId('review-included')).toBeTruthy()
  })
})
