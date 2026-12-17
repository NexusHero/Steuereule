import { legacyEstimate, sumCents, tariffEuros, type EstimateCounts } from './estimate-money'
import { asCents, centsFromEuro, floorToUnit, WHOLE_EURO, type Cents } from '../common/cents'
import { soliWithheldCreditCents, type SoliWithheld, type SoliWithheldCredit, type TaxEstimate } from './tax-estimate'
import type { Range } from '../common/range'
import { churchTaxMixedMarriageCents, churchTaxOnIncomeCents, type ChurchMembership, type ChurchTaxAmount, type EstimateChurchTax } from '../domains/church-tax'
import type { GermanState } from '../common/postal-codes'
import { incomeTax as basicTariff } from '../math/tarif'
import { childTaxAllowance } from '../domains/children'
import type { BurdenChildrenBracket } from '../domains/extraordinary-burdens'
import type { SpecialTariffFacts } from '../domains/business/special-tariffs'
import { isSupportedIncomeTaxYear, type IncomeTaxYear } from '../math/tarif'
import { getTaxYearParameters } from '../math/tax-parameters'
import { deductibleProvisionCents, type ChildrenProvision, type PersonProvision } from '../domains/provision'
import type { ChildAllowanceClaim } from './assess-income'
import { estimateCase, type IncomeFacts } from './estimate-case'
import { flatTaxOnCapital } from './capital-flat-tax'
import { crossBorderOtherProvision, socialSecurityProvision } from './estimate-parts'
import { businessTotal, creditBasisCents, type BusinessIncome, type LossCarry, type Prepayments } from './business-income'

/** One spouse's wage income, as either the German Lohnsteuerbescheinigung or the Swiss Anlage N-Gre gives it. */
export type SpouseIncome =
  | {
      readonly kind: 'employee'
      readonly grossWage: number
      readonly wageTax: number
      readonly socialSecurity: number
      readonly commuteAllowance: number
      /** Self-paid health and care insurance, already in its deductible amount. */
      readonly selfPaidHealthCare: number
      /** The provision line by line; with it for every spouse the deduction is exact instead of a range (ADR-0094). */
      readonly provision?: PersonProvision | undefined
      /** Solidaritätszuschlag withheld with the wage tax (LStB Zeile 5), or the explicit choice to derive it. */
      readonly soliWithheldEur: SoliWithheld
    }
  | {
      readonly kind: 'crossBorder'
      /** Anlage N-Gre Z. 23. */
      readonly wageEur: number
      /** Anlage N-Gre Z. 25: the creditable Swiss withholding tax. */
      readonly swissWithholdingEur: number
      /** Anlage N-Gre Z. 85. */
      readonly pensionContributionsEur: number
      /** Anlage N-Gre Z. 82. */
      readonly otherProvisionEur: number
      readonly commuteAllowance: number
      readonly selfPaidHealthCare: number
      /** The provision line by line; with it for every spouse the deduction is exact instead of a range (ADR-0094). */
      readonly provision?: PersonProvision | undefined
    }
  | {
      /**
       * A year with both: a German employer with a Lohnsteuerbescheinigung and a Swiss one as a
       * Grenzgänger (a change of job). One Arbeitnehmer-Pauschbetrag, both credits (ADR-0079).
       */
      readonly kind: 'mixed'
      readonly grossWage: number
      readonly wageTax: number
      readonly socialSecurity: number
      readonly wageEur: number
      readonly swissWithholdingEur: number
      readonly pensionContributionsEur: number
      readonly otherProvisionEur: number
      readonly commuteAllowance: number
      readonly selfPaidHealthCare: number
      /** The provision line by line; with it for every spouse the deduction is exact instead of a range (ADR-0094). */
      readonly provision?: PersonProvision | undefined
      /** Solidaritätszuschlag withheld with the wage tax (LStB Zeile 5), or the explicit choice to derive it. */
      readonly soliWithheldEur: SoliWithheld
    }
  | {
      /** A pension (Anlage R): its taxable share (Besteuerungs- or Ertragsanteil); nothing is withheld (ADR-0088). */
      readonly kind: 'pension'
      readonly taxablePensionEur: number
    }
  | {
      /**
       * No wage and no pension: a spouse who lives on the business (`MarriedEstimateInput.business`),
       * with the provision paid outside a wage (ADR-0101).
       */
      readonly kind: 'selfEmployed'
      readonly provision: PersonProvision
    }

