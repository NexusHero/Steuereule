import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  compareTaxClassesInCents,
  isWageTaxYear,
  WAGE_TAX_YEARS,
  type Cents,
  type ChurchTaxFactor,
  type TaxClassCombination,
  type TaxClassComparison,
} from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { appendReadAudit, jointPartnerOf } from '../common/read-audit.js'
import { answersFrom } from '../interview/answers.js'
import { certificateInCents } from '@steuereule/core'
import { TAX_CASE_READER, type TaxCaseReader } from '../tax-case/tax-case.reader.js'

/** What the caller typed into the calculator; every field optional. */
export interface TaxClassComparisonQuery {
  readonly grossA?: Cents
  readonly grossB?: Cents
  readonly churchTaxA?: ChurchTaxFactor
  readonly churchTaxB?: ChurchTaxFactor
}

export interface Prefill {
  readonly grossA: Cents | null
  readonly grossB: Cents | null
}

export type TaxClassComparisonResult =
  | { readonly kind: 'nicht-moeglich'; readonly reason: 'jahr-ohne-pap' | 'nicht-verheiratet'; readonly supportedYears: readonly number[] }
  | { readonly kind: 'offen'; readonly missing: readonly ('bruttoA' | 'bruttoB')[]; readonly consentMissing: boolean; readonly prefill: Prefill }
  | ({
      readonly kind: 'vergleich'
      readonly consentMissing: boolean
      readonly prefill: Prefill
      readonly source: { readonly grossA: 'lstb' | 'eingabe'; readonly grossB: 'kopplung' | 'eingabe' }
    } & Omit<TaxClassComparison<Cents>, 'year'>)

/** The interview answer „steuerklassen“ in the caller's view, as the core's combination. */
const CURRENT: Readonly<Record<string, TaxClassCombination>> = {
  'III/V': 'III/V',
  'V/III': 'V/III',
  'IV/IV': 'IV/IV',
  'IV/IV mit Faktor': 'IV/IV-Faktor',
}

/**
 * The tax class calculator for a married couple (#651). Partner A is the caller, partner B the spouse. A's annual
 * gross wage comes from A's own Lohnsteuerbescheinigung, B's from B's through the coupling, which carries B only once
 * B agreed to the year (API-3); a wage the caller types in wins over both. Every figure is the core's.
 */
@Injectable()
export class TaxClassComparisonService {
  constructor(
    @Inject(TAX_CASE_READER) private readonly cases: TaxCaseReader,
    @Optional() @Inject(AuditService) private readonly audit?: AuditService,
  ) {}

  async getComparison(userId: string, year: number, query: TaxClassComparisonQuery): Promise<TaxClassComparisonResult> {
    const supportedYears = [...WAGE_TAX_YEARS]
    if (!isWageTaxYear(year)) return { kind: 'nicht-moeglich', reason: 'jahr-ohne-pap', supportedYears }

    const own = await this.cases.read(userId, year, ['wageTaxCertificate', 'interviewRows', 'coupling'])
    const answers = answersFrom(own.interviewRows)
    if (answers.familienstand !== 'Verheiratet') return { kind: 'nicht-moeglich', reason: 'nicht-verheiratet', supportedYears }

    // The coupling arrives through the consent filter: a withheld B has no id here, so B's records stay unread.
    const partnerId = jointPartnerOf(own.coupling, userId)
    const consentMissing = own.coupling?.personBWithheld === true
    const partnerCertificate = partnerId ? (await this.cases.read(partnerId, year, ['wageTaxCertificate'])).wageTaxCertificate : null
    await appendReadAudit(this.audit, userId, 'steuerklassenvergleich', partnerId ? [partnerId] : [])

    const prefill: Prefill = { grossA: recordedGross(own.wageTaxCertificate), grossB: recordedGross(partnerCertificate) }
    const grossA = query.grossA ?? prefill.grossA
    const grossB = query.grossB ?? prefill.grossB
    const missing = [...(grossA === null ? (['bruttoA'] as const) : []), ...(grossB === null ? (['bruttoB'] as const) : [])]
    if (grossA === null || grossB === null) return { kind: 'offen', missing, consentMissing, prefill }

    const current = CURRENT[answers.steuerklassen ?? '']
    const { year: _year, ...comparison } = compareTaxClassesInCents({
      year,
      partnerA: { annualGross: grossA, churchTaxRate: query.churchTaxA ?? 0 },
      partnerB: { annualGross: grossB, churchTaxRate: query.churchTaxB ?? 0 },
      ...(current ? { current } : {}),
    })
    return {
      kind: 'vergleich',
      consentMissing,
      prefill,
      source: { grossA: query.grossA === undefined ? 'lstb' : 'eingabe', grossB: query.grossB === undefined ? 'kopplung' : 'eingabe' },
      ...comparison,
    }
  }
}

/** LStB Zeile 3, when recorded; „offen“ and „unklar“ give no wage to compute with. */
function recordedGross(record: Parameters<typeof certificateInCents>[0]): Cents | null {
  const field = certificateInCents(record).bruttoarbeitslohn
  return field.kind === 'erfasst' ? field.value : null
}
