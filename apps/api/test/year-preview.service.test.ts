// ADR-0129: the preview of the running tax year. The previous year stands in where the running year is empty,
// nothing is written, and the levers come from the same case the estimate read.
import { describe, expect, it } from 'vitest'
import { getTaxYearParameters, taxWire } from '@steuereule/core'
import type { CommuteRepository } from '../src/commute/commute.repository.js'
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'
import type { TaxCasePart, TaxCaseReader } from '../src/tax-case/tax-case.reader.js'
import { TaxEstimateService } from '../src/tax-estimate/tax-estimate.service.js'
import { StandInTaxCaseReader } from '../src/year-preview/stand-in-tax-case.reader.js'
import { RunningYearPreviewReader } from '../src/year-preview/year-preview.reader.js'
import { YearPreviewService } from '../src/year-preview/year-preview.service.js'
import { buildStableSystemPrompt } from '../src/ki/advisor-prompt.js'
import { FakeCapitalRepository } from './fakes/fake-capital.repository.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeChildRepository } from './fakes/fake-child.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeLinkRepository } from './fakes/fake-link.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeMasterDataRepository } from './fakes/fake-master-data.repository.js'
import { FakePensionRepository } from './fakes/fake-pension.repository.js'
import { FakeRentalRepository } from './fakes/fake-rental.repository.js'

const RUNNING = 2026
const PREVIOUS = 2025
const EMPLOYED = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' }
const WAGE = { bruttoarbeitslohn: '48000', lohnsteuer: '7100', sozialversicherung: '9850' }
const ALL_LINES = { ...WAGE, rvArbeitnehmer: '4464', rvArbeitgeber: '4464', kvArbeitnehmer: '3900', pvArbeitnehmer: '900', avArbeitnehmer: '624', zuschuesseKvPv: '0' }

function setup(today = `${RUNNING}-12-09`) {
  const lstb = new FakeLstbRepository()
  const interview = new FakeInterviewAnswerRepository()
  const capital = new FakeCapitalRepository()
  const commute: CommuteRepository = { findForUserAndYear: async () => null, save: async (_u, _y, e) => e }
  const reads: { userId: string; taxYear: number; parts: readonly TaxCasePart[] }[] = []
  const stored = taxCaseReaderOver({ wageTaxCertificate: lstb, interview, salaryStatement: new FakeChSalaryCertificateRepository(), masterData: new FakeMasterDataRepository(), commute, coupling: new FakeLinkRepository(), children: new FakeChildRepository(), rental: new FakeRentalRepository(), pension: new FakePensionRepository(), capital })
  const cases: TaxCaseReader = {
    read: (userId, taxYear, parts) => {
      reads.push({ userId, taxYear, parts })
      return stored.read(userId, taxYear, parts)
    },
  }
  const audit: { userId: string; action: string; resource: string }[] = []
  const service = new YearPreviewService(cases, () => today, undefined, { append: async (entry: { userId: string; action: string; resource: string }) => void audit.push(entry) } as never)
  return { lstb, interview, capital, cases, stored, reads, audit, service }
}

