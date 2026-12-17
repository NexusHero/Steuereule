import { centsFromEuro as eur } from '@steuereule/core'
import { asCents } from '@steuereule/core'
import { centsFromEuro } from '@steuereule/core'
// Fast, no-DB tier (ADR-0004): the parts of the Verlauf that year-history.service.test.ts leaves out, against
// fakes. Two single returns of a couple (one Abgleich per person, B's one-column Bescheid read against the next
// joint year), the checklist „Kommt jedes Jahr wieder“ fed from commute, children, Anlagen and receipt drafts,
// the Kapital and Rente groups, the Unterlagen edge cases and the read audit. All figures are synthetic.
import { describe, expect, it } from 'vitest'
import type { AssessmentPositionValues, FiledElsewhereAnswer, TaxYearStatus } from '@steuereule/core'
import type { ReceiptDraftRecord } from '../src/receipt/document-staging.port.js'
import type { AssessmentRecord } from '../src/assessment/assessment.repository.js'
import { AuditService } from '../src/audit/audit.service.js'
import type { CommuteInputs, CommuteRepository } from '../src/commute/commute.repository.js'
import type { ReceiptRecord } from '../src/receipt/receipt.repository.js'
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'
import { TaxEstimateService } from '../src/tax-estimate/tax-estimate.service.js'
import type { HistoryYearRecord, YearHistoryRepository } from '../src/year-history/year-history.repository.js'
import { YearHistoryInsightsService } from '../src/year-history/year-history-insights.service.js'
import { emptyYearHistoryTrends } from './fakes/year-history-insights.kit.js'
import { YearHistoryService } from '../src/year-history/year-history.service.js'
import { FakeAssessmentRepository } from './fakes/fake-assessment.repository.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeCapitalRepository } from './fakes/fake-capital.repository.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeChildRepository } from './fakes/fake-child.repository.js'
import { FakeFilingVersionRepository } from './fakes/fake-filing-version.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeLinkRepository } from './fakes/fake-link.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeMasterDataRepository } from './fakes/fake-master-data.repository.js'
import { FakePensionRepository } from './fakes/fake-pension.repository.js'
import { FakeReceiptRepository } from './fakes/fake-receipt.repository.js'
import { FakeRentalRepository } from './fakes/fake-rental.repository.js'

const USER = 'user-a'
const spouse = (year: number) => `spouse_${USER}_${year}`
const TODAY = '2026-11-18'

function assessment(userId: string, taxYear: number, values: Record<string, number>, extra: Partial<AssessmentRecord> = {}): AssessmentRecord {
  const s = (v: number | undefined) => (v === undefined ? null : centsFromEuro(v))
  const { vorsorgeaufwand, anrechnung, festgesetzteSteuer, erstattung, ...positions } = values
  return {
    userId,
    taxYear,
    status: 'eingegangen',
    assessmentDate: null,
    appealReason: null,
    fields: { einnahmen: null, vorsorgeaufwand: s(vorsorgeaufwand), anrechnung: s(anrechnung), festgesetzteSteuer: s(festgesetzteSteuer), erstattung: s(erstattung) },
    positions: Object.fromEntries(Object.entries(positions).map(([k, v]) => [k, centsFromEuro(v)])),
    explanations: null,
    ...extra,
  }
}

class FakeYearHistoryRepository implements YearHistoryRepository {
  constructor(private readonly records: HistoryYearRecord[]) {}

  async filingRecord(userId: string, year: number) {
    return (await this.yearsOf(userId)).find(item => item.year === year) ?? { status: null }
  }
  async yearsOf(userId: string): Promise<HistoryYearRecord[]> {
    return userId === USER ? [...this.records].sort((a, b) => a.year - b.year) : []
  }

  async setFiledElsewhere(_userId: string, year: number, answer: FiledElsewhereAnswer, answeredOn: string, status: TaxYearStatus): Promise<void> {
    const others = this.records.filter((r) => r.year !== year)
    this.records.splice(0, this.records.length, ...others, { year, status, hasData: false, filedElsewhere: { answer, answeredOn } })
  }
}

