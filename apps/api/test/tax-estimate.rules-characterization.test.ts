import type { RentalObjectRecord } from '../src/rental/rental.repository.js'
import { asCents } from '@steuereule/core'
// What the estimate service does with the tax rules it hands to the core: the rental surplus with the
// building AfA, the deductible social security, the provision lines of the LStB, the joint § 35a reduction
// and the cases it does not price. Pinned through the service with fakes, so the move of these rules
// into @steuereule/core cannot change a figure unnoticed. Every expected value is worked out by hand.
import { describe, expect, it } from 'vitest'
import type { CommuteRepository } from '../src/commute/commute.repository.js'
import type { MasterDataRecord } from '../src/master-data/master-data.repository.js'
import { TaxEstimateService, type TaxEstimateStatus } from '../src/tax-estimate/tax-estimate.service.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeMasterDataRepository } from './fakes/fake-master-data.repository.js'
import { FakeLinkRepository } from './fakes/fake-link.repository.js'
import { FakeChildRepository } from './fakes/fake-child.repository.js'
import { FakeRentalRepository } from './fakes/fake-rental.repository.js'
import { FakePensionRepository } from './fakes/fake-pension.repository.js'
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'

const noCommute: CommuteRepository = { findForUserAndYear: async () => null, save: async (_u, _j, e) => e }

function setup() {
  const lstb = new FakeLstbRepository()
  const interview = new FakeInterviewAnswerRepository()
  const masterData = new FakeMasterDataRepository()
  const link = new FakeLinkRepository()
  const rental = new FakeRentalRepository()
  const service = new TaxEstimateService(
    taxCaseReaderOver({
      wageTaxCertificate: lstb,
      interview,
      salaryStatement: new FakeChSalaryCertificateRepository(),
      masterData,
      commute: noCommute,
      coupling: link,
      children: new FakeChildRepository(),
      rental,
      pension: new FakePensionRepository(),
    }),
  )
  return { lstb, interview, masterData, link, rental, service }
}

function range(status: TaxEstimateStatus) {
  if (status.kind !== 'spanne') throw new Error(`expected a range, got ${JSON.stringify(status)}`)
  return status
}

const EMPLOYED = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein' }
const B = 'spouse_a_2025'

async function couple(env: ReturnType<typeof setup>) {
  env.interview.seed('a', 2025, EMPLOYED)
  env.interview.seed(B, 2025, {})
  await env.masterData.save('a', { familienstand: 'verheiratet', religion: 'VD' } as MasterDataRecord)
  await env.masterData.save(B, { familienstand: 'verheiratet', religion: 'VD' } as MasterDataRecord)
  await env.link.upsert('a', 2025, { personBUserId: B, filingType: 'zusammen' })
}

describe('rental surplus of the couple estimate (§ 21 EStG, AfA § 7 Abs. 4 Satz 1 EStG)', () => {
  async function surplusOf(rental: Omit<RentalObjectRecord, 'id' | 'userId' | 'taxYear'>) {
    const env = setup()
    await couple(env)
    env.lstb.seed({ userId: 'a', taxYear: 2025, bruttoarbeitslohn: '82000', lohnsteuer: '9890', sozialversicherung: '15473' })
    env.lstb.seed({ userId: B, taxYear: 2025, bruttoarbeitslohn: '48000', lohnsteuer: '10420', sozialversicherung: '10008' })
    env.rental.seed({ id: 'o1', userId: 'a', taxYear: 2025, ...rental })
    return env.service.getState('a', 2025)
  }

  it('rent and Umlagen less costs, interest and 2 % AfA for a building completed 1925–2022', async () => {
    // 14.400 + 600 − 3.200 − 1.000 − 2 % of 280.000 (5.600) = 5.200
    const status = range(await surplusOf({ mieteinnahmen: asCents(1440000), umlagen: asCents(60000), werbungskosten: asCents(320000), schuldzinsen: asCents(100000), anschaffungskosten: asCents(28000000), baujahr: '1995' }))
    expect(status.breakdown?.rentalSurplusEur).toBe(520_000)
  })

  it('2,5 % for a building completed before 1925 and 3 % from 2023', async () => {
    // 14.400 − 3.200 − 2,5 % of 280.000 (7.000) = 4.200
    expect(range(await surplusOf({ mieteinnahmen: asCents(1440000), werbungskosten: asCents(320000), anschaffungskosten: asCents(28000000), baujahr: '1924' })).breakdown?.rentalSurplusEur).toBe(420_000)
    // 14.400 − 3.200 − 3 % of 280.000 (8.400) = 2.800
    expect(range(await surplusOf({ mieteinnahmen: asCents(1440000), werbungskosten: asCents(320000), anschaffungskosten: asCents(28000000), baujahr: '2023' })).breakdown?.rentalSurplusEur).toBe(280_000)
  })

  it('building costs without the year of completion: no figure, the AfA rate is open (was an AfA of 0 € before the move)', async () => {
    expect(await surplusOf({ mieteinnahmen: asCents(1440000), werbungskosten: asCents(320000), anschaffungskosten: asCents(28000000), baujahr: null })).toEqual({ kind: 'offen', missing: ['baujahr'] })
  })

  it('in the year of acquisition the AfA counts the months from the month of acquisition (§ 7 Abs. 1 Satz 4 EStG)', async () => {
    // bought 15.3.2025: January and February before March, 10/12 of 2 % of 280.000 (5.600) = 4.667 (4.666,67)
    // 14.400 − 3.200 − 4.667 = 6.533
    expect(range(await surplusOf({ mieteinnahmen: asCents(1440000), werbungskosten: asCents(320000), anschaffungskosten: asCents(28000000), baujahr: '1995', anschaffungsdatum: '2025-03-15' })).breakdown?.rentalSurplusEur).toBe(653_300)
    // bought in 2024: the whole 5.600, 14.400 − 3.200 − 5.600 = 5.600
    expect(range(await surplusOf({ mieteinnahmen: asCents(1440000), werbungskosten: asCents(320000), anschaffungskosten: asCents(28000000), baujahr: '1995', anschaffungsdatum: '2024-03-15' })).breakdown?.rentalSurplusEur).toBe(560_000)
  })

  it('a building completed in the tax year without a date of acquisition: the AfA is open', async () => {
    expect(await surplusOf({ mieteinnahmen: asCents(1440000), werbungskosten: asCents(320000), anschaffungskosten: asCents(28000000), baujahr: '2025', anschaffungsdatum: null })).toEqual({ kind: 'offen', missing: ['anschaffungsdatum'] })
  })

  it('no AfA without acquisition costs', async () => {
    // 14.400 − 3.200 = 11.200
    expect(range(await surplusOf({ mieteinnahmen: asCents(1440000), werbungskosten: asCents(320000), anschaffungskosten: null, baujahr: null })).breakdown?.rentalSurplusEur).toBe(1_120_000)
  })
})

