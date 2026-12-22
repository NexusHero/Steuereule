// The Cockpit hero beyond the plain range: an even result, a result that may go either way, the line that
// says what the last change did (and can be dismissed), and the year filed through Mein ELSTER.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, fireEvent, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { CockpitSummaryDto } from '@steuereule/api-client'
import { server } from '../../../test/test-msw-server'
import { CockpitScreen, type CockpitScreenProps } from './CockpitScreen'
import { rememberOpenedArea, resetEffectMemory } from './effectMemory'
import { makeTestQueryClient, renderWithQuery } from '../../../test/test-render'

const YEAR = 2026
const SUMMARY: CockpitSummaryDto = { taxYear: YEAR, status: { kind: 'spanne', from: 49880, to: 50120, openItems: 0, conflicts: 0 }, openItems: 0, submission: null }
const ESTIMATE_URL = `*/v1/steuerjahre/${YEAR}/steuerschaetzung`

const serve = (summary: CockpitSummaryDto = SUMMARY) =>
  server.use(
    http.get(`*/v1/steuerjahre/${YEAR}/cockpit`, () => HttpResponse.json(summary)),
    http.get(ESTIMATE_URL, () => HttpResponse.json({ kind: 'offen', missing: [] })),
  )
const estimate = (result: { from: number; to: number }) => server.use(http.get(ESTIMATE_URL, () => HttpResponse.json({ kind: 'spanne', result, churchTaxOpen: false })))

function renderCockpit(props: Partial<CockpitScreenProps> = {}) {
  const queryClient = makeTestQueryClient()
  const view = renderWithQuery(<CockpitScreen taxYear={YEAR} onOpenInterview={() => {}} {...props} />, { client: queryClient })
  return { ...view, queryClient }
}

beforeEach(() => resetEffectMemory())
afterEach(() => resetEffectMemory())

describe('direct income entry before the basis interview', () => {
  const zero = { ...SUMMARY, status: { kind: 'bestimmt', value: 0 }, openItems: 4 } as const
  const capital = { kapitalertraege: { kind: 'erfasst', value: 8000 } }
  const rental = { properties: [{ id: 'one', mieteinnahmen: { kind: 'erfasst', value: 14400 } }] }

  it.each([
    ['kapital', capital, /Erfasste Kapitalerträge/, /8\.000,00/],
    ['vermietung', rental, /Kaltmiete vor Kosten/, /14\.400,00/],
  ] as const)('shows %s when there is no job or tile plan yet', async (route, data, label, amount) => {
    serve(zero)
    server.use(http.get(`*/v1/steuerjahre/${YEAR}/${route}`, () => HttpResponse.json(data)))
    renderCockpit()
    expect(await screen.findByText(label)).toBeTruthy()
    expect(screen.getByText(amount)).toBeTruthy()
    expect(screen.queryByTestId('cockpit-einkommen')).toBeNull()
  })

  it('does not present a failed asset read as zero', async () => {
    serve(zero)
    server.use(http.get(`*/v1/steuerjahre/${YEAR}/kapital`, () => HttpResponse.json({}, { status: 500 })))
    renderCockpit()
    expect(await screen.findByText(/Einige Bereiche konnten gerade nicht geladen werden/)).toBeTruthy()
    expect(screen.queryByTestId('cockpit-einkommen')).toBeNull()
  })

  it('keeps the guest preview local and never requests protected income, estimate or confirmation data', async () => {
    serve(zero)
    const read = vi.fn()
    server.use(
      http.get('*/v1/stammdaten', () => { read('master'); return HttpResponse.json({}, { status: 401 }) }),
      http.get(ESTIMATE_URL, () => { read('estimate'); return HttpResponse.json({}, { status: 401 }) }),
      http.get(`*/v1/steuerjahre/${YEAR}/bestaetigung`, () => { read('confirmation'); return HttpResponse.json({}, { status: 401 }) }),
      http.get(`*/v1/steuerjahre/${YEAR}/kapital`, () => { read('capital'); return HttpResponse.json(capital) }),
    )
    renderCockpit({ isSignedIn: false })
    await screen.findByTestId('cockpit-einkommen')
    await screen.findByTestId('cockpit-erstattung-mit-konto')
    expect(read).not.toHaveBeenCalled()
  })
})

