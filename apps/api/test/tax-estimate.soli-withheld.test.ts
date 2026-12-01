// The single employee's estimate credits the Soli of the Lohnsteuerbescheinigung (Zeile 5, § 36 Abs. 2
// Nr. 2 EStG) when it is recorded, and derives it from the wage tax only without that line, saying so in
// the breakdown. Through the service with fakes; expected values worked out by hand.
import { describe, expect, it } from 'vitest'
import type { CommuteRepository } from '../src/commute/commute.repository.js'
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

async function estimateWith(soli: string | null): Promise<TaxEstimateStatus & { kind: 'spanne' }> {
  const lstb = new FakeLstbRepository()
  const interview = new FakeInterviewAnswerRepository()
  const service = new TaxEstimateService(
    taxCaseReaderOver({
      wageTaxCertificate: lstb,
      interview,
      salaryStatement: new FakeChSalaryCertificateRepository(),
      masterData: new FakeMasterDataRepository(),
      commute: noCommute,
      coupling: new FakeLinkRepository(),
      children: new FakeChildRepository(),
      rental: new FakeRentalRepository(),
      pension: new FakePensionRepository(),
    }),
  )
  interview.seed('a', 2025, { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })
  lstb.seed({ userId: 'a', taxYear: 2025, bruttoarbeitslohn: '120000', lohnsteuer: '30000', sozialversicherung: '20000', solidaritaetszuschlag: soli })
  const status = await service.getState('a', 2025)
  if (status.kind !== 'spanne') throw new Error(`expected a range, got ${JSON.stringify(status)}`)
  return status
}

describe('withheld Soli of a single employee (LStB Zeile 5)', () => {
  it('a recorded Zeile 5 is credited as recorded', async () => {
    const status = await estimateWith('250.50')
    expect(status.breakdown?.persons?.[0]?.soliWithheld).toEqual({ eur: 250.5, source: 'certificate' })
  })

  it('without Zeile 5 the Soli is derived from the wage tax and the breakdown says so', async () => {
    const status = await estimateWith(null)
    // 2025, Freigrenze 19.950 € (§ 4 SolZG): min(5,5 % × 30.000 = 1.650, 11,9 % × 10.050 = 1.195,95)
    expect(status.breakdown?.persons?.[0]?.soliWithheld).toEqual({ eur: 1195.95, source: 'derived-from-wage-tax' })
  })

  it('the recorded line changes the result by the difference of the two credits', async () => {
    const recorded = await estimateWith('250.50')
    const derived = await estimateWith(null)
    // 250,50 − 1.195,95 = −945,45 € at both ends of the range
    expect(recorded.result.from - derived.result.from).toBeCloseTo(-945.45, 2)
    expect(recorded.result.to - derived.result.to).toBeCloseTo(-945.45, 2)
  })
})
