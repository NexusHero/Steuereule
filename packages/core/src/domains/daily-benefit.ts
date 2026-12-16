// A daily benefit in the Swiss gross wage (Lohnausweis Ziffer 8) of a cross-border commuter is treated by
// where the money came from (ADR-0072, Punkt 5):
// - a sickness benefit included in gross wages requires the employee's own claim against the insurer.
//   An offset on the wage statement or a plausible AHV amount cannot establish that right.
//   https://www.elster.de/eportal/helpGlobal?themaGlobal=help_est_ufa_10_2025 (Anlage N-Gre, line 9)
// - the employer's own continued pay without an insurance (Lohnfortzahlung, Art. 324a OR): wage, nothing
//   to deduct;
// - the legacy "beides" leaves the claim open. Only a documented personal share is deductible.
// - the accident insurance (UVG/SUVA): tax-free with the progression clause, its own field;
// - maternity (EO) and IV benefits: their own N-Gre line is not printed yet, so they stay in the sickness
//   field for now;
// - no daily benefit (also a private insurance that paid the employee directly): nothing to deduct.
// Benefits of an insurance are not AHV wage, wage is: `ahvContributionFit` turns that into a hint, never a decision.
import { asRappen, chfFromRappen, FULL_PERCENT, rappenFromChf, wholeFrancShare, wholeFrancTotal, type Rappen } from '../common/cents'
import { formatChf } from '../common/format'
import { isSupportedIncomeTaxYear } from '../math/tarif'
import { getTaxYearParameters } from '../math/tax-parameters'

/** The answers of the one question „Woher kam das Taggeld im Bruttolohn?“, stored as `taggeldQuelle`. */
export const DAILY_BENEFIT_SOURCES = ['eigenerAnspruch', 'eigenerAnteil', 'arbeitgeberAnspruch', 'ungeklaert', 'krankentaggeldversicherung', 'lohnfortzahlung', 'beides', 'unfallversicherung', 'mutterschaftIv', 'kein'] as const
export type DailyBenefitSource = (typeof DAILY_BENEFIT_SOURCES)[number]

/** The answers as the owl, the MCP assistant and the mask name them. */
export const DAILY_BENEFIT_SOURCE_LABELS: Readonly<Record<DailyBenefitSource, string>> = {
  eigenerAnspruch: 'eigener Anspruch gegen die Versicherung, im Bruttolohn enthalten',
  eigenerAnteil: 'eigener Anspruch mit Aufstockung des Arbeitgebers, nur den enthaltenen Versicherungsteil',
  arbeitgeberAnspruch: 'alleiniger Anspruch des Arbeitgebers gegen die Versicherung',
  ungeklaert: 'Anspruch oder Einbeziehung in den Bruttolohn ungeklärt',
  krankentaggeldversicherung: 'Versicherung bekannt, Anspruch noch ungeklärt',
  lohnfortzahlung: 'Lohnfortzahlung des Arbeitgebers ohne Versicherung',
  beides: 'beides (Versicherung zahlt einen Teil, der Arbeitgeber stockt auf)',
  unfallversicherung: 'Unfallversicherung (UVG/SUVA)',
  mutterschaftIv: 'Mutterschaft / IV',
  kein: 'kein Taggeld',
}

export function isDailyBenefitSource(value: string | null | undefined): value is DailyBenefitSource {
  return (DAILY_BENEFIT_SOURCES as readonly string[]).includes(value ?? '')
}

/** Legacy answers omit entitlement required by § 3 Nr. 1 Buchst. a EStG, Anlage N-Gre line 9. */
export function needsClaimClarification(source?: string | null): boolean {
  return source === 'ungeklaert' || source === 'krankentaggeldversicherung' || source === 'beides'
}

/** A legacy source named the payer but did not ask about the personal right to payment (§ 3 Nr. 1 Buchst. a EStG, Anleitung Anlage N-Gre). */
export function sicknessClaimOpen(source?: string | null, amount?: number | string | null): boolean {
  if (needsClaimClarification(source)) return true
  if (isDailyBenefitSource(source) && dailyBenefitAmountField(source) === 'steuerfreiesKrankentaggeldChf') return !(Number(amount) > 0)
  return !source && Number(amount) > 0
}

