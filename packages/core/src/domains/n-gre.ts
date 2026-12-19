import { SWISS_WAGE_RATES } from '../math/tax-parameters'
import { asCents, asRappen, cappedRappenShare, ceilToUnit, floorToUnit, chfFromRappen, type Cents, BASIS_POINTS_PER_UNIT, WHOLE_EURO, RAPPEN_PER_CHF, employerPremiumRappen, convertRappen, euroFromCents, rappenFromChf, wholeFrancShare, type Rappen } from '../common/cents'
import { dailyBenefitAmountField, sicknessClaimOpen, type DailyBenefitSource } from './daily-benefit'

/** The employee's AHV and IV contributions as a share of the wage; they have no ceiling and count as basic pension. */
export const AHV_IV_EMPLOYEE_RATE = SWISS_WAGE_RATES.ahvIvBp / BASIS_POINTS_PER_UNIT
const FULL_SHARE_PERCENT = 100

/** The CHF facts from the Lohnausweis and the Vorsorgeausweis, plus the EUR-per-CHF Kurs. */
export interface NGreInput<Amount extends number = number> {
  readonly grossWageChf: Amount
  readonly familienzulagenChf: Amount
  readonly ahvContributionsChf: Amount
  readonly withholdingTaxChf: Amount
  readonly krankentaggeldChf: Amount
  /** Employee contributions to the BVG-Obligatorium (Säule 2a) — Zeile 84. */
  readonly pkArbeitnehmerChf: Amount
  /** Employer contributions to the BVG-Obligatorium (Säule 2a) — Zeile 87. */
  readonly pkArbeitgeberChf: Amount
  /** All employee pension contributions (Lohnausweis Ziffer 10); absent = only the Obligatorium is known. */
  readonly pkArbeitnehmerGesamtChf?: Amount | undefined
  /** All employer pension contributions; the part above the Obligatorium is taxable wage (Zeile 20). */
  readonly pkArbeitgeberGesamtChf?: Amount | undefined
  /** Tax-free Krankentaggeld contained in Ziffer 8 (Zeile 9, also Zeile 76). */
  readonly steuerfreiesKrankentaggeldChf?: Amount | undefined
  /**
   * Daily benefit of the Swiss accident insurance (UVG/SUVA) contained in Ziffer 8 (Zeile 10 „SUVA – Geld“,
   * also Zeile 76). Tax-free like the sickness benefit, but under the progression clause (§ 32b EStG).
   */
  readonly steuerfreiesUnfalltaggeldChf?: Amount | undefined
  /**
   * Where the daily benefit in Ziffer 8 came from. Under an answer that deducts nothing (Lohnfortzahlung, kein
   * Taggeld) a stored amount is ignored: the money is wage. Absent = a record from before the question.
   */
  readonly taggeldQuelle?: DailyBenefitSource | null | undefined
  readonly rate: number
  /** Employer share of the Kollektivkrankentaggeld premium in percent (0–100); absent = 0. */
  readonly krankentaggeldArbeitgeberProzent?: number | undefined
  /** Employer contribution in CHF — only needed when the employer pays everything, so nothing can be derived. */
  readonly krankentaggeldArbeitgeberChf?: Amount | undefined
  /** Employer share of the NBUV premium in percent (0–100); absent = 0. */
  readonly nbuvArbeitgeberProzent?: number | undefined
  readonly nbuvArbeitgeberChf?: Amount | undefined
}

export type NGreRow =
  | 'z6' | 'z8' | 'z9' | 'z10' | 'z15' | 'z18' | 'z19' | 'z20' | 'z23' | 'z25'
  | 'z75' | 'z76' | 'z77' | 'z78' | 'z79' | 'z80' | 'z81' | 'z82'
  | 'z83' | 'z84' | 'z85' | 'z86' | 'z87' | 'z88'

