import { asCents, euroFromCents, centsFromEuro } from '@steuereule/core'
import { z } from 'zod'

// Only the prior profit changed units. Existing year amounts and reductions have always been cents.
const PREFIX = 'afa1:'
const whole = z.number().int().safe().nonnegative()
const facts = z.object({
  byYear: z.record(z.string().regex(/^\d{4}$/), whole),
  costReduction: whole.nullish().transform(v => v ?? undefined),
  priorYearProfitEur: z.number().nullish().transform(v => v ?? undefined),
}).strict()

export function readAssetFacts(raw: string | null): string | null {
  if (raw === null) return null
  const minor = raw.startsWith(PREFIX)
  const data = facts.parse(JSON.parse(minor ? raw.slice(PREFIX.length) : raw))
  if (data.priorYearProfitEur !== undefined) {
    data.priorYearProfitEur = minor ? asCents(data.priorYearProfitEur) : centsFromEuro(data.priorYearProfitEur)
  }
  return JSON.stringify(data)
}

export function storeAssetFacts(raw: string | null, minor: boolean): string | null {
  if (raw === null) return null
  const data = facts.parse(JSON.parse(raw))
  if (data.priorYearProfitEur !== undefined) {
    const cents = asCents(data.priorYearProfitEur)
    data.priorYearProfitEur = minor ? cents : euroFromCents(cents)
  }
  return (minor ? PREFIX : '') + JSON.stringify(data)
}

/** A malformed historical row stays untouched until its owner replaces the facts. */
export function assetForRegister(raw: string | null) {
  try {
    return { specialDepreciation: readAssetFacts(raw) }
  } catch (error) {
    if (!(error instanceof z.ZodError || error instanceof RangeError || error instanceof SyntaxError)) throw error
    return { specialDepreciation: null, specialDepreciationNeedsReview: true }
  }
}

export function exportAssetFacts(value: string): string {
  return value.startsWith(PREFIX) ? storeAssetFacts(readAssetFacts(value), false)! : value
}
