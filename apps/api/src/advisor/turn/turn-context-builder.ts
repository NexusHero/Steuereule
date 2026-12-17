import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  buildNoteHandles,
  needsPersonalDataConsentOffer,
  openPlanSteps,
  type AdvisorAssessmentBrief,
  type AdvisorHistoryEntry,
  type AdvisorTurnRequest,
  type CaseDigest,
} from '@steuereule/core'
import { AssessmentService } from '../../assessment/assessment.service.js'
import { CHILD_REPOSITORY, type ChildRepository } from '../../children/child.repository.js'
import { newActionId } from '../../common/action-id.js'
import { ADVISOR_REPOSITORY, type AdvisorRepository } from '../advisor.repository.js'
import { AdvisorCaseDigest } from '../advisor-case-digest.js'
import { AdvisorProjectNotes } from '../advisor-project-notes.js'
import type { PreparedAdvisorTurn } from '../advisor-shared.js'
import { HISTORY_ANALYSIS_READER, type HistoryAnalysisReader } from '../history-analysis.port.js'
import { YEAR_PREVIEW_READER, type YearPreviewReader } from '../year-preview.port.js'
import { TurnBudget } from './turn-budget.js'

/** What the model engine is asked with: the case, the history, the situation and every reader a tool may call. */
@Injectable()
export class TurnContextBuilder {
  constructor(
    @Inject(ADVISOR_REPOSITORY) private readonly advisorRepo: AdvisorRepository,
    @Inject(AdvisorCaseDigest) private readonly caseDigest: AdvisorCaseDigest,
    @Inject(AdvisorProjectNotes) private readonly notes: AdvisorProjectNotes,
    @Inject(AssessmentService) private readonly assessmentService: AssessmentService,
    @Inject(CHILD_REPOSITORY) private readonly childRepo: ChildRepository,
    @Inject(TurnBudget) private readonly budget: TurnBudget,
    @Optional() @Inject(HISTORY_ANALYSIS_READER) private readonly historyAnalysis?: HistoryAnalysisReader,
    @Optional() @Inject(YEAR_PREVIEW_READER) private readonly yearPreview?: YearPreviewReader,
  ) {}

  async request(userId: string, taxYear: number, turn: PreparedAdvisorTurn, digest: CaseDigest, history: readonly AdvisorHistoryEntry[], signal: AbortSignal | undefined): Promise<AdvisorTurnRequest> {
    const { dto } = turn
    const task = dto.quickAction === 'savings_plan' ? ('savings-plan' as const) : dto.quickAction === 'assessment_check' ? ('assessment-check' as const) : undefined
    return {
      message: turn.scrubbedUserText,
      pendingSwissEmployment: turn.pendingSwissEmployment,
      callTier: await this.budget.callTier(userId, taxYear),
      activeScreen: dto.activeScreen,
      digest,
      history,
      actionIdFactory: newActionId,
      signal,
      // Every quick start is work in several steps: the plan shows the user what the owl is doing.
      planRequired: dto.quickAction !== undefined,
      ...(task ? { task } : {}),
      situation: (await this.notes.getSituation(userId)).text,
      ...(task === 'assessment-check' ? { assessment: await this.assessmentBrief(userId, taxYear) } : {}),
      ...(dto.skill ? { skill: dto.skill } : {}),
      ...(dto.spoken ? { spoken: true } : {}),
      ...(dto.skill === 'berater-interview' ? { interview: await this.advisorRepo.findInterview(userId, taxYear) } : {}),
      topicCheck: turn.fromApp ? 'skip' : 'check',
      personalDataConsent: turn.personalDataConsent === true,
      records: await this.caseDigest.loadRecordHandles(userId, taxYear),
      household: await this.caseDigest.advisorHousehold(userId, taxYear),
      previewEffect: this.caseDigest.previewEffectFor(userId, taxYear),
      readEstimate: this.caseDigest.estimateReaderFor(userId, taxYear),
      ...(this.historyAnalysis ? { readHistoryAnalysis: () => this.historyAnalysis!.read(userId) } : {}),
      ...(this.yearPreview ? { readYearPreview: () => this.yearPreview!.read(userId) } : {}),
      notes: buildNoteHandles(await this.advisorRepo.listNotes(userId, taxYear)),
      ...(turn.chatChoice ? { chatChoice: turn.chatChoice } : {}),
      ...(dto.depth ? { depth: dto.depth } : {}),
      ...(openPlanSteps(turn.previousPlan).length > 0 ? { openPlan: openPlanSteps(turn.previousPlan) } : {}),
    }
  }

  /**
   * Whether this answer carries the consent card for personal data (ADR-0091). The app decides it
   * from the turn (what was masked, what the user named, what the answer says), so the card never
   * depends on the model having called a tool.
   */
  async offersConsentCard(userId: string, taxYear: number, turn: PreparedAdvisorTurn, reply: string, askedByOwl: boolean, request?: AdvisorTurnRequest): Promise<boolean> {
    if (turn.personalDataConsent === true) return false
    const [records, household] = request ? [request.records, request.household] : await Promise.all([this.caseDigest.loadRecordHandles(userId, taxYear), this.caseDigest.advisorHousehold(userId, taxYear)])
    return needsPersonalDataConsentOffer({
      consent: false,
      maskedPersonalData: turn.maskedPersonalData === true,
      consentRequested: askedByOwl,
      // An opening is the app's own placeholder, not the user's words.
      message: turn.opening ? '' : turn.scrubbedUserText,
      reply,
      hasChildRecord: (records?.kind?.length ?? 0) > 0,
      hasPersonB: (household?.personB ?? null) !== null,
    })
  }

  /** A child's first name for its neutral name, so the app's own question names the child; only with the consent. */
  async childLabels(userId: string, taxYear: number, consent: boolean): Promise<Record<string, string> | undefined> {
    if (!consent) return undefined
    const children = await this.childRepo.listForUserAndYear(userId, taxYear)
    return Object.fromEntries(children.map((child, i) => [`Kind ${i + 1}`, child.firstName]).filter(([, name]) => !!name))
  }

  /** The tax office's notice against the return, as the assessment check needs it: figures only, nothing that names a person. */
  private async assessmentBrief(userId: string, taxYear: number): Promise<AdvisorAssessmentBrief> {
    const empty: AdvisorAssessmentBrief = { recorded: false, status: 'nicht erfasst', deviations: [], calculationIncomplete: false, appealDaysLeft: null }
    const state = await this.assessmentService.getState(userId, taxYear).catch(() => null)
    if (state === null || !state.fields.some((field) => field.kind === 'erfasst')) return empty
    return {
      recorded: true,
      status: state.status,
      deviations: state.reconciliation.deviations.map((d) => ({ field: d.field, assessedEur: d.assessment, calculatedEur: d.calculated, differenceEur: d.difference })),
      calculationIncomplete: state.reconciliation.calculationIncomplete,
      appealDaysLeft: state.frist.remainingDays,
    }
  }
}
