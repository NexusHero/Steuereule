/** A euro amount in exact cents: sums of amounts with cents leave float noise (-3847.0600000000004) that must not reach a figure. */
export const roundToCents = (value: number): number => euroFromCents(centsFromEuro(value))

declare const centsBrand: unique symbol

/**
 * A euro amount as a whole number of cents. Sums and differences of cents are exact integers, so a
 * rounding step on them cannot fall on the wrong side of a boundary: 223,01 € − 123,01 € is
 * 99,99999999999999 as euro floats and rounds down to 0 € instead of 100 €, as cents it is 10.000.
 */
export type Cents = number & { readonly [centsBrand]: 'Cents' }

/** The amount in whole cents, the float noise of the euro value rounded away. Rejects NaN and ±∞. */
export function centsFromEuro(eur: number): Cents {
  return minorUnits(eur) as Cents
}

declare const rappenBrand: unique symbol
export type Rappen = number & { readonly [rappenBrand]: 'Rappen' }

function safeInteger(value: number): number {
  if (!Number.isSafeInteger(value)) throw new RangeError('Monetary amount outside the safe integer range')
  return value + 0
}

// Parse the decimal representation, including exponent notation. Multiplying
// a binary fraction first loses half-cents such as 1.005.
export function decimalRatio(value: number): [bigint, bigint] {
  if (!Number.isFinite(value)) throw new RangeError('Expected a finite decimal')
  const [mantissa, exponent] = String(value).split('e')
  const [whole, fraction = ''] = mantissa!.split('.')
  const places = fraction.length - Number(exponent ?? 0)
  const digits = BigInt(whole! + fraction)
  return places < 0 ? [digits * 10n ** BigInt(-places), 1n] : [digits, 10n ** BigInt(places)]
}

function divideHalfUp(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) throw new RangeError('Invalid monetary divisor')
  const magnitude = numerator < 0n ? -numerator : numerator
  const units = (magnitude + denominator / 2n) / denominator
  return safeInteger(Number(numerator < 0n ? -units : units))
}

/** A fraction of a cent, rounded once at the final monetary result. */
export function roundCentsRatio(numerator: bigint, denominator: bigint): Cents {
  return asCents(divideHalfUp(numerator, denominator))
}

function minorUnits(value: number): number {
  if (Number.isInteger(value)) return safeInteger(value * 100)
  const [n, d] = decimalRatio(value)
  return divideHalfUp(n * 100n, d)
}

export const rappenFromChf = (chf: number): Rappen => minorUnits(chf) as Rappen
export const chfFromRappen = (rappen: Rappen): number => safeInteger(rappen) / 100

/** Add CHF amounts from legacy statement fields in whole rappen. */
export function sumChfAmounts(...amounts: number[]): number {
  const rappen = amounts.reduce((sum, amount) => safeInteger(sum + rappenFromChf(amount)), 0)
  return chfFromRappen(rappen as Rappen)
}

/** Multiply a signed amount by an exact positive ratio, rounding once to the specified unit. */
export function scaleCents(amount: Cents, numerator: number, denominator: number, unitCents = 1): Cents {
  checkUnit(unitCents)
  if (!Number.isSafeInteger(numerator) || numerator < 0 || !Number.isSafeInteger(denominator)) {
    throw new RangeError('Expected a ratio of whole numbers')
  }
  return asCents(divideHalfUp(BigInt(amount) * BigInt(numerator), BigInt(denominator) * BigInt(unitCents)) * unitCents)
}

/** Apply an exact percentage, optionally prorated. Round only once, to the requested reporting unit. */
export function percentOfCents(amount: Cents, percent: number, unitCents: number, parts = 1, total = 1): Cents {
  checkUnit(unitCents)
  const [n, d] = decimalRatio(percent)
  return asCents(divideHalfUp(BigInt(amount) * n * BigInt(parts), d * 100n * BigInt(unitCents) * BigInt(total)) * unitCents)
}

/** Discard fractional cents on a non-negative charge without a floating-point product. */
export function floorRateCents(amount: Cents, rate: number): Cents {
  if (amount < 0 || rate < 0) throw new RangeError('Expected a non-negative amount and rate')
  const [n, d] = decimalRatio(rate)
  return asCents(Number(BigInt(amount) * n / d))
}

export const FULL_PERCENT = 100

/** Apply the exact decimal quote once, before rounding to cents or whole EUR. */
export function convertRappen(rappen: Rappen, eurPerChf: number, unitCents = 1): Cents {
  return convertRappenChange(rappen, eurPerChf, 0, unitCents)
}