const record = (year: number, status: TaxYearStatus): HistoryYearRecord => ({ year, status, hasData: true, filedElsewhere: null })

function setup(records: HistoryYearRecord[], drafts: ReceiptDraftRecord[] = []) {
  const yearRepo = new FakeYearHistoryRepository(records)
  const assessments = new FakeAssessmentRepository()
  const versions = new FakeFilingVersionRepository()
  const lstb = new FakeLstbRepository()
  const ch = new FakeChSalaryCertificateRepository()
  const interview = new FakeInterviewAnswerRepository()
  const link = new FakeLinkRepository()
  const commutes = new Map<string, CommuteInputs>()
  const commute: CommuteRepository = { findForUserAndYear: async (u, y) => commutes.get(`${u}:${y}`) ?? null, save: async (_u, _y, e) => e }
  const estimates = new TaxEstimateService(taxCaseReaderOver({ wageTaxCertificate: lstb, interview, salaryStatement: ch, masterData: new FakeMasterDataRepository(), commute, coupling: link }))
  const children = new FakeChildRepository()
  const capital = new FakeCapitalRepository()
  const pension = new FakePensionRepository()
  const rental = new FakeRentalRepository()
  const receipts = new FakeReceiptRepository()
  const advisor = { listReceiptDrafts: async (userId: string) => (userId === USER ? drafts : []) }
  const insights = new YearHistoryInsightsService(children, capital, pension, rental, commute, receipts, advisor)
  const auditRepo = new FakeAuditRepository()
  const service = new YearHistoryService(
    yearRepo,
    assessments,
    versions,
    taxCaseReaderOver({ wageTaxCertificate: lstb, salaryStatement: ch, commute, interview, coupling: link }),
    estimates,
    insights,
    emptyYearHistoryTrends(),
    new AuditService(auditRepo),
  )
  return { service, assessments, versions, lstb, interview, link, commutes, children, capital, pension, rental, receipts, auditRepo }
}

const draft = (over: Partial<ReceiptDraftRecord>): ReceiptDraftRecord => ({
  receiptId: 'r-1',
  taxYear: 2026,
  actionId: 'a-1',
  status: 'pending',
  screen: 'kapital',
  field: 'kapitalertraege',
  instance: null,
  person: 'A',
  label: 'Kapitalerträge',
  newValue: '1',
  ...over,
} as ReceiptDraftRecord)

function receipt(over: Partial<ReceiptRecord> & Pick<ReceiptRecord, 'id'>): ReceiptRecord {
  return {
    userId: USER,
    fileName: `${over.id}.pdf`,
    kind: 'Steuerbescheid',
    taxYear: 2024,
    proposalDismissed: false,
    createdAt: new Date('2026-06-01T08:00:00Z'),
    updatedAt: new Date('2026-06-01T08:00:00Z'),
    ...over,
  } as ReceiptRecord
}

