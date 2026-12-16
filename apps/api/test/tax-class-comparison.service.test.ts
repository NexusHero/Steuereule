import { centsFromEuro } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import { compareTaxClassesInCents } from '@steuereule/core'
import { AuditService } from '../src/audit/audit.service.js'
import type { PartnerCouplingRecord } from '../src/link/link.repository.js'
import type { WageTaxCertificateRecord } from '../src/lstb/lstb.repository.js'
import type { TaxCaseReader, TaxCaseRecords } from '../src/tax-case/tax-case.reader.js'
import { TaxClassComparisonService } from '../src/tax-class-comparison/tax-class-comparison.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'

const YEAR = 2026
const A = 'user-a'
const B = 'user-b'

const MARRIED_BOTH_EMPLOYED = [
  { questionId: 'job', value: 'Angestellt' },
  { questionId: 'familienstand', value: 'Verheiratet' },
  { questionId: 'partner-job', value: 'Angestellt' },
]

function lstb(gross: number): WageTaxCertificateRecord {
  return { userId: '', taxYear: YEAR, bruttoarbeitslohn: centsFromEuro(gross), lohnsteuer: null, sozialversicherung: null }
}

function coupling(over: Partial<PartnerCouplingRecord & { personBWithheld: boolean }> = {}): PartnerCouplingRecord {
  return {
    id: 'k1',
    personAUserId: A,
    personBUserId: B,
    taxYear: YEAR,
    filingType: 'zusammen',
    invitationCodeHash: null,
    invitationCodeValidUntil: null,
    personBConsentedAt: new Date('2026-11-01T00:00:00Z'),
    ...over,
  } as PartnerCouplingRecord
}

const EMPTY: TaxCaseRecords = {
  wageTaxCertificate: null,
  salaryStatement: null,
  commute: null,
  interviewRows: [],
  masterData: null,
  profile: null,
  pension: null,
  capital: null,
  rentals: [],
  children: [],
  coupling: null,
}

/** Records per user; what a user is not given reads as empty. */
function readerOf(byUser: Record<string, Partial<TaxCaseRecords>>): TaxCaseReader {
  return {
    read: async (userId, _year, parts) => Object.fromEntries(parts.map((part) => [part, { ...EMPTY, ...byUser[userId] }[part]])) as never,
  }
}

function service(byUser: Record<string, Partial<TaxCaseRecords>>) {
  const repository = new FakeAuditRepository()
  return { service: new TaxClassComparisonService(readerOf(byUser), new AuditService(repository)), audit: repository }
}

describe('TaxClassComparisonService (#651)', () => {
  it('the couple 60.000 € / 25.000 €: A from the own LStB, B from the coupling with consent; the core decides every figure', async () => {
    const { service: s, audit } = service({
      [A]: { wageTaxCertificate: lstb(60_000), interviewRows: [...MARRIED_BOTH_EMPLOYED, { questionId: 'steuerklassen', value: 'III/V' }], coupling: coupling() },
      [B]: { wageTaxCertificate: lstb(25_000) },
    })
    const r = await s.getComparison(A, YEAR, {})
    expect(r).toMatchObject({ kind: 'vergleich', consentMissing: false, source: { grossA: 'lstb', grossB: 'kopplung' }, current: 'III/V' })
    const core = compareTaxClassesInCents({ year: YEAR, partnerA: { annualGross: centsFromEuro(60_000) }, partnerB: { annualGross: centsFromEuro(25_000) } })
    expect(r.kind === 'vergleich' && r.annualTax).toEqual(core.annualTax)
    expect(r.kind === 'vergleich' && r.variants.map((v) => [v.combination, v.filingMandatory, v.settlement])).toEqual(
      core.variants.map((v) => [v.combination, v.filingMandatory, v.settlement]),
    )
    // A's read lands in A's trail, and B (own account) gets a row of their own.
    expect(audit.all().map(({ userId, resource, source }) => ({ userId, resource, ...(source ? { source } : {}) }))).toEqual([
      { userId: A, resource: 'steuerklassenvergleich' },
      { userId: B, resource: 'steuerklassenvergleich', source: 'partner' },
    ])
  })

  it('without B’s consent for the year B’s wage is not read: the form asks for it and names the missing consent (API-3)', async () => {
    const { service: s } = service({
      [A]: { wageTaxCertificate: lstb(60_000), interviewRows: MARRIED_BOTH_EMPLOYED, coupling: coupling({ personBUserId: '', personBWithheld: true }) },
      [B]: { wageTaxCertificate: lstb(25_000) },
    })
    await expect(s.getComparison(A, YEAR, {})).resolves.toEqual({ kind: 'offen', missing: ['bruttoB'], consentMissing: true, prefill: { grossA: centsFromEuro(60_000), grossB: null } })
    const typed = await s.getComparison(A, YEAR, { grossB: centsFromEuro(25_000) })
    expect(typed).toMatchObject({ kind: 'vergleich', consentMissing: true, source: { grossA: 'lstb', grossB: 'eingabe' } })
  })

  it('typed-in wages win over the stored ones; the IV/IV-with-factor answer marks the factor variant', async () => {
    const { service: s } = service({ [A]: { wageTaxCertificate: lstb(50_000), interviewRows: [...MARRIED_BOTH_EMPLOYED, { questionId: 'steuerklassen', value: 'IV/IV mit Faktor' }] } })
    const r = await s.getComparison(A, YEAR, { grossA: centsFromEuro(60_000), grossB: centsFromEuro(25_000) })
    expect(r).toMatchObject({ kind: 'vergleich', source: { grossA: 'eingabe', grossB: 'eingabe' }, current: 'IV/IV-Faktor', factor: 0.936 })
  })

  it('Person B asks: the other spouse is A, read the same way', async () => {
    const { service: s } = service({
      [A]: { wageTaxCertificate: lstb(60_000) },
      [B]: { wageTaxCertificate: lstb(25_000), interviewRows: MARRIED_BOTH_EMPLOYED, coupling: coupling() },
    })
    await expect(s.getComparison(B, YEAR, {})).resolves.toMatchObject({ kind: 'vergleich', prefill: { grossA: centsFromEuro(25_000), grossB: centsFromEuro(60_000) } })
  })

  it('names what is missing, and refuses a year without an official PAP and a single person', async () => {
    const { service: s } = service({ [A]: { interviewRows: MARRIED_BOTH_EMPLOYED } })
    await expect(s.getComparison(A, YEAR, {})).resolves.toEqual({ kind: 'offen', missing: ['bruttoA', 'bruttoB'], consentMissing: false, prefill: { grossA: null, grossB: null } })
    await expect(s.getComparison(A, 2024, { grossA: centsFromEuro(1), grossB: centsFromEuro(1) })).resolves.toEqual({ kind: 'nicht-moeglich', reason: 'jahr-ohne-pap', supportedYears: [2025, 2026] })
    const single = service({ [A]: { interviewRows: [{ questionId: 'familienstand', value: 'Ledig' }] } }).service
    await expect(single.getComparison(A, YEAR, { grossA: centsFromEuro(1), grossB: centsFromEuro(1) })).resolves.toEqual({ kind: 'nicht-moeglich', reason: 'nicht-verheiratet', supportedYears: [2025, 2026] })
  })
})