/** Who pays a premium (N-Gre Zeilen 95/96 for Krankentaggeld, 97/98 for NBUV) — percent and CHF. */
export interface PremiumSplit<Amount extends number = number> {
  readonly employerPercent: number
  readonly employeePercent: number
  readonly employerChf: Amount
  readonly employeeChf: Amount
}

/** One side's pension contributions split into BVG-Obligatorium (Säule 2a) and Überobligatorium (Säule 2b). */
export interface PensionSplit<Amount extends number = number> {
  readonly mandatoryChf: Amount
  readonly overMandatoryChf: Amount
}

export interface NGreAmounts<Franc extends number = number, Euro extends number = number> {
  readonly chf: Readonly<Record<NGreRow, Franc>>
  readonly eur: Readonly<Record<NGreRow, Euro>>
  readonly split: { readonly dailySicknessAllowance: PremiumSplit<Franc>; readonly nbuv: PremiumSplit<Franc> }
  readonly pension: { readonly employee: PensionSplit<Franc>; readonly employer: PensionSplit<Franc> }
  /**
   * The other half of the NBUV premium: half is a Sonderausgabe (Z. 81), half Werbungskosten (Z. 57/58,
   * Kz 380), because a Nichtberufsunfall includes the way to work (Anleitung N-Gre 2025 zu Z. 97/98, ADR-0090).
   */
  readonly nbuvWorkExpenses: { readonly chf: Franc; readonly eur: Euro }
  /**
   * The same lines as the tax office converts them for the assessment (two real notices, ADR-0094):
   * the CHF total times the rate, the wage rounded down, the Swiss tax credit rounded up, and the
   * provision lines with their cents (the notice rounds their sum).
   */
  /** True when the credit estimate excludes part of the withholding, before EUR rounding. */
  readonly creditCapped: boolean
  readonly assessed: {
    readonly wageEur: Euro
    readonly withholdingTaxEur: Euro
    readonly pensionEmployeeEur: Euro
    readonly pensionEmployerEur: Euro
    readonly otherProvisionEur: Euro
  }
}

/** The total minus the Obligatorium; without a total nothing above the Obligatorium is known. */
function pensionSplit(mandatoryChf: Rappen, totalChf: Rappen | undefined): PensionSplit<Rappen> {
  return { mandatoryChf, overMandatoryChf: asRappen(Math.max(0, (totalChf ?? mandatoryChf) - mandatoryChf)) }
}

/**
 * The employer's part of a premium the employee pays the rest of. With 100 % the employee part is 0 —
 * whatever the derived employee amount says (for the NBUV it is only the residue of Ziffer 9) — and
 * nothing can be derived, so the given CHF amount is used.
 */
function split(employeeChf: Rappen, percent: number | undefined, employerChfGiven: Rappen | undefined): PremiumSplit<Rappen> {
  // Only the employer's amount is known (its premium letter) and the employee pays nothing: that is 100 %.
  const derived = percent === undefined && employerChfGiven !== undefined && employerChfGiven > 0 && employeeChf === 0 ? FULL_SHARE_PERCENT : percent
  const employerPercent = Math.min(FULL_SHARE_PERCENT, Math.max(0, derived ?? 0))
  const employerChf =
    employerChfGiven !== undefined
      ? employerChfGiven
      : employerPercent === 0 || employerPercent === FULL_SHARE_PERCENT
        ? asRappen(0)
        : employerPremiumRappen(employeeChf, employerPercent)
  return { employerPercent, employeePercent: FULL_SHARE_PERCENT - employerPercent, employerChf, employeeChf: employerPercent === FULL_SHARE_PERCENT ? asRappen(0) : employeeChf }
}

