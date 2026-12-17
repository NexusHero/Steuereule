// ADR-0126 — the analyses' other states: a Bescheid year whose values are missing, no Bescheid at all, a
// splitting range, one person picked, a single person, the data table of every analysis and the desktop layout.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { YearAnalysisDto, YearHistoryResponseDto } from '@steuereule/api-client'
import { renderWithQuery } from '../../../test/test-render'
import { server } from '../../../test/test-msw-server'
import { HISTORY_WITH_TRENDS, TRENDS } from '../../../test/test-history-trends-fixture'
import { HistoryDevelopmentScreen } from './HistoryDevelopmentScreen'

const plain = (s: string | null) => (s ?? '').replace(/[  ]/g, ' ')
const text = (id: string) => plain(screen.getByTestId(id).textContent)
const BASE = TRENDS.analysis[0]!

function withAnalysis(analysis: YearAnalysisDto[], extra: Partial<YearHistoryResponseDto['trends']> = {}): YearHistoryResponseDto {
  return { ...HISTORY_WITH_TRENDS, trends: { ...TRENDS, ...extra, analysis } }
}

function setWidth(width: number) {
  Object.defineProperty(document.documentElement, 'clientWidth', { value: width, configurable: true })
  window.dispatchEvent(new Event('resize'))
}

async function open(chip: string, response: YearHistoryResponseDto, year = 2024) {
  server.use(http.get('*/v1/verlauf', () => HttpResponse.json(response)))
  renderWithQuery(<HistoryDevelopmentScreen isGuest={false} openYear={2025} onBack={vi.fn()} onOpenYearDetail={vi.fn()} onOpenDrafts={vi.fn()} />, { language: 'de' })
  fireEvent.click(await screen.findByTestId(`verlauf-auswertung-${chip}`))
  fireEvent.click(screen.getByTestId(`verlauf-diagramm-jahr-${year}`))
}

const tableRows = () => {
  fireEvent.click(screen.getByTestId('verlauf-datentabelle-umschalten'))
  return within(screen.getByTestId('verlauf-datentabelle'))
    .getAllByRole('row')
    .map((r) => plain(r.textContent))
}

beforeEach(() => setWidth(0))

describe('HistoryAnalysisPanel — a Bescheid year without the values', () => {
  const EMPTY = withAnalysis([{ year: 2024, realNet: [], extraThousand: [], waterfall: null, waterfallMissing: 'zweiErklaerungen', exchangeRate: [], perHour: null }], {
    couples: { points: [], unavailable: [] },
  })
  it.each([
    ['nettoReal', 'Für 2024 gibt es noch keinen Verbraucherpreisindex.'],
    ['tausend', 'Ohne Lohn in diesem Jahr lässt sich das nicht rechnen.'],
    ['gesenkt', 'Bei zwei Einzelerklärungen gibt es dafür keinen gemeinsamen Wert.'],
    ['splitting', 'Für dieses Jahr gibt es keinen Vergleich.'],
    ['wechselkurs', 'Ohne Lohn in Franken in diesem und im Vorjahr lässt sich das nicht rechnen.'],
    ['proStunde', 'Bei zwei Einzelerklärungen gibt es keine gemeinsame Ersparnis pro Stunde.'],
  ])('%s says why it has no value, and the owl too', async (chip, detail) => {
    await open(chip, EMPTY)
    expect(text('verlauf-auswertung-detail')).toContain(detail)
    const owl = text('verlauf-eule')
    expect(chip === 'proStunde' ? owl.includes('habe ich noch keine Zeit gemessen') : owl.includes('fehlt mir dafür noch eine Angabe')).toBe(true)
    expect(tableRows()).toContainEqual(expect.stringMatching(/^2024–/))
  })

  it('says the analyses wait for a Bescheid when there is none', async () => {
    await open('gesenkt', withAnalysis([]))
    expect(text('verlauf-eule')).toContain('Sobald ein Bescheid da ist, rechne ich das hier aus.')
  })
})

