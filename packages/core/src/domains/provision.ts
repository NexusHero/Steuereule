import { asCents, roundHalfUp, scaleCents, type Cents, centsFromEuro, euroFromCents, floorShare, WHOLE_EURO } from '../common/cents'
import { getTaxYearParameters } from '../math/tax-parameters'

/**
 * What one person paid for provision in the year, line by line as the Anlage Vorsorgeaufwand, the
 * Lohnsteuerbescheinigung (Zeilen 22–27) and the Anlage N-Gre (Zeilen 82, 85, 88) carry it. Amounts
 * are euros and may carry cents; the deduction rounds as the tax office does.
 */
export interface PersonProvision<Amount extends number = number> {
  /** Employee contributions to the basic pension: gesetzliche RV (LStB 23), AHV/IV and the BVG-Obligatorium (N-Gre 85). */
  readonly pensionOwnEur: Amount
  /** The employer's tax-free share of the same (LStB 22, N-Gre 88). */
  readonly pensionEmployerEur: Amount
  /**
   * Basic health insurance as it stands on the certificate: for a voluntarily insured employee LStB 25
   * holds the whole contribution and Zeile 24 the employer's subsidy.
   */
  readonly healthBasicEur: Amount
  /** The part of `healthBasicEur` that carries a claim to Krankengeld (statutory insurance of an employee). */
  readonly healthWithSickPayEur: Amount
  readonly careEur: Amount
  /** Tax-free employer subsidies to health and care insurance (LStB 24 a–c). */
  readonly employerSubsidyEur: Amount
  /** The care part of `employerSubsidyEur` (LStB 24c); absent = split like the contributions. */
  readonly employerCareSubsidyEur?: Amount | undefined
  /** Everything else of § 10 Abs. 1 Nr. 3a EStG: unemployment insurance, EO, ALV, Krankentaggeld, supplementary insurance. */
  readonly otherEur: Amount
  /**
   * § 10 Abs. 4 Satz 2 EStG: someone else carries part of the health costs (employer subsidy, Beihilfe,
   * family insurance) — the cap for other provision is 1.900 € instead of 2.800 €.
   */
  readonly reducedOtherCap: boolean
}

/** Insurance the parents pay for their children (Anlage Kind Zeilen 27–38). */
export interface ChildrenProvision<Amount extends number = number> {
  readonly healthBasicEur: Amount
  readonly careEur: Amount
  /** Beyond the basic cover (Wahlleistungen, Zusatzversicherung). */
  readonly otherEur: Amount
}

/** The lines of the notice under „beschränkt abziehbare Sonderausgaben“. */
export interface ProvisionDeduction<Amount extends number = number> {
  /** Summe der Altersvorsorgeaufwendungen (own and employer share). */
  readonly pensionTotalEur: Amount
  readonly pensionEmployerEur: Amount
  /** verbleiben: what is deducted for the basic pension. */
  readonly pensionEur: Amount
  readonly healthEur: Amount
  /** Kürzungsbetrag nach § 10 Abs. 1 Nr. 3 Buchst. a Satz 4 EStG. */
  readonly sickPayCutEur: Amount
  readonly careEur: Amount
  readonly employerSubsidyEur: Amount
  /** Basic health and care insurance after the cut and the subsidies. */
  readonly basicEur: Amount
  readonly otherEur: Amount
  /** The joint cap of § 10 Abs. 4 EStG. */
  readonly otherCapEur: Amount
  /** What is deducted for health, care and other provision together. */
  readonly healthCareOtherEur: Amount
  readonly totalEur: Amount
}

const sum = (values: readonly number[]) => asCents(values.reduce((total, value) => total + asCents(value), 0))
const whole = (values: readonly number[]) => roundHalfUp(sum(values), WHOLE_EURO)

/**
 * The deduction for provision as the tax office computes it (§ 10 Abs. 1 Nr. 2, 3, 3a, Abs. 3 and 4 EStG),
 * checked against two real notices (2024 and 2025, ADR-0094):
 *
 * - Basic pension: own and employer contributions together, at most the Höchstbetrag (doubled for a
 *   couple), times the share of the year, less the employer's tax-free share.
 * - Basic health and care insurance: fully, the health part with a Krankengeld claim less 4 % (taken on
 *   the contribution after its own subsidy), less the tax-free employer subsidies.
 * - Other provision only as far as basic insurance leaves room under the cap of 1.900 € or 2.800 € a
 *   person; the caps of a couple add up.
 */
