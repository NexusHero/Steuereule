import { asCents } from '@steuereule/core'
import { centsFromEuro } from '@steuereule/core'
import { exactRappenFromText } from '@steuereule/core'
// Completeness of the estimate at the service boundary: income a person has recorded is never left out without a word.
// For every kind of return the service estimates, and for every record of further income, recording it either moves
// the estimate by the amount the law gives, or leaves the estimate open. A figure that ignores the record is the
// failure this file exists for: until 2026-12-02 a single person's estimate read neither the rental objects nor the
// capital record, and no test noticed, because coverage, mutation and property tests only see code that exists.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { INCOME_TYPES, type IncomeType } from '@steuereule/core'
import { AuditService } from '../src/audit/audit.service.js'
import { composeBusinessService } from '../src/business/business.composition.js'
import { HebesatzDirectory } from '../src/business/hebesatz.js'
import type { CrossBorderSalaryStatementRecord } from '../src/ch-salary-certificate/ch-salary-certificate.repository.js'
import type { MasterDataRecord } from '../src/master-data/master-data.repository.js'
import type { TaxCasePart } from '../src/tax-case/tax-case.reader.js'
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'
import { TaxEstimateService, type TaxEstimateStatus } from '../src/tax-estimate/tax-estimate.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeBusinessRepository } from './fakes/fake-business.repository.js'
import { FakeCapitalRepository } from './fakes/fake-capital.repository.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeChildRepository } from './fakes/fake-child.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeLinkRepository } from './fakes/fake-link.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeMasterDataRepository } from './fakes/fake-master-data.repository.js'
import { FakePensionRepository } from './fakes/fake-pension.repository.js'
import { FakeRentalRepository } from './fakes/fake-rental.repository.js'

const YEAR = 2025

function setup() {
  const lstb = new FakeLstbRepository()
  const interview = new FakeInterviewAnswerRepository()
  const ch = new FakeChSalaryCertificateRepository()
  const masterData = new FakeMasterDataRepository()
  const link = new FakeLinkRepository()
  const rental = new FakeRentalRepository()
  const capital = new FakeCapitalRepository()
  const pension = new FakePensionRepository()
  const business = composeBusinessService(new FakeBusinessRepository(), interview, new AuditService(new FakeAuditRepository()), new HebesatzDirectory())
  const service = new TaxEstimateService(
    taxCaseReaderOver({
      wageTaxCertificate: lstb,
      interview,
      salaryStatement: ch,
      masterData,
      commute: { findForUserAndYear: async () => null, save: async (_u, _y, e) => e },
      coupling: link,
      children: new FakeChildRepository(),
      rental,
      capital,
      pension,
    }),
    business,
  )
  return { lstb, interview, ch, masterData, link, rental, capital, pension, business, service }
}
type Env = ReturnType<typeof setup>

const NO_CHURCH = { familienstand: 'ledig', religion: 'VD' } as MasterDataRecord