describe('deductible social security of an employee (§ 10 Abs. 2 Satz 1 Nr. 1 EStG)', () => {
  it('takes the tax-free subsidies of LStB Zeile 24 off the contributions before the 91–93 % share', async () => {
    const env = setup()
    env.interview.seed('u', 2025, { ...EMPLOYED, familienstand: 'Ledig' })
    env.lstb.seed({ userId: 'u', taxYear: 2025, bruttoarbeitslohn: '78000', lohnsteuer: '18000', sozialversicherung: '18000', zuschuesseKvPv: '5000' })
    const status = range(await env.service.getState('u', 2025))
    // 18.000 − 5.000 = 13.000; 91 % = 11.830, 93 % = 12.090
    expect(status.provision).toEqual({ from: 1_183_000, to: 1_209_000 })
  })

  it('never lets the subsidies make the contributions negative', async () => {
    const env = setup()
    env.interview.seed('u', 2025, { ...EMPLOYED, familienstand: 'Ledig' })
    env.lstb.seed({ userId: 'u', taxYear: 2025, bruttoarbeitslohn: '78000', lohnsteuer: '18000', sozialversicherung: '3000', zuschuesseKvPv: '5000' })
    expect(range(await env.service.getState('u', 2025)).provision).toEqual({ from: 0, to: 0 })
  })
})

describe('provision lines of the German certificates (ADR-0094)', () => {
  const linesA = { rvArbeitnehmer: '7000', rvArbeitgeber: '7000', kvArbeitnehmer: '4000', pvArbeitnehmer: '900', avArbeitnehmer: '1000', zuschuesseKvPv: '0' }

  it('deducts exactly when both spouses recorded every line', async () => {
    const env = setup()
    await couple(env)
    env.lstb.seed({ userId: 'a', taxYear: 2025, bruttoarbeitslohn: '82000', lohnsteuer: '9890', sozialversicherung: '12900', ...linesA })
    env.lstb.seed({ userId: B, taxYear: 2025, bruttoarbeitslohn: '48000', lohnsteuer: '10420', sozialversicherung: '7700', rvArbeitnehmer: '4000', rvArbeitgeber: '4000', kvArbeitnehmer: '2500', pvArbeitnehmer: '600', avArbeitnehmer: '600', zuschuesseKvPv: '0' })
    const status = range(await env.service.getState('a', 2025))
    // Altersvorsorge 2025 at 100 %: 7.000 + 7.000 + 4.000 + 4.000 − employer 11.000 = 11.000.
    // KV 6.500 − 4 % Krankengeld (160 + 100) + PV 1.500 = 7.740 above the 3.800 cap of Abs. 4: 7.740.
    expect(status.provision).toEqual({ from: 1_874_000, to: 1_874_000 })
  })

  it('keeps the range when a spouse’s employer share (Zeile 22) is not recorded (was taken as the employee share before the move)', async () => {
    const env = setup()
    await couple(env)
    env.lstb.seed({ userId: 'a', taxYear: 2025, bruttoarbeitslohn: '82000', lohnsteuer: '9890', sozialversicherung: '12900', ...linesA })
    env.lstb.seed({ userId: B, taxYear: 2025, bruttoarbeitslohn: '48000', lohnsteuer: '10420', sozialversicherung: '7700', rvArbeitnehmer: '4000', kvArbeitnehmer: '2500', pvArbeitnehmer: '600', avArbeitnehmer: '600', zuschuesseKvPv: '0' })
    const status = range(await env.service.getState('a', 2025))
    // 91 % / 93 % of each spouse's contributions: 11.739 + 7.007 = 18.746 and 11.997 + 7.161 = 19.158.
    expect(status.provision).toEqual({ from: 1_874_600, to: 1_915_800 })
  })
})

