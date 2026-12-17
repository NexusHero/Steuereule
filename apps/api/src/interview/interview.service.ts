import { Inject, Injectable, Optional } from '@nestjs/common'
import { ConflictError, InvalidInputError } from '../common/domain-error.js'
import {
  ENTRIES,
  entryForStep,
  isReachableFor,
  nextStepFor,
  remainingSteps,
  remainingStepsFor,
  type Answers,
  type EntryId,
} from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { GuestCannotUseThisEndpointError } from '../common/account-required.error.js'
import type { UserIdKind } from '../auth/user-context.guard.js'
import {
  INTERVIEW_ANSWER_REPOSITORY,
  type InterviewAnswerRepository,
} from './interview-answer.repository.js'
import type { InterviewStateDto } from './dto/interview-state.dto.js'
import type { PostAnswerDto } from './dto/post-answer.dto.js'
import type { PostAnswerResponseDto } from './dto/post-answer-response.dto.js'
import { acceptsAnswer, answerText, answersFrom, formAnswers } from './answers.js'
import { LinkService } from '../link/link.service.js'
import { interviewOptions } from '../config/self-employment.js'

/** QuestionId is not reachable given the answers stored so far. */
export class UnreachableAnswerError extends ConflictError {
  constructor(questionId: string) {
    super('ANSWER_UNREACHABLE', `"${questionId}" is not reachable given the answers already stored for this tax year.`)
  }
}

/** Value is not an accepted answer for questionId. */
export class InvalidAnswerValueError extends InvalidInputError {
  constructor(questionId: string) {
    super('ANSWER_VALUE_INVALID', `"${questionId}" does not accept this value.`)
  }
}

/** The entries whose answers the interview takes; § 35a and § 33 (`haushalt`, `gesundheit`) since ADR-0077. */
export const ADMITTED_ENTRY_IDS: readonly EntryId[] = [
  'minimal-gate',
  'lebenslagen',
  'einkuenfte',
  'sonderausgaben',
  'segment-ch',
  'alleinerziehend',
  'berufsprofil',
  // Prepayments of the year (ADR-0081): the estimate credits them, the form does not ask for them.
  'vorauszahlungen',
  'haushalt',
  'gesundheit',
  // The tax classes of a married couple who both earn wages (#651): they decide § 46 Abs. 2 Nr. 3a EStG.
  'steuerklassen',
]

/**
 * Single questions of an entry that is otherwise not admitted: the training costs of Segment 2,
 * which the Strom's selection asks (ADR-0089) and the estimate already counts.
 */
const ADMITTED_STEPS: ReadonlySet<string> = new Set(['fortbildung', 'fortbildung-kosten'])

const GUEST_ADMITTED_ENTRY_IDS: readonly EntryId[] = ['minimal-gate']

/** Entries one spouse answers for themselves; the user answers them for Person B too (ADR-0088). */
export const PERSONAL_ENTRY_IDS: readonly EntryId[] = ['lebenslagen', 'sonderausgaben']

function assertGuestMayUse(kind: UserIdKind, entryId: EntryId): void {
  if (kind === 'guest' && !GUEST_ADMITTED_ENTRY_IDS.includes(entryId)) {
    throw new GuestCannotUseThisEndpointError()
  }
}

@Injectable()
export class InterviewService {
  constructor(
    @Inject(INTERVIEW_ANSWER_REPOSITORY) private readonly repository: InterviewAnswerRepository,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Optional() @Inject(LinkService) private readonly link?: LinkService,
  ) {}

  /** Signed-in users only: a guest has no master data or joint return yet (the upgrade carries the answers over). */
  private async adoptHousehold(userId: string, taxYear: number, answers: Answers, kind: UserIdKind): Promise<void> {
    if (kind !== 'session' || this.link === undefined || answers.familienstand === undefined) return
    await this.link.adoptInterviewHousehold(userId, taxYear, answers)
  }