/** Every kind of return the service estimates, each with its main income and nothing else. */
const PROFILES: Readonly<Record<string, { readonly joint: boolean; readonly seed: (env: Env) => Promise<void> }>> = {
  'single employee': {
    joint: false,
    seed: async (env) => {
      env.interview.seed('u', YEAR, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })
      env.lstb.seed({ userId: 'u', taxYear: YEAR, bruttoarbeitslohn: '60000', lohnsteuer: '11000', solidaritaetszuschlag: '0', sozialversicherung: '12000' })
      await env.masterData.save('u', NO_CHURCH)
    },
  },
  'single pensioner': {
    joint: false,
    seed: async (env) => {
      env.interview.seed('u', YEAR, { job: 'Rente', kinder: 'Nein', familienstand: 'Ledig' })
      env.pension.seed({ userId: 'u', taxYear: YEAR, rentenart: 'GesetzlicheRente', rentenfreibetrag: centsFromEuro(7200), jahresbetrag: centsFromEuro(24000), rentenbeginnJahr: '2015', alterBeiRentenbeginn: null })
      await env.masterData.save('u', NO_CHURCH)
    },
  },
  'single cross-border commuter': {
    joint: false,
    seed: async (env) => {
      env.interview.seed('u', YEAR, { job: 'Angestellt', kinder: 'Nein', familienstand: 'Ledig', ausland: 'Ja, in die Schweiz', 'ch-wohnsitz': 'Deutschland', 'ch-nichtrueckkehrtage': '0' })
      env.ch.seed({
        userId: 'u',
        taxYear: YEAR,
        fields: { 'bruttolohn-total': exactRappenFromText('90000'), 'ahv-beitraege': exactRappenFromText('6660'), 'berufliche-vorsorge': exactRappenFromText('4500'), quellensteuer: exactRappenFromText('4050') } as CrossBorderSalaryStatementRecord['fields'],
        bemerkungen: null,
        saeule3aChf: null,
        krankenkasseChf: null,
        exchangeRateMonth: '2025-12',
        exchangeRateValue: 1.07,
        exchangeRateMode: 'amtlich',
        exchangeRateReceiptId: null,
        nGre: { familienzulagenChf: exactRappenFromText('0'), krankentaggeldChf: exactRappenFromText('0'), pkArbeitnehmerChf: exactRappenFromText('4500'), pkArbeitgeberChf: exactRappenFromText('4500') } as unknown as CrossBorderSalaryStatementRecord['nGre'],
      })
      await env.masterData.save('u', NO_CHURCH)
    },
  },
  'single self-employed person': {
    joint: false,
    seed: async (env) => {
      env.interview.seed('u', YEAR, { job: 'Selbstständig', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })
      await env.business.quickEntry('u', YEAR, { person: 'A', business: 1 }, [{ key: 'einnahmen_umsatzsteuerpflichtig', amountCents: 6_000_000 }])
      await env.masterData.save('u', NO_CHURCH)
    },
  },
  'married couple, joint assessment': {
    joint: true,
    seed: async (env) => {
      env.interview.seed('u', YEAR, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein' })
      await env.masterData.save('u', { familienstand: 'verheiratet', religion: 'VD' } as MasterDataRecord)
      await env.masterData.save('spouse_u_2025', { familienstand: 'verheiratet', religion: 'VD' } as MasterDataRecord)
      await env.link.upsert('u', YEAR, { personBUserId: 'spouse_u_2025', filingType: 'zusammen' })
      env.lstb.seed({ userId: 'u', taxYear: YEAR, bruttoarbeitslohn: '82000', lohnsteuer: '9890', solidaritaetszuschlag: '0', sozialversicherung: '15473' })
      env.lstb.seed({ userId: 'spouse_u_2025', taxYear: YEAR, bruttoarbeitslohn: '48000', lohnsteuer: '10420', solidaritaetszuschlag: '0', sozialversicherung: '10008' })
    },
  },
}

// 14.400 rent − 3.200 costs − 2 % AfA of 280.000 (5.600, § 7 Abs. 4 Satz 1 Nr. 2 Buchst. a EStG) = 5.600 € surplus.
const FLAT = { id: 'o1', userId: 'u', taxYear: YEAR, mieteinnahmen: asCents(1440000), anschaffungskosten: asCents(28000000), baujahr: '1995', werbungskosten: asCents(320000) }
const FLAT_SURPLUS_CENTS = 560_000
// 5.000 € from a depot no bank taxed, less the Sparer-Pauschbetrag (1.000 €, jointly 2.000 €; § 20 Abs. 9 EStG), at 25 %.
const UNTAXED_CAPITAL_CENTS = centsFromEuro(5000)
const flatTaxCents = (joint: boolean) => (joint ? 75_000 : 100_000)

async function estimate(profile: keyof typeof PROFILES, record: (env: Env) => void | Promise<void> = () => {}): Promise<TaxEstimateStatus> {
  const env = setup()
  await PROFILES[profile]!.seed(env)
  await record(env)
  return env.service.getState('u', YEAR)
}

function range(status: TaxEstimateStatus) {
  if (status.kind !== 'spanne') throw new Error(`expected a range, got ${JSON.stringify(status)}`)
  return status
}

