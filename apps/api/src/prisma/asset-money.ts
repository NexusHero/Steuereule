import { asCents, euroFromCents, exactCentsFromText } from '@steuereule/core'
import { z } from 'zod'

// Only the prior profit changed units. Existing year amounts and reductions have always been cents.
const PREFIX = 'afa1:'
const whole = z.number().int().safe().nonnegative()
const facts = z.object({
  byYear: z.record(z.string().regex(/^\d{4}$/), whole),
  costReduction: whole.optional(),
  priorYearProfitEur: z.number().optional(),
}).strict()

export function readAssetFacts(raw: string | null): string | null {
  if (raw === null) return null
  const minor = raw.startsWith(PREFIX)
  const data = facts.parse(JSON.parse(minor ? raw.slice(PREFIX.length) : raw))
  if (data.priorYearProfitEur !== undefined) {
    data.priorYearProfitEur = minor ? asCents(data.priorYearProfitEur) : exactCentsFromText(String(data.priorYearProfitEur))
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
