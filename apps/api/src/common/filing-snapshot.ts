import { asCents, euroFromCents, minorAmount, isAssessmentPositionId, isValidAssessmentPositionAmount, type Cents, type FiledReturn, type Range } from '@steuereule/core'

export interface FilingSnapshot<Amount extends number = Cents> {
  positions: FiledReturn<Amount>['positions']
  estimateAtSubmission: Range<Amount> | null
}

/** A damaged entry is dropped, never guessed. The unit identifies the whole snapshot. */
export function decodeFilingPositions(json: string): FilingSnapshot {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return { positions: {}, estimateAtSubmission: null }
  }
  const raw = (parsed ?? {}) as { unit?: unknown; positions?: Record<string, unknown>; estimateAtSubmission?: { from?: unknown; to?: unknown } | null }
  if (raw.unit !== undefined && raw.unit !== 'cent') throw new RangeError('Unsupported filing unit')
  const read = (amount: unknown): Cents | null => {
    if (typeof amount !== 'number') return null
    try {
      return asCents(raw.unit === 'cent' ? amount : minorAmount(amount))
    } catch (error) {
      if (error instanceof RangeError) return null
      throw error
    }
  }
  const positions: FilingSnapshot['positions'] = {}
  for (const [id, value] of Object.entries(raw.positions ?? {})) {
    const amount = read(value)
    if (id === 'vorauszahlungen' && amount !== null && amount >= 0) positions.vorauszahlungen = amount
    if (!isAssessmentPositionId(id)) continue
    if (amount !== null && isValidAssessmentPositionAmount(id, amount)) positions[id] = amount
  }
  const from = read(raw.estimateAtSubmission?.from)
  const to = read(raw.estimateAtSubmission?.to)
  return { positions, estimateAtSubmission: from !== null && to !== null && from <= to ? { from, to } : null }
}

/** A single representation for the old storage format and the user-facing account export. */
export function filingInEuros({ positions, estimateAtSubmission }: FilingSnapshot): FilingSnapshot<number> {
  return {
    positions: Object.fromEntries(Object.entries(positions).map(([field, amount]) => [field, euroFromCents(amount)])),
    estimateAtSubmission: estimateAtSubmission && { from: euroFromCents(estimateAtSubmission.from), to: euroFromCents(estimateAtSubmission.to) },
  }
}
