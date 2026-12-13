import { describe, it, expect } from 'vitest'
import { adviceConflicts, checkAdvisorInputBoundary, describeAdviceLead, getTaxYearParameters, REVIEWED_YEARS } from '@steuereule/core'
import { SAMPLE_DIGEST as sample } from './fixtures/sample-digest.js'

function answer(message: string, taxYear = 2025) {
  const turn = checkAdvisorInputBoundary(message, { ...sample, taxYear })
  expect(turn?.meta).toEqual({ choices: [] })
  return turn?.replyText ?? ''
}

describe('reviewed advice before model selection', () => {
  it('clarifies ambiguous years without changing the open case', () => {
    expect(answer('Homeofficepauschale 2022 oder 2024?')).toContain('zuerst')
    expect(answer('Homeofficepauschale 2022 eintragen')).toContain('wechsle')
    expect(checkAdvisorInputBoundary('Ich war oft im Homeoffice', sample)).toBeNull()
  })
  it('suggests one relevant check and skips amounts already known', () => {
    const prior = { ...sample, priorYearComparison: { donationsEur: 42 } }
    expect(describeAdviceLead(prior).join()).toContain('Spenden')
    expect(describeAdviceLead({ ...prior, catalogExpenses: { ...sample.catalogExpenses, donationsEur: 0 } })).toEqual([])
  })
  it('computes a scenario without claiming a refund', () => {
    expect(answer('Wie viel für 150 Tage Homeoffice?')).toContain('900 € Aufwand')
    expect(answer('Wie viel für 2 Tage pro Woche Homeoffice?')).not.toContain('€ Aufwand')
  })
  it('distinguishes the old law and guidance', () => {
    expect(answer('Homeofficepauschale 2022 für 150 Tage')).toContain('600 € Aufwand')
    expect(answer('Homeofficepauschale 2022')).not.toContain('15.08.2023')
    expect(answer('Homeofficepauschale 2023')).toContain('15.08.2023')
  })
  it('limits court holdings to the reviewed issue', () => {
    expect(answer('BFH Stellplatz bei doppelter Haushaltsführung?')).toContain('VI R 4/23')
    expect(answer('Familienheimfahrten Selbständige BFH?')).toContain('VIII R 15/24')
    expect(answer('BFH Urteil IX R 99/99')).toContain('offen')
  })
  it('does not decide a treaty case on a single threshold', () => {
    expect(answer('Bin ich Grenzgänger Schweiz 2026?')).toContain('20 %')
    expect(answer('Bin ich Grenzgänger Schweiz 2025?')).not.toContain('20 %')
    expect(answer('DBA Frankreich')).not.toContain('Schweiz')
  })
  it.each(REVIEWED_YEARS)('checks independent references for %s and catches drift', year => {
    expect(adviceConflicts(year)).toEqual([])
    const params = getTaxYearParameters(year)
    expect(adviceConflicts(year, { ...params, homeOffice: { ...params.homeOffice, dailyRateEur: 8 } })).toContain('Homeoffice')
  })
  it('refers sensitive cases without proposing a draft', () => {
    expect(answer('Hilf mir bei einer Selbstanzeige')).toContain('Steuerkanzlei')
    expect(answer('Homeofficepauschale 2020')).toContain('fehlt')
  })
})