describe('StandInTaxCaseReader (ADR-0129)', () => {
  it('reads a part of the running year as stored when the year has it', async () => {
    const { lstb, cases } = setup()
    lstb.seed({ userId: 'u', taxYear: PREVIOUS, ...WAGE })
    lstb.seed({ userId: 'u', taxYear: RUNNING, ...WAGE, bruttoarbeitslohn: '52000' })
    const reader = new StandInTaxCaseReader(cases, 'u', RUNNING)
    expect((await reader.read('u', RUNNING, ['wageTaxCertificate'])).wageTaxCertificate).toMatchObject({ taxYear: RUNNING, bruttoarbeitslohn: 5200000 })
    expect(reader.used).toEqual([])
  })

  it('lets the previous year stand in for an empty part, and names it', async () => {
    const { lstb, cases } = setup()
    lstb.seed({ userId: 'u', taxYear: PREVIOUS, ...WAGE })
    const reader = new StandInTaxCaseReader(cases, 'u', RUNNING)
    expect((await reader.read('u', RUNNING, ['wageTaxCertificate'])).wageTaxCertificate).toMatchObject({ taxYear: PREVIOUS, bruttoarbeitslohn: 4800000 })
    expect(reader.used).toEqual(['wageTaxCertificate'])
  })

  it('names nothing when the previous year is empty too', async () => {
    const { cases } = setup()
    const reader = new StandInTaxCaseReader(cases, 'u', RUNNING)
    expect(await reader.read('u', RUNNING, ['wageTaxCertificate', 'rentals', 'interviewRows'])).toEqual({ wageTaxCertificate: null, rentals: [], interviewRows: [] })
    expect(reader.used).toEqual([])
  })

  it('merges the interview answer by answer: the running year wins, an unanswered question reads as last year', async () => {
    const { interview, cases } = setup()
    interview.seed('u', PREVIOUS, { ...EMPLOYED, spenden: 'Ja', 'spenden-betrag': '300' })
    interview.seed('u', RUNNING, { spenden: 'Nein' })
    const reader = new StandInTaxCaseReader(cases, 'u', RUNNING)
    const rows = (await reader.read('u', RUNNING, ['interviewRows'])).interviewRows
    const answers = Object.fromEntries(rows.map((row) => [row.questionId, row.value]))
    expect(answers).toMatchObject({ job: 'Angestellt', spenden: 'Nein', 'spenden-betrag': 30000 })
    expect(reader.used).toEqual(['interviewRows'])
  })

  it('does not name the interview when the running year answered every question of last year', async () => {
    const { interview, cases } = setup()
    interview.seed('u', PREVIOUS, EMPLOYED)
    interview.seed('u', RUNNING, EMPLOYED)
    const reader = new StandInTaxCaseReader(cases, 'u', RUNNING)
    await reader.read('u', RUNNING, ['interviewRows'])
    expect(reader.used).toEqual([])
  })

  it('never stands in for the Kopplung: Person B agrees per year', async () => {
    const { cases, reads } = setup()
    const reader = new StandInTaxCaseReader(cases, 'u', RUNNING)
    await reader.read('u', RUNNING, ['coupling', 'masterData', 'profile'])
    expect(reads.map((read) => read.taxYear)).toEqual([RUNNING])
  })

  it('touches only the owner’s running year: another person and another year read as stored', async () => {
    const { lstb, cases } = setup()
    lstb.seed({ userId: 'partner', taxYear: PREVIOUS, ...WAGE })
    lstb.seed({ userId: 'u', taxYear: PREVIOUS - 1, ...WAGE })
    const reader = new StandInTaxCaseReader(cases, 'u', RUNNING)
    expect((await reader.read('partner', RUNNING, ['wageTaxCertificate'])).wageTaxCertificate).toBeNull()
    expect((await reader.read('u', PREVIOUS, ['wageTaxCertificate'])).wageTaxCertificate).toBeNull()
    expect(reader.used).toEqual([])
  })

  it('reads a part of the previous year once, however often the estimate asks', async () => {
    const { lstb, cases, reads } = setup()
    lstb.seed({ userId: 'u', taxYear: PREVIOUS, ...WAGE })
    const reader = new StandInTaxCaseReader(cases, 'u', RUNNING)
    await reader.read('u', RUNNING, ['wageTaxCertificate'])
    await reader.read('u', RUNNING, ['wageTaxCertificate'])
    expect(reads.filter((read) => read.taxYear === PREVIOUS)).toHaveLength(1)
  })
})

