import { SWISS_WAGE_RATES } from '../math/tax-parameters'
import { BASIS_POINTS_PER_UNIT, WHOLE_EURO, RAPPEN_PER_CHF, employerPremiumRappen, convertRappen, euroFromCents, rappenFromChf, wholeFrancShare, type Rappen } from '../common/cents'
import { dailyBenefitAmountField, sicknessClaimOpen, type DailyBenefitSource } from './daily-benefit'

/** The employee's AHV and IV contributions as a share of the wage; they have no ceiling and count as basic pension. */
export const AHV_IV_EMPLOYEE_RATE = SWISS_WAGE_RATES.ahvIvBp / BASIS_POINTS_PER_UNIT
const FULL_SHARE_PERCENT = 100

/** The CHF facts from the Lohnausweis and the Vorsorgeausweis, plus the EUR-per-CHF Kurs. */
export interface NGreInput {
  readonly grossWageChf: number
  readonly familienzulagenChf: number
  readonly ahvContributionsChf: number
  readonly withholdingTaxChf: number
  readonly krankentaggeldChf: number
  /** Employee contributions to the BVG-Obligatorium (Säule 2a) — Zeile 84. */
  readonly pkArbeitnehmerChf: number
  /** Employer contributions to the BVG-Obligatorium (Säule 2a) — Zeile 87. */
  readonly pkArbeitgeberChf: number
  /** All employee pension contributions (Lohnausweis Ziffer 10); absent = only the Obligatorium is known. */
  readonly pkArbeitnehmerGesamtChf?: number | undefined
  /** All employer pension contributions; the part above the Obligatorium is taxable wage (Zeile 20). */
  readonly pkArbeitgeberGesamtChf?: number | undefined
  /** Tax-free Krankentaggeld contained in Ziffer 8 (Zeile 9, also Zeile 76). */
  readonly steuerfreiesKrankentaggeldChf?: number | undefined
  /**
   * Daily benefit of the Swiss accident insurance (UVG/SUVA) contained in Ziffer 8 (Zeile 10 „SUVA – Geld“,
   * also Zeile 76). Tax-free like the sickness benefit, but under the progression clause (§ 32b EStG).
   */
  readonly steuerfreiesUnfalltaggeldChf?: number | undefined
  /**
   * Where the daily benefit in Ziffer 8 came from. Under an answer that deducts nothing (Lohnfortzahlung, kein
   * Taggeld) a stored amount is ignored: the money is wage. Absent = a record from before the question.
   */
  readonly taggeldQuelle?: DailyBenefitSource | null | undefined
  readonly rate: number
  /** Employer share of the Kollektivkrankentaggeld premium in percent (0–100); absent = 0. */
  readonly krankentaggeldArbeitgeberProzent?: number | undefined
  /** Employer contribution in CHF — only needed when the employer pays everything, so nothing can be derived. */
  readonly krankentaggeldArbeitgeberChf?: number | undefined
  /** Employer share of the NBUV premium in percent (0–100); absent = 0. */
  readonly nbuvArbeitgeberProzent?: number | undefined
  readonly nbuvArbeitgeberChf?: number | undefined
}

export type NGreRow =
  | 'z6' | 'z8' | 'z9' | 'z10' | 'z15' | 'z18' | 'z19' | 'z20' | 'z23' | 'z25'
  | 'z75' | 'z76' | 'z77' | 'z78' | 'z79' | 'z80' | 'z81' | 'z82'
  | 'z83' | 'z84' | 'z85' | 'z86' | 'z87' | 'z88'

/** Who pays a premium (N-Gre Zeilen 95/96 for Krankentaggeld, 97/98 for NBUV) — percent and CHF. */
export interface PremiumSplit {
  readonly employerPercent: number
  readonly employeePercent: number
  readonly employerChf: number
  readonly employeeChf: number
}

/** One side's pension contributions split into BVG-Obligatorium (Säule 2a) and Überobligatorium (Säule 2b). */
export interface PensionSplit {
  readonly mandatoryChf: number
  readonly overMandatoryChf: number
}

