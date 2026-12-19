import { centsFromEuro, euroFromCents } from '@steuereule/core'
import { exactRappenFromText } from '@steuereule/core'
// Fast, no-DB tier (ADR-0004): the Abgabe (ADR-0098 §8) against fakes. The user prints the forms, files
// them himself and says so in the cockpit; the version frozen then is what the Bescheid-Abgleich compares.
import { describe, expect, it } from 'vitest'
import type { CrossBorderSalaryStatementRecord } from '../src/ch-salary-certificate/ch-salary-certificate.repository.js'
import type { CommuteInputs } from '../src/commute/commute.repository.js'
import { ConflictError, InvalidInputError, NotFoundError } from '../src/common/domain-error.js'
import { SubmissionService } from '../src/submission/submission.service.js'
import { TaxEstimateService } from '../src/tax-estimate/tax-estimate.service.js'
import type { YearHistoryRepository } from '../src/year-history/year-history.repository.js'
import { YearHistoryService } from '../src/year-history/year-history.service.js'
import { emptyYearHistoryInsights, emptyYearHistoryTrends } from './fakes/year-history-insights.kit.js'
import { FakeAssessmentRepository } from './fakes/fake-assessment.repository.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeCommuteRepository } from './fakes/fake-commute.repository.js'
import { FakeFilingVersionRepository } from './fakes/fake-filing-version.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeLinkRepository } from './fakes/fake-link.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeMasterDataRepository } from './fakes/fake-master-data.repository.js'
import { FakeSubmissionRepository } from './fakes/fake-submission.repository.js'
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'

const USER = 'user-a'
const OTHER = 'user-b'
const YEAR = 2025
const TODAY = '2026-11-18'

const commute = (workEquipmentEur: number): CommuteInputs => ({
  workdays: [1, 2, 3, 4, 5],
  vacationDays: 0,
  sickDays: 0,
  homeOfficeDays: 0,
  oneWayKm: null,
  transport: null,
  workplace: null,
  workEquipmentEur: centsFromEuro(workEquipmentEur),
})

function setup() {
  const versions = new FakeFilingVersionRepository()
  const audit = new FakeAuditRepository()
  const submissions = new FakeSubmissionRepository(versions, audit)
  const assessments = new FakeAssessmentRepository()
  const lstb = new FakeLstbRepository()
  const ch = new FakeChSalaryCertificateRepository()
  const interview = new FakeInterviewAnswerRepository()
  const link = new FakeLinkRepository()
  const commutes = new FakeCommuteRepository()
  const estimates = new TaxEstimateService(taxCaseReaderOver({ wageTaxCertificate: lstb, interview, salaryStatement: ch, masterData: new FakeMasterDataRepository(), commute: commutes, coupling: link }))
  const service = new SubmissionService(submissions, versions, assessments, taxCaseReaderOver({ wageTaxCertificate: lstb, salaryStatement: ch, commute: commutes, interview, coupling: link }), estimates)

  submissions.seedYear(USER, YEAR)
  lstb.seed({ userId: USER, taxYear: YEAR, bruttoarbeitslohn: '48200', lohnsteuer: '7457', sozialversicherung: '9880' })
  interview.seed(USER, YEAR, { job: 'Angestellt', familienstand: 'Ledig', ausland: 'Nein', kinder: 'Nein' })
  void commutes.save(USER, YEAR, commute(1_400))

  const yearRepo: YearHistoryRepository = {
    filingRecord: async (userId, year) => ({ status: await submissions.yearStatus(userId, year) }),
    yearsOf: async (userId) => ((await submissions.yearStatus(userId, YEAR)) === null ? [] : [{ year: YEAR, status: await submissions.yearStatus(userId, YEAR), hasData: true, filedElsewhere: null }]),
    setFiledElsewhere: async () => undefined,
  }
  const history = new YearHistoryService(yearRepo, assessments, versions, taxCaseReaderOver({ wageTaxCertificate: lstb, salaryStatement: ch, commute: commutes, interview, coupling: link }), estimates, emptyYearHistoryInsights(commutes), emptyYearHistoryTrends())
  return { service, submissions, versions, assessments, audit, commutes, estimates, history, link, lstb, interview, ch }
}