export type DailyBenefitAmountField = 'steuerfreiesKrankentaggeldChf' | 'steuerfreiesUnfalltaggeldChf'

/** The field the deducted amount goes to; null when nothing is deducted (the money is wage, or there is none). */
export function dailyBenefitAmountField(source: DailyBenefitSource): DailyBenefitAmountField | null {
  switch (source) {
    case 'eigenerAnspruch':
    case 'eigenerAnteil':
    case 'krankentaggeldversicherung':
    case 'beides':
    case 'mutterschaftIv':
      return 'steuerfreiesKrankentaggeldChf'
    case 'unfallversicherung':
      return 'steuerfreiesUnfalltaggeldChf'
    case 'arbeitgeberAnspruch':
    case 'ungeklaert':
    case 'lohnfortzahlung':
    case 'kein':
      return null
  }
}

/** The answer and the two amount fields as they are stored for it; `null` clears a field that does not fit. */
export interface DailyBenefitEntry {
  readonly taggeldQuelle: DailyBenefitSource
  readonly steuerfreiesKrankentaggeldChf: number | null
  readonly steuerfreiesUnfalltaggeldChf: number | null
}

/**
 * What the answer writes. `amountChf` is the paid-out benefit, for „beides“ the insurer's part only; it is
 * ignored where nothing is deducted (continued pay is wage: the sickness field holds 0). A field that does
 * not fit the answer is cleared, so a changed answer leaves no amount behind that would still be deducted.
 */
export function dailyBenefitEntry(source: DailyBenefitSource, amountChf: number | null): DailyBenefitEntry {
  if (source === 'ungeklaert') return { taggeldQuelle: source, steuerfreiesKrankentaggeldChf: null, steuerfreiesUnfalltaggeldChf: null }
  const field = dailyBenefitAmountField(source)
  if (field === null) return { taggeldQuelle: source, steuerfreiesKrankentaggeldChf: 0, steuerfreiesUnfalltaggeldChf: null }
  return {
    taggeldQuelle: source,
    steuerfreiesKrankentaggeldChf: field === 'steuerfreiesKrankentaggeldChf' ? amountChf : null,
    steuerfreiesUnfalltaggeldChf: field === 'steuerfreiesUnfalltaggeldChf' ? amountChf : null,
  }
}

export interface AhvContributionFitInput<Amount extends number = number> {
  readonly taxYear: number
  /** Lohnausweis Ziffer 8. */
  readonly grossWageChf: Amount
  /** Lohnausweis Ziffer 9: AHV/IV/EO and ALV, possibly with the employee's NBU premium. */
  readonly ahvContributionsChf: Amount
  /** The daily benefit whose source is in question. */
  readonly candidateChf: Amount
  /** Family allowances in Ziffer 8: not AHV wage either. */
  readonly familyAllowancesChf?: Amount | undefined
}

export type AhvContributionFitVerdict = 'with' | 'without' | 'unclear'

export interface AhvContributionFit<Amount extends number = number> {
  /** `with`: Ziffer 9 fits the gross wage with the benefit as AHV wage (wage); `without`: without it (insurance). */
  readonly verdict: AhvContributionFitVerdict
  readonly reason: 'fits_with' | 'fits_without' | 'too_close' | 'nbu_likely' | 'fits_neither'
  readonly ahvContributionsChf: Amount
  readonly expectedWithChf: Amount
  readonly expectedWithoutChf: Amount
  /** Ziffer 9 minus the expected contributions. */
  readonly deviationWithChf: Amount
  readonly deviationWithoutChf: Amount
  /** By how much the better fit is closer than the other. */
  readonly marginChf: Amount
  readonly toleranceChf: Amount
}

/** Rounding over the year's payslips and small items make a few francs; 1 % of the contributions, at least 25 CHF. */
const MIN_TOLERANCE = rappenFromChf(25)

/**
 * Whether the contributions of Ziffer 9 fit the gross wage with the benefit or without it, by the employee
 * rates of the year. A plausibility hint only: Ziffer 9 can hold the NBU premium as well, and other items
 * of Ziffer 8 may not be AHV wage. Null for a year without parameters.
 */