export type { ChildAllowanceClaim } from './assess-income'

export interface MarriedEstimateInput {
  readonly year: number
  readonly a: SpouseIncome
  /** null when Person B has no wage income. */
  readonly b: SpouseIncome | null
  readonly children: number
  /** Kindergeld the couple is entitled to for the year (the comparison adds it back when the allowance wins). */
  readonly childBenefit: number
  readonly rentalSurplus: number
  readonly donations: number
  readonly childcareDeductionEur?: number | undefined
  readonly turnoverAndPayrollEur?: number | undefined
  /** Kirchensteuer facts of both spouses; without them church tax stays out of the estimate. */
  readonly churchTax?: MarriedChurchTaxInput | undefined
  /** § 35a EStG joint tax reduction in EUR (optional, defaults to 0). */
  readonly householdReductionEur?: number | undefined
  /** § 33 EStG joint medical expenses in EUR (optional, defaults to 0). */
  readonly healthExpensesCent?: Cents | undefined
  /** Optional § 33 Abs. 3 children bracket override when count distinguishes 2 from 3+ elsewhere. */
  readonly childrenBracket?: BurdenChildrenBracket | undefined
  /** Wage replacement benefits of both spouses under the progression clause (§ 32b EStG). A negative amount is the balance of benefits repaid above those received in the year (R 32b Abs. 3 EStR). */
  readonly wageReplacementEur?: number | undefined
  /** The child allowances of the year when they differ from the full amount per child (a child born in the year). */
  readonly childAllowanceEur?: number | undefined
  /**
   * The children one by one, the oldest first: the comparison of § 31 Satz 4 EStG is made for each child on
   * its own. Without them it is made once over `childAllowanceEur` and `childBenefit`.
   */
  readonly childAllowances?: readonly ChildAllowanceClaim[] | undefined
  /** Insurance paid for the children (Anlage Kind); counts only in the exact deduction. */
  readonly childrenProvision?: ChildrenProvision | undefined
  /**
   * Capital income taxed with the return at the flat rate (§ 32d Abs. 1 EStG): what is left after the
   * Sparer-Pauschbetrag and was not taxed at source (above the Freistellungsauftrag, a foreign bank).
   */
  readonly capitalIncomeEur?: number | undefined
  /** Kapitalertragsteuer and Soli the banks withheld on that income: credited like the wage tax. */
  readonly capitalTaxWithheldEur?: number | undefined
  /** The part of `capitalIncomeEur` that is B's (half of a joint depot); the rest is A's. It bears the church tax of its owner. */
  readonly capitalIncomeOfBEur?: number | undefined
  /** Church tax the banks withheld on the capital income: credited against the church tax. */
  readonly capitalChurchTaxWithheldEur?: number | undefined
  /** Gewinneinkünfte of each spouse (Anlage S and G), beside or instead of the wage (ADR-0101). */
  readonly business?: { readonly a?: BusinessIncome | undefined; readonly b?: BusinessIncome | undefined } | undefined
  /** § 10d EStG of the couple: the joint Verlustvortrag and Rücktrag (doubled limits). */
  readonly losses?: LossCarry | undefined
  /** Income tax and Soli prepaid by Vorauszahlungsbescheid. */
  readonly prepayments?: Prepayments | undefined
}

export interface SpouseChurchTax {
  readonly membership: ChurchMembership
  /** LStB Zeilen 6 + 7 of this spouse; null = not entered (ignored for a Grenzgänger: nothing withheld in DE). */
  readonly withheld: number | null
}