const bescheid = (assessments: FakeAssessmentRepository, values: Record<string, number>) =>
  Promise.all(Object.entries(values).map(([field, value]) => assessments.setField(USER, YEAR, field as never, centsFromEuro(value))))

describe('SubmissionService.submit', () => {
  it('freezes the return as it stands today, in the positions of the Bescheid-Abgleich', async () => {
    const { service, versions, estimates, audit } = setup()

    const result = await service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)

    expect(result).toEqual({ status: 'eingereicht', submittedOn: '2026-03-14', replacedPrevious: false })
    const version = (await versions.findLatest(USER, YEAR))!
    expect(version).toMatchObject({ userId: USER, taxYear: YEAR, number: 1, filingType: 'einzel', submittedOn: '2026-03-14' })
    const estimate = await estimates.getState(USER, YEAR)
    if (estimate.kind !== 'spanne') throw new Error('the fixture must be estimable')
    const mid = (r: { from: number; to: number }) => centsFromEuro(Math.round((r.from + r.to) / 200))
    expect(version.positions).toMatchObject({
      bruttoarbeitslohnA: centsFromEuro(48_200),
      arbeitsmittelA: centsFromEuro(1_400),
      werbungskostenA: centsFromEuro(1_400),
      zuVersteuerndesEinkommen: mid(estimate.taxableIncome),
      festgesetzteSteuer: mid(estimate.incomeTax),
      anrechnung: centsFromEuro(7_457),
      erstattung: mid(estimate.result),
    })
    expect(version.positions.bruttoarbeitslohnB).toBeUndefined()
    expect(version.estimateAtSubmission).toEqual(estimate.result)
    expect(audit.all()).toContainEqual(expect.objectContaining({ userId: USER, action: 'WRITE', resource: 'abgabe' }))
  })

  // Synthetic figures. The frozen declared side is the estimate's own result, not a second assembly of the facts.
  const swissCertificate = (): CrossBorderSalaryStatementRecord => ({
    userId: USER,
    taxYear: YEAR,
    fields: { 'bruttolohn-total': exactRappenFromText('60000'), 'ahv-beitraege': exactRappenFromText('4000'), 'berufliche-vorsorge': exactRappenFromText('3000'), quellensteuer: exactRappenFromText('2000') } as CrossBorderSalaryStatementRecord['fields'],
    bemerkungen: null,
    saeule3aChf: null,
    krankenkasseChf: null,
    exchangeRateMonth: '2025-12',
    exchangeRateValue: 1,
    exchangeRateMode: 'amtlich',
    exchangeRateReceiptId: null,
    nGre: { familienzulagenChf: exactRappenFromText('0'), krankentaggeldChf: exactRappenFromText('0'), pkArbeitnehmerChf: exactRappenFromText('3000'), pkArbeitgeberChf: exactRappenFromText('3000') } as unknown as CrossBorderSalaryStatementRecord['nGre'],
  })

  it('freezes the German and the Swiss wage of one year together, the Werbungskosten the estimate used and no prepayments as credit', async () => {
    const { service, versions, estimates, ch, interview } = setup()
    interview.seed(USER, YEAR, { job: 'Angestellt', familienstand: 'Ledig', ausland: 'Ja, in die Schweiz', kinder: 'Nein', 'ch-wohnsitz': 'Deutschland', 'ch-nichtrueckkehrtage': '0', 'vorauszahlungen-gate': 'Ja', 'vorauszahlungen-betrag': '9000' })
    ch.seed(swissCertificate())

    await service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)

    const estimate = await estimates.getState(USER, YEAR)
    if (estimate.kind !== 'spanne') throw new Error('the fixture must be estimable')
    const person = estimate.breakdown!.persons![0]!
    const positions = (await versions.findLatest(USER, YEAR))!.positions
    // The German certificate says 48.200 €, the Swiss one 60.000 CHF at the rate 1: both are declared.
    expect(person.grossWageEur).toBe(10_820_000)
    expect(positions.bruttoarbeitslohnA).toBe(person.grossWageEur!)
    expect(positions.werbungskostenA).toBe(person.workExpensesEur!)
    // Wage tax and Swiss withholding tax, not the 9.000 € prepaid.
    expect(positions.anrechnung).toBe(person.wageTaxEur!)
    expect(positions.anrechnung).toBeLessThan(900_000 + (person.wageTaxEur ?? 0))
    expect(estimate.prepayments).toBe(900_000)
  })

  it('a second submission replaces the version (a corrected return) and says so', async () => {
    const { service, versions, commutes } = setup()
    await service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)
    await commutes.save(USER, YEAR, commute(1_900))

    const result = await service.submit(USER, YEAR, { submittedOn: '2026-04-02' }, TODAY)

    expect(result).toEqual({ status: 'eingereicht', submittedOn: '2026-04-02', replacedPrevious: true })
    const version = (await versions.findLatest(USER, YEAR))!
    expect(version.number).toBe(2)
    expect(version.positions.arbeitsmittelA).toBe(centsFromEuro(1_900))
    expect(await versions.listLatestForUser(USER)).toHaveLength(1)
    await service.withdraw(USER, YEAR, (await service.state(USER, YEAR))?.versionId ?? '')
    expect(await service.state(USER, YEAR)).toEqual({ status: 'eingereicht', submittedOn: '2026-03-14', versionId: expect.any(String), withdrawable: true })
    expect((await versions.findLatest(USER, YEAR))?.number).toBe(1)
  })

  it('freezes Person B’s columns in a joint return this account keeps', async () => {
    const { service, versions, link, lstb, interview, commutes } = setup()
    const spouse = `spouse_${USER}_${YEAR}`
    await link.upsert(USER, YEAR, { personBUserId: spouse, filingType: 'zusammen' })
    interview.seed(USER, YEAR, { job: 'Angestellt', familienstand: 'Verheiratet', ausland: 'Nein', kinder: 'Nein', 'partner-job': 'Angestellt' })
    lstb.seed({ userId: spouse, taxYear: YEAR, bruttoarbeitslohn: '41200', lohnsteuer: '4861', sozialversicherung: '8690' })
    await commutes.save(spouse, YEAR, commute(210))

    await service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)

    const version = (await versions.findLatest(USER, YEAR))!
    expect(version.filingType).toBe('zusammen')
    expect(version.positions).toMatchObject({ bruttoarbeitslohnA: centsFromEuro(48_200), bruttoarbeitslohnB: centsFromEuro(41_200), arbeitsmittelB: centsFromEuro(210), werbungskostenB: centsFromEuro(1_230) })
  })

  it.each([
    ['14.03.2026', 'format'],
    ['2026-02-30', 'format'],
    ['2026-11-19', 'in-der-zukunft'],
    ['2025-12-31', 'vor-jahresende'],
  ])('refuses the date %s (%s) and freezes nothing', async (submittedOn, problem) => {
    const { service, versions } = setup()
    const error = await service.submit(USER, YEAR, { submittedOn }, TODAY).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(InvalidInputError)
    expect(error).toMatchObject({ code: 'SUBMISSION_DATE_INVALID', details: { problem } })
    expect(await versions.findLatest(USER, YEAR)).toBeNull()
  })

  it('needs a year the user has started', async () => {
    const { service } = setup()
    await expect(service.submit(USER, 2024, { submittedOn: '2026-03-14' }, TODAY)).rejects.toMatchObject({ code: 'TAX_YEAR_NOT_FOUND' })
    await expect(service.submit(USER, 2024, { submittedOn: '2026-03-14' }, TODAY)).rejects.toBeInstanceOf(NotFoundError)
  })

  it('refuses an Eckjahr: there is nothing filed in the app', async () => {
    const { service, submissions } = setup()
    submissions.seedYear(USER, YEAR, 'extern-erledigt')
    await expect(service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)).rejects.toMatchObject({ code: 'SUBMISSION_NOT_ALLOWED', details: { status: 'extern-erledigt' } })
  })

  it('refuses once a Bescheid is recorded: the diff must not move under it', async () => {
    const { service, assessments } = setup()
    await service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)
    await bescheid(assessments, { erstattung: 400 })
    const error = await service.submit(USER, YEAR, { submittedOn: '2026-04-02' }, TODAY).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ConflictError)
    expect(error).toMatchObject({ code: 'SUBMISSION_HAS_ASSESSMENT' })
  })
})