describe('YearHistoryService · two single returns of a couple', () => {
  // Person A and Person B (a shadow record kept by A) each filed alone for 2024 and got a Bescheid of their own;
  // 2025 was filed jointly in the app. Both Bescheide assess the same zvE, so splitting gains nothing.
  const singleA: AssessmentPositionValues = {
    bruttoarbeitslohnA: 50_000,
    fahrtwegA: 1_000,
    homeofficeA: 600,
    arbeitsmittelA: 200,
    sonstigeWerbungskostenA: 0,
    werbungskostenA: 1_800,
    vorsorgeaufwand: 9_000,
    sonderausgaben: 36,
    zuVersteuerndesEinkommen: 39_164,
    festgesetzteSteuer: 7_000,
    anrechnung: 7_300,
    erstattung: 300,
  }
  // B's single return: its one column is keyed A in B's own records.
  const singleB: AssessmentPositionValues = { ...singleA, homeofficeA: 1_200, werbungskostenA: 2_400, zuVersteuerndesEinkommen: 38_564, erstattung: 450 }

  function couple() {
    const ctx = setup([record(2024, 'bescheid'), record(2025, 'eingereicht')])
    void ctx.link.upsert(USER, 2024, { personBUserId: spouse(2024), filingType: 'einzel' })
    void ctx.link.upsert(USER, 2025, { personBUserId: spouse(2025), filingType: 'zusammen' })
    ctx.versions.seedEuros({ userId: USER, taxYear: 2024, number: 1, filingType: 'einzel', submittedOn: '2025-04-01', positions: singleA, estimateAtSubmission: null })
    ctx.assessments.seed(assessment(USER, 2024, singleA as Record<string, number>, { assessmentDate: '2025-06-02' }))
    ctx.versions.seedEuros({ userId: spouse(2024), taxYear: 2024, number: 1, filingType: 'einzel', submittedOn: '2025-04-01', positions: singleB, estimateAtSubmission: null })
    // The Finanzamt recognised 150 Homeoffice days instead of 200 for B: 900 € instead of 1.200 €.
    ctx.assessments.seed(
      assessment(spouse(2024), 2024, { ...(singleB as Record<string, number>), homeofficeA: 900, werbungskostenA: 2_100, zuVersteuerndesEinkommen: 39_164 }, { assessmentDate: '2025-06-09' }),
    )
    // 2025 jointly: B's Homeoffice is in the B column now, declared at 1.200 € again.
    ctx.versions.seedEuros({
      userId: USER,
      taxYear: 2025,
      number: 1,
      filingType: 'zusammen',
      submittedOn: '2026-03-10',
      positions: { ...singleA, bruttoarbeitslohnB: 50_000, fahrtwegB: 1_000, homeofficeB: 1_200, arbeitsmittelB: 200, sonstigeWerbungskostenB: 0, werbungskostenB: 2_400 },
      estimateAtSubmission: null,
    })
    return ctx
  }

  it('gives one Abgleich per person: A without a deviation, B with the cut Homeoffice', async () => {
    const { diffs, list } = await couple().service.get(USER, TODAY)
    expect(diffs.map((d) => [d.year, d.person, d.diff.counts.deviations])).toEqual([
      [2024, 'A', 0],
      [2024, 'B', 1],
    ])
    expect(diffs.find((d) => d.person === 'B')!.diff.ownDeviations.map((d) => d.position)).toEqual(['homeofficeA'])
    expect(list.find((l) => l.year === 2024)).toMatchObject({ kind: 'bescheid', filingType: 'einzel', deviations: 1 })
  })

  it('reads the next joint year’s B column as B’s own column for B’s lesson', async () => {
    const { diffs } = await couple().service.get(USER, TODAY)
    const lessonB = diffs.find((d) => d.person === 'B')!.lessons.find((l) => l.position === 'homeofficeA')!
    // 2025 declares homeofficeB = 1.200 €, above the 900 € recognised for 2024.
    expect(lessonB.nextYear).toEqual({ year: 2025, source: 'filed', declared: eur(1_200), declaredAboveRecognised: true })
  })

  it('compares the two single Bescheide with a joint return; equal incomes gain nothing from splitting', async () => {
    const { couples } = await couple().service.get(USER, TODAY)
    // § 32a Abs. 5 EStG: the joint tax is twice the tax on half the joint zvE. With zvE A = zvE B = 39.164 €,
    // half the joint zvE is 39.164 € again, so the joint tax equals the two single taxes: saving 0.
    expect(couples).toHaveLength(1)
    expect(couples[0]).toMatchObject({ year: 2024, status: 'gerechnet', filedAs: 'einzel', approximate: false, jointSaving: 0, jointSavingRange: null })
  })

  it('reports the comparison as incomplete when a Bescheid has no zvE', async () => {
    const ctx = couple()
    ctx.assessments.seed(assessment(spouse(2024), 2024, { festgesetzteSteuer: 7_000, erstattung: 450, werbungskostenA: 2_100 }, { assessmentDate: '2025-06-09' }))
    const { couples } = await ctx.service.get(USER, TODAY)
    expect(couples).toEqual([{ year: 2024, status: 'unvollstaendig', missing: ['personB.zuVersteuerndesEinkommen'] }])
  })

  it('has no comparison while one of the two Bescheide is missing', async () => {
    const ctx = setup([record(2024, 'eingereicht')])
    void ctx.link.upsert(USER, 2024, { personBUserId: spouse(2024), filingType: 'einzel' })
    ctx.assessments.seed(assessment(USER, 2024, singleA as Record<string, number>))
    ctx.versions.seedEuros({ userId: spouse(2024), taxYear: 2024, number: 1, filingType: 'einzel', submittedOn: '2025-04-01', positions: singleB, estimateAtSubmission: null })
    const { couples, list } = await ctx.service.get(USER, TODAY)
    expect(couples).toEqual([])
    expect(list.find((l) => l.year === 2024)!.kind).toBe('eingereicht')
  })
})

