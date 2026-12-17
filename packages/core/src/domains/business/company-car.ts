import { CAR_BATTERY_DEDUCTION, electricCarCapCents } from '../../math/tax-parameters'
import { asCents, BASIS_POINTS_PER_UNIT, FULL_PERCENT, decimalRatio, floorShare, floorToUnit, HUNDRED_EUROS, roundCentsRatio, scaleCents, type Cents } from '../../common/cents'
import { commuteAllowanceCents } from './profit'

/**
 * Private use of a business car (ADR-0101 §22): the Entnahme of the income tax (§ 6 Abs. 1 Nr. 4
 * Satz 2, 3 EStG), the non-deductible trips between home and business (§ 4 Abs. 5 Satz 1 Nr. 6 EStG)
 * and the unentgeltliche Wertabgabe of the VAT (§ 3 Abs. 9a Nr. 1 UStG, Abschn. 15.23 Abs. 5 UStAE).
 * Sources: docs/research/self-employed-extension.html §1.
 */

export type CarDrive = 'verbrenner' | 'elektro' | 'hybrid'

// The ...Eur keys are stable DTO names. All amounts passed here are cents.
export interface CarFacts {
  readonly drive: CarDrive
  /** Acquisition (or first lease) date, ISO. */
  readonly acquired: string
  /** Inländischer Bruttolistenpreis at first registration with the extras, VAT included. */
  readonly listPriceGrossEur: Cents
  /** From the Übereinstimmungsbescheinigung, for a plug-in hybrid. */
  readonly co2GPerKm?: number | undefined
  readonly electricRangeKm?: number | undefined
  /** Battery capacity in kWh, for the battery deduction of a car bought before 2023 without a fraction (Satz 2 Nr. 1). */
  readonly batteryKwh?: number | undefined
}

/**
 * § 6 Abs. 1 Nr. 4 Satz 2 Nr. 1 EStG: an electric or plug-in hybrid car bought before 1.1.2023 that takes no
 * fraction (Nr. 2–4) has its list price cut by the battery: 500 € per kWh for one bought up to 2013, 50 € less for
 * each later year; at most 10.000 €, 500 € less each later year (2022: 50 €/kWh, at most 5.500 €).
 */
export function batteryDeductionCents(car: CarFacts): Cents {
  if (car.drive === 'verbrenner' || car.acquired >= '2023-01-01' || !(car.batteryKwh && car.batteryKwh > 0)) return asCents(0)
  if (listPriceFactor(car) !== 1) return asCents(0)
  const rule = CAR_BATTERY_DEDUCTION
  const later = Math.max(0, Number(car.acquired.slice(0, 4)) - rule.baseYear)
  const perKwh = Math.max(0, rule.perKwhCents - rule.annualKwhDecreaseCents * later)
  const cap = Math.max(0, rule.capCents - rule.annualCapDecreaseCents * later)
  const [n, d] = decimalRatio(car.batteryKwh)
  return asCents(Math.min(cap, roundCentsRatio(BigInt(perKwh) * n, d), car.listPriceGrossEur))
}

/** The minimal electric range of a plug-in hybrid by acquisition date (Satz 2 Nr. 2, 4, 5). */
function hybridRangeKm(acquired: string): number {
  if (acquired <= '2021-12-31') return 40
  if (acquired <= '2024-12-31') return 60
  return 80
}

/**
 * The part of the list price the income tax takes: a quarter for an electric car up to the cap, half
 * above it and for a qualifying hybrid, for acquisitions 2019–2030 (BMF 05.11.2021 Rn. 11); else all.
 */
export function listPriceFactor(car: CarFacts): number {
  if (car.acquired < '2019-01-01' || car.acquired > '2030-12-31') return 1
  if (car.drive === 'elektro') return car.listPriceGrossEur <= electricCarCapCents(car.acquired) ? 0.25 : 0.5
  if (car.drive === 'hybrid') {
    const clean = (car.co2GPerKm !== undefined && car.co2GPerKm <= 50) || (car.electricRangeKm !== undefined && car.electricRangeKm >= hybridRangeKm(car.acquired))
    return clean ? 0.5 : 1
  }
  return 1
}