describe('SubmissionService.withdraw', () => {
  it('undoes the submission: the version is gone and the year is a draft again', async () => {
    const { service, versions, submissions } = setup()
    await service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)

    await service.withdraw(USER, YEAR, (await service.state(USER, YEAR))?.versionId ?? '')

    expect(await versions.findLatest(USER, YEAR)).toBeNull()
    expect(await submissions.yearStatus(USER, YEAR)).toBe('entwurf')
    expect(await service.state(USER, YEAR)).toBeNull()
  })

  it('is blocked once a Bescheid is recorded', async () => {
    const { service, assessments, versions } = setup()
    await service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)
    await bescheid(assessments, { festgesetzteSteuer: 6_000 })
    const error = await service.withdraw(USER, YEAR, (await service.state(USER, YEAR))?.versionId ?? '').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ConflictError)
    expect(error).toMatchObject({ code: 'SUBMISSION_HAS_ASSESSMENT' })
    expect(await versions.findLatest(USER, YEAR)).not.toBeNull()
  })

  it('has nothing to undo before a submission, and never another account’s', async () => {
    const { service } = setup()
    await expect(service.withdraw(USER, YEAR, (await service.state(USER, YEAR))?.versionId ?? '')).rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' })
    await service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)
    await expect(service.withdraw(OTHER, YEAR, 'v1')).rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' })
    expect(await service.state(OTHER, YEAR)).toBeNull()
  })
})