export function ahvContributionFit(input: AhvContributionFitInput): AhvContributionFit | null {
  const fit = ahvContributionFitRappen({
    taxYear: input.taxYear, grossWageChf: rappenFromChf(input.grossWageChf),
    ahvContributionsChf: rappenFromChf(input.ahvContributionsChf), candidateChf: rappenFromChf(input.candidateChf),
    familyAllowancesChf: rappenFromChf(input.familyAllowancesChf ?? 0),
  })
  return fit && displayFit(fit)
}

function displayFit(fit: AhvContributionFit<Rappen>): AhvContributionFit {
  return {
    verdict: fit.verdict, reason: fit.reason, ahvContributionsChf: chfFromRappen(fit.ahvContributionsChf),
    expectedWithChf: chfFromRappen(fit.expectedWithChf), expectedWithoutChf: chfFromRappen(fit.expectedWithoutChf),
    deviationWithChf: chfFromRappen(fit.deviationWithChf), deviationWithoutChf: chfFromRappen(fit.deviationWithoutChf),
    marginChf: chfFromRappen(fit.marginChf), toleranceChf: chfFromRappen(fit.toleranceChf),
  }
}

/** @pure-helper Formats the two contribution scenarios for the printout checklist. */
export function ahvContributionHintRappen(input: AhvContributionFitInput<Rappen>): string | null {
  const fit = ahvContributionFitRappen(input)
  return fit && ahvContributionFitHint(displayFit(fit))
}

/** @pure-helper Compares box 9 to both wage scenarios using the year-specific rates. This heuristic cannot establish an insurance claim. */
export function ahvContributionFitRappen(input: AhvContributionFitInput<Rappen>): AhvContributionFit<Rappen> | null {
  if (!isSupportedIncomeTaxYear(input.taxYear)) return null
  const rates = getTaxYearParameters(input.taxYear).swissSocialSecurity
  const cap = rappenFromChf(rates.alvMaxWageChf)
  const expected = (ahvWage: number) => {
    const wage = asRappen(Math.max(0, ahvWage))
    return wholeFrancTotal([
      [wage, rates.ahvIvEoEmployeeRate],
      [asRappen(Math.min(wage, cap)), rates.alvEmployeeRate],
      [asRappen(Math.max(0, wage - cap)), rates.alvSolidarityRate],
    ])
  }
  const ahvWage = input.grossWageChf - (input.familyAllowancesChf ?? 0)
  const expectedWithChf = expected(ahvWage)
  const expectedWithoutChf = expected(ahvWage - input.candidateChf)
  const deviationWithChf = asRappen(input.ahvContributionsChf - expectedWithChf)
  const deviationWithoutChf = asRappen(input.ahvContributionsChf - expectedWithoutChf)
  const marginChf = asRappen(Math.abs(Math.abs(deviationWithChf) - Math.abs(deviationWithoutChf)))
  const toleranceChf = asRappen(Math.max(MIN_TOLERANCE, wholeFrancShare(expectedWithChf, 1, FULL_PERCENT)))
  const base = { ahvContributionsChf: input.ahvContributionsChf, expectedWithChf, expectedWithoutChf, deviationWithChf, deviationWithoutChf, marginChf, toleranceChf }
  if (deviationWithChf > toleranceChf) return { ...base, verdict: 'unclear', reason: 'nbu_likely' }
  if (deviationWithoutChf < -toleranceChf) return { ...base, verdict: 'unclear', reason: 'fits_neither' }
  if (marginChf < toleranceChf || expectedWithChf - expectedWithoutChf < toleranceChf) return { ...base, verdict: 'unclear', reason: 'too_close' }
  return Math.abs(deviationWithChf) < Math.abs(deviationWithoutChf) ? { ...base, verdict: 'with', reason: 'fits_with' } : { ...base, verdict: 'without', reason: 'fits_without' }
}

const NBU_NOTE = 'Ziffer 9 kann auch die NBU-Prämie enthalten; entscheidend ist die Taggeld-Abrechnung.'

