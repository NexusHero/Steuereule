import { asCents, centsFromEuro, decimalRatio, euroFromCents, floorToUnit, scaleCents, WHOLE_EURO, type Cents } from '../common/cents'

// Only the old, public core functions use this adapter. The calculation and the API call
// the typed cents functions directly. Years, child counts and existing counts keep their unit.
const dimensions = ['year', 'children', 'singleParentChildren', 'healthExpensesCent'] as const
const unchanged = new Set<string>(dimensions)
export type EstimateCounts<T> = T extends number ? Cents : T extends object
  ? { [K in keyof T]: K extends typeof dimensions[number] ? T[K] : EstimateCounts<T[K]> }
  : T

function project(value: unknown, convert: (amount: number) => number): unknown {
  if (typeof value === 'number') return convert(value)
  if (Array.isArray(value)) return value.map(entry => project(entry, convert))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([field, entry]) => [field, unchanged.has(field) ? entry : project(entry, convert)]))
}

/** @pure-helper Adapt an installed core caller's decimal contract once, outside the calculation. */
export function legacyEstimate<I, O>(input: I, calculate: (counts: EstimateCounts<I>) => EstimateCounts<O>): O {
  const result = calculate(project(input, centsFromEuro) as EstimateCounts<I>)
  return project(result, amount => euroFromCents(asCents(amount))) as O
}

/** @pure-helper The tariff and surcharge tables take whole euros only. */
export const tariffEuros = (amount: number) => floorToUnit(asCents(amount), WHOLE_EURO) / WHOLE_EURO

/** @pure-helper Checked sum of signed integer cents, including deductions. */
export const sumCents = (...amounts: number[]) => amounts.reduce<Cents>((sum, amount) => asCents(sum + asCents(amount)), asCents(0))

/** @pure-helper A share of the original amount rounded directly to whole euros. */
export function wholeShare(amount: number, share: number): Cents {
  const [num, den] = decimalRatio(share)
  return scaleCents(asCents(amount), Number(num), Number(den), WHOLE_EURO)
}
