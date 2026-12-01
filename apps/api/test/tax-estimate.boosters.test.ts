import { describe, expect, it } from 'vitest'
import { AMOUNT_LATER } from '@steuereule/core'
import { HOUSEHOLD_AND_HEALTH_BOOSTERS } from '../src/config/features.js'
import type { CommuteInputs, CommuteRepository } from '../src/commute/commute.repository.js'
import type { MasterDataRecord } from '../src/master-data/master-data.repository.js'
import { TaxEstimateService, type TaxEstimateStatus } from '../src/tax-estimate/tax-estimate.service.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeChildRepository } from './fakes/fake-child.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeLinkRepository } from './fakes/fake-link.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeMasterDataRepository } from './fakes/fake-master-data.repository.js'
import { FakeRentalRepository } from './fakes/fake-rental.repository.js'
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'

/** Person B agreed to the joint year (decision 3); without it Person A's readers do not reach B. */
const B_AGREED = new Date('2026-01-10T09:00:00Z')

function range(status: TaxEstimateStatus) {
  if (status.kind !== 'spanne') throw new Error(`expected spanne, got ${status.kind}`)
  return status
}

function emptyCommute(): CommuteRepository {
  return { findForUserAndYear: async () => null as CommuteInputs | null, save: async (_u, _j, e) => e }
}

function setup() {
  const lstb = new FakeLstbRepository()
  const interview = new FakeInterviewAnswerRepository()
  const ch = new FakeChSalaryCertificateRepository()
  const masterData = new FakeMasterDataRepository()
  const link = new FakeLinkRepository()
  const kinder = new FakeChildRepository()
  const rental = new FakeRentalRepository()
  const service = new TaxEstimateService(taxCaseReaderOver({ wageTaxCertificate: lstb, interview, salaryStatement: ch, masterData, commute: emptyCommute(), coupling: link, children: kinder, rental }))
  return { lstb, interview, masterData, link, service }
}

