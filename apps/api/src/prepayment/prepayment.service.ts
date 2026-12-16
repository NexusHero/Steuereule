import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  acceptsFieldCount, asCents, euroFromCents, roundHalfUp, WHOLE_EURO, type Cents,
  completedMonthsOf,
  nextPrepaymentDueDate,
  prepaymentAdjustment,
  remainingSteps,
  prepaymentAdjustmentDraft,
  todayIso,
  type CasePrepaymentProposal,
  type PrepaymentAdjustment,
  type PrepaymentReason,
} from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import type { BookProjection } from '../business/business-summary.service.js'
import { ConflictError, InvalidInputError } from '../common/domain-error.js'
import { appendReadAudit } from '../common/read-audit.js'
import { interviewOptions } from '../config/self-employment.js'
import { formAnswers } from '../interview/answers.js'
import { INTERVIEW_ANSWER_REPOSITORY, type InterviewAnswerRepository } from '../interview/interview-answer.repository.js'
import type { TaxEstimateStatus } from '../tax-estimate/tax-estimate.service.js'
import { PREPAYMENT_NOTICE_REPOSITORY, type PrepaymentAmounts, type PrepaymentNoticeRepository } from './prepayment-notice.repository.js'

/** The estimate the proposal rests on; `projection` hands in the book projected to the year end (ADR-0119). */
export interface PrepaymentEstimate {
  estimate(userId: string, year: number, projection: BookProjection | null): Promise<TaxEstimateStatus>
}

export const PREPAYMENT_ESTIMATE = Symbol('PREPAYMENT_ESTIMATE')
export const PREPAYMENT_CLOCK = Symbol('PREPAYMENT_CLOCK')

export interface PrepaymentNoticeInput {
  readonly noticeDate: string | null
  readonly amountsEur: PrepaymentAmounts
}

/**
 * Why there is no proposal yet: `no-notice`, `amounts-missing` (a due date without its amount), `estimate-open`
 * (no range for the year), `church-tax-open` (church tax applies but is not in the estimate, which would lower
 * the tax too far), `year-just-started` (the book has no completed month to project from).
 */
export type PrepaymentOpenReason = 'no-notice' | 'amounts-missing' | 'estimate-open' | 'church-tax-open' | 'year-just-started'

export type PrepaymentProposal = PrepaymentAdjustment | { readonly kind: 'open'; readonly reason: PrepaymentOpenReason }

export interface PrepaymentState {
  readonly paidInInterviewEur?: Cents
  readonly noticeTotalEur?: Cents
  readonly year: number
  readonly notice: PrepaymentNoticeInput | null
  /** The next due date of § 37 Abs. 1 EStG from today, for the reminder. */
  readonly nextDueDate: string
  /** The months of the book projected to twelve; null when the estimate holds no book or nothing was projected. */
  readonly projectedFromMonths: number | null
  readonly proposal: PrepaymentProposal
  /** The figures the proposal rests on, as the letter lists them. */
  readonly reasons: readonly PrepaymentReason[]
  /** The application to send, when there is a proposal (§ 37 Abs. 3 EStG). */
  readonly letter: string | null
}

const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'] as const

function validated(input: PrepaymentNoticeInput): PrepaymentNoticeInput {
  if (input.noticeDate !== null && !ISO_DAY.test(input.noticeDate)) throw new InvalidInputError('NOTICE_DATE_INVALID', 'bescheiddatum must be an ISO date yyyy-mm-dd')
  for (const [index, amount] of input.amountsEur.entries()) {
    if (amount !== null && !acceptsFieldCount('vorauszahlung', `amount${index + 1}`, amount)) {
      throw new InvalidInputError('PREPAYMENT_AMOUNT_INVALID', 'an amount of the notice is a whole number of euros from 0')
    }
  }
  return input
}

/** The four dates of a notice added up; null while one has no amount. */
function noticeSum(amounts: PrepaymentAmounts): Cents | null {
  return amounts.some((amount) => amount === null) ? null : asCents(amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0))
}

const hasBook = (status: Extract<TaxEstimateStatus, { kind: 'spanne' }>): boolean =>
  status.business !== undefined && (status.business.selfEmployedEur !== 0 || status.business.tradeEur !== 0)