/** Subtract exact quotes before conversion. Rounding each quote separately can shift the result by a whole euro. */
export function convertRappenChange(rappen: Rappen, rate: number, previousRate: number, unitCents = 1): Cents {
  checkUnit(unitCents)
  const [n, d] = decimalRatio(rate)
  const [p, q] = decimalRatio(previousRate)
  const difference = BigInt(asRappen(rappen)) * (n * q - p * d)
  return asCents(divideHalfUp(difference, d * q * BigInt(unitCents)) * unitCents)
}

/** A ceiling is a maximum, even when the ratio falls between two rappen. */
export function cappedRappenShare(base: Rappen, numerator: number, denominator: number): Rappen {
  if (base < 0 || !Number.isSafeInteger(numerator) || numerator < 0 || !Number.isSafeInteger(denominator) || denominator <= 0) throw new RangeError('Invalid share')
  return asRappen(Number(BigInt(base) * BigInt(numerator) / BigInt(denominator)))
}

/** Add unrounded Swiss contributions, then round the combined estimate to one whole franc. */
export function wholeFrancTotal(terms: readonly (readonly [Rappen, number])[]): Rappen {
  let numerator = 0n
  let denominator = 1n
  for (const [amount, rate] of terms) {
    const [n, d] = decimalRatio(rate)
    numerator = numerator * d + BigInt(amount) * n * denominator
    denominator *= d
  }
  return asRappen(divideHalfUp(numerator, denominator * BigInt(RAPPEN_PER_CHF)) * RAPPEN_PER_CHF)
}

/** Round a fraction of a premium to the whole CHF used by Anlage N-Gre. */
export function wholeFrancShare(rappen: Rappen, numerator: number, denominator: number): Rappen {
  return safeInteger(divideHalfUp(BigInt(rappen) * BigInt(numerator), BigInt(denominator) * 100n) * 100) as Rappen
}

/** Recover the employer part from an employee part and an employer percentage, rounding once. */
export function employerPremiumRappen(employee: Rappen, percent: number): Rappen {
  const [n, d] = decimalRatio(percent)
  return safeInteger(divideHalfUp(BigInt(employee) * n, (100n * d - n) * 100n) * 100) as Rappen
}

/** Boundary for existing euro-valued DTOs. Only integer cents are added or subtracted. */
export function sumEuroAmounts(...amounts: number[]): number {
  const cents = amounts.reduce((sum, amount) => safeInteger(sum + centsFromEuro(amount)), 0)
  return euroFromCents(cents as Cents)
}

export const euroFromCents = (cents: Cents): number => safeInteger(cents) / 100

/** Rounding units for `floorToUnit`, `floorShare` and `roundHalfUp`, in cents. */
export const RAPPEN_PER_CHF = 100
export const BASIS_POINTS_PER_UNIT = 10_000
export const WHOLE_EURO = 100
export const HUNDRED_EUROS = 10_000

function checkUnit(unitCents: number): void {
  if (!Number.isSafeInteger(unitCents) || unitCents <= 0) throw new RangeError(`the unit must be a positive whole number of cents: ${unitCents}`)
}

/** Rounds down to a multiple of the unit (100 = whole euros, 10.000 = full 100 €), towards −∞. */
export function floorToUnit(cents: Cents, unitCents: number): Cents {
  checkUnit(unitCents)
  return (Math.floor(cents / unitCents) * unitCents + 0) as Cents
}

/** @pure-helper Round up a completed line to the next unit. Exact multiples stay unchanged. */
export function ceilToUnit(cents: Cents, unitCents: number): Cents {
  return asCents(0 - floorToUnit(asCents(-cents), unitCents))
}

/**
 * `numerator / denominator` of the amount, rounded down to a multiple of the unit, in integer arithmetic:
 * 3,5 % of 55.500 € is 1.942,50 € and not a float just above or below it.
 */
export function floorShare(cents: Cents, numerator: number, denominator: number, unitCents: number): Cents {
  checkUnit(unitCents)
  if (!Number.isSafeInteger(numerator) || numerator < 0 || !Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new RangeError(`the share must be a ratio of whole numbers: ${numerator}/${denominator}`)
  }
  // The product can exceed the safe range even if both inputs and the final amount fit.
  const unit = BigInt(unitCents)
  const amount = BigInt(safeInteger(cents)) * BigInt(numerator)
  const divisor = BigInt(denominator) * unit
  const quotient = amount / divisor
  // BigInt division truncates towards zero. A negative remainder requires one more step down.
  return asCents(Number((amount % divisor < 0n ? quotient - 1n : quotient) * unit))
}