describe('YearHistoryService · „Kommt jedes Jahr wieder“ from every source', () => {
  function withLastYear(drafts: ReceiptDraftRecord[] = []) {
    const ctx = setup([record(2025, 'entwurf'), record(2026, 'entwurf')], drafts)
    ctx.commutes.set(`${USER}:2025`, {
      workdays: [1, 2, 3, 4, 5],
      vacationDays: 30,
      sickDays: 0,
      homeOfficeDays: 40,
      oneWayKm: 18,
      transport: null,
      workplace: null,
      travelDays: 180,
      workEquipmentEur: centsFromEuro(300),
      accountFeesEur: centsFromEuro(16),
      professionalBodiesEur: centsFromEuro(120),
    } as unknown as CommuteInputs)
    ctx.lstb.seed({ userId: USER, taxYear: 2025, bruttoarbeitslohn: '48000', lohnsteuer: '6000', sozialversicherung: '9600', kirchensteuer: '420' })
    void ctx.children.create(USER, 2025, { firstName: 'Kim', lastName: 'Beispiel', geburtsdatum: '2019-02-01', childcareEur: centsFromEuro(2400), healthBasicEur: centsFromEuro(180) })
    ctx.capital.seed({ userId: USER, taxYear: 2025, kapitalertraege: centsFromEuro(1500) })
    ctx.pension.seed({ userId: USER, taxYear: 2025, rentenart: 'Betriebsrente', jahresbetrag: centsFromEuro(3600), rentenbeginnJahr: '2022', alterBeiRentenbeginn: null })
    ctx.rental.seed({ id: 'r1', propertyKey: 'whg', userId: USER, taxYear: 2025, mieteinnahmen: asCents(600000), anschaffungskosten: null, baujahr: null, werbungskosten: null })
    ctx.rental.seed({ id: 'r2', propertyKey: 'garage', userId: USER, taxYear: 2025, mieteinnahmen: asCents(60000), anschaffungskosten: null, baujahr: null, werbungskosten: null })
    return ctx
  }

  it('lists last year’s amounts and details as hints for the open year, all still open', async () => {
    const { recurring } = await withLastYear().service.get(USER, TODAY)
    expect(recurring).toMatchObject({ year: 2026, done: 0 })
    const byId = Object.fromEntries(recurring!.items.map((i) => [i.id, i]))
    expect(byId.arbeitsweg).toMatchObject({ lastYear: 2025, lastAmount: null, lastDetail: { km: 18, days: 180 }, currentAmount: null, status: 'offen' })
    expect(byId.homeoffice).toMatchObject({ lastDetail: { km: null, days: 40 } })
    expect([byId.arbeitsmittel, byId.kontofuehrung, byId.berufsverbaende].map((i) => i?.lastAmount)).toEqual([eur(300), eur(16), eur(120)])
    expect([byId.kinderbetreuung, byId['krankenkasse-kind']].map((i) => i?.lastAmount)).toEqual([eur(2_400), eur(180)])
    expect(byId.kirchensteuer?.lastAmount).toBe(eur(420))
    expect(byId.kapitalertraege?.lastAmount).toBe(eur(1_500))
    expect(byId.rente?.lastAmount).toBe(eur(3_600))
    // Both rental objects of the year add up: 6.000 + 600 = 6.600 €.
    expect(byId.vermietung?.lastAmount).toBe(eur(6_600))
    expect(recurring!.open).toBe(recurring!.items.length)
  })

  it('marks what the open year’s receipts proposed or took over, only Person A’s drafts of that year', async () => {
    const drafts = [
      draft({ actionId: 'p', status: 'pending', screen: 'kapital' as ReceiptDraftRecord['screen'], field: 'kapitalertraege' }),
      draft({ actionId: 'u', status: 'applied', screen: 'commute' as ReceiptDraftRecord['screen'], field: 'workEquipmentEur' }),
      // Another year and Person B: not the open year's checklist.
      draft({ actionId: 'y', taxYear: 2025, status: 'applied', screen: 'rente' as ReceiptDraftRecord['screen'], field: 'jahresbetrag' }),
      draft({ actionId: 'b', person: 'B', status: 'applied', screen: 'kind' as ReceiptDraftRecord['screen'], field: 'childcareEur' }),
    ]
    const { recurring } = await withLastYear(drafts).service.get(USER, TODAY)
    const receiptOf = (id: string) => recurring!.items.find((i) => i.id === id)!.receipt
    expect(receiptOf('kapitalertraege')).toBe('vorschlag')
    expect(receiptOf('arbeitsmittel')).toBe('uebernommen')
    expect(receiptOf('rente')).toBeNull()
    expect(receiptOf('kinderbetreuung')).toBeNull()
  })

  it('counts an item as done once the open year has its own amount, and never copies last year’s', async () => {
    const ctx = withLastYear()
    ctx.capital.seed({ userId: USER, taxYear: 2026, kapitalertraege: centsFromEuro(900) })
    const { recurring } = await ctx.service.get(USER, TODAY)
    expect(recurring!.items.find((i) => i.id === 'kapitalertraege')).toMatchObject({ lastAmount: eur(1_500), currentAmount: eur(900), status: 'erledigt' })
    expect(recurring!.done).toBe(1)
    expect(recurring!.items.find((i) => i.id === 'rente')!.currentAmount).toBeNull()
  })

  it('has no checklist when no open year has data', async () => {
    const { recurring } = await setup([record(2024, 'eingereicht')]).service.get(USER, TODAY)
    expect(recurring).toBeNull()
  })
})