describe('the estimate leaves no recorded income out', () => {
  const previous = process.env.SELBSTSTAENDIGE_ENABLED
  beforeAll(() => {
    process.env.SELBSTSTAENDIGE_ENABLED = 'true'
  })
  afterAll(() => {
    if (previous === undefined) delete process.env.SELBSTSTAENDIGE_ENABLED
    else process.env.SELBSTSTAENDIGE_ENABLED = previous
  })

  describe.each(Object.keys(PROFILES))('%s', (profile) => {
    it('has an estimate from its main income alone (the baseline the rows below compare with)', async () => {
      expect((await estimate(profile)).kind).toBe('spanne')
    })

    it('a recorded rental object raises the taxable income by its surplus (§ 21 EStG)', async () => {
      const plain = range(await estimate(profile))
      const withRent = range(await estimate(profile, (env) => env.rental.seed(FLAT)))

      expect(withRent.taxableIncome).toEqual({ from: plain.taxableIncome.from + FLAT_SURPLUS_CENTS, to: plain.taxableIncome.to + FLAT_SURPLUS_CENTS })
      expect(withRent.breakdown?.rentalSurplusEur).toBe(FLAT_SURPLUS_CENTS)
      expect(withRent.result.to).toBeLessThan(plain.result.to)
    })

    it('a rental object whose AfA cannot be computed leaves the estimate open, it is not skipped', async () => {
      expect(await estimate(profile, (env) => env.rental.seed({ ...FLAT, baujahr: null }))).toEqual({ kind: 'offen', missing: ['baujahr'] })
    })

    it('recorded capital income no bank taxed bears the flat tax (§ 32d Abs. 1 EStG)', async () => {
      const joint = PROFILES[profile]!.joint
      const plain = range(await estimate(profile))
      const withCapital = range(await estimate(profile, async (env) => void (await env.capital.setField('u', YEAR, 'kapitalertraege', UNTAXED_CAPITAL_CENTS))))

      expect(withCapital.incomeTax).toEqual({ from: plain.incomeTax.from + flatTaxCents(joint), to: plain.incomeTax.to + flatTaxCents(joint) })
      expect(withCapital.taxableIncome).toEqual(plain.taxableIncome)
      expect(withCapital.breakdown?.capitalFlatTaxEur).toBe(flatTaxCents(joint))
    })
  })
})

describe('every part of a tax case and every income type has a stated place in the estimate', () => {
  // A new part of the tax case, or a new income type, does not compile here until someone says how the estimate
  // treats it: that is the moment the question "does the estimate read it?" is asked.
  const PART_IN_THE_ESTIMATE: Readonly<Record<TaxCasePart, 'main income' | 'further income' | 'deductions and facts' | 'not read by the estimate'>> = {
    wageTaxCertificate: 'main income',
    salaryStatement: 'main income',
    pension: 'main income',
    rentals: 'further income',
    capital: 'further income',
    commute: 'deductions and facts',
    interviewRows: 'deductions and facts',
    masterData: 'deductions and facts',
    children: 'deductions and facts',
    coupling: 'deductions and facts',
    // Name and tax id: nothing the tax depends on.
    profile: 'not read by the estimate',
  }
  const INCOME_TYPE_IN_THE_ESTIMATE: Readonly<Record<IncomeType, { readonly as: 'main income' | 'further income'; readonly from: TaxCasePart | 'business book' }>> = {
    Nichtselbstständig: { as: 'main income', from: 'wageTaxCertificate' },
    Grenzgänger: { as: 'main income', from: 'salaryStatement' },
    Rente: { as: 'main income', from: 'pension' },
    Gewerbe: { as: 'main income', from: 'business book' },
    Vermietung: { as: 'further income', from: 'rentals' },
    Kapital: { as: 'further income', from: 'capital' },
  }

  it('names every income type the interview can declare', () => {
    expect(Object.keys(INCOME_TYPE_IN_THE_ESTIMATE).sort()).toEqual([...INCOME_TYPES].sort())
  })

  it('every further income is a part the rows above record for every profile', () => {
    const further = Object.entries(PART_IN_THE_ESTIMATE).flatMap(([part, role]) => (role === 'further income' ? [part] : []))
    expect(further.sort()).toEqual(['capital', 'rentals'])
    expect(Object.values(INCOME_TYPE_IN_THE_ESTIMATE).flatMap((type) => (type.as === 'further income' ? [type.from] : [])).sort()).toEqual(further.sort())
  })
})