export interface MarriedChurchTaxInput {
  /** Shared residence of the couple. */
  readonly state: GermanState | null
  readonly postalCode: string | null
  readonly a: SpouseChurchTax
  readonly b: SpouseChurchTax
}

export type MarriedEstimate =
  | (Omit<Extract<TaxEstimate, { kind: 'spanne' }>, 'churchTax'> & {
      readonly childAllowanceUsed: boolean
      readonly churchTax: EstimateChurchTax
    })
  | { readonly kind: 'nicht-moeglich'; readonly reason: 'jahr-ohne-tarif' }

interface SpouseFigures {
  /** The larger of the lump sum and the commute allowance, deducted from the wage. */
  readonly werbungskosten: number
  readonly income: number
  readonly provision: Range
  readonly credit: number
  /** The person's wages and the wage tax credited without Soli (Bescheid's „Anrechnung“); absent without a wage. */
  readonly wage?: { readonly grossEur: number; readonly wageTaxEur: number }
  /** The provision lines when the caller gave them; null for a pension, which has none. */
  readonly detail: PersonProvision<Cents> | null | undefined
  /** The Soli credited as withheld with a German wage; absent without one. */
  readonly soliWithheld?: SoliWithheldCredit<Cents>
}

function spouseFigures(s: EstimateCounts<SpouseIncome>, year: IncomeTaxYear): SpouseFigures {
  const params = getTaxYearParameters(year)
  if (s.kind === 'selfEmployed') {
    const deduction = deductibleProvisionCents(year, [s.provision]).totalEur
    return { werbungskosten: 0, income: 0, provision: { from: deduction, to: deduction }, credit: 0, detail: s.provision }
  }
  if (s.kind === 'pension') {
    const werbungskosten = Math.min(centsFromEuro(params.lumpSums.pension), s.taxablePensionEur)
    return { werbungskosten, income: s.taxablePensionEur - werbungskosten, provision: { from: 0, to: 0 }, credit: 0, detail: null }
  }
  if (s.kind === 'employee') {
    const soliWithheld = soliWithheldCreditCents(s.soliWithheldEur, s.wageTax, year)
    const werbungskosten = Math.max(centsFromEuro(params.lumpSums.employee), s.commuteAllowance)
    const social = socialSecurityProvision(s.socialSecurity, year)
    return {
      werbungskosten,
      income: s.grossWage - werbungskosten,
      provision: { from: sumCents(social.from, s.selfPaidHealthCare), to: sumCents(social.to, s.selfPaidHealthCare) },
      credit: sumCents(s.wageTax, soliWithheld.eur),
      wage: { grossEur: s.grossWage, wageTaxEur: asCents(s.wageTax) },
      detail: s.provision,
      soliWithheld,
    }
  }
  const other = crossBorderOtherProvision(s.selfPaidHealthCare, s.otherProvisionEur, year)
  const werbungskosten = Math.max(centsFromEuro(params.lumpSums.employee), s.commuteAllowance)
  if (s.kind === 'mixed') {
    const soliWithheld = soliWithheldCreditCents(s.soliWithheldEur, s.wageTax, year)
    const social = socialSecurityProvision(s.socialSecurity, year)
    return {
      werbungskosten,
      income: sumCents(s.grossWage, s.wageEur, -werbungskosten),
      provision: { from: sumCents(social.from, s.pensionContributionsEur, s.selfPaidHealthCare), to: sumCents(social.to, s.pensionContributionsEur, other) },
      credit: sumCents(s.wageTax, soliWithheld.eur, s.swissWithholdingEur),
      wage: { grossEur: sumCents(s.grossWage, s.wageEur), wageTaxEur: sumCents(s.wageTax, s.swissWithholdingEur) },
      detail: s.provision,
      soliWithheld,
    }
  }
  return {
    werbungskosten,
    income: s.wageEur - werbungskosten,
    provision: { from: sumCents(s.pensionContributionsEur, s.selfPaidHealthCare), to: sumCents(s.pensionContributionsEur, other) },
    credit: s.swissWithholdingEur,
    wage: { grossEur: s.wageEur, wageTaxEur: asCents(s.swissWithholdingEur) },
    detail: s.provision,
  }
}