export function deductibleProvision(year: number, persons: readonly PersonProvision[], children?: ChildrenProvision): ProvisionDeduction {
  const counts = persons.map(p => ({
    ...p, pensionOwnEur: centsFromEuro(p.pensionOwnEur), pensionEmployerEur: centsFromEuro(p.pensionEmployerEur),
    healthBasicEur: centsFromEuro(p.healthBasicEur), healthWithSickPayEur: centsFromEuro(p.healthWithSickPayEur),
    careEur: centsFromEuro(p.careEur), employerSubsidyEur: centsFromEuro(p.employerSubsidyEur),
    employerCareSubsidyEur: p.employerCareSubsidyEur === undefined ? undefined : centsFromEuro(p.employerCareSubsidyEur),
    otherEur: centsFromEuro(p.otherEur),
  }))
  const result = deductibleProvisionCents(year, counts, children && {
    healthBasicEur: centsFromEuro(children.healthBasicEur), careEur: centsFromEuro(children.careEur), otherEur: centsFromEuro(children.otherEur),
  })
  return Object.fromEntries(Object.entries(result).map(([field, amount]) => [field, euroFromCents(amount)])) as unknown as ProvisionDeduction
}

/** § 10 Abs. 3 and 4 EStG. Aggregate certificate lines before rounding each combined statutory line. */
export function deductibleProvisionCents(year: number, persons: readonly PersonProvision<Cents>[], children?: ChildrenProvision<Cents>): ProvisionDeduction<Cents> {
  const params = getTaxYearParameters(year).provision
  const pensionEmployerEur = whole(persons.map(p => p.pensionEmployerEur))
  const pensionTotalEur = whole(persons.flatMap(p => [p.pensionOwnEur, p.pensionEmployerEur]))
  const pensionCap = centsFromEuro(params.maxPensionProvisionEur * persons.length)
  const pensionRate = Math.round(params.pensionDeductibleShare * 10_000)
  const allowed = -floorShare(asCents(-Math.min(pensionTotalEur, pensionCap)), pensionRate, 10_000, WHOLE_EURO)
  const pensionEur = asCents(Math.max(0, allowed - pensionEmployerEur))
  const healthEur = whole([...persons.map(p => p.healthBasicEur), children?.healthBasicEur ?? 0])
  const careEur = whole([...persons.map(p => p.careEur), children?.careEur ?? 0])
  const sickPayRate = Math.round(params.sickPayReductionRate * 10_000)
  const sickPayCutEur = sum(persons.map(p => floorShare(asCents(Math.max(0, p.healthWithSickPayEur - healthSubsidy(p))), sickPayRate, 10_000, WHOLE_EURO)))
  const employerSubsidyEur = whole(persons.map(p => p.employerSubsidyEur))
  const basicEur = asCents(Math.max(0, healthEur - sickPayCutEur + careEur - employerSubsidyEur))
  const otherEur = whole([...persons.map(p => p.otherEur), children?.otherEur ?? 0])
  const otherCapEur = sum(persons.map(p => centsFromEuro(p.reducedOtherCap ? params.maxOtherProvisionEmployeeEur : params.maxOtherProvisionSingleEur)))
  const healthCareOtherEur = asCents(Math.max(basicEur, Math.min(basicEur + otherEur, otherCapEur)))
  return {
    pensionTotalEur, pensionEmployerEur, pensionEur, healthEur, sickPayCutEur, careEur,
    employerSubsidyEur, basicEur, otherEur, otherCapEur, healthCareOtherEur,
    totalEur: asCents(pensionEur + healthCareOtherEur),
  }
}

function healthSubsidy(p: PersonProvision<Cents>): number {
  if (p.employerSubsidyEur <= 0) return 0
  if (p.employerCareSubsidyEur !== undefined) return Math.max(0, p.employerSubsidyEur - p.employerCareSubsidyEur)
  const base = p.healthWithSickPayEur + p.careEur
  return base > 0 ? scaleCents(p.employerSubsidyEur, p.healthWithSickPayEur, base) : 0
}