export interface NGreAmounts {
  readonly chf: Readonly<Record<NGreRow, number>>
  readonly eur: Readonly<Record<NGreRow, number>>
  readonly split: { readonly dailySicknessAllowance: PremiumSplit; readonly nbuv: PremiumSplit }
  readonly pension: { readonly employee: PensionSplit; readonly employer: PensionSplit }
  /**
   * The other half of the NBUV premium: half is a Sonderausgabe (Z. 81), half Werbungskosten (Z. 57/58,
   * Kz 380), because a Nichtberufsunfall includes the way to work (Anleitung N-Gre 2025 zu Z. 97/98, ADR-0090).
   */
  readonly nbuvWorkExpenses: { readonly chf: number; readonly eur: number }
  /**
   * The same lines as the tax office converts them for the assessment (two real notices, ADR-0094):
   * the CHF total times the rate, the wage rounded down, the Swiss tax credit rounded up, and the
   * provision lines with their cents (the notice rounds their sum).
   */
  readonly assessed: {
    readonly wageEur: number
    readonly withholdingTaxEur: number
    readonly pensionEmployeeEur: number
    readonly pensionEmployerEur: number
    readonly otherProvisionEur: number
  }
}

/** The total minus the Obligatorium; without a total nothing above the Obligatorium is known. */
function pensionSplit(mandatoryChf: number, totalChf: number | undefined): PensionSplit {
  return { mandatoryChf, overMandatoryChf: Math.max(0, rappenFromChf(totalChf ?? mandatoryChf) - rappenFromChf(mandatoryChf)) / RAPPEN_PER_CHF }
}

/**
 * The employer's part of a premium the employee pays the rest of. With 100 % the employee part is 0 —
 * whatever the derived employee amount says (for the NBUV it is only the residue of Ziffer 9) — and
 * nothing can be derived, so the given CHF amount is used.
 */
function split(employeeChf: number, percent: number | undefined, employerChfGiven: number | undefined): PremiumSplit {
  // Only the employer's amount is known (its premium letter) and the employee pays nothing: that is 100 %.
  const derived = percent === undefined && employerChfGiven !== undefined && employerChfGiven > 0 && employeeChf === 0 ? FULL_SHARE_PERCENT : percent
  const employerPercent = Math.min(FULL_SHARE_PERCENT, Math.max(0, derived ?? 0))
  const employerChf =
    employerChfGiven !== undefined
      ? employerChfGiven
      : employerPercent === 0 || employerPercent === FULL_SHARE_PERCENT
        ? 0
        : employerPremiumRappen(rappenFromChf(employeeChf), employerPercent) / RAPPEN_PER_CHF
  return { employerPercent, employeePercent: FULL_SHARE_PERCENT - employerPercent, employerChf, employeeChf: employerPercent === FULL_SHARE_PERCENT ? 0 : employeeChf }
}