describe('HistoryAnalysisPanel — why a waterfall is missing, and what a figure rests on', () => {
  const without = (waterfallMissing: 'tarifWeichtAb' | 'ohneWerte') => withAnalysis([{ ...BASE, waterfall: null, waterfallMissing, perHour: null }])

  it('says the tariff does not give the assessed tax, for the waterfall and the saving per hour', async () => {
    await open('gesenkt', without('tarifWeichtAb'))
    expect(text('verlauf-auswertung-detail')).toContain('Die festgesetzte Steuer ergibt sich in diesem Jahr nicht allein aus dem Tarif')
    fireEvent.click(screen.getByTestId('verlauf-auswertung-proStunde'))
    expect(text('verlauf-auswertung-detail')).toContain('Ohne die Aufteilung der Steuer gibt es keine Ersparnis pro Stunde.')
  })

  it('says the Bescheid lacks the values', async () => {
    await open('gesenkt', without('ohneWerte'))
    expect(text('verlauf-auswertung-detail')).toContain('Im Bescheid fehlen das zu versteuernde Einkommen oder die festgesetzte Steuer.')
  })

  it('says when the contributions are the average rate, and not when the ceilings were used', async () => {
    await open('tausend', HISTORY_WITH_TRENDS)
    expect(text('verlauf-auswertung-detail')).not.toContain('Durchschnittssatz')
    fireEvent.click(screen.getByTestId('verlauf-person-B'))
    expect(text('verlauf-auswertung-detail')).toContain('Sozialabgaben mit deinem Durchschnittssatz gerechnet')
  })

  it('distinguishes missing assessment data from a measured saving per hour', async () => {
    await open('proStunde', without('ohneWerte'))
    expect(text('verlauf-auswertung-detail')).toContain('Ohne sie gibt es keine Ersparnis pro Stunde')
  })
  it('includes the surcharge in the extra salary and shows the measured return on time', async () => {
    const extraThousand = BASE.extraThousand.map(p => ({ ...p, result: { ...p.result, soliEur: 15, netEur: p.result.netEur - 15 } }))
    await open('tausend', withAnalysis([{ ...BASE, extraThousand, perHour: { savingEur: 1800, activeMinutes: 120, perHourEur: 900 } }]))
    expect(text('verlauf-auswertung-detail')).toContain('15')
    fireEvent.click(screen.getByTestId('verlauf-auswertung-proStunde'))
    expect(text('verlauf-eule')).toContain('900')
    expect(tableRows()).toContainEqual(expect.stringContaining('900'))
  })

  it('keeps all reduction categories distinct on the waterfall', async () => {
    const steps = (['pauschbetrag', 'aussergewoehnlich', 'splitting'] as const).map(key => ({ key, amountEur: 120, source: 'bescheid' as const }))
    await open('gesenkt', withAnalysis([{ ...BASE, waterfall: { ...BASE.waterfall!, steps } }]))
    for (const { key } of steps) expect(text('verlauf-wasserfall-' + key)).toContain('120')
  })

  it('names the other Sonderausgaben as a step of their own', async () => {
    const waterfall = { ...BASE.waterfall!, steps: [...BASE.waterfall!.steps, { key: 'sonderausgaben' as const, amountEur: 90, source: 'bescheid' as const }] }
    await open('gesenkt', withAnalysis([{ ...BASE, waterfall }]))
    expect(text('verlauf-wasserfall-sonderausgaben')).toContain('Übrige Sonderausgaben')
    expect(text('verlauf-wasserfall-vorsorge')).toContain('Vorsorge')
  })
})

describe('HistoryAnalysisPanel — the data table of each analysis', () => {
  it.each([
    ['nettoReal', /^2024.*€.*74\.100 €$/],
    ['tausend', /^2024324 €205 €471 €$/],
    ['splitting', /^2024−120 €$/],
    ['wechselkurs', /^20240,9622 → 0,9365\+830 €$/],
    ['proStunde', /^20241\.800 €0–$/],
  ])('%s lists 2024', async (chip, row) => {
    await open(chip, HISTORY_WITH_TRENDS)
    expect(tableRows()).toContainEqual(expect.stringMatching(row))
  })
})

describe('HistoryAnalysisPanel — splitting and the person', () => {
  it('shows a range and the joint advantage for a year filed together', async () => {
    const response = withAnalysis([{ ...BASE, year: 2023 }, BASE])
    await open('splitting', response, 2023)
    expect(text('verlauf-auswertung-summe')).toContain('940')
    expect(text('verlauf-auswertung-detail')).toContain('Gerechnet mit Annahmen, deshalb ungefähr.')
    expect(tableRows()).toContainEqual(expect.stringMatching(/^2023.*940.*1\.180/))
  })

  it('says when joint and single came to the same, and with an exact advantage filed together', async () => {
    const couples = { points: [{ year: 2024, filedAs: 'zusammen' as const, approximate: false, advantage: { kind: 'exact' as const, value: 0 }, better: 'gleich' as const }], unavailable: [] }
    await open('splitting', withAnalysis([BASE], { couples }))
    expect(text('verlauf-eule')).toContain('2024 kam zusammen und einzeln auf dasselbe.')
  })

  it('says a joint year was cheaper together', async () => {
    const couples = { points: [{ year: 2024, filedAs: 'zusammen' as const, approximate: false, advantage: { kind: 'exact' as const, value: 640 }, better: 'zusammen' as const }], unavailable: [] }
    await open('splitting', withAnalysis([BASE], { couples }))
    expect(text('verlauf-eule')).toContain('2024 war zusammen um 640 € günstiger als einzeln.')
  })

  it('names the person picked for a per-person analysis and the household for a household one', async () => {
    await open('nettoReal', HISTORY_WITH_TRENDS)
    fireEvent.click(screen.getByTestId('verlauf-person-B'))
    expect(text('verlauf-karte-titel')).toBe('Netto in heutigen Preisen · Person B')
    expect(text('verlauf-auswertung-summe')).toContain('30.000 €')
    fireEvent.click(screen.getByTestId('verlauf-auswertung-gesenkt'))
    expect(screen.getByTestId('verlauf-hinweis-haushalt')).toBeTruthy()
  })

  it('says the measured time is too short for a value', async () => {
    await open('proStunde', withAnalysis([{ ...BASE, perHour: { activeMinutes: 10, savingEur: 1800, perHourEur: null } }]))
    expect(text('verlauf-auswertung-detail')).toContain('Für 2024 ist die gemessene Zeit zu kurz für einen Wert.')
    expect(text('verlauf-auswertung-detail')).toContain('10 Min.')
  })
})

describe('HistoryAnalysisPanel — desktop', () => {
  it('puts the detail and the owl beside the chart', async () => {
    setWidth(1280)
    await open('wechselkurs', HISTORY_WITH_TRENDS)
    expect(screen.getByTestId('verlauf-auswertung-karte')).toBeTruthy()
    expect(text('verlauf-eule')).toContain('Das hat netto +830 € ausgemacht.')
  })
})
