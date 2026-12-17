export type TaxYearStatus =
  | 'entwurf'
  | 'pruefung'
  | 'eingereicht'
  | 'rueckfrage'
  | 'bescheid'
  | 'abgeschlossen'
  | 'extern-erledigt'

/** Every state, for reading a stored value back: a value outside it is no state, not a guess. */
export const TAX_YEAR_STATUSES: readonly TaxYearStatus[] = ['entwurf', 'pruefung', 'eingereicht', 'rueckfrage', 'bescheid', 'abgeschlossen', 'extern-erledigt']

export function isTaxYearStatus(value: string): value is TaxYearStatus {
  return (TAX_YEAR_STATUSES as readonly string[]).includes(value)
}

const TRANSITIONS_DE: Readonly<Record<TaxYearStatus, readonly TaxYearStatus[]>> = {
  entwurf: ['pruefung', 'extern-erledigt'],
  pruefung: ['eingereicht', 'entwurf', 'extern-erledigt'],
  eingereicht: ['rueckfrage', 'bescheid'],
  rueckfrage: ['eingereicht', 'bescheid'],
  bescheid: ['abgeschlossen'],
  abgeschlossen: [],
  'extern-erledigt': [],
}

export function isTransitionAllowed(from: TaxYearStatus, to: TaxYearStatus): boolean {
  return TRANSITIONS_DE[from].includes(to)
}

export function nextStates(from: TaxYearStatus): readonly TaxYearStatus[] {
  return TRANSITIONS_DE[from] ?? []
}

export type AssessmentStatus = 'eingegangen' | 'geprüft' | 'einspruch-eingelegt'

const ASSESSMENT_TRANSITIONS: Readonly<Record<AssessmentStatus, readonly AssessmentStatus[]>> = {
  eingegangen: ['geprüft'],
  geprüft: ['einspruch-eingelegt'],
  'einspruch-eingelegt': [],
}

export function isAssessmentTransitionAllowed(from: AssessmentStatus, after: AssessmentStatus): boolean {
  return ASSESSMENT_TRANSITIONS[from].includes(after)
}

export function nextAssessmentStates(from: AssessmentStatus): readonly AssessmentStatus[] {
  return ASSESSMENT_TRANSITIONS[from]
}

/** @pure-helper One interpretation of the annual history record across the cockpit, advisor and MCP. */
export function returnFilingState(item?: {
  readonly kind?: string | null
  readonly status?: string | null
  readonly withoutAssessment?: boolean | null
  readonly filedElsewhere?: { readonly answer: string | null } | null
}) {
  const assessed = !item?.withoutAssessment && (item?.kind === 'bescheid' || (item?.kind == null && item?.status === 'bescheid') || item?.kind === 'eckjahr')
  const filed = assessed || item?.kind === 'eingereicht' || item?.withoutAssessment === true ||
    item?.filedElsewhere?.answer === 'ja' || ['eingereicht', 'rueckfrage', 'bescheid', 'abgeschlossen', 'extern-erledigt'].includes(item?.status ?? '')
  return { assessed, filed }
}
