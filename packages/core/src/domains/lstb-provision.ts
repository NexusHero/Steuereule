import { asCents, type Cents } from '../common/cents'
import type { WageLines, LstbLineValues } from './lstb'
import type { PersonProvision } from './provision'

/**
 * The employee's insurance contributions per LStB (Zeilen 23, 25, 26, 27) less the employer's tax-free
 * subsidies to health and care insurance (Zeile 24): § 10 Abs. 2 Satz 1 Nr. 1 EStG deducts only what the
 * employee bore (ADR-0090). A voluntarily insured employee has the whole contribution in Zeile 25/26 and
 * the subsidy in Zeile 24, so the subsidy comes off that sum; never below 0.
 */
export function deductibleSocialSecurityEur(socialSecurityEur: number, employerSubsidiesEur: number | null): number {
  return Math.max(0, socialSecurityEur - (employerSubsidiesEur ?? 0))
}

export type CertificateProvision<Amount extends number = number> =
  | { readonly kind: 'known'; readonly provision: PersonProvision<Amount> }
  /** A line the exact deduction needs is not recorded; the estimate keeps its range. */
  | { readonly kind: 'unknown'; readonly missing: readonly ('rvArbeitnehmer' | 'rvArbeitgeber' | 'kvArbeitnehmer' | 'pvArbeitnehmer' | 'avArbeitnehmer')[] }

const REQUIRED_LINES = ['rvArbeitnehmer', 'rvArbeitgeber', 'kvArbeitnehmer', 'pvArbeitnehmer', 'avArbeitnehmer'] as const

/** @pure-helper Sum employee and employer pension lines for the preview only when the certificate is complete. */
export function pensionOnCertificateCents(lines: WageLines): Cents | null {
  if (REQUIRED_LINES.some(line => lines[line] == null) || lines.rvArbeitnehmer == null || lines.rvArbeitgeber == null) return null
  return asCents(lines.rvArbeitnehmer + lines.rvArbeitgeber)
}

/**
 * The Vorsorge lines of a German Lohnsteuerbescheinigung (ADR-0094): § 10 Abs. 1 Nr. 2 Buchst. a EStG
 * the employee's (Zeile 23) and the employer's (Zeile 22) share of the statutory pension, § 10 Abs. 1
 * Nr. 3 EStG health (Zeile 25, with a Krankengeld claim) and care (Zeile 26), § 10 Abs. 1 Nr. 3a EStG
 * unemployment insurance (Zeile 27), less the subsidies of Zeile 24. The cap of § 10 Abs. 4 Satz 2 EStG is
 * 1.900 € since the employer pays towards the health insurance.
 *
 * The employer's share is required: it is not always the employee's (Übergangsbereich § 20 Abs. 2a SGB IV,
 * employer contributions to a Versorgungswerk, an employee exempt from the statutory pension), and § 10
 * Abs. 3 Satz 5 EStG takes it off the deduction. Before the move into the core a missing Zeile 22 was
 * taken to equal Zeile 23.
 */
export function provisionFromWageTaxCertificate(lines: WageLines): CertificateProvision<Cents>
export function provisionFromWageTaxCertificate(lines: LstbLineValues): CertificateProvision
export function provisionFromWageTaxCertificate(lines: LstbLineValues): CertificateProvision {
  const missing = REQUIRED_LINES.filter((line) => lines[line] === null || lines[line] === undefined)
  const { rvArbeitnehmer, rvArbeitgeber, kvArbeitnehmer, pvArbeitnehmer, avArbeitnehmer } = lines
  if (missing.length > 0 || rvArbeitnehmer == null || rvArbeitgeber == null || kvArbeitnehmer == null || pvArbeitnehmer == null || avArbeitnehmer == null) {
    return { kind: 'unknown', missing }
  }
  return {
    kind: 'known',
    provision: {
      pensionOwnEur: rvArbeitnehmer,
      pensionEmployerEur: rvArbeitgeber,
      healthBasicEur: kvArbeitnehmer,
      healthWithSickPayEur: kvArbeitnehmer,
      careEur: pvArbeitnehmer,
      employerSubsidyEur: lines.zuschuesseKvPv ?? 0,
      employerCareSubsidyEur: lines.zuschussPv ?? undefined,
      otherEur: avArbeitnehmer,
      reducedOtherCap: true,
    },
  }
}

/**
 * The provision of two employments of one person in the same year (a German and a Swiss employer,
 * ADR-0079): every line adds up; the lower cap of § 10 Abs. 4 Satz 2 EStG applies when either has it.
 */
export function sumProvision(a: PersonProvision<Cents>, b: PersonProvision<Cents>): PersonProvision<Cents>
export function sumProvision(a: PersonProvision, b: PersonProvision): PersonProvision
export function sumProvision(a: PersonProvision, b: PersonProvision): PersonProvision {
  return {
    pensionOwnEur: a.pensionOwnEur + b.pensionOwnEur,
    pensionEmployerEur: a.pensionEmployerEur + b.pensionEmployerEur,
    healthBasicEur: a.healthBasicEur + b.healthBasicEur,
    healthWithSickPayEur: a.healthWithSickPayEur + b.healthWithSickPayEur,
    careEur: a.careEur + b.careEur,
    employerSubsidyEur: a.employerSubsidyEur + b.employerSubsidyEur,
    employerCareSubsidyEur: a.employerCareSubsidyEur === undefined && b.employerCareSubsidyEur === undefined ? undefined : (a.employerCareSubsidyEur ?? 0) + (b.employerCareSubsidyEur ?? 0),
    otherEur: a.otherEur + b.otherEur,
    reducedOtherCap: a.reducedOtherCap || b.reducedOtherCap,
  }
}
