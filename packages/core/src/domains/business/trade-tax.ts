import { asCents, decimalRatio, percentOfCents, roundCentsRatio, scaleCents, shareHalfUp, type Cents, centsFromEuro, euroFromCents, floorShare, floorToUnit, HUNDRED_EUROS, WHOLE_EURO } from '../../common/cents'
import { appliesFrom, TRADE_TAX_MINIMUM_MULTIPLIER_STEPS, valueForYear } from '../../math/tax-parameters'

/**
 * Gewerbesteuer of a sole trader for one Erhebungszeitraum, as the Gewerbesteuererklärung and the
 * Messbescheid compute it, and the § 35 EStG credit against income tax. `estimateTradeTax` in
 * `domains/business-taxes.ts`, the owl's quick overview, calls `tradeTaxReturn`.
 */

/** § 16 Abs. 4 Satz 2 GewStG: 200 %, 280 % from EZ 2027 (§ 36 Abs. 5b GewStG, BGBl. 2026 I Nr. 197; statute read). */
export function minimumMultiplierPercent(year: number): number {
  return valueForYear(TRADE_TAX_MINIMUM_MULTIPLIER_STEPS, year)
}

export const TRADE_TAX_ALLOWANCE_EUR = 24_500
export const TRADE_TAX_BASE_RATE = 0.035
export const TRADE_TAX_CREDIT_FACTOR = 4

/** The financing components of § 8 Nr. 1 GewStG, as the business paid them in the year. */
export interface FinancingComponents<M extends number = number> {
  /** a) Entgelte für Schulden (interest and the like), in full. */
  readonly debtChargesEur?: M | undefined
  /** b) Renten und dauernde Lasten, in full. */
  readonly annuitiesEur?: M | undefined
  /** c) Gewinnanteile stiller Gesellschafter, in full. */
  readonly silentPartnerSharesEur?: M | undefined
  /** d) Rent and leasing for movable assets: one fifth. */
  readonly rentMovableEur?: M | undefined
  /** d) the same for electric and qualifying hybrid vehicles and bicycles: half of one fifth. */
  readonly rentMovableLowEmissionEur?: M | undefined
  /** e) Rent and leasing for immovable assets: one half. */
  readonly rentImmovableEur?: M | undefined
  /** f) Licences and concessions for a limited time: one quarter. */
  readonly licencesEur?: M | undefined
}

/** § 8 Nr. 1 GewStG: the allowance of 200.000 € on the sum of the components (since EZ 2020). */
export const FINANCING_ALLOWANCE_EUR = 200_000

export interface FinancingAddition<M extends number = number> {
  readonly componentsEur: M
  /** One quarter of what exceeds 200.000 €. */
  readonly additionEur: M
}

/**
 * § 8 Nr. 1 GewStG: one quarter of the sum of a) to f), as far as the sum exceeds 200.000 €. The
 * components enter at 100 %, d) at 1/5 (1/10 for low-emission vehicles), e) at 1/2, f) at 1/4.
 */
export function financingAddition(c: FinancingComponents): FinancingAddition {
  const r = financingAdditionCents(financingCents(c))
  return { componentsEur: euroFromCents(r.componentsEur), additionEur: euroFromCents(r.additionEur) }
}

function financingCents(c: FinancingComponents): FinancingComponents<Cents> {
  return Object.fromEntries(Object.entries(c).map(([key, amount]) => [key, centsFromEuro(amount ?? 0)]))
}

/** Combine all weighted components in twentieths of a cent (§ 8 Nr. 1 GewStG). */
export function financingAdditionCents(c: FinancingComponents<Cents>): FinancingAddition<Cents> {
  const v = (n: Cents | undefined) => BigInt(asCents(Math.max(0, n ?? 0)))
  const gross = v(c.debtChargesEur) + v(c.annuitiesEur) + v(c.silentPartnerSharesEur)
  const weighted = gross * 20n + v(c.rentMovableEur) * 4n + v(c.rentMovableLowEmissionEur) * 2n +
    v(c.rentImmovableEur) * 10n + v(c.licencesEur) * 5n
  const componentsEur = roundCentsRatio(weighted, 20n)
  const excess = asCents(Math.max(0, componentsEur - centsFromEuro(FINANCING_ALLOWANCE_EUR)))
  return { componentsEur, additionEur: scaleCents(excess, 1, 4) }
}

