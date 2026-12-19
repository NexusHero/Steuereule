import { centsFromEuro } from '@steuereule/core'
import { exactRappenFromText } from '@steuereule/core'
// Fast, no-DB unit tier (ADR-0004): KapitalService against FakeKapitalRepository +
// FakeInterviewAnswerRepository + FakeLstbRepository + FakeTaxYearRepository + FakeAuditRepository.
// Mirrors rente.service.test.ts. The full real-Postgres proof (ciphertext at rest, audit
// atomicity, cross-user isolation, the real fold through Prisma) lives in
// test/acceptance/req-025-kapital.test.ts.
import { beforeEach, describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { bankRegisterEnabled, CapitalService } from '../src/capital/capital.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeCapitalRepository } from './fakes/fake-capital.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeTaxYearRepository } from './fakes/fake-tax-year.repository.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeMasterDataRepository } from './fakes/fake-master-data.repository.js'
import { FakeLinkRepository } from './fakes/fake-link.repository.js'
import { FakeChildRepository } from './fakes/fake-child.repository.js'
import { FakeRentalRepository } from './fakes/fake-rental.repository.js'
import { FakePensionRepository } from './fakes/fake-pension.repository.js'
import { TaxEstimateService } from '../src/tax-estimate/tax-estimate.service.js'
import type { CommuteRepository } from '../src/commute/commute.repository.js'
import type { CrossBorderSalaryStatementRecord } from '../src/ch-salary-certificate/ch-salary-certificate.repository.js'
import type { MasterDataRecord } from '../src/master-data/master-data.repository.js'
import { incomeTax, soliExemptionLimits, solidaritaetszuschlag, solidaritaetszuschlagInCents, splittingTariff } from '@steuereule/core'
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'

/** Person B agreed to the joint year (decision 3); without it Person A's readers do not reach B. */
const B_AGREED = new Date('2026-01-10T09:00:00Z')

const USER_ID = 'user-1'
const TAX_YEAR = 2026
const NO_COMMUTE: CommuteRepository = { findForUserAndYear: async () => null, save: async (_u, _y, e) => e }

/** A Swiss Lohnausweis at 1,07 with the usual deductions (made-up figures). */
const swissCertificate = (userId: string, grossChf: string, withholdingChf: string): CrossBorderSalaryStatementRecord => ({
  userId,
  taxYear: 2025,
  fields: { 'bruttolohn-total': exactRappenFromText(grossChf), 'ahv-beitraege': exactRappenFromText(String(Math.round(Number(grossChf) * 0.074))), 'berufliche-vorsorge': exactRappenFromText('4500'), quellensteuer: exactRappenFromText(withholdingChf) } as CrossBorderSalaryStatementRecord['fields'],
  bemerkungen: null,
  saeule3aChf: null,
  krankenkasseChf: null,
  exchangeRateMonth: '2025-12',
  exchangeRateValue: 1.07,
  exchangeRateMode: 'amtlich',
  exchangeRateReceiptId: null,
  nGre: { familienzulagenChf: exactRappenFromText('0'), krankentaggeldChf: exactRappenFromText('0'), pkArbeitnehmerChf: exactRappenFromText('4500'), pkArbeitgeberChf: exactRappenFromText('4500') } as unknown as CrossBorderSalaryStatementRecord['nGre'],
})