/** Rounds to the nearest multiple of the unit, halves away from zero (kaufmännische Rundung). */
export function roundHalfUp(cents: Cents, unitCents: number): Cents {
  checkUnit(unitCents)
  const magnitude = Math.floor((Math.abs(cents) * 2 + unitCents) / (2 * unitCents)) * unitCents
  return ((cents < 0 ? -magnitude : magnitude) + 0) as Cents
}

/** Rates are exact in millionths: half of a Zusatzbeitragssatz with two decimals is at most four decimals of a percent. */
const MILLIONTHS = 1_000_000

/**
 * `rate` of a non-negative amount, rounded half up to the cent (kaufmännisch). The rate goes through whole millionths,
 * so a product such as 5.812,50 € × 1,8 % = 104,625 € does not land on the wrong side of the half cent as a float.
 */
export function shareHalfUp(cents: Cents, rate: number): Cents {
  const millionths = Math.round(rate * MILLIONTHS)
  if (!Number.isSafeInteger(cents) || cents < 0) throw new RangeError(`the amount must be whole cents ≥ 0: ${cents}`)
  if (!(rate >= 0 && rate <= 1) || Math.abs(rate * MILLIONTHS - millionths) > 1e-6) {
    throw new RangeError(`the rate must lie in 0..1 with at most six decimals: ${rate}`)
  }
  return divideHalfUp(BigInt(cents) * BigInt(millionths), BigInt(MILLIONTHS)) as Cents
}

/** Decimal text at the legacy and display boundaries only. Never round a wire or stored value. */
export function minorAmount(major: string | number): number {
  const text = String(major)
  if (text.length > 32 || !/^-?\d+(?:\.\d{1,2})?$/.test(text)) throw new RangeError('Expected an exact monetary amount')
  const [whole, fraction = ''] = text.split('.')
  const units = Number(whole + fraction.padEnd(2, '0'))
  return safeInteger(units)
}

export function majorText(units: number): string {
  if (!Number.isSafeInteger(units)) throw new RangeError('Expected whole cent or rappen')
  const digits = String(Math.abs(units)).padStart(3, '0')
  const fraction = digits.slice(-2).replace(/0{1,2}$/, '')
  return (units < 0 ? '-' : '') + digits.slice(0, -2) + (fraction ? '.' + fraction : '')
}

export type MoneyUnit = 'cent' | 'rappen'
export type WireMoney = { cent: Cents } | { rappen: Rappen }

export const exactCentsFromText = (value: string): Cents => minorAmount(value) as Cents
export const exactRappenFromText = (value: string): Rappen => minorAmount(value) as Rappen

export function toWireAmount(unit: MoneyUnit, major: string | number): WireMoney {
  const text = String(major)
  return unit === 'cent' ? { cent: exactCentsFromText(text) } : { rappen: exactRappenFromText(text) }
}

/** Constructors for tagged input. Unlike centsFromEuro these never scale or round. */
export function asCents(count: number): Cents { return safeInteger(count) as Cents }
export function asRappen(count: number): Rappen { return safeInteger(count) as Rappen }

export function readWireMinor(unit: MoneyUnit, amount: unknown): Cents | Rappen {
  if (!amount || typeof amount !== 'object' || Object.keys(amount).length !== 1 || !Object.hasOwn(amount, unit)) throw new RangeError('Wrong monetary unit')
  const count = (amount as Record<string, unknown>)[unit]
  if (typeof count !== 'number') throw new RangeError('Expected an integer')
  return unit === 'cent' ? asCents(count) : asRappen(count)
}

export function readWireAmount(unit: MoneyUnit, amount: unknown): string {
  return majorText(readWireMinor(unit, amount))
}

/** An existing bank line has a signed minor count and its original currency.
 * Require an explicit EUR per CHF quote. Reject unexpected quotes on euro lines. */
export function euroBookingAmount(currency: string, units: number, eurPerChf?: string): Cents | null {
  if (!Number.isSafeInteger(units) || units === 0) return null
  if (currency === 'EUR') return eurPerChf === undefined ? asCents(units) : null
  if (currency !== 'CHF' || typeof eurPerChf !== 'string' || !/^(?:0|[1-9]\d?)(?:\.\d{1,8})?$/.test(eurPerChf)) return null
  const rate = Number(eurPerChf)
  if (rate <= 0) return null
  try {
    const cents = convertRappen(asRappen(units), rate)
    return cents === 0 ? null : cents
  } catch {
    return null
  }
}