/**
 * § 9 Nr. 1 Satz 1 GewStG for the land in business assets: until EZ 2024 1,2 % of 140 % of the
 * Einheitswert (§ 121a BewG); from EZ 2025 the Grundsteuer booked as expense in the year (version of
 * the Jahressteuergesetz 2024 of 2.12.2024, § 36 Abs. 4b Satz 1 GewStG).
 */
export function landDeduction(year: number, basis: { readonly einheitswertEur?: number | undefined; readonly landTaxEur?: number | undefined }): number {
  return euroFromCents(landDeductionCents(year, { einheitswertEur: centsFromEuro(basis.einheitswertEur ?? 0), landTaxEur: centsFromEuro(basis.landTaxEur ?? 0) }))
}

/** Property deduction on the respective statutory basis (§ 9 Nr. 1 GewStG). */
export function landDeductionCents(year: number, basis: { readonly einheitswertEur?: Cents | undefined; readonly landTaxEur?: Cents | undefined }): Cents {
  if (appliesFrom('tradeTaxLandDeductionByLandTax', year)) return asCents(Math.max(0, basis.landTaxEur ?? 0))
  return percentOfCents(asCents(Math.max(0, basis.einheitswertEur ?? 0)), 1.68, 1)
}

export interface TradeTaxReturnInput<M extends number = number> {
  readonly year: number
  /** The profit as the income tax computes it (§ 7 GewStG), may be negative. */
  readonly profitEur: M
  readonly financing?: FinancingComponents<M> | undefined
  /** Further additions of § 8 Nr. 4–12 GewStG, already computed. */
  readonly otherAdditionsEur?: M | undefined
  /** § 9 Nr. 1 GewStG, see `landDeduction`. */
  readonly landDeductionEur?: M | undefined
  /** Further deductions of § 9 Nr. 2–10 GewStG. */
  readonly otherDeductionsEur?: M | undefined
  /** Vortragsfähiger Gewerbeverlust from the last Feststellungsbescheid (§ 10a GewStG). */
  readonly lossCarriedForwardEur?: M | undefined
  /** The municipality's Hebesatz in percent (at least `minimumMultiplierPercent`, § 16 Abs. 4 Satz 2 GewStG). */
  readonly multiplierPercent: number
  /** A Kapitalgesellschaft: no allowance (§ 11 Abs. 1 Satz 3 Nr. 1 GewStG gives it to natural persons and partnerships). */
  readonly corporation?: boolean | undefined
}

export interface TradeTaxReturn<M extends number = number> {
  readonly additionsEur: M
  readonly deductionsEur: M
  /** Gewinn + Hinzurechnungen − Kürzungen, before the loss. */
  readonly tradeIncomeBeforeLossEur: M
  readonly lossUsedEur: M
  /** To be declared at year end (§ 10a Satz 6 GewStG): the old rest plus a new negative trade income. */
  readonly lossRemainingEur: M
  readonly roundedTradeIncomeEur: M
  readonly allowanceEur: M
  /** Steuermessbetrag (§ 11, § 14 GewStG), whole euros. */
  readonly baseAmountEur: M
  readonly multiplierPercent: number
  readonly tradeTaxEur: M
}

/** § 10a GewStG: up to 1 Mio. € in full, above that 60 % of the trade income. */
export const TRADE_LOSS_BASE_EUR = 1_000_000
export const TRADE_LOSS_RATE = 0.6