describe('YearHistoryService · Kapital and Rente groups', () => {
  it('follows Kapitalerträge per year against the Sparer-Pauschbetrag of a single return', async () => {
    const ctx = setup([record(2024, 'entwurf'), record(2025, 'entwurf')])
    ctx.capital.seed({ userId: USER, taxYear: 2024, kapitalertraege: centsFromEuro(3000), sparerPauschbetrag: centsFromEuro(1000) })
    ctx.capital.seed({ userId: USER, taxYear: 2025, kapitalertraege: centsFromEuro(400) })
    const { groups } = await ctx.service.get(USER, TODAY)
    // § 20 Abs. 9 S. 1 EStG (since 2023): 1.000 € for a single return. 2024: 3.000 − 1.000 = 2.000 € above it.
    // 2025: no amount used entered, so the used part is the income itself, 400 € < 1.000 €: not fully used.
    expect(groups.capital!.years).toEqual([
      { year: 2024, income: eur(3_000), allowanceLimit: eur(1_000), allowanceUsed: eur(1_000), aboveAllowance: eur(2_000), fullyUsed: true, favourableCheck: null },
      { year: 2025, income: eur(400), allowanceLimit: eur(1_000), allowanceUsed: eur(400), aboveAllowance: eur(0), fullyUsed: false, favourableCheck: null },
    ])
  })

  it('names the pension’s start year and the Besteuerungsanteil it fixes', async () => {
    const ctx = setup([record(2024, 'entwurf'), record(2025, 'entwurf')])
    ctx.pension.seed({ userId: USER, taxYear: 2024, rentenart: 'GesetzlicheRente', jahresbetrag: centsFromEuro(14400), rentenbeginnJahr: '2020', alterBeiRentenbeginn: null })
    ctx.pension.seed({ userId: USER, taxYear: 2025, rentenart: 'GesetzlicheRente', jahresbetrag: centsFromEuro(14800), rentenbeginnJahr: '2020', alterBeiRentenbeginn: null })
    const { groups } = await ctx.service.get(USER, TODAY)
    // § 22 Nr. 1 S. 3 Buchst. a Doppelbuchst. aa EStG, table: Rentenbeginn 2020 → 80 %. The Rentenfreibetrag is
    // fixed from 2021, the first full year, which the app does not hold: no allowance, no taxable part.
    expect(groups.pension).toMatchObject({ startYear: 2020, sharePercent: 80, allowanceYear: 2021, allowance: null })
    expect(groups.pension!.years).toEqual([
      { year: 2024, amount: eur(14_400), taxablePart: null },
      { year: 2025, amount: eur(14_800), taxablePart: null },
    ])
  })
})

