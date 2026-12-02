/** A euro amount in exact cents: sums of amounts with cents leave float noise (-3847.0600000000004) that must not reach a figure. */
export const roundToCents = (value: number): number => Math.round(value * 100) / 100

declare const centsBrand: unique symbol

/**
 * A euro amount as a whole number of cents. Sums and differences of cents are exact integers, so a
 * rounding step on them cannot fall on the wrong side of a boundary: 223,01 € − 123,01 € is
 * 99,99999999999999 as euro floats and rounds down to 0 € instead of 100 €, as cents it is 10.000.
 */
export type Cents = number & { readonly [centsBrand]: 'Cents' }

/** The amount in whole cents, the float noise of the euro value rounded away. Rejects NaN and ±∞. */
export function centsFromEuro(eur: number): Cents {
  if (!Number.isFinite(eur)) throw new RangeError(`not a finite euro amount: ${eur}`)
  // `+ 0` turns the -0 of a tiny negative amount into 0.
  return (Math.round(eur * 100) + 0) as Cents
}

export const euroFromCents = (cents: Cents): number => cents / 100

/** Rounding units for `floorToUnit`, `floorShare` and `roundHalfUp`, in cents. */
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

/**
 * `numerator / denominator` of the amount, rounded down to a multiple of the unit, in integer arithmetic:
 * 3,5 % of 55.500 € is 1.942,50 € and not a float just above or below it.
 */
export function floorShare(cents: Cents, numerator: number, denominator: number, unitCents: number): Cents {
  checkUnit(unitCents)
  if (!Number.isSafeInteger(numerator) || numerator < 0 || !Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new RangeError(`the share must be a ratio of whole numbers: ${numerator}/${denominator}`)
  }
  return (Math.floor((cents * numerator) / (denominator * unitCents)) * unitCents + 0) as Cents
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
  return Math.floor((cents * millionths + MILLIONTHS / 2) / MILLIONTHS) as Cents
}