/**
 * Gewinn + Hinzurechnungen (§ 8) − Kürzungen (§ 9) = Gewerbeertrag; less the Gewerbeverlust (§ 10a);
 * rounded down to full 100 € and less the allowance of 24.500 €, at most the rounded income
 * (§ 11 Abs. 1 Satz 3 Nr. 1 GewStG); times 3,5 % (§ 11 Abs. 2) = Messbetrag, rounded down to whole
 * euros (R 14.1 Satz 3 GewStR); times the Hebesatz = Gewerbesteuer (§ 16 Abs. 1 GewStG), to the cent.
 */
export function tradeTaxReturn(input: TradeTaxReturnInput): TradeTaxReturn {
  const r = tradeTaxReturnCents({
    ...input, profitEur: centsFromEuro(input.profitEur), financing: financingCents(input.financing ?? {}),
    otherAdditionsEur: centsFromEuro(input.otherAdditionsEur ?? 0), landDeductionEur: centsFromEuro(input.landDeductionEur ?? 0),
    otherDeductionsEur: centsFromEuro(input.otherDeductionsEur ?? 0), lossCarriedForwardEur: centsFromEuro(input.lossCarriedForwardEur ?? 0),
  })
  return {
    additionsEur: euroFromCents(r.additionsEur), deductionsEur: euroFromCents(r.deductionsEur), tradeIncomeBeforeLossEur: euroFromCents(r.tradeIncomeBeforeLossEur),
    lossUsedEur: euroFromCents(r.lossUsedEur), lossRemainingEur: euroFromCents(r.lossRemainingEur),
    roundedTradeIncomeEur: euroFromCents(r.roundedTradeIncomeEur), allowanceEur: euroFromCents(r.allowanceEur),
    baseAmountEur: euroFromCents(r.baseAmountEur), multiplierPercent: r.multiplierPercent, tradeTaxEur: euroFromCents(r.tradeTaxEur),
  }
}

/** Gewerbeertrag, Messbetrag and final tax in whole cents (§§ 8–11, 16 GewStG). */
export function tradeTaxReturnCents(input: TradeTaxReturnInput<Cents>): TradeTaxReturn<Cents> {
  const minimum = minimumMultiplierPercent(input.year)
  if (!(input.multiplierPercent >= minimum)) throw new RangeError(`the multiplier is at least ${minimum} % (§ 16 Abs. 4 GewStG)`)
  const additionsEur = asCents(financingAdditionCents(input.financing ?? {}).additionEur + Math.max(0, input.otherAdditionsEur ?? 0))
  const deductionsEur = asCents(Math.max(0, input.landDeductionEur ?? 0) + Math.max(0, input.otherDeductionsEur ?? 0))
  const tradeIncomeBeforeLossEur = asCents(input.profitEur + additionsEur - deductionsEur)
  const carried = Math.max(0, input.lossCarriedForwardEur ?? 0)
  const positive = Math.max(0, tradeIncomeBeforeLossEur)
  const base = centsFromEuro(TRADE_LOSS_BASE_EUR)
  const usable = Math.min(positive, base) + shareHalfUp(asCents(Math.max(0, positive - base)), TRADE_LOSS_RATE)
  const lossUsedEur = asCents(Math.min(carried, usable))
  const lossRemainingEur = asCents(carried - lossUsedEur + Math.max(0, -tradeIncomeBeforeLossEur))
  // In cents: 223,01 € − 123,01 € is 99,99999999999999 as euro floats and would round down to 0 € instead of 100 €.
  const roundedTradeIncomeEur = floorToUnit(asCents(Math.max(0, positive - lossUsedEur)), HUNDRED_EUROS)
  const allowanceEur = asCents(input.corporation === true ? 0 : Math.min(centsFromEuro(TRADE_TAX_ALLOWANCE_EUR), roundedTradeIncomeEur))
  const [num, den] = decimalRatio(TRADE_TAX_BASE_RATE)
  const baseAmountEur = floorShare(asCents(roundedTradeIncomeEur - allowanceEur), Number(num), Number(den), WHOLE_EURO)
  return {
    additionsEur,
    deductionsEur,
    tradeIncomeBeforeLossEur,
    lossUsedEur,
    lossRemainingEur,
    roundedTradeIncomeEur,
    allowanceEur,
    baseAmountEur,
    multiplierPercent: input.multiplierPercent,
    tradeTaxEur: percentOfCents(baseAmountEur, input.multiplierPercent, 1),
  }
}

