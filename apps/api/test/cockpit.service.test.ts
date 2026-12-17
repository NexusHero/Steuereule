import { asCents } from '@steuereule/core'
import { centsFromEuro } from '@steuereule/core'
import { exactRappenFromText } from '@steuereule/core'
// REQ-001 + ticket 15 (Cockpit-Echtdaten) — pure service logic: userId+steuerjahr scoping and
// the honest fold → wire mapping, against the fake repositories (no HTTP, no DB). The
// Schätz-Platzhalter is gone: the stand now derives from @steuereule/core's cockpitSpanneAusEingaben
// over the real LStB + interview figures. Mirrors profile.service.test.ts.
import { beforeEach, describe, expect, it } from 'vitest'
import { CockpitService } from '../src/cockpit/cockpit.service.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeCapitalRepository } from './fakes/fake-capital.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakePensionRepository } from './fakes/fake-pension.repository.js'
import { FakeTaxYearRepository } from './fakes/fake-tax-year.repository.js'
import { FakeMarkingRepository } from './fakes/fake-marking.repository.js'
import { FakeRentalRepository } from './fakes/fake-rental.repository.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import type { CrossBorderSalaryStatementRecord } from '../src/ch-salary-certificate/ch-salary-certificate.repository.js'
import { LinkService } from '../src/link/link.service.js'
import { FakeLinkRepository } from './fakes/fake-link.repository.js'
import { FakeProfileRepository } from './fakes/fake-profile.repository.js'
import { FakeMasterDataRepository } from './fakes/fake-master-data.repository.js'
import { taxCaseReaderOver } from '../src/tax-case/repository-tax-case.reader.js'