export function annexNGreAmounts(e: NGreInput): NGreAmounts {
  // The one place the deduction is decided, so no reader can deduct what the answer says is wage.
  const deducts = !e.taggeldQuelle || dailyBenefitAmountField(e.taggeldQuelle) !== null
  const sickPay = deducts && !sicknessClaimOpen(e.taggeldQuelle, e.steuerfreiesKrankentaggeldChf) ? (e.steuerfreiesKrankentaggeldChf ?? 0) : 0
  const accidentPay = deducts ? (e.steuerfreiesUnfalltaggeldChf ?? 0) : 0
  const gross = rappenFromChf(e.grossWageChf)
  const basis = (gross - rappenFromChf(e.familienzulagenChf) - rappenFromChf(sickPay) - rappenFromChf(accidentPay)) as Rappen
  const ahv = wholeFrancShare(basis, SWISS_WAGE_RATES.ahvIvBp, BASIS_POINTS_PER_UNIT)
  const eo = wholeFrancShare(basis, SWISS_WAGE_RATES.eoBp, BASIS_POINTS_PER_UNIT)
  const alv = wholeFrancShare(Math.min(basis, rappenFromChf(SWISS_WAGE_RATES.alvLimitChf)) as Rappen, SWISS_WAGE_RATES.alvBp, BASIS_POINTS_PER_UNIT)
  const nbuvEmployee = Math.max(0, rappenFromChf(e.ahvContributionsChf) - ahv - eo - alv) / RAPPEN_PER_CHF
  const dailySicknessAllowance = split(e.krankentaggeldChf, e.krankentaggeldArbeitgeberProzent, e.krankentaggeldArbeitgeberChf)
  const nbuv = split(nbuvEmployee, e.nbuvArbeitgeberProzent, e.nbuvArbeitgeberChf)
  const employeePension = pensionSplit(e.pkArbeitnehmerChf, e.pkArbeitnehmerGesamtChf)
  const employerPension = pensionSplit(e.pkArbeitgeberChf, e.pkArbeitgeberGesamtChf)

  // Monetary parts and totals are whole rappen. Only the form and result DTOs
  // expose major units. Round individual EUR lines separately from the tax base.
  const nbuvTotal = (rappenFromChf(nbuv.employeeChf) + rappenFromChf(nbuv.employerChf)) as Rappen
  const parts = {
    z6: gross,
    z8: rappenFromChf(e.familienzulagenChf),
    z9: rappenFromChf(sickPay),
    z10: rappenFromChf(accidentPay),
    // The employer's premiums are taxable wage (Z. 18/19, "vgl. Zeile 80/81") and therefore also count
    // as the employee's contributions in Z. 80/81.
    z18: rappenFromChf(dailySicknessAllowance.employerChf),
    z19: rappenFromChf(nbuv.employerChf),
    // The employer's contributions above the BVG-Obligatorium (Säule 2b) are taxable wage.
    z20: rappenFromChf(employerPension.overMandatoryChf),
    z25: Math.min(rappenFromChf(e.withholdingTaxChf), wholeFrancShare(gross, SWISS_WAGE_RATES.maxWithholdingBp, BASIS_POINTS_PER_UNIT)),
    z78: eo,
    z79: alv,
    z80: rappenFromChf(dailySicknessAllowance.employeeChf) + rappenFromChf(dailySicknessAllowance.employerChf),
    z81: wholeFrancShare(nbuvTotal, 1, 2),
    z83: ahv,
    // Only the Obligatorium is a basic pension contribution (Kz 300/304).
    z84: rappenFromChf(employeePension.mandatoryChf),
    z87: rappenFromChf(employerPension.mandatoryChf),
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
  const wholeEur = (amount: number) => euroFromCents(convertRappen(amount as Rappen, e.rate, WHOLE_EURO))
  const inEur = Object.fromEntries(Object.entries(parts).map(([row, amount]) => [row, wholeEur(amount)])) as Record<keyof typeof parts, number>
  const expenses = nbuvTotal - parts.z81
  const totals = sums(parts)
  const cents = (row: NGreRow) => convertRappen(totals[row] as Rappen, e.rate)
  return {
    chf: Object.fromEntries(Object.entries(totals).map(([row, amount]) => [row, amount / RAPPEN_PER_CHF])) as Record<NGreRow, number>,
    eur: sums(inEur),
    assessed: {
      wageEur: Math.floor(cents('z23') / WHOLE_EURO),
      withholdingTaxEur: Math.ceil(cents('z25') / WHOLE_EURO),
      pensionEmployeeEur: euroFromCents(cents('z85')),
      pensionEmployerEur: euroFromCents(cents('z88')),
      otherProvisionEur: euroFromCents(cents('z82')),
    },
    nbuvWorkExpenses: { chf: expenses / RAPPEN_PER_CHF, eur: wholeEur(expenses) },
    split: { dailySicknessAllowance, nbuv },
    pension: { employee: employeePension, employer: employerPension },
  }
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
}): boolean {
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
    const paid = rappenFromChf(Number(employer))
    const total = rappenFromChf(Number(employee)) + paid
    return Math.abs(paid * FULL_SHARE_PERCENT - total * pct) * 2 > RAPPEN_PER_CHF * FULL_SHARE_PERCENT * 2 + total
  }
  return inconsistent(input.krankentaggeldArbeitgeberProzent, input.krankentaggeldArbeitgeberChf, input.krankentaggeldChf) ||
    inconsistent(input.nbuvArbeitgeberProzent, input.nbuvArbeitgeberChf)
}