/** One person's incomes for the § 35 ceiling: the Summe der Einkünfte of each Einkunftsart (after horizontal offset). */
export interface IncomeByType<M extends number = number> {
  /** § 15 EStG income that bears trade tax and § 35 counts. */
  readonly tradeEur: M
  /**
   * The whole Einkunftsart Gewerbebetrieb when it holds more than `tradeEur` (§ 17 gains, income
   * outside § 35): it counts in the denominator only (Rn. 16 of the BMF letter). Default `tradeEur`.
   */
  readonly tradeTypeTotalEur?: M | undefined
  /** Every other Einkunftsart, each its own sum (§§ 13, 18, 19, 20, 21, 22, 23). */
  readonly otherTypesEur: readonly M[]
}

export interface TradeTaxCreditPerson<M extends number = number> {
  readonly income: IncomeByType<M>
  /** The Messbeträge and the trade tax due of the person's businesses. */
  readonly businesses: readonly { readonly baseAmountEur: M; readonly tradeTaxEur: M }[]
}

export interface TradeTaxCredit<M extends number = number> {
  /** 4,0 × Messbetrag, each business capped at its trade tax (Rn. 9 of the BMF letter). */
  readonly creditVolumeEur: M
  /** The income tax share of the trade income (§ 35 Abs. 1 Satz 2 EStG). */
  readonly ceilingEur: M
  readonly creditEur: M
}

/**
 * § 35 EStG: the Ermäßigung is 4,0 × Messbetrag (since VZ 2020; 3,8 before), capped by the trade tax
 * actually due (Satz 5) and by the Ermäßigungshöchstbetrag:
 * Summe der positiven gewerblichen Einkünfte ÷ Summe aller positiven Einkünfte × geminderte tarifliche
 * Steuer (Satz 2). BMF 3.11.2016 (IV C 6 - S 2296-a/08/10002-003, BStBl I S. 1187), amended by BMF
 * 17.04.2019 (IV C 6 - S 2296-a/17/10004): positive means the sum per Einkunftsart after horizontal
 * but no vertical offset (Rn. 16); for spouses positivity is checked per spouse (Rn. 16) and the credit
 * volume of a spouse without positive trade income drops out (Rn. 10).
 * `reducedTariffTaxEur` is the tariff tax less foreign taxes credited (Rn. 4); § 35a comes after.
 */
export function tradeTaxCredit(persons: readonly TradeTaxCreditPerson[], reducedTariffTaxEur: number): TradeTaxCredit {
  const credit = tradeTaxCreditCents(persons.map(personCents), centsFromEuro(reducedTariffTaxEur))
  return { creditVolumeEur: euroFromCents(credit.creditVolumeEur), ceilingEur: euroFromCents(credit.ceilingEur), creditEur: euroFromCents(credit.creditEur) }
}

function personCents(person: TradeTaxCreditPerson): TradeTaxCreditPerson<Cents> {
  const { income, businesses } = person
  return {
    income: {
      tradeEur: centsFromEuro(income.tradeEur), otherTypesEur: income.otherTypesEur.map(centsFromEuro),
      tradeTypeTotalEur: income.tradeTypeTotalEur === undefined ? undefined : centsFromEuro(income.tradeTypeTotalEur),
    },
    businesses: businesses.map(b => ({ baseAmountEur: centsFromEuro(b.baseAmountEur), tradeTaxEur: centsFromEuro(b.tradeTaxEur) })),
  }
}

/** § 35 Abs. 1 EStG: use the exact share of positive income to cap the credit. */
export function tradeTaxCreditCents(persons: readonly TradeTaxCreditPerson<Cents>[], reducedTariffTaxEur: Cents): TradeTaxCredit<Cents> {
  const basis = tradeTaxCreditBasisCents(persons)
  const ceilingEur = creditCeiling(basis, reducedTariffTaxEur)
  return { creditVolumeEur: basis.volumeEur, ceilingEur, creditEur: asCents(Math.min(basis.volumeEur, ceilingEur)) }
}