describe('KapitalService', () => {
  let repository: FakeCapitalRepository
  let interviewRepository: FakeInterviewAnswerRepository
  let lstbRepository: FakeLstbRepository
  let taxYearRepository: FakeTaxYearRepository
  let auditRepository: FakeAuditRepository
  let ch: FakeChSalaryCertificateRepository
  let masterData: FakeMasterDataRepository
  let link: FakeLinkRepository
  let pension: FakePensionRepository
  let estimates: TaxEstimateService
  let service: CapitalService

  beforeEach(() => {
    repository = new FakeCapitalRepository()
    interviewRepository = new FakeInterviewAnswerRepository()
    lstbRepository = new FakeLstbRepository()
    taxYearRepository = new FakeTaxYearRepository()
    auditRepository = new FakeAuditRepository()
    ch = new FakeChSalaryCertificateRepository()
    masterData = new FakeMasterDataRepository()
    link = new FakeLinkRepository()
    pension = new FakePensionRepository()
    // The Cockpit estimate over the same records: the mask compares on its figures.
    estimates = new TaxEstimateService(taxCaseReaderOver({ wageTaxCertificate: lstbRepository, interview: interviewRepository, salaryStatement: ch, masterData, commute: NO_COMMUTE, coupling: link, children: new FakeChildRepository(), rental: new FakeRentalRepository(), pension, capital: repository }))
    service = new CapitalService(repository, interviewRepository, taxYearRepository, new AuditService(auditRepository), estimates)
  })

  it('waits for the reader rollout in production', () => {
    const env = { NODE_ENV: 'production', K_SERVICE: 'app' }
    expect(bankRegisterEnabled(env)).toBe(false)
    expect(bankRegisterEnabled({ ...env, BANK_CERTIFICATES_ENABLED: 'true' })).toBe(true)
  })

  it('does not silently save a joint household register under the second login', async () => {
    await link.upsert('a', TAX_YEAR, { personBUserId: 'b', filingType: 'zusammen', personBConsentedAt: new Date() })
    interviewRepository.seed('b', TAX_YEAR, { 'kap-depot': 'Deutscher Broker' })
    const household = new CapitalService(repository, interviewRepository, taxYearRepository, new AuditService(auditRepository), estimates, link)
    const row = { name: 'Süd', inhaber: 'B' as const, kapitalertraege: centsFromEuro(2100), sparerPauschbetrag: centsFromEuro(0),
      kapitalertragsteuer: centsFromEuro(13.45), kirchensteuer: centsFromEuro(0), solidaritaetszuschlag: centsFromEuro(0) }
    await expect(household.replaceCertificates('b', TAX_YEAR, [row])).rejects.toMatchObject({ code: 'FIELD_VALUE_INVALID' })
    expect(await repository.findForUserAndYear('b', TAX_YEAR)).toBeNull()
  })

  it('replaces bank rows atomically and never adds a certificate twice on retry', async () => {
    interviewRepository.seed(USER_ID, TAX_YEAR, { 'kap-depot': 'Deutscher Broker' })
    const row = { name: 'Nord', inhaber: 'A' as const, kapitalertraege: centsFromEuro(2100), sparerPauschbetrag: centsFromEuro(0),
      kapitalertragsteuer: centsFromEuro(13.45), kirchensteuer: centsFromEuro(0), solidaritaetszuschlag: centsFromEuro(0) }
    const rows = [row, { ...row, name: 'West' }]
    for (let i = 0; i < 2; i++) expect((await service.replaceCertificates(USER_ID, TAX_YEAR, rows)).kapitalertragsteuer.value).toBe(2690)
    await expect(service.replaceCertificates(USER_ID, TAX_YEAR, [row, row])).rejects.toMatchObject({ code: 'FIELD_VALUE_INVALID' })
    expect((await service.getState(USER_ID, TAX_YEAR)).certificates).toEqual(rows)
    expect((await service.getState(USER_ID, TAX_YEAR - 1)).certificates ?? []).toEqual([])
    await expect(service.setField(USER_ID, TAX_YEAR, 'kirchensteuer', { kind: 'erfasst', value: centsFromEuro(1) })).rejects.toMatchObject({ code: 'FIELD_VALUE_INVALID' })
    expect((await service.replaceCertificates(USER_ID, TAX_YEAR, [row])).kapitalertraege.value).toBe(210000)
    expect((await service.replaceCertificates(USER_ID, TAX_YEAR, [])).kapitalertraege.kind).toBe('offen')
  })

  describe('getState — the honest empty mask and the depot-Einordnung', () => {
    it('a fresh tax year returns the field offen, depot unbekannt, no READ audit entry', async () => {
      const state = await service.getState(USER_ID, TAX_YEAR)

      expect(state.kapitalertraege).toEqual({ kind: 'offen' })
      expect(state.depot).toEqual({ kind: 'unbekannt' })
      expect(state.items).toEqual([])
      expect(state.status).toMatchObject({ kind: 'offen', einnahmen: 0, openItems: 1 })
      expect(auditRepository.all()).toEqual([])
    })

    it('derives the depot-Einordnung from the stored kap-depot answer — never a column of its own', async () => {
      interviewRepository.seed(USER_ID, TAX_YEAR, { 'kap-depot': 'Ausländischer Broker' })

      const state = await service.getState(USER_ID, TAX_YEAR)
      expect(state.depot).toEqual({ kind: 'auslaendischer-broker' })
    })

    it('re-entry reflects stored facts and appends a READ audit entry', async () => {
      repository.seed({ userId: USER_ID, taxYear: TAX_YEAR, kapitalertraege: centsFromEuro(2500) })
      interviewRepository.seed(USER_ID, TAX_YEAR, { 'kap-depot': 'Deutscher Broker' })

      const state = await service.getState(USER_ID, TAX_YEAR)

      expect(state.kapitalertraege).toEqual({ kind: 'erfasst', value: centsFromEuro(2500) })
      expect(state.depot).toEqual({ kind: 'deutscher-broker' })
      expect(state.items).toEqual([{ id: 'kapital', amount: centsFromEuro(2500), provenance: 'eingabe' }])
      expect(state.status).toEqual({ kind: 'bestimmt', einnahmen: centsFromEuro(2500), vorsorgeaufwand: 0, anrechnung: 0 })
      expect(auditRepository.all()).toMatchObject([{ userId: USER_ID, action: 'READ', resource: 'kapital' }])
    })

    it('is scoped strictly to userId and steuerjahr', async () => {
      repository.seed({ userId: 'someone-else', taxYear: TAX_YEAR, kapitalertraege: centsFromEuro(1) })

      const state = await service.getState(USER_ID, TAX_YEAR)
      expect(state.kapitalertraege).toEqual({ kind: 'offen' })
    })
  })

  describe('setFeld — the guided mask', () => {
    it('captures the Kapitalerträge and folds them through the core', async () => {
      const state = await service.setField(USER_ID, TAX_YEAR, 'kapitalertraege', { kind: 'erfasst', value: centsFromEuro(2500) })

      expect(state.kapitalertraege).toEqual({ kind: 'erfasst', value: centsFromEuro(2500) })
      expect(state.items).toEqual([{ id: 'kapital', amount: centsFromEuro(2500), provenance: 'eingabe' }])
      expect(state.status).toEqual({ kind: 'bestimmt', einnahmen: centsFromEuro(2500), vorsorgeaufwand: 0, anrechnung: 0 })
    })

    it('accepts unklar — the field stays honestly unreadable, the fold stays offen', async () => {
      const state = await service.setField(USER_ID, TAX_YEAR, 'kapitalertraege', { kind: 'unklar' })

      expect(state.kapitalertraege).toEqual({ kind: 'unklar' })
      expect(state.items).toEqual([])
      expect(state.status).toMatchObject({ kind: 'offen', openItems: 1 })
    })

    it('rejects an erfasst without a valid amount (400)', async () => {
      await expect(service.setField(USER_ID, TAX_YEAR, 'kapitalertraege', { kind: 'erfasst' })).rejects.toThrow('must be non-negative')
      await expect(service.setField(USER_ID, TAX_YEAR, 'kapitalertraege', { kind: 'erfasst', value: centsFromEuro(-1) })).rejects.toThrow('must be non-negative')
    })

    it('a Krypto-Anleger reads offen with the gate named (ADR-032)', async () => {
      interviewRepository.seed(USER_ID, TAX_YEAR, { einkuenfte: 'Kapitalerträge', 'kap-depot': 'Krypto' })

      const state = await service.setField(USER_ID, TAX_YEAR, 'kapitalertraege', { kind: 'erfasst', value: centsFromEuro(2500) })

      expect(state.depot).toEqual({ kind: 'krypto' })
      expect(state.status).toMatchObject({ kind: 'offen', gated: ['Kapital'] })
    })
  })

  describe('getGuenstigerpruefung — § 32d Abs. 6 on the figures of the Cockpit estimate', () => {
    const YEAR = 2025
    const BROKER = { 'kap-depot': 'Deutscher Broker' }
    function seedTaxYear(userId = USER_ID): void {
      taxYearRepository.seed(userId, { taxYear: YEAR, openItems: 0 })
    }
    async function estimateOf(userId = USER_ID) {
      const status = await estimates.getState(userId, YEAR)
      if (status.kind !== 'spanne') throw new Error(`expected an estimate, got ${JSON.stringify(status)}`)
      return status
    }

    it('returns null when no tax year is seeded (the honest empty state)', async () => {
      const result = await service.getMostFavourableCheck(USER_ID, TAX_YEAR, 0)
      expect(result).toBeNull()
    })

    it('a single employee with a German wage: basic tariff on the estimate’s taxable income, the flat tax wins', async () => {
      seedTaxYear()
      repository.seed({ userId: USER_ID, taxYear: YEAR, kapitalertraege: centsFromEuro(20000) })
      interviewRepository.seed(USER_ID, YEAR, { ...BROKER, job: 'Angestellt', familienstand: 'Ledig', kinder: 'Nein', ausland: 'Nein', lohnersatz: 'Nein' })
      lstbRepository.seed({ userId: USER_ID, taxYear: YEAR, bruttoarbeitslohn: '60000', lohnsteuer: '9500', sozialversicherung: '12000' })

      const result = await service.getMostFavourableCheck(USER_ID, YEAR, 0)
      const estimate = await estimateOf()

      expect(result?.kind).toBe('eindeutig')
      if (result?.kind === 'eindeutig') expect(result.recommendation).toBe('abgeltung')
      // 19.000 € × 25 % = 4.750 € plus 5,5 % Soli.
      expect(result?.flatRateTax).toBe(centsFromEuro(5011.25))
      // The other income is the estimate's, and so is the tariff on it.
      expect(result?.provenance).toEqual({
        kapitalertraege: centsFromEuro(20000),
        remainingZvE: estimate.taxableIncome.to,
        remainingZvEFrom: estimate.taxableIncome.from,
        saversAllowance: centsFromEuro(1000),
        assessmentType: 'einzel',
        components: ['einkommensteuer', 'solidaritaetszuschlag'],
      })
      expect(incomeTax(estimate.taxableIncome.to / 100, YEAR) * 100).toBe(estimate.breakdown?.tariffTax.to)
      const withCapital = incomeTax(estimate.taxableIncome.to / 100 + 19000, YEAR)
      const limit = soliExemptionLimits(YEAR).single
      expect(result?.personal).toBe(centsFromEuro(withCapital - estimate.breakdown!.tariffTax.to / 100 + solidaritaetszuschlag(withCapital, limit) - solidaritaetszuschlag(estimate.breakdown!.tariffTax.to / 100, limit)))
      expect(result?.delta).toBe(result!.personal! - 501125)
      // The withheld flat tax is final; the single estimate does not carry the capital income.
      expect(result?.estimateTreatment).toBe('quelle')
    })

    it('a married couple, both with Swiss wages, joint: splitting tariff over the couple’s taxable income', async () => {
      const crossBorder = { 'ch-wohnsitz': 'Deutschland', 'ch-nichtrueckkehrtage': '0' }
      seedTaxYear('a')
      repository.seed({ userId: 'a', taxYear: YEAR, kapitalertraege: centsFromEuro(9000) })
      interviewRepository.seed('a', YEAR, { ...BROKER, ...crossBorder, job: 'Angestellt', familienstand: 'Verheiratet', kinder: 'Nein', ausland: 'Ja, in die Schweiz' })
      interviewRepository.seed('b', YEAR, crossBorder)
      await masterData.save('a', { familienstand: 'verheiratet' } as MasterDataRecord)
      await link.upsert('a', YEAR, { personBUserId: 'b', filingType: 'zusammen', personBConsentedAt: B_AGREED })
      ch.seed(swissCertificate('a', '90000', '4050'))
      ch.seed(swissCertificate('b', '60000', '2700'))

      const result = await service.getMostFavourableCheck('a', YEAR, 0)
      const estimate = await estimateOf('a')

      expect(estimate.jointAssessment).toBe(true)
      expect(result?.provenance).toMatchObject({ assessmentType: 'zusammen', saversAllowance: centsFromEuro(2000), remainingZvE: estimate.taxableIncome.to, remainingZvEFrom: estimate.taxableIncome.from })
      expect(splittingTariff(estimate.taxableIncome.to / 100, 0, YEAR) * 100).toBe(estimate.breakdown?.tariffTax.to)
      // The flat tax is the one the estimate charges: 7.000 € × 25 % = 1.750 € plus 96,25 € Soli.
      expect(estimate.breakdown?.capitalFlatTaxEur).toBe(175_000)
      expect(result?.flatRateTax).toBe(centsFromEuro(1846.25))
      const withCapital = splittingTariff(estimate.taxableIncome.to / 100 + 7000, 0, YEAR)
      const limit = soliExemptionLimits(YEAR).joint
      const without = estimate.breakdown!.tariffTax.to / 100
      expect(result?.personal).toBe(centsFromEuro(withCapital - without + (solidaritaetszuschlagInCents(withCapital, limit) - solidaritaetszuschlagInCents(without, limit)) / 100))
      expect(result?.estimateTreatment).toBe('abgeltung')
    })

    it('a pensioner: the taxable share of the pension is the other income', async () => {
      seedTaxYear()
      repository.seed({ userId: USER_ID, taxYear: YEAR, kapitalertraege: centsFromEuro(5000) })
      interviewRepository.seed(USER_ID, YEAR, { ...BROKER, job: 'Rente', familienstand: 'Ledig', kinder: 'Nein', ausland: 'Nein' })
      pension.seed({ userId: USER_ID, taxYear: YEAR, rentenart: 'GesetzlicheRente', rentenfreibetrag: centsFromEuro(5280), jahresbetrag: centsFromEuro(24000), rentenbeginnJahr: '2019', alterBeiRentenbeginn: null })

      const result = await service.getMostFavourableCheck(USER_ID, YEAR, 0)
      const estimate = await estimateOf()

      expect(result?.provenance).toMatchObject({ assessmentType: 'einzel', saversAllowance: centsFromEuro(1000), remainingZvE: estimate.taxableIncome.to })
      expect(estimate.taxableIncome.to).toBeGreaterThan(0)
      expect(incomeTax(estimate.taxableIncome.to / 100, YEAR) * 100).toBe(estimate.breakdown?.tariffTax.to)
      expect(result?.flatRateTax).toBe(centsFromEuro(1055))
      expect(result?.kind).toBe('eindeutig')
      if (result?.kind === 'eindeutig') expect(result.recommendation).toBe('persoenlich')
    })

    it('a low income: the tariff wins, the difference is the flat tax saved', async () => {
      seedTaxYear()
      repository.seed({ userId: USER_ID, taxYear: YEAR, kapitalertraege: centsFromEuro(4000) })
      interviewRepository.seed(USER_ID, YEAR, { ...BROKER, job: 'Angestellt', familienstand: 'Ledig', kinder: 'Nein', ausland: 'Nein', lohnersatz: 'Nein' })
      lstbRepository.seed({ userId: USER_ID, taxYear: YEAR, bruttoarbeitslohn: '9000', lohnsteuer: '0', sozialversicherung: '1800' })

      const result = await service.getMostFavourableCheck(USER_ID, YEAR, 0)

      // 3.000 € on a taxable income far below the Grundfreibetrag: no tariff tax, 791,25 € flat tax saved.
      expect(result).toMatchObject({ kind: 'eindeutig', recommendation: 'persoenlich', flatRateTax: centsFromEuro(791.25), personal: 0, delta: centsFromEuro(-791.25) })
    })

    it('where the estimate lacks inputs, it names the estimate’s own missing list instead of a number', async () => {
      seedTaxYear()
      repository.seed({ userId: USER_ID, taxYear: YEAR, kapitalertraege: centsFromEuro(20000) })
      interviewRepository.seed(USER_ID, YEAR, { ...BROKER, job: 'Angestellt', familienstand: 'Ledig', kinder: 'Nein', ausland: 'Nein', lohnersatz: 'Nein' })

      const estimate = await estimates.getState(USER_ID, YEAR)
      expect(estimate.kind).toBe('offen')
      const result = await service.getMostFavourableCheck(USER_ID, YEAR, 0)
      expect(result).toEqual({ kind: 'nicht-anwendbar', reason: 'schaetzung-offen', missing: estimate.kind === 'offen' ? [...estimate.missing] : [] })

      // A married person without the joint return set up: the filing type is what is missing.
      interviewRepository.seed(USER_ID, YEAR, { ...BROKER, job: 'Angestellt', familienstand: 'Verheiratet', kinder: 'Nein', ausland: 'Nein' })
      expect(await service.getMostFavourableCheck(USER_ID, YEAR, 0)).toEqual({ kind: 'nicht-anwendbar', reason: 'schaetzung-offen', missing: ['veranlagungsart'] })
    })

    it('where the estimate cannot price the case, it says so with the estimate’s reason', async () => {
      seedTaxYear()
      repository.seed({ userId: USER_ID, taxYear: YEAR, kapitalertraege: centsFromEuro(20000) })
      interviewRepository.seed(USER_ID, YEAR, BROKER)

      expect(await service.getMostFavourableCheck(USER_ID, YEAR, 0)).toEqual({ kind: 'nicht-anwendbar', reason: 'schaetzung-nicht-moeglich', estimateReason: 'nur-angestellte' })
    })

    it('a foreign broker withheld no Abgeltungsteuer — KAP-Pflicht, never a guessed comparison', async () => {
      seedTaxYear()
      repository.seed({ userId: USER_ID, taxYear: YEAR, kapitalertraege: centsFromEuro(20000) })
      interviewRepository.seed(USER_ID, YEAR, { 'kap-depot': 'Ausländischer Broker' })

      const result = await service.getMostFavourableCheck(USER_ID, YEAR, 0)

      expect(result).toEqual({ kind: 'nicht-anwendbar', reason: 'keine-abgeltung-einbehalten' })
    })

    it('Krypto is gated, an unanswered kap-depot is never guessed, missing Kapitalerträge are named', async () => {
      seedTaxYear()
      repository.seed({ userId: USER_ID, taxYear: YEAR, kapitalertraege: centsFromEuro(20000) })
      interviewRepository.seed(USER_ID, YEAR, { 'kap-depot': 'Krypto' })
      expect(await service.getMostFavourableCheck(USER_ID, YEAR, 0)).toEqual({ kind: 'nicht-anwendbar', reason: 'krypto-gegated' })

      interviewRepository.seed(USER_ID, YEAR, { 'kap-depot': 'irgendwas-anders' })
      expect(await service.getMostFavourableCheck(USER_ID, YEAR, 0)).toEqual({ kind: 'nicht-anwendbar', reason: 'kap-depot-nicht-beantwortet' })

      interviewRepository.seed(USER_ID, YEAR, { 'kap-depot': 'Deutscher Broker' })
      repository.seed({ userId: USER_ID, taxYear: YEAR, kapitalertraege: null })
      expect(await service.getMostFavourableCheck(USER_ID, YEAR, 0)).toEqual({ kind: 'nicht-anwendbar', reason: 'keine-kapitalertraege' })
    })
  })

})