/** The hint in German for the owl, the MCP assistant and the question texts; it never decides. */
export function ahvContributionFitHint(fit: AhvContributionFit): string {
  const box9 = formatChf(fit.ahvContributionsChf)
  const withText = formatChf(fit.expectedWithChf)
  const withoutText = formatChf(fit.expectedWithoutChf)
  const lead = 'Hinweis zur Plausibilität (keine Entscheidung):'
  switch (fit.reason) {
    case 'fits_without':
      return `${lead} Die Beiträge in Ziffer 9 (${box9}) passen besser zum Bruttolohn ohne das Taggeld (AHV/IV/EO und ALV etwa ${withoutText}) als mit dem Taggeld (etwa ${withText}), um ${formatChf(fit.marginChf)}. Das spricht für eine Versicherungsleistung: Das Taggeld einer Versicherung ist kein AHV-pflichtiger Lohn. ${NBU_NOTE}`
    case 'fits_with':
      return `${lead} Die Beiträge in Ziffer 9 (${box9}) passen besser zum Bruttolohn mit dem Taggeld (AHV/IV/EO und ALV etwa ${withText}) als ohne das Taggeld (etwa ${withoutText}), um ${formatChf(fit.marginChf)}. Das spricht dafür, dass das Geld als AHV-pflichtiger Lohn gezahlt wurde, also als Lohnfortzahlung des Arbeitgebers. ${NBU_NOTE}`
    case 'too_close':
      return `${lead} Mit und ohne das Taggeld ergäben sich fast dieselben Beiträge in Ziffer 9 (etwa ${withText} und ${withoutText}); daran lässt sich die Herkunft nicht unterscheiden.`
    case 'nbu_likely':
      return `${lead} Ziffer 9 (${box9}) enthält mehr als AHV/IV/EO und ALV auf den ganzen Bruttolohn (etwa ${withText}), wahrscheinlich auch die NBU-Prämie; daran lässt sich die Herkunft des Taggelds nicht ablesen.`
    case 'fits_neither':
      return `${lead} Ziffer 9 (${box9}) liegt deutlich unter den Beiträgen mit dem Taggeld (etwa ${withText}) und ohne das Taggeld (etwa ${withoutText}); daran lässt sich die Herkunft nicht ablesen.`
  }
}

/**
 * The source the app recommends: only when two signs of the certificate agree, the remark naming a paid-out
 * benefit („KK-Taggeld Verrechnung“) and Ziffer 9 fitting the gross wage without it (a benefit of an
 * insurance is not AHV wage). The user still answers; null when a sign is missing or they disagree.
 */
export function recommendedDailyBenefitSource(remarkKind: 'sickness' | 'accident' | null | undefined, fit: AhvContributionFit | null): DailyBenefitSource | null {
  if (!remarkKind || fit === null || fit.verdict !== 'without') return null
  return remarkKind === 'accident' ? 'unfallversicherung' : null
}

/** An answer that keeps the benefit as wage although both signs point to an insurance. */
export function goesAgainstRecommendation(answer: DailyBenefitSource, recommended: DailyBenefitSource | null): boolean {
  return recommended !== null && (answer === 'lohnfortzahlung' || answer === 'kein')
}

/** Why the app recommends the deduction, in German, for the question, the card and the mask. */
export const DAILY_BENEFIT_RECOMMENDATION_REASON =
  'Die Bemerkung im Lohnausweis nennt das Taggeld, und die AHV-Beiträge in Ziffer 9 passen zum Lohn ohne das Taggeld: Beides spricht für eine Versicherungsleistung, die steuerfrei ist.'

/** The warning beside an answer against the recommendation. */
export const DAILY_BENEFIT_CONTRADICTION =
  'Das widerspricht dem Lohnausweis: Bemerkung und Ziffer 9 sprechen für eine Versicherungsleistung. Wähle Lohnfortzahlung nur, wenn die Taggeld-Abrechnung oder die Monatslohnabrechnungen das zeigen (AHV-pflichtiger Lohn des Arbeitgebers); sonst wird steuerfreies Geld versteuert.'