/** What the § 35 credit of a household depends on beside the tariff tax: the volume and the two sums of the ceiling. */
export interface TradeTaxCreditBasis<M extends number = number> {
  /** 4,0 × Messbetrag of the businesses with positive trade income, each capped at its trade tax. */
  readonly volumeEur: M
  /** Summe der positiven gewerblichen Einkünfte. */
  readonly tradeIncomeEur: M
  /** Summe aller positiven Einkünfte. */
  readonly totalIncomeEur: M
}

export function tradeTaxCreditBasis(persons: readonly TradeTaxCreditPerson[]): TradeTaxCreditBasis {
  const basis = tradeTaxCreditBasisCents(persons.map(personCents))
  return { tradeIncomeEur: euroFromCents(basis.tradeIncomeEur), totalIncomeEur: euroFromCents(basis.totalIncomeEur), volumeEur: euroFromCents(basis.volumeEur) }
}

/** § 35 EStG: sum the capped credits separately for each eligible business. */
export function tradeTaxCreditBasisCents(persons: readonly TradeTaxCreditPerson<Cents>[]): TradeTaxCreditBasis<Cents> {
  const tradeIncomeEur = persons.reduce((sum, p) => sum + Math.max(0, p.income.tradeEur), 0)
  const totalIncomeEur = persons.reduce((sum, p) => sum + Math.max(0, p.income.tradeTypeTotalEur ?? p.income.tradeEur) + p.income.otherTypesEur.reduce((s, x) => s + Math.max(0, x), 0), 0)
  const volumeEur = asCents(
    persons
      .filter((p) => p.income.tradeEur > 0)
      .flatMap((p) => p.businesses)
      .reduce((sum, b) => sum + Math.min(TRADE_TAX_CREDIT_FACTOR * b.baseAmountEur, Math.max(0, b.tradeTaxEur)), 0),
  )
  return { volumeEur, tradeIncomeEur: asCents(tradeIncomeEur), totalIncomeEur: asCents(totalIncomeEur) }
}

/**
 * The tariff tax after the § 35 credit, from the basis alone. `furtherIncomeEur` is positive income of another
 * Einkunftsart that joins the tariff (capital income under § 32d Abs. 6): it widens the denominator of the ceiling.
 */
export function taxAfterTradeTaxCredit(basis: TradeTaxCreditBasis, reducedTariffTaxEur: number, furtherIncomeEur = 0): number {
  return euroFromCents(taxAfterTradeTaxCreditCents({
    tradeIncomeEur: centsFromEuro(basis.tradeIncomeEur), totalIncomeEur: centsFromEuro(basis.totalIncomeEur), volumeEur: centsFromEuro(basis.volumeEur),
  }, centsFromEuro(reducedTariffTaxEur), centsFromEuro(furtherIncomeEur)))
}

/** § 35 EStG: compare the same credit with and without additional income. */
export function taxAfterTradeTaxCreditCents(basis: TradeTaxCreditBasis<Cents>, reducedTariffTaxEur: Cents, furtherIncomeEur = asCents(0)): Cents {
  if (!(basis.tradeIncomeEur > 0) || !(basis.volumeEur > 0)) return reducedTariffTaxEur
  const ceilingEur = creditCeiling({ ...basis, totalIncomeEur: asCents(basis.totalIncomeEur + Math.max(0, furtherIncomeEur)) }, reducedTariffTaxEur)
  return asCents(reducedTariffTaxEur - Math.min(basis.volumeEur, ceilingEur))
}

function creditCeiling(basis: TradeTaxCreditBasis<Cents>, reducedTariffTaxEur: Cents): Cents {
  return basis.totalIncomeEur > 0 ? floorShare(asCents(Math.max(0, reducedTariffTaxEur)), basis.tradeIncomeEur, basis.totalIncomeEur, 1) : asCents(0)
}