export interface CompanyCarInput extends CarFacts {
  readonly year: number
  /** More than half of the use is business (Rn. 4–7 BMF 18.11.2009): the 1 % rule needs it. */
  readonly businessShareOver50: boolean
  /** Months of the year the car was in the business assets (1–12). */
  readonly monthsInBusiness: number
  readonly method: 'pauschal' | 'fahrtenbuch'
  /** Gesamtkosten of the car in the year, AfA included: the cap, and the basis of the logbook method. */
  readonly totalCostsEur?: Cents | undefined
  /** The AfA inside `totalCostsEur`: an electric or hybrid car counts it at its fraction, by logbook and in the Kostendeckelung (BMF 05.11.2021 Rn. 13). */
  readonly depreciationEur?: Cents | undefined
  /** Leasing rates inside `totalCostsEur`: by logbook an electric or hybrid car counts them at its fraction (Satz 3 Nr. 2–5). */
  readonly leasingEur?: Cents | undefined
  /** Exact logbook numerator. Supply with totalKm, never with privateShare. */
  readonly privateKm?: number | undefined
  /** Manually entered private share (0–1), also used by earlier clients. */
  readonly privateShare?: number | undefined
  /** By logbook: the kilometres of the year, for the actual cost of the trips home–business. */
  readonly totalKm?: number | undefined
  /** By logbook: the costs that carried input VAT, the VAT base of the private share. */
  readonly costsWithInputVatEur?: Cents | undefined
  /** Trips between home and business with this car. */
  readonly commute?: { readonly distanceKm: number; readonly days: number } | undefined
  /** False for a Kleinunternehmer or a business without input VAT deduction: no Wertabgabe. */
  readonly vatDeductible?: boolean | undefined
}

export type CompanyCarResult =
  | {
      readonly kind: 'berechnet'
      readonly method: 'pauschal' | 'fahrtenbuch'
      readonly factor: number
      /** The list price after the fraction, rounded down to full 100 € (BMF 05.11.2021 Rn. 12). */
      readonly assessedListPriceEur: Cents
      /** The Entnahme of the year (Anlage EÜR: private Kfz-Nutzung). */
      readonly privateUseEur: Cents
      readonly commute: { readonly valueEur: Cents; readonly allowanceEur: Cents; readonly nonDeductibleEur: Cents } | null
      /** The Kostendeckelung took effect (BMF 18.11.2009 Rn. 18). */
      readonly capped: boolean
      /** The Wertabgabe: net base with 19 %, and the part without VAT; null without input VAT deduction. */
      readonly vat: { readonly baseEur: Cents; readonly vatEur: Cents; readonly freeOfVatEur: Cents } | null
    }
  | { readonly kind: 'nicht_zulaessig'; readonly reason: 'betriebliche_nutzung_bis_50' }
  | { readonly kind: 'offen'; readonly missing: readonly ('gesamtkosten' | 'privatanteil')[] }

// The reduced share of depreciation and leasing can be a fraction of a
// cent. Keep its exact numerator until the final private use or commute.
function apportionedCosts(input: CompanyCarInput, battery: Cents, quarters: number) {
  const basis = BigInt(input.listPriceGrossEur)
  const divisor = basis > 0n ? basis * 4n : 4n
  const retained = (basis > 0n ? basis - BigInt(battery) : 1n) * BigInt(quarters)
  const leasing = input.method === 'fahrtenbuch' && !battery ? input.leasingEur ?? 0 : 0
  const reduced = BigInt(input.depreciationEur ?? 0) + BigInt(leasing)
  const cost = BigInt(input.totalCostsEur ?? 0) * divisor - reduced * (divisor - retained)
  const positive = cost > 0n ? cost : 0n
  return {
    below: (amount: number) => positive < BigInt(amount) * divisor,
    share: (n: bigint, d: bigint) => roundCentsRatio(positive * n, divisor * d),
  }
}