describe('joint § 35a reduction of a couple', () => {
  it('adds both spouses’ amounts before the caps of § 35a Abs. 2 and 3 EStG', async () => {
    const env = setup()
    await couple(env)
    env.interview.seed('a', 2025, { ...EMPLOYED, 'haushalt-gate': 'Ja', 'haushalt-dienstleistung-betrag': '10000', 'haushalt-handwerker-betrag': '3000' })
    env.interview.seed(B, 2025, { 'haushalt-gate': 'Ja', 'haushalt-dienstleistung-betrag': '15000', 'haushalt-handwerker-betrag': '4000' })
    env.lstb.seed({ userId: 'a', taxYear: 2025, bruttoarbeitslohn: '82000', lohnsteuer: '9890', sozialversicherung: '15473' })
    env.lstb.seed({ userId: B, taxYear: 2025, bruttoarbeitslohn: '48000', lohnsteuer: '10420', sozialversicherung: '10008' })
    const status = range(await env.service.getState('a', 2025))
    // 20 % of 25.000 = 5.000, capped at 4.000; 20 % of 7.000 = 1.400, capped at 1.200.
    expect(status.breakdown?.householdReductionEur).toBe(520_000)
  })
})

describe('cases the estimate does not price', () => {
  it.each([
    [{ dhf: 'Ja' }],
    [{ abfindung: 'Ja' }],
    [{ nebenjob: 'Nebenjob' }],
    [{ nebenjob: 'Midijob' }],
  ])('a single employee with %o gets no figure', async (answer) => {
    const env = setup()
    env.interview.seed('u', 2025, { ...EMPLOYED, familienstand: 'Ledig', ...answer })
    env.lstb.seed({ userId: 'u', taxYear: 2025, bruttoarbeitslohn: '45000', lohnsteuer: '6100', sozialversicherung: '9200' })
    expect(await env.service.getState('u', 2025)).toEqual({ kind: 'nicht-moeglich', reason: 'besondere-lebenslage' })
  })
})

describe('Bundesland of the church tax from the postal code', () => {
  async function churchTaxOf(plz: string) {
    const env = setup()
    env.interview.seed('u', 2025, { ...EMPLOYED, familienstand: 'Ledig' })
    await env.masterData.save('u', { familienstand: 'ledig', religion: 'RK', plz } as MasterDataRecord)
    env.lstb.seed({ userId: 'u', taxYear: 2025, bruttoarbeitslohn: '45000', lohnsteuer: '6100', sozialversicherung: '9200', kirchensteuer: '480' })
    const status = range(await env.service.getState('u', 2025))
    if (status.churchTax?.kind !== 'spanne') throw new Error('expected church tax')
    return { due: status.churchTax.due, tax: status.incomeTax }
  }

  it('a postal code in one Land gives its rate (80331 München: 8 %)', async () => {
    const { due, tax } = await churchTaxOf('80331')
    expect(due).toEqual({ from: Math.floor(tax.from / 100 * 0.08) * 100, to: Math.floor(tax.to / 100 * 0.08) * 100 })
  })

  it('a postal code in two Länder gives no Land, so the rate stays 8–9 % (97896 Freudenberg BW / Collenberg BY)', async () => {
    const { due, tax } = await churchTaxOf('97896')
    expect(due).toEqual({ from: Math.floor(tax.from / 100 * 0.08) * 100, to: Math.floor(tax.to / 100 * 0.09) * 100 })
  })
})

describe('a couple in a year outside the tax parameters', () => {
  it('gives no estimate instead of failing on the missing child allowance and capital rules', async () => {
    const env = setup()
    env.interview.seed('a', 2027, EMPLOYED)
    env.interview.seed(B, 2027, {})
    await env.masterData.save('a', { familienstand: 'verheiratet', religion: 'VD' } as MasterDataRecord)
    await env.masterData.save(B, { familienstand: 'verheiratet', religion: 'VD' } as MasterDataRecord)
    await env.link.upsert('a', 2027, { personBUserId: B, filingType: 'zusammen' })
    env.lstb.seed({ userId: 'a', taxYear: 2027, bruttoarbeitslohn: '82000', lohnsteuer: '9890', sozialversicherung: '15473' })
    env.lstb.seed({ userId: B, taxYear: 2027, bruttoarbeitslohn: '48000', lohnsteuer: '10420', sozialversicherung: '10008' })
    expect(await env.service.getState('a', 2027)).toEqual({ kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' })
  })
})
