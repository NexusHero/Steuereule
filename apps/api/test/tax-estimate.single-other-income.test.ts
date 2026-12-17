import { asCents } from '@steuereule/core'
import { centsFromEuro } from '@steuereule/core'
// A single person's estimate counts the rental surplus (§ 21 EStG) and the capital record (§ 32d Abs. 1 EStG).
// Until 2026-12-02 only the couple's estimate read either, so a single person's refund came out too high.
import { describe, expect, it } from 'vitest'
import { incomeTax } from '@steuereule/core'
import type { MasterDataRecord } from '../src/master-data/master-data.repository.js'
import { singleCapital, TaxEstimateService, type TaxEstimateStatus } from '../src/tax-estimate/tax-estimate.service.js'
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'
import { FakeCapitalRepository } from './fakes/fake-capital.repository.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeChildRepository } from './fakes/fake-child.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeLinkRepository } from './fakes/fake-link.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeMasterDataRepository } from './fakes/fake-master-data.repository.js'
import { FakePensionRepository } from './fakes/fake-pension.repository.js'
import { FakeRentalRepository } from './fakes/fake-rental.repository.js'

function range(status: TaxEstimateStatus) {
  if (status.kind !== 'spanne') throw new Error(`expected a range, got ${JSON.stringify(status)}`)
  return status
}

function setup() {
  const lstb = new FakeLstbRepository()
  const interview = new FakeInterviewAnswerRepository()
  const masterData = new FakeMasterDataRepository()
  const rental = new FakeRentalRepository()
  const capital = new FakeCapitalRepository()
  const pension = new FakePensionRepository()
  const service = new TaxEstimateService(
    taxCaseReaderOver({
      wageTaxCertificate: lstb,
      interview,
      salaryStatement: new FakeChSalaryCertificateRepository(),
      masterData,
      commute: { findForUserAndYear: async () => null, save: async (_u, _j, e) => e },
      coupling: new FakeLinkRepository(),
      children: new FakeChildRepository(),
      rental,
      capital,
      pension,
    }),
  )
  return { lstb, interview, masterData, rental, capital, pension, service }
}

const EMPLOYED = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' }
const WAGE = { userId: 'u', taxYear: 2025, bruttoarbeitslohn: '60000', lohnsteuer: '11000', solidaritaetszuschlag: '0', sozialversicherung: '12000' }
const FLAT = { id: 'o1', userId: 'u', taxYear: 2025, mieteinnahmen: asCents(1440000), anschaffungskosten: asCents(28000000), baujahr: '1995', werbungskosten: asCents(320000) }

async function employee(seed: (s: ReturnType<typeof setup>) => void | Promise<void> = () => {}) {
  const s = setup()
  s.interview.seed('u', 2025, EMPLOYED)
  s.lstb.seed(WAGE)
  await s.masterData.save('u', { familienstand: 'ledig', religion: 'VD' } as MasterDataRecord)
  await seed(s)
  return s.service.getState('u', 2025)
}

describe('single estimate: rental surplus', () => {
  it('taxes the surplus of the recorded objects at the tariff', async () => {
    const plain = range(await employee())
    const withRent = range(await employee((s) => s.rental.seed(FLAT)))

    // 14.400 rent − 3.200 costs − 2 % AfA of 280.000 (5.600) = 5.600 € more income.
    expect(withRent.taxableIncome.to).toBe(plain.taxableIncome.to + 560_000)
    expect(withRent.incomeTax.to).toBe(incomeTax(plain.taxableIncome.to / 100 + 5_600, 2025) * 100)
    expect(plain.result.to - withRent.result.to).toBe(withRent.incomeTax.from - plain.incomeTax.from)
    expect(plain.result.to - withRent.result.to).toBeGreaterThan(150_000)
    expect(withRent.breakdown?.rentalSurplusEur).toBe(560_000)
  })

  it('deducts the repair invoices of the year beside the ongoing costs, so nobody adds them in by hand', async () => {
    const repaired = range(await employee((s) => s.rental.seed({ ...FLAT, erhaltungsaufwand: [{ betrag: asCents(180000), datum: '2025-05-02' }] })))

    expect(repaired.breakdown?.rentalSurplusEur).toBe(560_000 - 180_000)
  })

  it('leaves the repairs to the AfA once they cross 15 % of the building within three years of the purchase', async () => {
    const recent = { ...FLAT, anschaffungsdatum: '2024-03-01', anschaffungskosten: asCents(10000000) }
    const plain = range(await employee((s) => s.rental.seed(recent)))
    const repaired = range(await employee((s) => s.rental.seed({ ...recent, erhaltungsaufwand: [{ betrag: asCents(1600000), datum: '2025-05-02' }] })))

    expect(repaired.breakdown?.rentalSurplusEur).toBe(plain.breakdown?.rentalSurplusEur)
  })

  it('stays open while the AfA of an object cannot be computed', async () => {
    const status = await employee((s) => s.rental.seed({ ...FLAT, baujahr: null }))

    expect(status).toEqual({ kind: 'offen', missing: ['baujahr'] })
  })

  it('counts for a pensioner as well', async () => {
    const pensioner = async (withRent: boolean) => {
      const s = setup()
      s.interview.seed('u', 2025, { job: 'Rente', kinder: 'Nein', familienstand: 'Ledig' })
      await s.masterData.save('u', { familienstand: 'ledig', religion: 'VD' } as MasterDataRecord)
      s.pension.seed({ userId: 'u', taxYear: 2025, rentenart: 'GesetzlicheRente', rentenfreibetrag: centsFromEuro(7200), jahresbetrag: centsFromEuro(24000), rentenbeginnJahr: '2015', alterBeiRentenbeginn: null })
      if (withRent) s.rental.seed(FLAT)
      return range(await s.service.getState('u', 2025))
    }

    expect((await pensioner(true)).taxableIncome.to).toBe((await pensioner(false)).taxableIncome.to + 560_000)
  })
})

describe('single estimate: capital record', () => {
  it('reads the record with the Sparer-Pauschbetrag of one person', () => {
    const record = { kapitalertraege: centsFromEuro(5000), kapitalertragsteuer: centsFromEuro(1000), solidaritaetszuschlag: centsFromEuro(55), kirchensteuer: null }
    expect(singleCapital(record, 2025)).toEqual({ incomeEur: 400_000, withheldEur: 105_500, churchTaxWithheldEur: 0 })
  })

  it('charges the flat tax on income no bank taxed', async () => {
    const plain = range(await employee())
    const foreign = range(await employee((s) => s.capital.setField('u', 2025, 'kapitalertraege', centsFromEuro(5000)).then(() => {})))

    // 5.000 − 1.000 Sparer-Pauschbetrag = 4.000 € at 25 % plus 5,5 % Soli.
    expect(foreign.incomeTax.to).toBe(plain.incomeTax.to + 100_000)
    expect(foreign.result).toEqual({ from: plain.result.from - 105_500, to: plain.result.to - 105_500 })
  })

  it('refunds what a bank withheld inside the Sparer-Pauschbetrag', async () => {
    const plain = range(await employee())
    const refunded = range(
      await employee(async (s) => {
        await s.capital.setField('u', 2025, 'kapitalertraege', centsFromEuro(800))
        await s.capital.setField('u', 2025, 'kapitalertragsteuer', centsFromEuro(200))
        await s.capital.setField('u', 2025, 'solidaritaetszuschlag', centsFromEuro(11))
      }),
    )

    expect(refunded.incomeTax).toEqual(plain.incomeTax)
    expect(refunded.result).toEqual({ from: plain.result.from + 21_100, to: plain.result.to + 21_100 })
  })
})