  async getState(userId: string, taxYear: number, entryKey?: string, kind: UserIdKind = 'session'): Promise<InterviewStateDto> {
    const requestedEntry = entryKey ?? 'minimal-gate'
    if (Object.hasOwn(ENTRIES, requestedEntry)) assertGuestMayUse(kind, requestedEntry as EntryId)

    const rows = await this.repository.findAllForUserAndYear(userId, taxYear)
    const answers = answersFrom(rows)

    if (rows.length > 0) {
      await this.auditService.append({ userId, action: 'READ', resource: 'interview' })
    }
    // Answers carried over from a guest session reach the household on the first read after the upgrade.
    await this.adoptHousehold(userId, taxYear, answers, kind)

    const entryId = entryKey ?? 'minimal-gate'
    if (!Object.hasOwn(ENTRIES, entryId)) {
      throw new InvalidInputError('CATALOGUE_ENTRY_UNKNOWN', `"${entryKey}" is not a known catalogue entry.`)
    }
    const entry = ENTRIES[entryId as EntryId]
    // Database row order is arbitrary. Share the topic, never the activity timestamp.
    const latest = rows.filter(row => row.updatedAt).sort((a, b) => b.updatedAt!.getTime() - a.updatedAt!.getTime())[0]
    return {
      ...(latest ? { lastQuestionId: latest.questionId } : {}),
      answers: Object.fromEntries(rows.map(row => [row.questionId, row.value])),
      nextStep: nextStepFor(entry, answers, interviewOptions()),
      openItems: remainingStepsFor(entry, answers, interviewOptions()),
    }
  }

  /** All areas at the same revision, with one repository read and one household adoption. */
  async areaStates(userId: string, taxYear: number) {
    const { answers } = await this.getState(userId, taxYear)
    const form = formAnswers(answers)
    const options = interviewOptions()
    return ADMITTED_ENTRY_IDS.map((entry) => ({
      entry,
      answers,
      nextStep: nextStepFor(ENTRIES[entry], form, options),
      openItems: remainingStepsFor(ENTRIES[entry], form, options),
    }))
  }

  async postAnswer(userId: string, taxYear: number, dto: PostAnswerDto, kind: UserIdKind = 'session', personalOnly = false): Promise<PostAnswerResponseDto> {
    const rows = await this.repository.findAllForUserAndYear(userId, taxYear)
    const answers = answersFrom(rows)
    const entryId = entryForStep(dto.questionId as never)
    const admitted = entryId !== undefined && (ADMITTED_ENTRY_IDS.includes(entryId) || ADMITTED_STEPS.has(dto.questionId))
    if (entryId === undefined || !admitted || (personalOnly && !PERSONAL_ENTRY_IDS.includes(entryId))) {
      throw new UnreachableAnswerError(dto.questionId)
    }
    assertGuestMayUse(kind, entryId)

    const entry = ENTRIES[entryId]
    if (!isReachableFor(entry, answers, dto.questionId as never, interviewOptions())) throw new UnreachableAnswerError(dto.questionId)
    if (!acceptsAnswer(dto.questionId, dto.value)) throw new InvalidAnswerValueError(dto.questionId)

    // Built as entries, not by assigning a client-named property: the id is a known step by now
    // (entryForStep above), but the answers never depend on that for their shape.
    const updatedAnswers: Answers = Object.fromEntries([...Object.entries(answers), [dto.questionId, answerText(dto.value)]])
    const openItems = remainingSteps(updatedAnswers, interviewOptions())

    await this.repository.write({
      userId,
      taxYear,
      questionId: dto.questionId,
      value: dto.value,
      openItems,
    })

    if (dto.questionId === 'familienstand') await this.adoptHousehold(userId, taxYear, updatedAnswers, kind)

    return { nextStep: nextStepFor(entry, updatedAnswers, interviewOptions()), openItems: remainingStepsFor(entry, updatedAnswers, interviewOptions()) }
  }
}