/** Anlage N-Gre, lines 6–98. The Swiss withholding limit in line 25 follows Art. 15a Abs. 1 DBA-CH (ADR-0094). */
export function annexNGreMinor(e: NGreInput<Rappen>): NGreAmounts<Rappen, Cents> {
  const zero = asRappen(0)
  // The one place the deduction is decided, so no reader can deduct what the answer says is wage.
  const deducts = !e.taggeldQuelle || dailyBenefitAmountField(e.taggeldQuelle) !== null
  const sickPay = deducts && !sicknessClaimOpen(e.taggeldQuelle, e.steuerfreiesKrankentaggeldChf) ? (e.steuerfreiesKrankentaggeldChf ?? zero) : zero
  const accidentPay = deducts ? (e.steuerfreiesUnfalltaggeldChf ?? zero) : zero
  const gross = e.grossWageChf
  const basis = asRappen(gross - e.familienzulagenChf - sickPay - accidentPay)
  const ahv = wholeFrancShare(basis, SWISS_WAGE_RATES.ahvIvBp, BASIS_POINTS_PER_UNIT)
  const eo = wholeFrancShare(basis, SWISS_WAGE_RATES.eoBp, BASIS_POINTS_PER_UNIT)
  const alv = wholeFrancShare(Math.min(basis, rappenFromChf(SWISS_WAGE_RATES.alvLimitChf)) as Rappen, SWISS_WAGE_RATES.alvBp, BASIS_POINTS_PER_UNIT)
  const nbuvEmployee = asRappen(Math.max(0, e.ahvContributionsChf - ahv - eo - alv))
  const dailySicknessAllowance = split(e.krankentaggeldChf, e.krankentaggeldArbeitgeberProzent, e.krankentaggeldArbeitgeberChf)
  const nbuv = split(nbuvEmployee, e.nbuvArbeitgeberProzent, e.nbuvArbeitgeberChf)
  const employeePension = pensionSplit(e.pkArbeitnehmerChf, e.pkArbeitnehmerGesamtChf)
  const employerPension = pensionSplit(e.pkArbeitgeberChf, e.pkArbeitgeberGesamtChf)

  // Convert each form line separately. The assessment uses the exact CHF totals.
  const nbuvTotal = asRappen(nbuv.employeeChf + nbuv.employerChf)
  const parts = {
    z6: gross,
    z8: e.familienzulagenChf,
    z9: sickPay,
    z10: accidentPay,
    // The employer's premiums are taxable wage (Z. 18/19, "vgl. Zeile 80/81") and therefore also count
    // as the employee's contributions in Z. 80/81.
    z18: dailySicknessAllowance.employerChf,
    z19: nbuv.employerChf,
    // The employer's contributions above the BVG-Obligatorium (Säule 2b) are taxable wage.
    z20: employerPension.overMandatoryChf,
    z25: Math.min(e.withholdingTaxChf, cappedRappenShare(gross, SWISS_WAGE_RATES.maxWithholdingBp, BASIS_POINTS_PER_UNIT)),
    z78: eo,
    z79: alv,
    z80: dailySicknessAllowance.employeeChf + dailySicknessAllowance.employerChf,
    z81: wholeFrancShare(nbuvTotal, 1, 2),
    z83: ahv,
    // Only the Obligatorium is a basic pension contribution (Kz 300/304).
    z84: employeePension.mandatoryChf,
    z87: employerPension.mandatoryChf,
  }
  const sums = (t: Record<keyof typeof parts, number>): Record<NGreRow, number> => ({
    ...t,
    z15: t.z6 - t.z8 - t.z9 - t.z10,
    z23: t.z6 - t.z8 - t.z9 - t.z10 + t.z18 + t.z19 + t.z20,
    z75: t.z6,
    z76: t.z8 + t.z9 + t.z10,
    z77: t.z6 - t.z8 - t.z9 - t.z10,
    z82: t.z78 + t.z79 + t.z80 + t.z81,
    z85: t.z83 + t.z84,
    z86: t.z83,
    z88: t.z83 + t.z87,
  })
  const wholeEur = (amount: number) => convertRappen(asRappen(amount), e.rate, WHOLE_EURO)
  // Only Kz 135 has hundredths. The other boxes retain the form's additive
  // columns, not the income and credit used for assessment below.
  // Kz 135 reports the tax withheld (form ceiling on gross). ELSTER's instructions
  // restrict the estimated German credit to the receipts included in the assessment.
  // Never apply it to a domestic-only pension add-back or an exempt benefit.
  const creditBase = asRappen(Math.max(0, basis))
  const eligible = asRappen(Math.min(parts.z25, cappedRappenShare(creditBase, SWISS_WAGE_RATES.maxWithholdingBp, BASIS_POINTS_PER_UNIT)))
  const credit = convertRappen(eligible, e.rate)
  const reported = convertRappen(asRappen(parts.z25), e.rate)
  const inEur = Object.fromEntries(Object.entries(parts).map(([row, amount]) => [row, row === 'z25' ? reported : wholeEur(amount)])) as Record<keyof typeof parts, Cents>
  const expenses = asRappen(nbuvTotal - parts.z81)
  const totals = mapRows(sums(parts), asRappen)
  const cents = (row: NGreRow) => convertRappen(totals[row], e.rate)
  return {
    creditCapped: eligible < e.withholdingTaxChf,
    chf: totals,
    eur: mapRows(sums(inEur), asCents),
    assessed: {
      wageEur: floorToUnit(cents('z23'), WHOLE_EURO),
      withholdingTaxEur: ceilToUnit(credit, WHOLE_EURO),
      pensionEmployeeEur: cents('z85'),
      pensionEmployerEur: cents('z88'),
      otherProvisionEur: cents('z82'),
    },
    nbuvWorkExpenses: { chf: expenses, eur: wholeEur(expenses) },
    split: { dailySicknessAllowance, nbuv },
    pension: { employee: employeePension, employer: employerPension },
  }
}