function jointProvision(input: EstimateCounts<MarriedEstimateInput>, spouses: readonly SpouseFigures[]) {
  // With the lines of every spouse the deduction is the one on the notice; otherwise the range (ADR-0094).
  const details = spouses.map((s) => s.detail).filter((d) => d !== null)
  const provisionLines = details.length > 0 && details.every((d) => d !== undefined) ? deductibleProvisionCents(input.year, details as PersonProvision<Cents>[], input.childrenProvision) : null
  const exact = provisionLines?.totalEur ?? null
  const provision =
    exact !== null
      ? { from: exact, to: exact }
      : {
          from: sumCents(...spouses.map(s => s.provision.from)),
          to: sumCents(...spouses.map(s => s.provision.to)),
        }
  return { provision, provisionLines }
}

function jointIncome(input: EstimateCounts<MarriedEstimateInput>, year: IncomeTaxYear, spouses: readonly SpouseFigures[], withheld: number | null) {
  const params = getTaxYearParameters(year)
  const businessA = input.business?.a
  const businessB = input.business?.b
  const bracket: BurdenChildrenBracket =
    input.childrenBracket ?? (input.children >= 3 ? '3+' : input.children >= 1 ? '1-2' : '0')
  // § 32b EStG: wage replacement benefits raise the rate on the splitting tariff as for a single person; a negative
  // balance (benefits repaid, R 32b Abs. 3 EStR) lowers it.
  const benefit = input.wageReplacementEur ?? 0
  const progression = asCents(Math.sign(benefit) * floorToUnit(asCents(Math.abs(benefit)), WHOLE_EURO))
  const claims = input.childAllowances
  return {
    year,
    filing: 'zusammen',
    // The rental surplus is not split, so it counts as A's for § 35 (BMF 3.11.2016 Rn. 10, 16).
    people: [
      { incomeEur: asCents(spouses[0]?.income ?? 0), business: businessA },
      { incomeEur: asCents(spouses[1]?.income ?? 0), business: businessB },
    ] as const,
    rentalSurplusEur: input.rentalSurplus,
    singleParentReliefEur: asCents(0),
    losses: input.losses,
    healthExpensesCent: input.healthExpensesCent,
    childrenBracket: bracket,
    specialExpensesEur: sumCents(input.childcareDeductionEur ?? 0, withheld ?? 0),
    specialExpensesLumpSum: centsFromEuro(params.lumpSums.specialExpensesJoint),
    donationsEur: input.donations,
    turnoverAndPayrollEur: input.turnoverAndPayrollEur,
    // § 34 / § 34a parts of either spouse come out of the splitting tariff (ADR-0101 §22).
    special: mergedSpecial(businessA?.special, businessB?.special),
    progressionEur: progression,
    // Without the children one by one the comparison is made once over all of them.
    childClaims: claims ?? [{ allowanceEur: input.childAllowanceEur ?? centsFromEuro(input.children * childTaxAllowance(year)), childBenefitEur: input.childBenefit }],
    householdReductionEur: input.householdReductionEur ?? asCents(0),
  } satisfies IncomeFacts
}

/**
 * A ranged estimate for a married couple filing jointly (ADR-0054): splitting tariff, the Kindergeld /
 * Kinderfreibetrag comparison, Soli on the tax after child allowances, rental surplus as income and
 * Kirchensteuer as a range. Never a point value (product ADR-015).
 */
export function estimateMarriedCouple(input: MarriedEstimateInput): MarriedEstimate {
  return legacyEstimate<MarriedEstimateInput, MarriedEstimate>(input, estimateMarriedCoupleCents)
}