describe('YearHistoryService · Unterlagen edge cases', () => {
  it('keeps only Steuerbescheide with a year, oldest upload first, and reads odd appeal fields as unknown', async () => {
    const ctx = setup([record(2024, 'bescheid')])
    ctx.assessments.seed(
      assessment(USER, 2024, { festgesetzteSteuer: 5_000, erstattung: 100 }, {
        status: 'einspruch-eingelegt',
        appealReason: 'kein-bekannter-grund',
        appealOutcomeAmount: 'viel' as never, // simulate a damaged external record
      }),
    )
    ctx.receipts.seed(receipt({ id: 'later', createdAt: new Date('2026-07-01T08:00:00Z') }))
    ctx.receipts.seed(receipt({ id: 'earlier', createdAt: new Date('2026-05-01T08:00:00Z') }))
    ctx.receipts.seed(receipt({ id: 'bescheinigung', kind: 'Steuerbescheinigung' }))
    ctx.receipts.seed(receipt({ id: 'no-year', taxYear: null }))
    const { documents } = await ctx.service.get(USER, TODAY)
    expect(documents).toHaveLength(1)
    expect(documents[0]!.documents.map((d) => d.receiptId)).toEqual(['earlier', 'later'])
    expect(documents[0]).toMatchObject({ year: 2024, submittedOn: null, wait: null })
    expect(documents[0]!.appeals).toEqual([{ person: 'A', date: null, reason: null, outcome: null, amount: null }])
  })

  it('reads a negative appeal outcome as a whole number', async () => {
    const ctx = setup([record(2024, 'bescheid')])
    ctx.assessments.seed(assessment(USER, 2024, { festgesetzteSteuer: 5_000 }, { appealDate: '2026-02-01', appealReason: 'betrag-falsch', appealOutcome: 'abgelehnt', appealOutcomeAmount: centsFromEuro(-50) }))
    const { documents } = await ctx.service.get(USER, TODAY)
    expect(documents[0]!.appeals).toEqual([{ person: 'A', date: '2026-02-01', reason: 'betrag-falsch', outcome: 'abgelehnt', amount: eur(-50) }])
  })

  it('lists no year that has no Bescheid upload, no submission and no Einspruch', async () => {
    const { documents } = await setup([record(2025, 'entwurf')]).service.get(USER, TODAY)
    expect(documents).toEqual([])
  })
})

describe('YearHistoryService · read audit', () => {
  it('writes one READ of the Verlauf per call, for the reading account only', async () => {
    const { service, auditRepo } = setup([record(2025, 'entwurf')])
    await service.get(USER, TODAY)
    expect((await auditRepo.findOwnRows(USER)).map((r) => [r.action, r.resource])).toEqual([['READ', 'verlauf']])
    expect(await auditRepo.findOwnRows('someone-else')).toEqual([])
  })
})