/** The figures behind the estimate, as the app holds them; whole euros, and only those that are there. */
function reasonsOf(status: Extract<TaxEstimateStatus, { kind: 'spanne' }>, year: number, projectedFromMonths: number | null): PrepaymentReason[] {
  const source = projectedFromMonths === null ? 'laut Buchführung' : `hochgerechnet aus den Buchungen ${projectedFromMonths === 1 ? MONTHS[0] : `${MONTHS[0]} bis ${MONTHS[projectedFromMonths - 1]}`}`
  const reasons: PrepaymentReason[] = []
  const add = (label: string, amount: Cents) => {
    if (amount !== 0) reasons.push({ label, amountEur: roundHalfUp(amount, WHOLE_EURO) })
  }
  add(`Gewinn aus selbständiger Arbeit ${year}, ${source}`, status.business?.selfEmployedEur ?? asCents(0))
  add(`Gewinn aus Gewerbebetrieb ${year}, ${source}`, status.business?.tradeEur ?? asCents(0))
  add(`Arbeitslohn ${year}`, asCents(status.breakdown?.persons?.reduce((sum, person) => sum + (person.grossWageEur ?? 0), 0) ?? 0))
  add(`Einkünfte aus Vermietung und Verpachtung ${year}`, status.breakdown?.rentalSurplusEur ?? asCents(0))
  add(`Summe der Einkünfte ${year}`, status.breakdown?.totalIncomeEur ?? asCents(0))
  return reasons
}

/**
 * The notice on income tax prepayments and the proposal to adjust them (§ 37 Abs. 3 EStG, #652, ADR-0119).
 * The proposal is the core's (`prepaymentAdjustment`) over the estimate of the year with the book projected
 * from the months that are over; nothing is stored but the notice the user entered.
 */
@Injectable()
export class PrepaymentService {
  constructor(
    @Inject(PREPAYMENT_NOTICE_REPOSITORY) private readonly notices: PrepaymentNoticeRepository,
    @Inject(PREPAYMENT_ESTIMATE) private readonly estimates: PrepaymentEstimate,
    @Optional() @Inject(AuditService) private readonly audit?: AuditService,
    @Optional() @Inject(PREPAYMENT_CLOCK) private readonly today: () => string = todayIso,
    @Optional() @Inject(INTERVIEW_ANSWER_REPOSITORY) private readonly interview?: InterviewAnswerRepository,
  ) {}

  /** The state as the user reads it, with its READ row. */
  async read(userId: string, year: number): Promise<PrepaymentState> {
    const state = await this.state(userId, year)
    await appendReadAudit(this.audit, userId, 'vorauszahlungsbescheid')
    return state
  }

  async save(userId: string, year: number, input: PrepaymentNoticeInput, replacePaidEur?: Cents): Promise<PrepaymentState> {
    const { noticeDate, amountsEur } = validated(input)
    const sum = noticeSum(amountsEur)
    if (sum !== null && !acceptsFieldCount('interview', 'vorauszahlungen-betrag', sum)) {
      throw new InvalidInputError('PREPAYMENT_TOTAL_INVALID', 'The total exceeds the supported annual paid amount.')
    }
    const earlier = await this.notices.find(userId, year)
    if (replacePaidEur !== undefined) {
      // Confirmation is not a second edit of the notice. Reject stale dates, quarters and interview values.
      if (!earlier || earlier.noticeDate !== noticeDate || noticeSum(amountsEur) === null || amountsEur.some((v, i) => v !== earlier.amountsEur[i])) {
        throw new ConflictError('PREPAYMENT_NOTICE_CHANGED', 'The saved notice changed. Check the current amounts.')
      }
    } else {
      await this.notices.save({ userId, taxYear: year, noticeDate, amountsEur })
    }
    await this.answerPaidPrepayments(userId, year, earlier?.amountsEur ?? null, amountsEur, replacePaidEur)
    return this.state(userId, year)
  }