function mapRows<From extends number, To extends number>(values: Readonly<Record<NGreRow, From>>, convert: (amount: From) => To) {
  const out = {} as Record<NGreRow, To>
  for (const row of Object.keys(values) as NGreRow[]) out[row] = convert(values[row])
  return out
}

/** @pure-helper Adapter for remaining consumers of the original CHF and EUR result. */
export function nGreInMajorUnits(result: NGreAmounts<Rappen, Cents>): NGreAmounts {
  const premium = (item: PremiumSplit<Rappen>): PremiumSplit => ({
    ...item, employerChf: chfFromRappen(item.employerChf), employeeChf: chfFromRappen(item.employeeChf),
  })
  const pension = (item: PensionSplit<Rappen>): PensionSplit => ({
    mandatoryChf: chfFromRappen(item.mandatoryChf), overMandatoryChf: chfFromRappen(item.overMandatoryChf),
  })
  const { assessed, nbuvWorkExpenses, split: shares, pension: contributions } = result
  return {
    creditCapped: result.creditCapped,
    chf: mapRows(result.chf, chfFromRappen), eur: mapRows(result.eur, euroFromCents),
    assessed: {
      wageEur: euroFromCents(assessed.wageEur), withholdingTaxEur: euroFromCents(assessed.withholdingTaxEur),
      pensionEmployeeEur: euroFromCents(assessed.pensionEmployeeEur), pensionEmployerEur: euroFromCents(assessed.pensionEmployerEur),
      otherProvisionEur: euroFromCents(assessed.otherProvisionEur),
    },
    nbuvWorkExpenses: { chf: chfFromRappen(nbuvWorkExpenses.chf), eur: euroFromCents(nbuvWorkExpenses.eur) },
    split: { dailySicknessAllowance: premium(shares.dailySicknessAllowance), nbuv: premium(shares.nbuv) },
    pension: { employee: pension(contributions.employee), employer: pension(contributions.employer) },
  }
}