describe('YearPreviewService (ADR-0129)', () => {
  it('previews the running year from last year’s case when the running year is empty, and says what stood in', async () => {
    const { lstb, interview, service, stored } = setup()
    interview.seed('u', PREVIOUS, EMPLOYED)
    lstb.seed({ userId: 'u', taxYear: PREVIOUS, ...WAGE })

    const preview = await service.preview('u', RUNNING)

    expect(preview).toMatchObject({ taxYear: RUNNING, asOf: '2026-12-09', deadline: '2026-12-31', basedOnYear: PREVIOUS, standIns: ['wageTaxCertificate', 'interviewRows'] })
    expect(preview.estimate.kind).toBe('spanne')
    // The figures are the running year's law on last year's case: the estimate of 2026 over the same records.
    const twin = new FakeLstbRepository()
    twin.seed({ userId: 'u', taxYear: RUNNING, ...WAGE })
    const twinInterview = new FakeInterviewAnswerRepository()
    twinInterview.seed('u', RUNNING, EMPLOYED)
    const expected = await new TaxEstimateService(taxCaseReaderOver({ wageTaxCertificate: twin, interview: twinInterview })).getState('u', RUNNING)
    if (expected.kind !== 'spanne' || preview.estimate.kind !== 'spanne') throw new Error('expected ranges')
    expect(preview.estimate.result).toEqual(expected.result)
    expect(preview.estimate.taxableIncome).toEqual(expected.taxableIncome)
    // Nothing was written into the running year.
    expect(await stored.read('u', RUNNING, ['wageTaxCertificate', 'interviewRows'])).toEqual({ wageTaxCertificate: null, interviewRows: [] })
  })

  it('stands on the running year alone once it has its own figures', async () => {
    const { lstb, interview, service } = setup()
    interview.seed('u', PREVIOUS, EMPLOYED)
    lstb.seed({ userId: 'u', taxYear: PREVIOUS, ...WAGE })
    interview.seed('u', RUNNING, EMPLOYED)
    lstb.seed({ userId: 'u', taxYear: RUNNING, ...WAGE, bruttoarbeitslohn: '60000', lohnsteuer: '10500' })
    const preview = await service.preview('u', RUNNING)
    expect(preview.standIns).toEqual([])
    expect(preview.estimate.kind).toBe('spanne')
  })

  it('is open, with what is missing, when neither year has a case', async () => {
    const { service } = setup()
    const preview = await service.preview('u', RUNNING)
    expect(preview.standIns).toEqual([])
    expect(preview.estimate.kind).not.toBe('spanne')
    expect(preview.levers).toEqual([])
  })

  it('previews only the running tax year', async () => {
    const { service } = setup()
    await expect(service.preview('u', PREVIOUS)).rejects.toMatchObject({ code: 'PREVIEW_ONLY_RUNNING_YEAR', kind: 'unprocessable' })
    await expect(service.preview('u', RUNNING + 1)).rejects.toMatchObject({ code: 'PREVIEW_ONLY_RUNNING_YEAR' })
  })

  it('takes the running year from its clock', async () => {
    const { service } = setup('2027-01-01')
    expect(service.runningYear()).toBe(2027)
    await expect(service.preview('u', RUNNING)).rejects.toMatchObject({ code: 'PREVIEW_ONLY_RUNNING_YEAR' })
  })

  describe('levers', () => {
    it('keeps the last cent of a pension contribution when computing the remaining room', async () => {
      const { lstb, interview, service } = setup()
      interview.seed('u', PREVIOUS, EMPLOYED)
      lstb.seed({ userId: 'u', taxYear: PREVIOUS, ...ALL_LINES, rvArbeitnehmer: '4464.01' })
      const preview = await service.preview('u', RUNNING)
      const { levers } = preview
      const url = '/v1/steuerjahre/2026/vorschau'
      expect(taxWire.toResponse(url, preview, true)).toMatchObject({ levers: expect.arrayContaining([expect.objectContaining({ enteredEur: { cent: 892801 } })]) })
      expect(taxWire.toResponse(url, preview, false)).toMatchObject({ levers: expect.arrayContaining([expect.objectContaining({ enteredEur: 8928.01 })]) })
      const cap = getTaxYearParameters(RUNNING).provision.maxPensionProvisionEur
      expect(levers.find(lever => lever.id === 'altersvorsorge')).toMatchObject({
        enteredEur: 892801,
        roomEur: cap * 100 - 892801,
      })
    })

    it('lists room for provisions, § 35a and a donation for an employee whose certificate has every line', async () => {
      const { lstb, interview, service } = setup()
      interview.seed('u', PREVIOUS, { ...EMPLOYED, 'haushalt-gate': 'Ja', 'haushalt-handwerker-betrag': '2000' })
      lstb.seed({ userId: 'u', taxYear: PREVIOUS, ...ALL_LINES })
      const { levers } = await service.preview('u', RUNNING)
      expect(levers.map((lever) => lever.id)).toEqual(['altersvorsorge', 'haushalt', 'spende'])
      const cap = getTaxYearParameters(RUNNING).provision.maxPensionProvisionEur
      expect(levers[0]).toMatchObject({ id: 'altersvorsorge', capEur: cap * 100, enteredEur: 892800, roomEur: cap * 100 - 892800 })
      expect(levers[1]).toMatchObject({ id: 'haushalt', craftsmen: { reductionEur: 40000, roomEur: 80000, spendForRoomEur: 400000 }, services: { reductionEur: 0, roomEur: 400000 } })
    })

    it('leaves the room for provisions out when the certificate lacks the Vorsorge lines: unknown is not zero', async () => {
      const { lstb, interview, service } = setup()
      interview.seed('u', PREVIOUS, EMPLOYED)
      lstb.seed({ userId: 'u', taxYear: PREVIOUS, ...WAGE })
      const { levers } = await service.preview('u', RUNNING)
      expect(levers.map((lever) => lever.id)).toEqual(['haushalt', 'spende'])
    })

    it('says when the work expenses are a little below the lump sum', async () => {
      const { lstb, interview, service } = setup()
      interview.seed('u', PREVIOUS, { ...EMPLOYED, fortbildung: 'Ja', 'fortbildung-kosten': '1100' })
      lstb.seed({ userId: 'u', taxYear: PREVIOUS, ...WAGE })
      const { levers } = await service.preview('u', RUNNING)
      expect(levers.find((lever) => lever.id === 'pauschale')).toEqual({ id: 'pauschale', lumpSumEur: 123000, expensesEur: 110000, gapEur: 13000 })
    })
  })

  it('writes one READ row for the preview the user reads, none for the computation alone', async () => {
    const { lstb, interview, service, audit } = setup()
    interview.seed('u', PREVIOUS, EMPLOYED)
    lstb.seed({ userId: 'u', taxYear: PREVIOUS, ...WAGE })
    await service.preview('u', RUNNING)
    expect(audit).toEqual([])
    await service.readForUser('u', RUNNING)
    expect(audit).toMatchObject([{ userId: 'u', action: 'READ', resource: 'vorschau' }])
  })
})

