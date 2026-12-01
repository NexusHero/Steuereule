import { describe, expect, it } from 'vitest'
import { jointHouseholdServicesFromAnswers } from './household-services'

// § 35a EStG: 20 %, at most 510 € (Abs. 1), 4.000 € (Abs. 2) and 1.200 € (Abs. 3), once for a couple
// assessed jointly (§ 26b EStG).
describe('jointHouseholdServicesFromAnswers', () => {
  const answers = (services: string, craftsmen: string, minijob: string) => ({
    'haushalt-gate': 'Ja',
    'haushalt-dienstleistung-betrag': services,
    'haushalt-handwerker-betrag': craftsmen,
    'haushalt-minijob-betrag': minijob,
  })

  it('adds both spouses before the caps', () => {
    // services 25.000 → 5.000 capped 4.000; craftsmen 7.000 → 1.400 capped 1.200; minijob 1.000 → 200
    const r = jointHouseholdServicesFromAnswers(answers('10000', '3000', '400'), answers('15000', '4000', '600'), 2025)
    expect(r.servicesReductionEur).toBe(4_000)
    expect(r.craftsmenReductionEur).toBe(1_200)
    expect(r.minijobReductionEur).toBe(200)
    expect(r.totalReductionEur).toBe(5_400)
  })

  it('below the caps: 20 % of the sum', () => {
    // (1.000 + 2.000) × 20 % = 600; (500 + 0) × 20 % = 100
    expect(jointHouseholdServicesFromAnswers(answers('1000', '500', '0'), answers('2000', '0', '0'), 2025).totalReductionEur).toBe(700)
  })

  it('only the amounts behind a „Ja“ count', () => {
    // 20 % of 1.000 = 200; B's gate is not „Ja“
    expect(jointHouseholdServicesFromAnswers(answers('1000', '0', '0'), { ...answers('9000', '0', '0'), 'haushalt-gate': 'Nein' }, 2025).totalReductionEur).toBe(200)
    expect(jointHouseholdServicesFromAnswers({}, {}, 2025).totalReductionEur).toBe(0)
  })

  it('a year outside the tax parameters has no figure', () => {
    const year: number = 2021
    expect(jointHouseholdServicesFromAnswers(answers('1000', '0', '0'), answers('2000', '0', '0'), year)).toEqual({ kind: 'unsupported-year', year: 2021 })
  })
})