describe('the hero result', () => {
  it.each([[390, 844, false], [844, 390, true], [820, 1180, false], [1024, 768, true], [1440, 900, true]] as const)(
    'preserves the real amount, year and calculation beside the navigation at %i × %i',
    async (width, height, split) => {
      Object.defineProperty(document.documentElement, 'clientWidth', { value: width, configurable: true })
      Object.defineProperty(document.documentElement, 'clientHeight', { value: height, configurable: true })
      window.dispatchEvent(new Event('resize'))
      try {
        serve()
        estimate({ from: 100000, to: 101000 })
        const receipts = vi.fn()
        renderCockpit({ onOpenReceipts: receipts })
        await screen.findByTestId('cockpit-horizon-refund')
        expect(Boolean(screen.queryByTestId('cockpit-beside'))).toBe(split)
        expect(screen.getByTestId('cockpit-erstattung-mitte').textContent).toContain('100.500')
        expect(screen.getByTestId('cockpit-year')).toBeTruthy()
        fireEvent.click(screen.getByRole('button', { name: 'Rechenweg' }))
        expect(screen.getByTestId('cockpit-rechenweg')).toBeTruthy()
        fireEvent.click(screen.getByTestId('cockpit-add-receipt'))
        expect(receipts).toHaveBeenCalledOnce()
      } finally {
        Reflect.deleteProperty(document.documentElement, 'clientWidth')
        Reflect.deleteProperty(document.documentElement, 'clientHeight')
        act(() => { window.dispatchEvent(new Event('resize')) })
      }
    },
  )
  it('keeps both directions in sight and opens the calculation without leaving the year', async () => {
    serve()
    estimate({ from: -36, to: 58 })
    renderCockpit()
    await screen.findByText('Beides ist möglich')
    expect(screen.getByTestId('cockpit-horizon-either')).toBeTruthy()
    expect(screen.queryByTestId('cockpit-erstattung-mitte')).toBeNull()
    const calculation = screen.getByRole('button', { name: 'Rechenweg' })
    fireEvent.click(calculation)
    expect(screen.getByTestId('cockpit-rechenweg').textContent).toMatch(/36.*Nachzahlung.*58.*Erstattung/)
    fireEvent.click(calculation)
    expect(screen.queryByTestId('cockpit-rechenweg')).toBeNull()
  })

  it('says "ausgeglichen" for exactly 0 €, neither refund nor back payment', async () => {
    serve()
    estimate({ from: 0, to: 0 })
    renderCockpit()
    expect(await screen.findByText('Voraussichtliches Ergebnis')).toBeTruthy()
    expect(screen.getByTestId('cockpit-horizon-even')).toBeTruthy()
    expect(screen.getByTestId('cockpit-ausgeglichen')).toBeTruthy()
  })

  it('gives both sides when the result may go either way', async () => {
    serve()
    estimate({ from: -150, to: 300 })
    renderCockpit()
    expect(await screen.findByText('Voraussichtliches Ergebnis')).toBeTruthy()
    expect(screen.getByTestId('cockpit-erstattung-betrag').textContent).toMatch(/150.*300/)
  })

  it('leads a range with its approximate middle and shows the range right under it', async () => {
    serve()
    estimate({ from: 856, to: 986 })
    renderCockpit()
    await screen.findByText('Voraussichtliche Erstattung')
    expect(screen.getByTestId('cockpit-erstattung-mitte').textContent).toMatch(/^ca\. 921\s*€$/)
    expect(screen.getByTestId('cockpit-erstattung-betrag').textContent).toMatch(/^856\s*–\s*986\s*€$/)
    expect(screen.getByTestId('cockpit-erstattung').textContent).toMatch(/Voraussichtliche Erstattung.*ca\. 921.*856.*986/)
  })

  it('leads a back-payment range with its middle as a plain amount', async () => {
    serve()
    estimate({ from: -300, to: -100 })
    renderCockpit()
    await screen.findByText('Voraussichtliche Nachzahlung')
    expect(screen.getByTestId('cockpit-horizon-backPayment')).toBeTruthy()
    expect(screen.getByTestId('cockpit-erstattung-mitte').textContent).toMatch(/^ca\. 200\s*€$/)
    expect(screen.getByTestId('cockpit-erstattung-betrag').textContent).toMatch(/^100\s*–\s*300\s*€$/)
  })

  // The Soli is computed to the cent (#634), so the bounds carry cents; a range is still shown in whole euros,
  // rounded outward, so it contains every value of the range computed.
  it('shows a range whose bounds carry cents in whole euros, rounded outward', async () => {
    serve()
    estimate({ from: 2037.07, to: 2186.79 })
    renderCockpit()
    await screen.findByText('Voraussichtliche Erstattung')
    expect(screen.getByTestId('cockpit-erstattung-betrag').textContent).toMatch(/^2\.037\s*–\s*2\.187\s*€$/)
    expect(screen.getByTestId('cockpit-erstattung-mitte').textContent).toMatch(/^ca\. 2\.112\s*€$/)
  })

  it('shows both sides of a range across zero in whole euros, rounded outward', async () => {
    serve()
    estimate({ from: -150.4, to: 300.2 })
    renderCockpit()
    await screen.findByText('Voraussichtliches Ergebnis')
    const text = screen.getByTestId('cockpit-erstattung-betrag').textContent ?? ''
    expect(text).toMatch(/151\s*€/)
    expect(text).toMatch(/301\s*€/)
    expect(text).not.toMatch(/,/)
  })

  it('names no middle when the result may go either way, nor for a point result', async () => {
    serve()
    estimate({ from: -150, to: 300 })
    renderCockpit()
    await screen.findByText('Voraussichtliches Ergebnis')
    expect(screen.queryByTestId('cockpit-erstattung-mitte')).toBeNull()
  })

  it('shows one figure for a point result', async () => {
    serve()
    estimate({ from: 500, to: 500 })
    renderCockpit()
    await screen.findByText('Voraussichtliche Erstattung')
    expect(screen.getByTestId('cockpit-erstattung-betrag').textContent).toMatch(/^500\s*€$/)
    expect(screen.queryByTestId('cockpit-erstattung-mitte')).toBeNull()
  })
})

