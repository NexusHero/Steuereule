import { filingInEuros } from '../common/filing-snapshot.js'
import {
  ASSESSMENT_POSITION_IDS,
  matchesAssessmentStep, euroFromCents, type Cents,
  assessmentExplanations,
  isValidAssessmentPositionAmount,
  type AssessedReturn,
  type AssessmentPositionId,
  type AssessmentPositionValues,
  type FiledReturn,
} from '@steuereule/core'
import { storedPosition, type AssessmentRecord } from './assessment.repository.js'
import type { FilingVersionRecord } from './filing-version.repository.js'

/** A stored position: an amount on the printed line’s step, „unklar“ (unreadable), or null (not read). Anything else is unreadable. */
export function positionValue(record: AssessmentRecord | null, id: AssessmentPositionId): Cents | 'unklar' | null {
  const stored = storedPosition(record, id)
  if (stored === null) return null
  return stored !== 'unklar' && matchesAssessmentStep(id, stored) && isValidAssessmentPositionAmount(id, stored) ? stored : 'unklar'
}

/** The read amounts of the Bescheid; unread and unreadable positions are absent, never 0. */
export function assessedValuesOf(record: AssessmentRecord | null): AssessmentPositionValues {
  const values: Partial<Record<AssessmentPositionId, number>> = {}
  for (const id of ASSESSMENT_POSITION_IDS) {
    const v = positionValue(record, id)
    if (typeof v === 'number') values[id] = euroFromCents(v)
  }
  return values
}

/** The right side of the Bescheid-Abgleich (ADR-0098 §8). */
export function assessedReturnOf(record: AssessmentRecord | null): AssessedReturn<Cents> {
  const positions: Partial<Record<AssessmentPositionId, Cents | 'not_read'>> = {}
  for (const id of ASSESSMENT_POSITION_IDS) {
    const v = positionValue(record, id)
    if (v !== null) positions[id] = v === 'unklar' ? 'not_read' : v
  }
  return { positions, explanations: assessmentExplanations(record?.explanations ?? null) }
}

/** Projection for the legacy year-history response. */
export function assessedReturnForHistory(record: AssessmentRecord | null): AssessedReturn {
  const assessed = assessedReturnOf(record)
  return {
    ...assessed,
    positions: Object.fromEntries(Object.entries(assessed.positions).map(([field, amount]) => [field, typeof amount === 'number' ? euroFromCents(amount) : amount])),
  }
}

/** The left side: the version frozen at submission. */
export function filedReturnOf(version: FilingVersionRecord): FiledReturn<Cents> {
  return { year: version.taxYear, filingType: version.filingType, positions: version.positions }
}

/** Compatibility projection for the report modules that still consume euro-valued year facts. */
export function filingForHistory(version: FilingVersionRecord): FiledReturn {
  return { ...filedReturnOf(version), positions: filingInEuros(version).positions }
}

/** Whether a Bescheid row holds anything read at all — an empty row is no Bescheid. */
export function hasAssessedValues(record: AssessmentRecord | null): boolean {
  return record !== null && ASSESSMENT_POSITION_IDS.some((id) => storedPosition(record, id) !== null)
}