/** §§ 26b, 32a EStG: both spouses and all credits in integer cents. */
export function estimateMarriedCoupleCents(input: EstimateCounts<MarriedEstimateInput>): EstimateCounts<MarriedEstimate> {
  const year = input.year
  if (!isSupportedIncomeTaxYear(year)) return { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
  const spouses = [input.a, ...(input.b ? [input.b] : [])].map((s) => spouseFigures(s, year))
  const { provision, provisionLines } = jointProvision(input, spouses)
  // § 10 Abs. 1 Nr. 4 EStG: the church tax withheld in the year is a Sonderausgabe.
  const withheld = withheldChurchTax(input)
  const facts = jointIncome(input, year, spouses, withheld)
  const { progressionEur: progression } = facts
  const claims = input.childAllowances
  const [a, b] = facts.people
  const businessA = a.business
  const businessB = b.business
  // Each spouse's own Summe der Einkünfte: wage or pension plus the business; the rental surplus counts as A's, as for § 35.
  const ownIncomes = [sumCents(a.incomeEur, businessTotal(businessA), input.rentalSurplus), sumCents(b.incomeEur, businessTotal(businessB))]
  const prepaidSoli = input.prepayments?.soliEur ?? 0
  const credit = sumCents(...spouses.map(s => s.credit), input.capitalTaxWithheldEur ?? 0, input.prepayments?.incomeTaxEur ?? 0)
  const { assessment: assessed, capital, settlement } = estimateCase({
    provision,
    capitalTax: () => capitalFlatTaxOfCouple(input, year),
    bankChurchTax: input.capitalChurchTaxWithheldEur,
    balanceBeforeSoli: tax => sumCents(credit, prepaidSoli, -tax),
    churchOnIncome: liability => {
      const { zve, allowanceEur: allowance } = liability
      // Kirchensteuer is measured on the tax after the child allowances, without the § 35 credit (§ 51a Abs. 2 Satz 3 EStG).
      return coupleChurchTax(input, year, ownIncomes, {
        basis: { from: liability.churchBasisAt(zve.from), to: liability.churchBasisAt(zve.to) },
        zvE: zve,
        kirchgeldBase: { from: asCents(Math.max(0, zve.from - allowance)), to: asCents(Math.max(0, zve.to - allowance)) },
        withheld,
      })
    },
    income: facts,
  })
  const { incomeTax, soli, losses, allowanceEur: allowance, usedAllowanceEur: usedAllowance, usedBenefitEur: usedBenefit } = assessed
  const income = assessed.sumOfIncomeEur
  const childAllowanceUsed = usedAllowance > 0
  const { churchTax, result } = settlement
  const withBusiness = input.business !== undefined || input.losses !== undefined || input.prepayments !== undefined
  return {
    kind: 'spanne',
    // What was deducted for both spouses together; it was a fixed 0 before (real-case test).
    werbungskosten: sumCents(...spouses.map(s => s.werbungskosten)),
    provision,
    specialExpenses: assessed.specialExpenses,
    taxableIncome: assessed.taxableIncome,
    incomeTax,
    solidaritaetszuschlag: soli,
    anrechnung: credit,
    result,
    childAllowanceUsed,
    churchTax,
    breakdown: {
      persons: spouses.map((s, i) => ({ incomeEur: asCents(s.income), separateProvisionEur: s.detail ? deductibleProvisionCents(year, [s.detail]).totalEur : asCents(s.provision.from), ...(facts.people[i]?.business ? { businessIncomeEur: asCents(businessTotal(facts.people[i]?.business)) } : {}), workExpensesEur: asCents(s.werbungskosten), creditedTaxEur: asCents(s.credit), ...(s.wage ? { grossWageEur: asCents(s.wage.grossEur), wageTaxEur: asCents(s.wage.wageTaxEur) } : {}), ...(s.soliWithheld ? { soliWithheld: s.soliWithheld } : {}) })),
      ...(input.rentalSurplus !== 0 ? { rentalSurplusEur: input.rentalSurplus } : {}),
      totalIncomeEur: income,
      ...(provisionLines ? { provision: provisionLines } : {}),
      extraordinaryBurdenEur: assessed.deductibleBurdenEur,
      // What was deducted and added back; without a deduction the claims as a whole.
      childAllowance: childAllowanceUsed
        ? { allowanceEur: usedAllowance, childBenefitEur: usedBenefit, used: true }
        : { allowanceEur: allowance, childBenefitEur: claims ? sumCents(...claims.map(c => c.childBenefitEur)) : input.childBenefit, used: false },
      tariffTax: assessed.tariffTax,
      householdReductionEur: asCents(assessed.credited.to.taxEur - assessed.reducedTax.to),
      ...(capital.incomeTax.to > 0 ? { capitalFlatTaxEur: capital.incomeTax.to } : {}),
      ...(progression !== 0 ? { progressionIncomeEur: progression } : {}),
    },
    ...(withBusiness
      ? {
          business: {
            selfEmployedEur: asCents((businessA?.selfEmployedEur ?? 0) + (businessB?.selfEmployedEur ?? 0)),
            tradeEur: asCents((businessA?.tradeEur ?? 0) + (businessB?.tradeEur ?? 0)),
            gdeEur: income,
            losses,
            tradeTaxCredit: { from: assessed.credited.from.creditEur, to: assessed.credited.to.creditEur },
            ...creditBasisCents(assessed.persons),
          },
        }
      : {}),
  }
}

/**
 * § 32d Abs. 1 EStG on the couple's capital income: 25 % for a spouse without a church; for a member the rate
 * falls by the church tax it carries (Satz 3–5: e / (4 + k)) and that church tax is due on it. Each spouse's
 * part follows its owner (`capitalIncomeOfBEur`); while a membership is unknown the plain 25 % stand.
 */
function capitalFlatTaxOfCouple(input: EstimateCounts<MarriedEstimateInput>, year: IncomeTaxYear): { readonly incomeTax: Range<Cents>; readonly churchTax: Range<Cents> } {
  const total = Math.max(0, input.capitalIncomeEur ?? 0)
  const ofB = Math.min(total, Math.max(0, input.capitalIncomeOfBEur ?? 0))
  const church = input.churchTax
  const settled = church !== undefined && church.a.membership.kind !== 'unknown' && church.b.membership.kind !== 'unknown'
  return flatTaxOnCapital(year, [{ amountEur: sumCents(total, -ofB), membership: church?.a.membership }, { amountEur: ofB, membership: church?.b.membership }], church, settled)
}

/** Church tax withheld from both spouses' wages (LStB Zeilen 6 + 7); null when a member employee has not entered it. */
function withheldChurchTax(input: EstimateCounts<MarriedEstimateInput>): number | null {
  const church = input.churchTax
  if (!church) return 0
  let sum = 0
  for (const [income, facts] of [
    [input.a, church.a],
    [input.b, church.b],
  ] as const) {
    if (income?.kind !== 'employee') continue
    if (facts.withheld === null) {
      if (facts.membership.kind === 'member') return null
      continue
    }
    sum += facts.withheld
  }
  return sum
}

function toEstimate(amount: ChurchTaxAmount<Cents>, withheld: number | null): EstimateChurchTax<Cents> {
  if (amount.kind !== 'spanne') return amount
  if (withheld === null) return { kind: 'offen', reason: 'einbehalt-fehlt' }
  return { kind: 'spanne', due: amount.due, withheld: asCents(withheld), capOnApplication: amount.capOnApplication }
}

/**
 * Both members: church tax on the joint tax (konfessionsverschieden: the same total, split halbteilig
 * between the churches). One member: church tax on the member's share, compared with the besonderes
 * Kirchgeld (glaubensverschieden). Shares follow the tax each spouse would pay under the Grundtarif on
 * their own Einkünfte of every kind (`ownIncomes`), not on the wage alone.
 */
function coupleChurchTax(
  input: EstimateCounts<MarriedEstimateInput>,
  year: IncomeTaxYear,
  ownIncomes: readonly number[],
  amounts: { readonly basis: Range<Cents>; readonly zvE: Range<Cents>; readonly kirchgeldBase: Range<Cents>; readonly withheld: number | null },
): EstimateChurchTax<Cents> {
  const church = input.churchTax
  if (!church) return { kind: 'none' }
  const { a, b } = church
  if (a.membership.kind === 'unknown' || b.membership.kind === 'unknown') return { kind: 'offen', reason: 'konfession-fehlt' }
  if (a.membership.kind === 'none' && b.membership.kind === 'none') return { kind: 'none' }
  const common = { year: input.year, state: church.state, postalCode: church.postalCode, basis: amounts.basis, zvE: amounts.zvE }
  if (a.membership.kind === 'member' && b.membership.kind === 'member') {
    const forA = churchTaxOnIncomeCents({ ...common, membership: a.membership })
    const forB = churchTaxOnIncomeCents({ ...common, membership: b.membership })
    if (forA.kind !== 'spanne') return toEstimate(forA, amounts.withheld)
    if (forB.kind !== 'spanne') return toEstimate(forB, amounts.withheld)
    return toEstimate(
      {
        kind: 'spanne',
        due: { from: asCents(Math.min(forA.due.from, forB.due.from)), to: asCents(Math.max(forA.due.to, forB.due.to)) },
        capOnApplication: forA.capOnApplication || forB.capOnApplication,
      },
      amounts.withheld,
    )
  }
  const memberIsA = a.membership.kind === 'member'
  const membership = memberIsA ? a.membership : b.membership
  const ownTax = (index: number) => basicTariff(tariffEuros(Math.max(0, ownIncomes[index] ?? 0)), year)
  const taxA = ownTax(0)
  const taxB = ownTax(1)
  const share = taxA + taxB === 0 ? 0.5 : (memberIsA ? taxA : taxB) / (taxA + taxB)
  return toEstimate(
    churchTaxMixedMarriageCents({ ...common, membership, memberShare: { from: share, to: share }, kirchgeldBase: amounts.kirchgeldBase }),
    amounts.withheld,
  )
}

/**
 * The special tariffs of a couple: the retained profits add up. Of the § 16 gains one takes the reduced
 * rate (the largest that asks for it; the tariff models one per year), every other the Fünftelregelung.
 */
function mergedSpecial(a: SpecialTariffFacts<Cents> | undefined, b: SpecialTariffFacts<Cents> | undefined): SpecialTariffFacts<Cents> | undefined {
  if (!a && !b) return undefined
  const gains = [a?.extraordinary, b?.extraordinary].filter((x): x is NonNullable<typeof x> => x !== undefined)
  const retained = [a?.retained, b?.retained].filter((x): x is NonNullable<typeof x> => x !== undefined)
  return {
    ...(gains.length > 0 ? { extraordinary: coupleGains(gains) } : {}),
    ...(retained.length > 0
      ? { retained: { favouredEur: asCents(retained.reduce((s, r) => s + r.favouredEur, 0)), taxEur: asCents(retained.reduce((s, r) => s + r.taxEur, 0)), recaptureEur: asCents(retained.reduce((s, r) => s + r.recaptureEur, 0)) } }
      : {}),
  }
}

function coupleGains(gains: readonly NonNullable<SpecialTariffFacts<Cents>['extraordinary']>[]): NonNullable<SpecialTariffFacts<Cents>['extraordinary']> {
  const total = gains.reduce((s, g) => s + g.gainEur + (g.fifthGainEur ?? 0), 0)
  const reduced = gains.filter((g) => g.method === 'ermaessigt').sort((a, b) => b.gainEur - a.gainEur)[0]
  if (!reduced) return { gainEur: asCents(total), method: 'fuenftel' }
  const rest = total - reduced.gainEur
  return { gainEur: reduced.gainEur, method: 'ermaessigt', ...(rest > 0 ? { fifthGainEur: asCents(rest) } : {}) }
}