function logbookFraction({ privateKm, totalKm, privateShare }: CompanyCarInput): [bigint, bigint] | null {
  if (privateKm == null) return privateShare == null ? null : decimalRatio(Math.min(1, Math.max(0, privateShare)))
  if (privateShare != null || totalKm == null || !Number.isSafeInteger(totalKm) || totalKm <= 0 ||
      !Number.isSafeInteger(privateKm) || privateKm < 0 || privateKm > totalKm) return null
  return [BigInt(privateKm), BigInt(totalKm)]
}

export function companyCarUse(input: CompanyCarInput): CompanyCarResult {
  const months = Math.min(12, Math.max(0, Math.floor(input.monthsInBusiness)))
  const factor = listPriceFactor(input)
  const quarters = factor * 4
  const battery = batteryDeductionCents(input)
  const assessedListPriceEur = floorShare(asCents(input.listPriceGrossEur - battery), quarters, 4, HUNDRED_EUROS)
  const costs = apportionedCosts(input, battery, quarters)
  const trips = input.commute

  if (input.method === 'pauschal') {
    if (!input.businessShareOver50) return { kind: 'nicht_zulaessig', reason: 'betriebliche_nutzung_bis_50' }
    let privateUseEur = scaleCents(assessedListPriceEur, months, FULL_PERCENT)
    let commute = trips ? commuteOf(input.year, scaleCents(assessedListPriceEur, 3 * trips.distanceKm * months, BASIS_POINTS_PER_UNIT), trips) : null
    const capped = input.totalCostsEur != null && costs.below(privateUseEur + (commute?.nonDeductibleEur ?? 0))
    if (capped) {
      const total = costs.share(1n, 1n)
      const commuteNon = asCents(Math.min(commute?.nonDeductibleEur ?? 0, total))
      if (commute) commute = { ...commute, nonDeductibleEur: commuteNon }
      privateUseEur = asCents(total - commuteNon)
    }
    // The VAT base uses the full price and unreduced costs.
    const fullValue = scaleCents(floorToUnit(input.listPriceGrossEur, HUNDRED_EUROS), months, FULL_PERCENT)
    const vat = input.vatDeductible === false ? null : wertabgabe(asCents(Math.min(fullValue, Math.max(0, input.totalCostsEur ?? fullValue))))
    return { kind: 'berechnet', method: 'pauschal', factor, assessedListPriceEur, privateUseEur, commute, capped, vat }
  }

  const fraction = logbookFraction(input)
  const missing = [...(input.totalCostsEur == null ? (['gesamtkosten'] as const) : []), ...(fraction === null ? (['privatanteil'] as const) : [])]
  if (missing.length > 0 || fraction === null) return { kind: 'offen', missing }
  const [n, d] = fraction
  const privateUseEur = costs.share(n, d)
  const commute = trips ? commuteOf(input.year, input.totalKm && input.totalKm > 0
    ? costs.share(BigInt(trips.distanceKm * 2 * trips.days), BigInt(input.totalKm))
    : asCents(0), trips) : null
  // The journal applies ust19 to its posted net amount, which is an integer
  // number of cents. Calculate the preview on that same base so the entry balances.
  const baseEur = roundCentsRatio(BigInt(input.costsWithInputVatEur ?? 0) * n, d)
  const vat = input.vatDeductible === false ? null : {
    baseEur,
    vatEur: scaleCents(baseEur, 19, FULL_PERCENT),
    freeOfVatEur: asCents(0),
  }
  return { kind: 'berechnet', method: 'fahrtenbuch', factor, assessedListPriceEur, privateUseEur, commute, capped: false, vat }
}

function commuteOf(year: number, valueEur: Cents, trips: { readonly distanceKm: number; readonly days: number }) {
  const allowanceEur = commuteAllowanceCents(year, trips.distanceKm, trips.days)
  return { valueEur, allowanceEur, nonDeductibleEur: asCents(Math.max(0, valueEur - allowanceEur)) }
}

function wertabgabe(valueEur: Cents) {
  const baseEur = scaleCents(valueEur, 80, FULL_PERCENT)
  return { baseEur, vatEur: scaleCents(baseEur, 19, FULL_PERCENT), freeOfVatEur: asCents(valueEur - baseEur) }
}
