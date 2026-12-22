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
    fireEvent.click(await screen.findByTestId('cockpit-review-now'))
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
      http.post(api + 'steuerschaetzung/vorschau', () => reply({ kind: 'spanne', result: { from: 482, to: 553 } })),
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

  it('leaves a contradictory Swiss payslip open and never proposes the opposite assignment', async () => {
    const preview = vi.fn()
    const field = { screen: 'chLohnausweis', field: 'familienzulagenImBruttolohn', value: 'true', taxYear: year, person: 'A', instance: null }
    setup([
      get('ch-lohnausweis', { fields: [], nGre: { familienzulagenChf: 2400, familienzulagenImBruttolohn: null } }),
      http.get('*/v1/belege', () => HttpResponse.json({ items: [{ id: 'pay', filledFields: [field], hasFile: true }], nextCursor: null, counts: { total: 1, open: 0, unassigned: 0, folders: {}, proposals: [] } })),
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
      http.get('*/v1/belege', () => HttpResponse.json({ items: [{ id: 'contract', pendingFields: [field], hasFile: true }], nextCursor: null, counts: { total: 1, open: 0, unassigned: 0, folders: {}, proposals: [] } })),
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
      http.get('*/v1/belege', () => HttpResponse.json({ items, nextCursor: null, counts: { total: items.length, open: 0, unassigned: 0, folders: {}, proposals: [] } })),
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
})