/** @pure-helper Compatibility for callers with CHF inputs. */
export function annexNGreAmounts(e: NGreInput): NGreAmounts {
  const optional = (value: number | undefined) => value === undefined ? undefined : rappenFromChf(value)
  return nGreInMajorUnits(annexNGreMinor({
    ...e,
    grossWageChf: rappenFromChf(e.grossWageChf),
    familienzulagenChf: rappenFromChf(e.familienzulagenChf),
    ahvContributionsChf: rappenFromChf(e.ahvContributionsChf),
    withholdingTaxChf: rappenFromChf(e.withholdingTaxChf),
    krankentaggeldChf: rappenFromChf(e.krankentaggeldChf),
    pkArbeitnehmerChf: rappenFromChf(e.pkArbeitnehmerChf),
    pkArbeitgeberChf: rappenFromChf(e.pkArbeitgeberChf),
    pkArbeitnehmerGesamtChf: optional(e.pkArbeitnehmerGesamtChf),
    pkArbeitgeberGesamtChf: optional(e.pkArbeitgeberGesamtChf),
    steuerfreiesKrankentaggeldChf: optional(e.steuerfreiesKrankentaggeldChf),
    steuerfreiesUnfalltaggeldChf: optional(e.steuerfreiesUnfalltaggeldChf),
    krankentaggeldArbeitgeberChf: optional(e.krankentaggeldArbeitgeberChf),
    nbuvArbeitgeberChf: optional(e.nbuvArbeitgeberChf),
  }))
}

type Contribution = string | number | null | undefined

/** @pure-helper A missing employer amount cannot be derived from an employee share of zero. */
export function swissPremiumMissing(input: Parameters<typeof swissContributionConflict>[0]) {
  const absent = (share: Contribution, amount: Contribution) => Number(share) === FULL_SHARE_PERCENT && !(Number(amount) > 0)
  return (absent(input.krankentaggeldArbeitgeberProzent, input.krankentaggeldArbeitgeberChf) && !(Number(input.krankentaggeldChf) > 0)) ||
    absent(input.nbuvArbeitgeberProzent, input.nbuvArbeitgeberChf)
}

/** @pure-helper Compares user-entered figures for internal consistency before pricing or printing. Do not silently hide a previously entered CHF amount
 * when the employer share changes. NBUV employee premiums cannot be read directly from box 9. */
export function swissContributionConflict(input: {
  readonly pkArbeitgeberGesamtChf?: Contribution
  readonly pkArbeitgeberChf?: Contribution
  readonly pkArbeitnehmerGesamtChf?: Contribution
  readonly pkArbeitnehmerChf?: Contribution
  readonly krankentaggeldChf?: Contribution
  readonly krankentaggeldArbeitgeberProzent?: Contribution
  readonly krankentaggeldArbeitgeberChf?: Contribution
  readonly nbuvArbeitgeberProzent?: Contribution
  readonly nbuvArbeitgeberChf?: Contribution
}, unit: 'chf' | 'rappen' = 'chf'): boolean {
  const belowMandatory = (total: Contribution, mandatory: Contribution) =>
    total != null && mandatory != null && Number(total) < Number(mandatory)
  if (belowMandatory(input.pkArbeitgeberGesamtChf, input.pkArbeitgeberChf) ||
      belowMandatory(input.pkArbeitnehmerGesamtChf, input.pkArbeitnehmerChf)) return true
  const inconsistent = (share: Contribution, employer: Contribution, employee?: Contribution) => {
    if (share == null) return false
    const pct = Number(share)
    if (pct === 0) return Number(employer) > 0
    if (pct === FULL_SHARE_PERCENT) return Number(employee) > 0
    if (employee == null || employer == null) return false
    // Each CHF amount and the percentage may have been rounded to whole units.
    const amount = unit === 'rappen' ? asRappen : rappenFromChf
    const paid = amount(Number(employer))
    const total = amount(Number(employee)) + paid
    return Math.abs(paid * FULL_SHARE_PERCENT - total * pct) * 2 > RAPPEN_PER_CHF * FULL_SHARE_PERCENT * 2 + total
  }
  return inconsistent(input.krankentaggeldArbeitgeberProzent, input.krankentaggeldArbeitgeberChf, input.krankentaggeldChf) ||
    inconsistent(input.nbuvArbeitgeberProzent, input.nbuvArbeitgeberChf)
}