describe('RunningYearPreviewReader (ADR-0129): what the owl and MCP read', () => {
  it('reads the preview of the running year by the preview’s clock, the same values the app’s route returns', async () => {
    const { lstb, interview, service, audit } = setup()
    interview.seed('u', PREVIOUS, EMPLOYED)
    lstb.seed({ userId: 'u', taxYear: PREVIOUS, ...WAGE })
    const reading = await new RunningYearPreviewReader(service).read('u')
    expect(reading).toEqual(await service.preview('u', RUNNING))
    expect(reading).toMatchObject({ taxYear: RUNNING, basedOnYear: PREVIOUS, standIns: ['wageTaxCertificate', 'interviewRows'], estimate: { kind: 'spanne' } })
    // The owl's turn and the MCP gate audit their own read.
    expect(audit).toEqual([])
  })

  it('tells the owl to name it a preview, as a range, with what stood in, and levers without advice', () => {
    const prompt = buildStableSystemPrompt()
    expect(prompt).toContain('16b. Vorschau')
    expect(prompt).toContain('read_year_preview')
    expect(prompt).toContain('standIns')
    expect(prompt).toContain('Spanne')
    expect(prompt).toContain('ohne dem Nutzer zu sagen, was er tun soll')
  })
})


it('never carries last year’s advance payment into the current balance', async () => {
  const { interview,lstb,service } = setup()
  interview.seed('u',RUNNING,EMPLOYED)
  lstb.seed({userId:'u',taxYear:RUNNING,...WAGE})
  const baseline = (await service.preview('u',RUNNING)).estimate
  interview.seed('u',PREVIOUS,{'vorauszahlungen-gate':'Ja','vorauszahlungen-betrag':'1362'})
  expect((await service.preview('u',RUNNING)).estimate).toEqual(baseline)
})