  /**
   * The interview's paid prepayments (`vorauszahlungen-betrag`, which every reader credits) take the sum of a
   * complete notice, so nobody adds the four dates up by hand. A sum the user typed that is not the earlier
   * notice's stays: it may record what was actually paid after an adjustment.
   */
  private async answerPaidPrepayments(userId: string, year: number, earlier: PrepaymentAmounts | null, amounts: PrepaymentAmounts, replacePaidEur?: Cents): Promise<void> {
    if (this.interview === undefined) return
    const sum = noticeSum(amounts)
    if (sum === null) return
    const rows = await this.interview.findAllForUserAndYear(userId, year)
    const answers = Object.fromEntries(rows.map(({ questionId, value }) => [questionId, value]))
    const typed = answers['vorauszahlungen-gate'] === 'Ja' ? answers['vorauszahlungen-betrag'] : undefined
    const earlierSum = earlier === null ? null : noticeSum(earlier)
    if (replacePaidEur !== undefined) {
      if (typed !== replacePaidEur) throw new ConflictError('PREPAYMENT_PAID_CHANGED', 'The paid amount changed. Check the current amount.')
    } else if (typed !== undefined && typed !== earlierSum) return
    const updated = { ...answers, 'vorauszahlungen-gate': 'Ja', 'vorauszahlungen-betrag': sum }
    const openItems = remainingSteps(formAnswers(updated), interviewOptions())
    for (const [questionId, value] of [['vorauszahlungen-gate', 'Ja'], ['vorauszahlungen-betrag', sum]] as const) {
      await this.interview.write({ userId, taxYear: year, questionId, value, openItems })
    }
  }

  private async discrepancy(userId: string, year: number, notice: PrepaymentNoticeInput | null) {
    const total = notice && noticeSum(notice.amountsEur)
    if (total === null || !this.interview) return {}
    const rows = await this.interview.findAllForUserAndYear(userId, year)
    if (!rows.some(row => row.questionId === 'vorauszahlungen-gate' && row.value === 'Ja')) return {}
    const paid = rows.find(row => row.questionId === 'vorauszahlungen-betrag')?.value
    return typeof paid === 'number' && paid !== total ? { paidInInterviewEur: paid, noticeTotalEur: total } : {}
  }

  /** The proposal for the running year as the owl's case digest carries it (#501 savings plan); null without one. */
  async runningYearProposal(userId: string): Promise<CasePrepaymentProposal | null> {
    const year = Number(this.today().slice(0, 4))
    const state = await this.state(userId, year)
    const { proposal } = state
    if (proposal.kind !== 'reduce' && proposal.kind !== 'increase') return null
    return { year, kind: proposal.kind, fixedEur: euroFromCents(proposal.fixedEur), targetEur: euroFromCents(proposal.targetEur), nextDueDate: state.nextDueDate, projected: state.projectedFromMonths !== null }
  }

  /** The proposal without an audit row of its own, for reads that log themselves (the owl's case digest). */
  async state(userId: string, year: number): Promise<PrepaymentState> {
    const today = this.today()
    const record = await this.notices.find(userId, year)
    const notice = record === null ? null : { noticeDate: record.noticeDate, amountsEur: record.amountsEur }
    const base = { year, notice, ...await this.discrepancy(userId, year, notice), nextDueDate: nextPrepaymentDueDate(today) }
    const open = (reason: PrepaymentOpenReason): PrepaymentState => ({ ...base, projectedFromMonths: null, proposal: { kind: 'open', reason }, reasons: [], letter: null })
    if (notice === null) return open('no-notice')
    const [march, june, september, december] = notice.amountsEur
    if (march === null || june === null || september === null || december === null) return open('amounts-missing')

    const completedMonths = completedMonthsOf(year, today)
    const projection = completedMonths >= 1 && completedMonths < 12 ? { completedMonths } : null
    const status = await this.estimates.estimate(userId, year, projection)
    if (status.kind !== 'spanne') return open('estimate-open')
    if (status.churchTaxOpen) return open('church-tax-open')
    const book = hasBook(status)
    if (book && completedMonths === 0) return open('year-just-started')
    const projectedFromMonths = book && projection !== null ? projection.completedMonths : null

    // The estimate credits the prepayments already (ADR-0081); the tax they should cover is the result without them.
    const credited = status.prepayments ?? 0
    const expectedTax = { from: asCents(credited - status.result.to), to: asCents(credited - status.result.from) }
    const fullNotice = { year, noticeDate: notice.noticeDate, amountsEur: [march, june, september, december] as const }
    const proposal = prepaymentAdjustment({ notice: fullNotice, expectedTax, today })
    const reasons = reasonsOf(status, year, projectedFromMonths)
    const letter = proposal.kind === 'none' ? null : prepaymentAdjustmentDraft({ notice: fullNotice, adjustment: proposal, reasons, today })
    return { ...base, projectedFromMonths, proposal, reasons, letter }
  }
}