describe('what the last change did', () => {
  it('names the area the user came from and what it did to the refund, and can be dismissed', async () => {
    serve()
    estimate({ from: 400, to: 500 })
    rememberOpenedArea(YEAR, 'einkuenfte' as never)
    const { queryClient } = renderCockpit()
    await screen.findByText('Voraussichtliche Erstattung')
    expect(screen.queryByTestId('cockpit-wirkung')).toBeNull()

    estimate({ from: 600, to: 700 })
    await queryClient.invalidateQueries()

    const line = await screen.findByTestId('cockpit-wirkung')
    expect(line.textContent).toContain('+200')
    expect(line.textContent).toContain('zu deinen Gunsten')
    fireEvent.click(line)
    await waitFor(() => expect(screen.queryByTestId('cockpit-wirkung')).toBeNull())
  })

  it('says it came from a loss, without an area when none was opened', async () => {
    serve()
    estimate({ from: 600, to: 700 })
    const { queryClient } = renderCockpit()
    await screen.findByText('Voraussichtliche Erstattung')

    estimate({ from: 100, to: 200 })
    await queryClient.invalidateQueries()

    const line = await screen.findByTestId('cockpit-wirkung')
    expect(line.textContent).toContain('Deine letzte Änderung:')
    expect(line.textContent).toContain('zu deinen Lasten')
  })
})

describe('the year filed through Mein ELSTER', () => {
  it('says so in one line', async () => {
    serve({ ...SUMMARY, filingPath: 'elster-ausfuellhilfe' } as CockpitSummaryDto)
    renderCockpit({ onOpenElsterHelp: vi.fn() })
    expect((await screen.findByTestId('cockpit-elster-hinweis')).textContent).toMatch(/ELSTER/)
  })

  it('shows no ELSTER hint for a year filed on paper', async () => {
    serve()
    renderCockpit({ onOpenElsterHelp: vi.fn() })
    await screen.findByText('Erfasstes Einkommen')
    expect(screen.queryByTestId('cockpit-elster-hinweis')).toBeNull()
  })
})
