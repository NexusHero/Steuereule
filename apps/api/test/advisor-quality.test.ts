import { describe, it, expect } from 'vitest'
import { ADVISOR_LEGAL_SOURCES, sourceApplies, describeReviewedEvidence, adviceConflicts, routeAdvisorBoundary, describeAdviceLead, getTaxYearParameters, REVIEWED_YEARS } from '@steuereule/core'
import { SAMPLE_DIGEST as sample } from './fixtures/sample-digest.js'

function answer(message: string, taxYear = 2025) {
  const turn = routeAdvisorBoundary(message, { ...sample, taxYear })
  expect(turn?.meta).toEqual({ choices: [] })
  return turn?.replyText ?? ''
}

describe('reviewed advice before model selection', () => {
  it('clarifies ambiguous years without changing the open case', () => {
    expect(answer('Homeofficepauschale 2022 oder 2024?')).toContain('zuerst')
    expect(answer('Homeofficepauschale 2022 eintragen')).toContain('wechsle')
    expect(routeAdvisorBoundary('Ich war oft im Homeoffice', sample)).toBeNull()
  })
  it('suggests one relevant check and skips amounts already known', () => {
    const prior = { ...sample, priorYearComparison: { donationsEur: 42 } }
    expect(describeAdviceLead(prior).join()).toContain('Spenden')
    expect(describeAdviceLead({ ...prior, catalogExpenses: { ...sample.catalogExpenses, donationsEur: 0 } })).toEqual([])
  })
  it.each([
    'Wie viel bringt mir die Homeofficepauschale 2025?',
    'Homeoffice seit 2019, wie viel 2025?',
    'Baujahr 1998, Homeoffice 2025',
    'Homeoffice 2000 im Monat, wie viel 2025?',
    'Wie viel für 150 Tage Homeoffice?',
    'Hallo', 'Meine Rente', 'BFH Stellplatz bei doppelter Haushaltsführung?',
  ])('keeps the personal dialogue for %s', message => {
    expect(routeAdvisorBoundary(message, sample)).toBeNull()
  })
  it('provides references for the requested period without precomputing a reply', () => {
    const evidence = (message: string) => describeReviewedEvidence(message, sample.taxYear).join()
    expect(evidence('Homeofficepauschale 2022')).toContain('6b')
    expect(evidence('Homeofficepauschale 2022')).not.toContain('15.08.2023')
    expect(evidence('Homeofficepauschale 2023')).toContain('15.08.2023')
    expect(evidence('Homeoffice seit 2019, wie viel 2025?')).toContain('6c')
    expect(evidence('Stellplatz')).toContain('VI R 4/23')
    expect(evidence('Familienheimfahrten')).toContain('VIII R 15/24')
    expect(evidence('Bin ich Grenzgänger Schweiz 2026?')).toContain('20 %')
    expect(evidence('Bin ich Grenzgänger Schweiz 2025?')).not.toContain('20 %')
    expect(evidence('Hallo')).toBe('')
  })
  it('respects both inclusive source boundaries', () => {
    const source = ADVISOR_LEGAL_SOURCES['estg-4-5-6c']
    expect(sourceApplies(source, 2022)).toBe(false)
    expect(sourceApplies(source, 2023)).toBe(true)
    expect(sourceApplies({ ...source, validTo: 2024 }, 2024)).toBe(true)
    expect(sourceApplies({ ...source, validTo: 2024 }, 2025)).toBe(false)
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