describe('TaxEstimateService — § 35a & § 33 boosters and ADR-0032 feature flag', () => {
  it('ships with HOUSEHOLD_AND_HEALTH_BOOSTERS on, now that the § 33 and § 35a forms are printed (ADR-0077)', () => {
    expect(HOUSEHOLD_AND_HEALTH_BOOSTERS).toBe(true)
  })

  it('ignores haushalt & gesundheit answers (incl. AMOUNT_LATER) while the switch is off', async () => {
    const baseEnv = setup()
    baseEnv.interview.seed('u', 2025, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein' })
    baseEnv.lstb.seed({ userId: 'u', taxYear: 2025, bruttoarbeitslohn: '45000', lohnsteuer: '6100', sozialversicherung: '9200' })
    const baseline = range(await baseEnv.service.getState('u', 2025, false))

    const gatedEnv = setup()
    gatedEnv.interview.seed('u', 2025, {
      job: 'Angestellt',
      ausland: 'Nein',
      kinder: 'Nein',
      'haushalt-gate': 'Ja',
      'haushalt-handwerker-betrag': AMOUNT_LATER,
      'gesundheit-gate': 'Ja',
      'gesundheit-betrag': '5000',
    })
    gatedEnv.lstb.seed({ userId: 'u', taxYear: 2025, bruttoarbeitslohn: '45000', lohnsteuer: '6100', sozialversicherung: '9200' })
    const ignored = range(await gatedEnv.service.getState('u', 2025, false))

    expect(ignored).toEqual(baseline)
  })

  it('counts a craftsmen amount only behind haushalt-gate = Ja, so the owl drafts both (real-data run)', async () => {
    const base = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', 'haushalt-handwerker-betrag': '10618', 'haushalt-handwerker-rechnungsbetrag': '14000' }
    const wage = { userId: 'u', taxYear: 2025, bruttoarbeitslohn: '45000', lohnsteuer: '6100', sozialversicherung: '9200' }
    const withoutGate = setup()
    withoutGate.interview.seed('u', 2025, base)
    withoutGate.lstb.seed(wage)
    const withGate = setup()
    withGate.interview.seed('u', 2025, { ...base, 'haushalt-gate': 'Ja' })
    withGate.lstb.seed(wage)
    const noGate = range(await withoutGate.service.getState('u', 2025, true))
    const gated = range(await withGate.service.getState('u', 2025, true))
    // 20 % of the labour share, capped at 1.200 € (§ 35a Abs. 3 EStG); the refund grows at least by that.
    expect(noGate.incomeTax.from - gated.incomeTax.from).toBe(1200)
    expect(gated.result.from).toBeGreaterThanOrEqual(noGate.result.from + 1200)
  })

  it('applies § 35a household reduction and § 33 medical burden when boosters are enabled (single & couple)', async () => {
    const baseEnv = setup()
    baseEnv.interview.seed('u', 2025, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein' })
    baseEnv.lstb.seed({ userId: 'u', taxYear: 2025, bruttoarbeitslohn: '45000', lohnsteuer: '6100', sozialversicherung: '9200' })
    const baseline = range(await baseEnv.service.getState('u', 2025, true))

    const boostedEnv = setup()
    boostedEnv.interview.seed('u', 2025, {
      job: 'Angestellt',
      ausland: 'Nein',
      kinder: 'Nein',
      'haushalt-gate': 'Ja',
      'haushalt-handwerker-betrag': '3000', // 20 % = 600 EUR tax reduction
      'gesundheit-gate': 'Ja',
      'gesundheit-betrag': '5000', // exceeds reasonable burden at ~43.7k GdE
    })
    boostedEnv.lstb.seed({ userId: 'u', taxYear: 2025, bruttoarbeitslohn: '45000', lohnsteuer: '6100', sozialversicherung: '9200' })
    const boosted = range(await boostedEnv.service.getState('u', 2025, true))

    expect(boosted.taxableIncome.from).toBeLessThan(baseline.taxableIncome.from)
    expect(boosted.incomeTax.from).toBeLessThan(baseline.incomeTax.from - 600)
    expect(boosted.result.from).toBeGreaterThan(baseline.result.from)

    // Couple joint estimate
    const coupleBase = setup()
    coupleBase.interview.seed('a', 2025, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet' })
    await coupleBase.masterData.save('a', { familienstand: 'verheiratet', religion: 'VD' } as MasterDataRecord)
    await coupleBase.link.upsert('a', 2025, { personBUserId: 'b', filingType: 'zusammen', personBConsentedAt: B_AGREED })
    coupleBase.lstb.seed({ userId: 'a', taxYear: 2025, bruttoarbeitslohn: '80000', lohnsteuer: '14000', sozialversicherung: '14000' })
    coupleBase.lstb.seed({ userId: 'b', taxYear: 2025, bruttoarbeitslohn: '40000', lohnsteuer: '6000', sozialversicherung: '8000' })
    const cBase = range(await coupleBase.service.getState('a', 2025, true))

    const coupleBoosted = setup()
    coupleBoosted.interview.seed('a', 2025, {
      job: 'Angestellt',
      ausland: 'Nein',
      kinder: 'Nein',
      familienstand: 'Verheiratet',
      'haushalt-gate': 'Ja',
      'haushalt-dienstleistung-betrag': '5000', // 1000 EUR reduction
      'gesundheit-gate': 'Ja',
      'gesundheit-betrag': '9000',
    })
    await coupleBoosted.masterData.save('a', { familienstand: 'verheiratet', religion: 'VD' } as MasterDataRecord)
    await coupleBoosted.link.upsert('a', 2025, { personBUserId: 'b', filingType: 'zusammen', personBConsentedAt: B_AGREED })
    coupleBoosted.lstb.seed({ userId: 'a', taxYear: 2025, bruttoarbeitslohn: '80000', lohnsteuer: '14000', sozialversicherung: '14000' })
    coupleBoosted.lstb.seed({ userId: 'b', taxYear: 2025, bruttoarbeitslohn: '40000', lohnsteuer: '6000', sozialversicherung: '8000' })
    const cBoosted = range(await coupleBoosted.service.getState('a', 2025, true))

    expect(cBoosted.taxableIncome.from).toBeLessThan(cBase.taxableIncome.from)
    expect(cBoosted.incomeTax.from).toBeLessThan(cBase.incomeTax.from - 1000)
  })
})

describe('§ 35a in a year outside the tax parameters', () => {
  it('gives no estimate rather than the caps of another year', async () => {
    const env = setup()
    env.interview.seed('u', 2027, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', 'haushalt-gate': 'Ja', 'haushalt-handwerker-betrag': '3000' })
    env.lstb.seed({ userId: 'u', taxYear: 2027, bruttoarbeitslohn: '45000', lohnsteuer: '6100', sozialversicherung: '9200' })
    expect(await env.service.getState('u', 2027, true)).toEqual({ kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' })
  })
})