describe('SubmissionService.state (the cockpit)', () => {
  it('is null before, and the date and whether it can still be undone after', async () => {
    const { service, assessments } = setup()
    expect(await service.state(USER, YEAR)).toBeNull()
    await service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)
    expect(await service.state(USER, YEAR)).toEqual({ status: 'eingereicht', submittedOn: '2026-03-14', versionId: expect.any(String), withdrawable: true })
    await bescheid(assessments, { erstattung: 400 })
    expect(await service.state(USER, YEAR)).toEqual({ status: 'eingereicht', submittedOn: '2026-03-14', versionId: expect.any(String), withdrawable: false })
  })
})

describe('the Verlauf after the Abgabe (ADR-0098 §1, §8)', () => {
  it('shows the year as submitted and waiting for its Bescheid', async () => {
    const { service, history } = setup()
    await service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)
    const verlauf = await history.get(USER, TODAY)
    // The other years of the Festsetzungsfrist are gap years without data (ADR-0099 §1).
    expect(verlauf.list.filter((l) => l.hasData).map((l) => [l.year, l.status, l.kind, l.noDiffReason])).toEqual([[YEAR, 'eingereicht', 'eingereicht', 'kein-bescheid']])
    expect(verlauf.openItems.filter((i) => i.year === YEAR).map((i) => [i.year, i.kind])).toEqual([[YEAR, 'wartet-auf-bescheid']])
  })

  it('diffs the Bescheid against the frozen version, not against answers changed afterwards', async () => {
    const { service, history, versions, assessments, commutes } = setup()
    await service.submit(USER, YEAR, { submittedOn: '2026-03-14' }, TODAY)
    const filed = (await versions.findLatest(USER, YEAR))!.positions
    // After filing, the user raises the Arbeitsmittel; the Finanzamt recognises only 900 of the filed 1.400.
    await commutes.save(USER, YEAR, commute(2_500))
    await bescheid(assessments, { ...Object.fromEntries(Object.entries(filed).map(([id, value]) => [id, euroFromCents(value)])), arbeitsmittelA: 900, werbungskostenA: 1_230 })
    await assessments.setDate(USER, YEAR, '2026-10-30')

    const verlauf = await history.get(USER, TODAY)

    expect(verlauf.list.find((l) => l.year === YEAR)).toMatchObject({ year: YEAR, kind: 'bescheid', deviations: 1, noDiffReason: null })
    const diff = verlauf.diffs.find((d) => d.year === YEAR)!
    expect(diff.submittedOn).toBe('2026-03-14')
    expect(diff.diff.ownDeviations.map((d) => [d.position, d.declared, d.assessed])).toEqual([['arbeitsmittelA', centsFromEuro(1_400), centsFromEuro(900)]])
  })
})
