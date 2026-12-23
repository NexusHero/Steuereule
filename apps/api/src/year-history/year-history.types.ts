import type {
  AppealDeadline,
  AssessmentDiff,
  AssessmentLesson,
  Cents,
  FiledElsewhereState,
  FilingYearFacts,
  NextYearDeclaration,
  TaxYearStatus,
  YearDeadline,
  YearHistoryInput,
} from '@steuereule/core'
import type { AssessmentRecord } from '../assessment/assessment.repository.js'
import type { FilingVersionRecord } from '../assessment/filing-version.repository.js'
import type { CrossBorderSalaryStatementRecord } from '../ch-salary-certificate/ch-salary-certificate.repository.js'
import type { InterviewValue } from '../interview/interview-answer.repository.js'
import type { WageTaxCertificateRecord } from '../lstb/lstb.repository.js'
import type { HistoryYearRecord } from './year-history.repository.js'

/** How a year stands in the list (ADR-0098 §1). */
export type YearKind = 'eckjahr' | 'bescheid' | 'eingereicht' | 'offen'

/** One filing of a year as the API gathered it: whose, its Bescheid and its frozen version. */
export interface GatheredFiling {
  readonly person: 'A' | 'B' | null
  readonly assessment: AssessmentRecord | null
  readonly version: FilingVersionRecord | null
  readonly facts: FilingYearFacts
}

/** A person's raw records of the year, decrypted once and shared with the insights (ADR-0099). */
export interface GatheredPerson {
  readonly dataUserId: string
  readonly lstb: WageTaxCertificateRecord | null
  readonly ch: CrossBorderSalaryStatementRecord | null
}

export interface GatheredYear {
  readonly year: number
  readonly status: TaxYearStatus | null
  readonly kind: YearKind
  /** The year has facts of its own; a gap year of the Festsetzungsfrist has none (ADR-0099 §1). */
  readonly hasData: boolean
  readonly filedElsewhere: HistoryYearRecord['filedElsewhere']
  /** Person A's interview answers of the year. */
  readonly answers: Readonly<Record<string, InterviewValue>>
  readonly persons: { readonly A: GatheredPerson; readonly B: GatheredPerson | null }
  readonly input: YearHistoryInput
  readonly filings: readonly GatheredFiling[]
  /** What the year declares today (frozen version, else today's answers), for the lessons of the year before. */
  readonly declaration: NextYearDeclaration
}

export interface YearDiff {
  readonly declaredPrepayments?: Cents
  readonly year: number
  readonly person: 'A' | 'B' | null
  readonly submittedOn: string
  readonly assessmentDate: string | null
  readonly deadline: AppealDeadline | null
  readonly diff: AssessmentDiff
  readonly lessons: readonly AssessmentLesson[]
}

export interface YearListItem {
  readonly year: number
  readonly status: TaxYearStatus | null
  readonly kind: YearKind
  readonly filingType: 'einzel' | 'zusammen'
  readonly declaredRefund: number | null
  readonly assessedRefund: number | null
  readonly difference: number | null
  readonly deviations: number
  /** Why the year has no Bescheid-Abgleich; null when it has one. */
  readonly noDiffReason: 'eckjahr' | 'kein-bescheid' | 'keine-eingereichte-fassung' | null
  /** Within the four years a return can still be filed or changed (Festsetzungsfrist, ADR-0049 M3); older years are shown only. */
  readonly withinAssessmentPeriod: boolean
  /** The year has facts of its own; without them it shows no amount (ADR-0099 §1). */
  readonly hasData: boolean
  /** „Schon abgegeben?“ for a year of the Festsetzungsfrist without data; null for every other year. */
  readonly filedElsewhere: FiledElsewhereState | null
  /** Filed elsewhere or known from outside, but no Bescheid uploaded yet („noch ohne Bescheid“). */
  readonly withoutAssessment: boolean
  /** Until when a return can be filed, or the Bescheid changed (ADR-0099 §1). */
  readonly deadline: YearDeadline
}
