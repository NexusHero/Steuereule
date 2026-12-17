import {
  ASSESSMENT_POSITION_IDS,
  matchesAssessmentStep, type Cents,
  assessmentExplanations,
  isValidAssessmentPositionAmount,
  type AssessedReturn,
  type AssessmentPositionId,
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
export function assessedValuesOf(record: AssessmentRecord | null): Partial<Record<AssessmentPositionId, Cents>> {
  const values: Partial<Record<AssessmentPositionId, Cents>> = {}
  for (const id of ASSESSMENT_POSITION_IDS) {
    const v = positionValue(record, id)
    if (typeof v === 'number') values[id] = v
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

/** The left side: the version frozen at submission. */
export function filedReturnOf(version: FilingVersionRecord): FiledReturn<Cents> {
  return { year: version.taxYear, filingType: version.filingType, positions: version.positions }
}

/** Whether a Bescheid row holds anything read at all — an empty row is no Bescheid. */
export function hasAssessedValues(record: AssessmentRecord | null): boolean {
  return record !== null && ASSESSMENT_POSITION_IDS.some((id) => storedPosition(record, id) !== null)
}