describe('CockpitService', () => {
  let taxYear: FakeTaxYearRepository
  let lstb: FakeLstbRepository
  let interview: FakeInterviewAnswerRepository
  let takeover: FakeMarkingRepository
  let pension: FakePensionRepository
  let capital: FakeCapitalRepository
  let rental: FakeRentalRepository
  let ch: FakeChSalaryCertificateRepository
  let service: CockpitService

  beforeEach(() => {
    taxYear = new FakeTaxYearRepository()
    lstb = new FakeLstbRepository()
    interview = new FakeInterviewAnswerRepository()
    takeover = new FakeMarkingRepository()
    pension = new FakePensionRepository()
    capital = new FakeCapitalRepository()
    rental = new FakeRentalRepository()
    ch = new FakeChSalaryCertificateRepository()
    service = new CockpitService(taxYear, taxCaseReaderOver({ wageTaxCertificate: lstb, interview, pension, capital, rental, salaryStatement: ch }), takeover)
  })

  it('REQ-001 returns null for a userId/steuerjahr with nothing seeded — the honest empty state', async () => {
    await expect(service.getSummary('user-a', 2026)).resolves.toBeNull()
  })

  it('derives a point value from the settled LStB Bruttoarbeitslohn once nothing is open (ADR-015)', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    interview.seed('user-a', 2026, { job: 'Angestellt' })
    lstb.seed({ userId: 'user-a', taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: '8000', sozialversicherung: '9000' })

    const summary = await service.getSummary('user-a', 2026)

    expect(summary).toEqual({ taxYear: 2026, status: { kind: 'bestimmt', value: centsFromEuro(50000) }, openItems: 0, submission: null, capabilities: { selbststaendig: false }, filingPath: 'papier' })
  })

  it('widens into a spanne when LStB fields are still open, around the settled partial sum', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 2 })
    interview.seed('user-a', 2026, { job: 'Angestellt' })
    // Only the Bruttoarbeitslohn is entered; lohnsteuer + sozialversicherung remain open.
    lstb.seed({ userId: 'user-a', taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: null, sozialversicherung: null })

    const summary = await service.getSummary('user-a', 2026)

    expect(summary?.status.kind).toBe('spanne')
    // 2 open LStB fields × 60 = 120 uncertainty around the settled 50000.
    expect(summary?.status).toEqual({ kind: 'spanne', from: centsFromEuro(49880), to: centsFromEuro(50120), openItems: 2, conflicts: 0, unconfirmedItems: 0, unconfirmedSum: 0 })
  })

  it('ADR-021: eine unbestätigte Übernahme zählt in die Spanne — ruhig benannt, kein Konflikt', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    interview.seed('user-a', 2026, { job: 'Angestellt' })
    lstb.seed({ userId: 'user-a', taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: '8000', sozialversicherung: '9000' })
    void takeover.save('user-a', 2026, { key: 'lstb.bruttoarbeitslohn', provenance: { kind: 'uebernahme', lastYear: 2025 }, confirmed: false, proposal: null })

    const summary = await service.getSummary('user-a', 2026)

    // Der Punktwert ist versagt; die Spanne trägt die übernommenen 50.000 € als Unsicherheit.
    expect(summary?.status).toEqual({
      kind: 'spanne',
      from: 0,
      to: centsFromEuro(100000),
      openItems: 0,
      conflicts: 0,
      unconfirmedItems: 1,
      unconfirmedSum: centsFromEuro(50000),
    })
  })

  it('ADR-0052 §6: ein Fakt mit nur EINEM unbestätigten Feld (nicht der Summe) zählt trotzdem als unbestätigt', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    interview.seed('user-a', 2026, { job: 'Angestellt' })
    lstb.seed({ userId: 'user-a', taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: '8000', sozialversicherung: '9000' })
    await takeover.save('user-a', 2026, { key: 'lstb.lohnsteuer', provenance: { kind: 'assistent', name: 'Claude' }, confirmed: false, proposal: null })

    const summary = await service.getSummary('user-a', 2026)

    expect(summary?.status).toMatchObject({ kind: 'spanne', unconfirmedItems: 1, unconfirmedSum: centsFromEuro(50000) })
  })

  it('ADR-021: eine BESTÄTIGTE Übernahme ergibt wieder den Punktwert', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    interview.seed('user-a', 2026, { job: 'Angestellt' })
    lstb.seed({ userId: 'user-a', taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: '8000', sozialversicherung: '9000' })
    void takeover.save('user-a', 2026, { key: 'lstb.bruttoarbeitslohn', provenance: { kind: 'uebernahme', lastYear: 2025 }, confirmed: true, proposal: null })

    const summary = await service.getSummary('user-a', 2026)

    expect(summary?.status).toEqual({ kind: 'bestimmt', value: centsFromEuro(50000) })
  })

  it('ADR-021 M2: unbestätigte Rente/Kapital/Vermietung zählen MIT — jede erfasste Summe weitet die Spanne', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    interview.seed('user-a', 2026, { job: 'Angestellt' })
    lstb.seed({ userId: 'user-a', taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: '8000', sozialversicherung: '9000' })
    void takeover.save('user-a', 2026, { key: 'lstb.bruttoarbeitslohn', provenance: { kind: 'uebernahme', lastYear: 2025 }, confirmed: false, proposal: null })
    void takeover.save('user-a', 2026, { key: 'rente.jahresbetrag', provenance: { kind: 'uebernahme', lastYear: 2025 }, confirmed: false, proposal: null })
    void takeover.save('user-a', 2026, { key: 'kapital.kapitalertraege', provenance: { kind: 'uebernahme', lastYear: 2025 }, confirmed: false, proposal: null })
    void takeover.save('user-a', 2026, { key: 'vermietung:obj-1.mieteinnahmen', provenance: { kind: 'uebernahme', lastYear: 2025 }, confirmed: false, proposal: null })
    pension.seed({ userId: 'user-a', taxYear: 2026, rentenart: 'GesetzlicheRente', jahresbetrag: centsFromEuro(12000), rentenbeginnJahr: '2020', alterBeiRentenbeginn: null })
    capital.seed({ userId: 'user-a', taxYear: 2026, kapitalertraege: centsFromEuro(3000) })
    rental.seed({ id: 'obj-1', userId: 'user-a', taxYear: 2026, mieteinnahmen: asCents(960000), anschaffungskosten: asCents(10000000), baujahr: '1995', werbungskosten: asCents(120000) })

    const summary = await service.getSummary('user-a', 2026)

    // 4 unbestätigte Fakten: 50000 + 12000 + 3000 + 9600 = 74600 als Unsicherheit.
    expect(summary?.status).toEqual({
      kind: 'spanne',
      from: 0,
      to: centsFromEuro(50000 + 74600),
      openItems: 0,
      conflicts: 0,
      unconfirmedItems: 4,
      unconfirmedSum: centsFromEuro(74600),
    })
  })

  it('ADR-021 M2: ein offenes kopiertes Feld trägt keine Summe — offen bleibt offen, nie ein fabricated zero', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    interview.seed('user-a', 2026, { job: 'Angestellt' })
    lstb.seed({ userId: 'user-a', taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: '8000', sozialversicherung: '9000' })
    void takeover.save('user-a', 2026, { key: 'kapital.kapitalertraege', provenance: { kind: 'uebernahme', lastYear: 2025 }, confirmed: false, proposal: null })
    capital.seed({ userId: 'user-a', taxYear: 2026, kapitalertraege: null })

    const summary = await service.getSummary('user-a', 2026)

    // Der offene kopierte Fakt zählt NICHT in die Spanne — die LStB (nicht übernommen) bleibt bestimmt.
    expect(summary?.status).toEqual({ kind: 'bestimmt', value: centsFromEuro(50000) })
  })

  it('names the LStB widerspruch as a conflict, widening more than an item (ADR-008)', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    interview.seed('user-a', 2026, { job: 'Angestellt' })
    // lohnsteuer (60000) exceeds the Bruttoarbeitslohn (50000) — a named widerspruch, never fixed.
    lstb.seed({ userId: 'user-a', taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: '60000', sozialversicherung: '0' })

    const summary = await service.getSummary('user-a', 2026)

    expect(summary?.status).toEqual({ kind: 'spanne', from: centsFromEuro(50000 - 100), to: centsFromEuro(50000 + 100), openItems: 0, conflicts: 1, unconfirmedItems: 0, unconfirmedSum: 0 })
  })

  it('reports a gated Einkunftsart honestly, naming it rather than widening into a fake range (ADR-032)', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    // Beides declares Gewerbe — gated in 1.0; the Angestellte income is still settled.
    interview.seed('user-a', 2026, { job: 'Beides' })
    lstb.seed({ userId: 'user-a', taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: '8000', sozialversicherung: '9000' })

    const summary = await service.getSummary('user-a', 2026)

    expect(summary?.status).toEqual({ kind: 'gated', sum: centsFromEuro(50000), gated: ['Gewerbe'] })
  })

  it('does not count LStB fields as open for a non-Angestellte person (Rente has no LStB)', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    interview.seed('user-a', 2026, { job: 'Rente' })
    // A pensioner has no LStB to transcribe, so the (absent) LStB must not widen the range.
    const summary = await service.getSummary('user-a', 2026)

    // The missing pension is the one open item (UX review K3) — never the three LStB fields.
    expect(summary?.status).toMatchObject({ kind: 'spanne', from: 0, openItems: 1 })
  })

  it('counts a pensioner\'s recorded pension as the income, so the hero never reads 0 € (UX review K3)', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    interview.seed('user-a', 2026, { job: 'Rente' })
    pension.seed({ userId: 'user-a', taxYear: 2026, rentenart: 'GesetzlicheRente', jahresbetrag: centsFromEuro(18000), rentenbeginnJahr: '2019', alterBeiRentenbeginn: null })

    const summary = await service.getSummary('user-a', 2026)

    expect(summary?.status).toEqual({ kind: 'bestimmt', value: centsFromEuro(18000) })
  })

  it('adds the declared Nebenjob Brutto to the settled income sum', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    interview.seed('user-a', 2026, { job: 'Angestellt', nebenjob: 'Nebenjob', 'nebenjob-brutto': '4000' })
    lstb.seed({ userId: 'user-a', taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: '8000', sozialversicherung: '9000' })

    const summary = await service.getSummary('user-a', 2026)

    expect(summary?.status).toEqual({ kind: 'bestimmt', value: centsFromEuro(54000) })
  })

  it('REQ-001 strictly scopes per userId: user-b never sees user-a’s tax year', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })
    interview.seed('user-a', 2026, { job: 'Angestellt' })
    lstb.seed({ userId: 'user-a', taxYear: 2026, bruttoarbeitslohn: '50000', lohnsteuer: '8000', sozialversicherung: '9000' })

    await expect(service.getSummary('user-b', 2026)).resolves.toBeNull()
  })

  it('REQ-001 strictly scopes per steuerjahr: the same userId with only 2026 seeded returns null for 2025', async () => {
    taxYear.seed('user-a', { taxYear: 2026, openItems: 0 })

    await expect(service.getSummary('user-a', 2025)).resolves.toBeNull()
  })

  describe('Grenzgänger CH — the Lohnausweis is the income, not the empty LStB', () => {
    const CROSS_BORDER = { job: 'Angestellt', ausland: 'Ja, in die Schweiz', kinder: 'Nein', 'ch-wohnsitz': 'Deutschland', 'ch-nichtrueckkehrtage': '0' }

    function salaryCertificate(fields: Partial<CrossBorderSalaryStatementRecord['fields']>, rate: number | null): CrossBorderSalaryStatementRecord {
      return {
        userId: 'user-a',
        taxYear: 2025,
        fields: fields as CrossBorderSalaryStatementRecord['fields'],
        bemerkungen: null,
        saeule3aChf: null,
        krankenkasseChf: null,
        exchangeRateMonth: rate === null ? null : '2025-12',
        exchangeRateValue: rate,
        exchangeRateMode: rate === null ? null : 'amtlich',
        exchangeRateReceiptId: null,
        nGre: {} as CrossBorderSalaryStatementRecord['nGre'],
      }
    }

    it('shows the converted Lohnausweis Bruttolohn as a point value once everything is there', async () => {
      taxYear.seed('user-a', { taxYear: 2025, openItems: 0 })
      interview.seed('user-a', 2025, CROSS_BORDER)
      ch.seed(salaryCertificate({ 'bruttolohn-total': exactRappenFromText('90000'), 'berufliche-vorsorge': exactRappenFromText('4500'), quellensteuer: exactRappenFromText('4050') }, 1.07))

      const summary = await service.getSummary('user-a', 2025)

      expect(summary?.status).toEqual({ kind: 'bestimmt', value: centsFromEuro(96300) })
    })

    it('counts the missing rate and the missing Lohnausweis figures as open, never the LStB', async () => {
      taxYear.seed('user-a', { taxYear: 2025, openItems: 0 })
      interview.seed('user-a', 2025, CROSS_BORDER)
      ch.seed(salaryCertificate({ 'bruttolohn-total': exactRappenFromText('90000'), 'berufliche-vorsorge': exactRappenFromText('4500') }, null))

      const summary = await service.getSummary('user-a', 2025)

      expect(summary?.status).toMatchObject({ kind: 'spanne', openItems: 2 })
    })

    it('adds the German LStB of a commuter who also worked in Germany (Echtdatentest 18.11.2026)', async () => {
      taxYear.seed('user-a', { taxYear: 2025, openItems: 0 })
      interview.seed('user-a', 2025, { ...CROSS_BORDER, 'de-job': 'Auch in Deutschland' })
      ch.seed(salaryCertificate({ 'bruttolohn-total': exactRappenFromText('90000'), 'berufliche-vorsorge': exactRappenFromText('4500'), quellensteuer: exactRappenFromText('4050') }, 1.07))
      lstb.seed({ userId: 'user-a', taxYear: 2025, bruttoarbeitslohn: '78565', lohnsteuer: '18669', sozialversicherung: '18147' })

      const summary = await service.getSummary('user-a', 2025)

      expect(summary?.status).toEqual({ kind: 'bestimmt', value: centsFromEuro(96300 + 78565) })
      expect(summary?.byPerson).toBeUndefined()
    })

    it('sums the wages of both persons of a joint return and names each share (Echtdatentest 18.11.2026)', async () => {
      const links = new FakeLinkRepository()
      const link = new LinkService(links, new FakeProfileRepository(), new FakeMasterDataRepository(), { append: () => Promise.resolve() } as never)
      service = new CockpitService(taxYear, taxCaseReaderOver({ wageTaxCertificate: lstb, interview, pension, capital, rental, salaryStatement: ch }), takeover, link)
      await link.set('user-a', 2025, { filingType: 'zusammen' })
      const b = await link.dataUser('user-a', 2025, 'B')
      taxYear.seed('user-a', { taxYear: 2025, openItems: 0 })
      interview.seed('user-a', 2025, { ...CROSS_BORDER, familienstand: 'Verheiratet', 'partner-job': 'Angestellt', 'partner-ausland': 'Ja, in die Schweiz', 'partner-de-job': 'Nur in der Schweiz' })
      interview.seed(b, 2025, { 'ch-wohnsitz': 'Deutschland', 'ch-nichtrueckkehrtage': '0' })
      ch.seed(salaryCertificate({ 'bruttolohn-total': exactRappenFromText('90000'), 'berufliche-vorsorge': exactRappenFromText('4500'), quellensteuer: exactRappenFromText('4050') }, 1.07))
      ch.seed({ ...salaryCertificate({ 'bruttolohn-total': exactRappenFromText('100000'), 'berufliche-vorsorge': exactRappenFromText('4000'), quellensteuer: exactRappenFromText('4600') }, 1.07), userId: b })

      const summary = await service.getSummary('user-a', 2025)

      expect(summary?.status).toEqual({ kind: 'bestimmt', value: centsFromEuro(96300 + 107000) })
      expect(summary?.byPerson).toEqual({ a: centsFromEuro(96300), b: centsFromEuro(107000) })
    })

    it('counts Person B\'s recorded wages when the basis never asked about the partner (figures recorded in the chat)', async () => {
      const links = new FakeLinkRepository()
      const link = new LinkService(links, new FakeProfileRepository(), new FakeMasterDataRepository(), { append: () => Promise.resolve() } as never)
      service = new CockpitService(taxYear, taxCaseReaderOver({ wageTaxCertificate: lstb, interview, pension, capital, rental, salaryStatement: ch }), takeover, link)
      await link.set('user-a', 2025, { filingType: 'zusammen' })
      const b = await link.dataUser('user-a', 2025, 'B')
      taxYear.seed('user-a', { taxYear: 2025, openItems: 0 })
      // No familienstand / partner-job / partner-ausland: the owl set up the joint return and B's records directly.
      interview.seed('user-a', 2025, CROSS_BORDER)
      interview.seed(b, 2025, { 'ch-wohnsitz': 'Deutschland', 'ch-nichtrueckkehrtage': '0' })
      ch.seed(salaryCertificate({ 'bruttolohn-total': exactRappenFromText('90000'), 'berufliche-vorsorge': exactRappenFromText('4500'), quellensteuer: exactRappenFromText('4050') }, 1.07))
      ch.seed({ ...salaryCertificate({ 'bruttolohn-total': exactRappenFromText('100000'), 'berufliche-vorsorge': exactRappenFromText('4000'), quellensteuer: exactRappenFromText('4600') }, 1.07), userId: b })
      lstb.seed({ userId: b, taxYear: 2025, bruttoarbeitslohn: '12000', lohnsteuer: '1500', sozialversicherung: '2400' })

      const summary = await service.getSummary('user-a', 2025)

      expect(summary?.byPerson).toEqual({ a: centsFromEuro(96300), b: centsFromEuro(107000 + 12000) })
      expect(summary?.status).toEqual({ kind: 'bestimmt', value: centsFromEuro(96300 + 107000 + 12000) })
    })

    it('leaves a joint return without any recorded wage of Person B as the user\'s own income', async () => {
      const links = new FakeLinkRepository()
      const link = new LinkService(links, new FakeProfileRepository(), new FakeMasterDataRepository(), { append: () => Promise.resolve() } as never)
      service = new CockpitService(taxYear, taxCaseReaderOver({ wageTaxCertificate: lstb, interview, pension, capital, rental, salaryStatement: ch }), takeover, link)
      await link.set('user-a', 2025, { filingType: 'zusammen' })
      taxYear.seed('user-a', { taxYear: 2025, openItems: 0 })
      interview.seed('user-a', 2025, CROSS_BORDER)
      ch.seed(salaryCertificate({ 'bruttolohn-total': exactRappenFromText('90000'), 'berufliche-vorsorge': exactRappenFromText('4500'), quellensteuer: exactRappenFromText('4050') }, 1.07))

      const summary = await service.getSummary('user-a', 2025)

      expect(summary?.byPerson).toBeUndefined()
      expect(summary?.status).toEqual({ kind: 'bestimmt', value: centsFromEuro(96300) })
    })
  })
})
