import type { Cents } from '../common/cents'
import type { Range } from '../common/range'
import type { YearEndLever } from '../domains/year-end-levers'
import type { AgentEnginePort, AgentHistoryEntry, AgentStreamEvent, AgentTurnInput, AgentTurnTimings, AgentTurnUsage } from '../common/agent-run'
import type { Item, Source } from '../domains/calculation'
import type { IncomeType } from '../domains/income-types'
import type { AdvisorActionProposal, AdvisorChatMessageView, AdvisorMessageMeta, AdvisorTwoPathsProposal, CaseDigest } from './advisor-types'
import type { Screen } from '../interview/marking'
import type { AdvisorRecordHandles } from '../interview/record-handles'
import type { AdvisorHousehold, AdvisorPerson } from './advisor-household'
import type { AdvisorNoteHandle } from './advisor-notes'
import type { AdvisorSkillId, InterviewProgress } from './advisor-skills'
import type { AdvisorAssessmentBrief, AdvisorTask } from './advisor-tasks'
import type { AdvisorOpeningBrief } from './advisor-opening'
import type { AdvisorModelFailure } from './advisor-failure'
import type { AdvisorDepth, AdvisorModelProvider } from './advisor-models'
import type { AdvisorTopicOutcome } from './advisor-topic'

/** The schema the LLM must answer. */
export interface AiProposal {
  readonly id: string
  readonly incomeType: IncomeType
  readonly amount: number
  readonly receiptId?: string
}

export type AdvisorHistoryEntry = AgentHistoryEntry

/**
 * Whose share of the day's model calls a call draws from (H2-40): a paid account may use the part of the
 * budget kept back for paying users; every other call stops before it. Carries no identity.
 */
export type ModelCallTier = 'paid' | 'free'

/** One turn of the owl: the agent's turn (message, history, signal) and what the owl knows about the return. */
export interface AdvisorTurnRequest extends AgentTurnInput {
  /** Absent counts as `free`. */
  readonly callTier?: ModelCallTier | undefined
  /** The chat model of the conversation, when the user picked one (ADR-0094); else the operator's. */
  readonly chatChoice?: { readonly provider: AdvisorModelProvider; readonly model: string } | undefined
  /** Gründlich (the standard) or Max for this one message (ADR-0094). */
  readonly depth?: AdvisorDepth | undefined
  /** The previous answer has exactly the two pending Swiss employment choices. */
  readonly pendingSwissEmployment?: boolean | undefined
  readonly activeScreen?: Screen | undefined
  readonly digest: CaseDigest
  readonly actionIdFactory?: (() => string) | undefined
  /** The „Was hab ich vergessen?“ quick start always opens with a plan (#451 decision 17). */
  readonly planRequired?: boolean | undefined
  /** The stored records of the per-record masks under their neutral names; ids never reach the model. */
  readonly records?: AdvisorRecordHandles | undefined
  /** Whether there is a Person B the owl may draft for (ADR-0073); absent counts as no Person B. */
  readonly household?: AdvisorHousehold | undefined
  /**
   * What a draft would do to the refund, worked out by the app's own estimate. Without it the
   * engine falls back to the approximation over the digest.
   */
  readonly previewEffect?: ((target: AdvisorPreviewTarget) => Promise<AdvisorPreviewEffect>) | undefined
  /** The project notes of the tax year under their neutral names (#481). */
  readonly notes?: readonly AdvisorNoteHandle[] | undefined
  /** The user's own description of the household's situation; applies in every conversation (#501). */
  readonly situation?: string | undefined
  /** Work the owl does on her own initiative in this turn (#501). */
  readonly task?: AdvisorTask | undefined
  /** The tax office's notice against the return, for the assessment check. */
  readonly assessment?: AdvisorAssessmentBrief | undefined
  /** How to open a new conversation and with which figures (ADR-0067 §11); with task `opening`. */
  readonly opening?: AdvisorOpeningBrief | undefined
  /** The skill the user switched on for this message (#495). */
  readonly skill?: AdvisorSkillId | undefined
  /** The message was spoken and the answer is read aloud (ADR-0115): short, in sentences, without lists. */
  readonly spoken?: boolean | undefined
  /** Which areas of the Berater-Interview are settled for this tax year; with that skill. */
  readonly interview?: InterviewProgress | undefined
  /**
   * `skip` when the app wrote the message itself (an opening, a tapped choice): the topic guard only
   * looks at typed text (ADR-0069). Anything else is checked.
   */
  readonly topicCheck?: 'check' | 'skip' | undefined
  /**
   * The user consented that personal data may go to the model (ADR-0091): the message is not
   * masked, and the owl may draft names, ids, addresses, the bank, the religion, the household
   * link and children. Absent or false: everything as before (ADR-0066).
   */
  readonly personalDataConsent?: boolean | undefined
  /**
   * The estimate the app itself computes for the tax year from the stored values, with its
   * components. The owl reads it instead of adding figures up herself; figures only, no personal data.
   */
  readonly readEstimate?: (() => Promise<AdvisorEstimateReading>) | undefined
  /**
   * The Verlauf's analyses of the account's Bescheid years (ADR-0126): what more gross brings, what lowered
   * the tax, the real net, the exchange rate, the splitting advantage, the saving per hour. Figures only.
   */
  readonly readHistoryAnalysis?: (() => Promise<AdvisorHistoryAnalysisReading>) | undefined
  /**
   * The preview of the running tax year (ADR-0129): the estimate as of today with the previous year standing
   * in where the running year is empty, and what still lowers the tax until 31 December. Figures only.
   */
  readonly readYearPreview?: (() => Promise<AdvisorYearPreviewReading>) | undefined
  /**
   * The steps of the conversation's last plan that are not done yet. A model that promised to come
   * back to a point may forget it; the prompt reminds it, whichever model answers.
   */
  readonly openPlan?: readonly AdvisorPlanStep[] | undefined
}

/** A range in euro; `from` equals `to` where the estimate is exact. */
export interface AdvisorEuroRange<M extends number = number> {
  readonly fromEur: M
  readonly toEur: M
}

/** One line of the estimate's calculation: a figure, or a range where the estimate is one. */
export type AdvisorEstimateLine<M extends number = number> = { readonly label: string } & ({ readonly amountEur: M } | AdvisorEuroRange<M>)

/** The app's current estimate for the year as the owl may read it: amounts only. */
/** One person's figure of a Bescheid year in the owl's reading of the Verlauf. */
type ReadingPerson = 'A' | 'B'

/** The analyses of the Bescheid years as the owl reads them (ADR-0126): euro figures and years, no name or id. */
export interface AdvisorHistoryAnalysisReading {
  readonly years: ReadonlyArray<{
    readonly year: number
    /** What 1.000 € more gross brings net, per person. */
    readonly extraThousand: ReadonlyArray<{ readonly person: ReadingPerson; readonly extraEur: number; readonly incomeTaxEur: number; readonly soliEur: number; readonly churchTaxEur: number; readonly socialEur: number; readonly socialBasis: 'grenzen' | 'durchschnitt'; readonly provisionDeductionEur: number | null; readonly netEur: number }>
    /** What lowered the tax, in the order of the law; `erklaerung` where the Bescheid has no line. Null when `reductionsMissing` says why. */
    readonly reductions: {
      readonly withoutReductionsEur: number
      readonly assessedTaxEur: number
      readonly steps: ReadonlyArray<{ readonly key: string; readonly amountEur: number; readonly source: 'bescheid' | 'erklaerung' }>
    } | null
    /** `zweiErklaerungen`, `ohneWerte`, or `tarifWeichtAb` (the tariff does not give the assessed tax); null with reductions. */
    readonly reductionsMissing: string | null
    /** The household's net in the prices of `referenceYear`. */
    readonly realNet: { readonly nominalEur: number; readonly realEur: number; readonly referenceYear: number } | null
    readonly exchangeRate: ReadonlyArray<{ readonly person: ReadingPerson; readonly rate: number; readonly previousRate: number; readonly grossEur: number; readonly socialEur: number; readonly taxEur: number; readonly netEur: number }>
    /** Joint against single filing: > 0 the joint return is cheaper. A range where a joint Bescheid can be split two ways. */
    readonly splitting: { readonly better: string; readonly advantageEur?: number; readonly fromEur?: number; readonly toEur?: number } | null
    /** Null `perHourEur`: less than 15 minutes were measured. */
    readonly perHour: { readonly activeMinutes: number; readonly savingEur: number; readonly perHourEur: number | null } | null
  }>
}

/**
 * The preview of the running tax year as the owl and MCP read it (ADR-0129): the values the app shows,
 * computed on the server. Euro figures, dates and names of parts of the case, no name or id.
 */
export interface AdvisorYearPreviewReading {
  readonly taxYear: number
  /** The day the preview is of, ISO. */
  readonly asOf: string
  /** The last day on which something still counts for the year, ISO. */
  readonly deadline: string
  /** The year that stands in where the running year is empty. */
  readonly basedOnYear: number
  /** The parts of the case that took a value from `basedOnYear`; empty when the running year stands on its own. */
  readonly standIns: readonly string[]
  /** `result`: positive = refund, negative = back payment. Without `spanne` there is no figure, only what is missing. */
  readonly estimate:
    | { readonly kind: 'spanne'; readonly result: Range<Cents>; readonly incomeTax: Range<Cents>; readonly taxableIncome: Range<Cents>; readonly jointAssessment: boolean }
    | { readonly kind: 'offen'; readonly missing: readonly string[] }
    | { readonly kind: 'nicht-moeglich'; readonly reason: string }
  /** Room and an example each; empty without an estimate. */
  readonly levers: readonly YearEndLever[]
}

export type AdvisorEstimateReading<M extends number = number> =
  | {
      readonly kind: 'computed'
      /** Positive = refund, negative = back payment; prepayments are already counted. */
      readonly result: AdvisorEuroRange<M>
      readonly workExpensesEur: M
      readonly provision: AdvisorEuroRange<M>
      readonly specialExpensesEur: M
      readonly taxableIncome: AdvisorEuroRange<M>
      readonly incomeTax: AdvisorEuroRange<M>
      readonly solidaritySurcharge: AdvisorEuroRange<M>
      /** Wage tax or creditable Swiss withholding tax already paid. */
      readonly creditedTaxEur: M
      /** Income tax prepayments of the year (§ 37 EStG). */
      readonly prepaymentsEur: M
      /** Church tax is not part of the result while its facts are open. */
      readonly churchTaxOpen: boolean
      readonly jointAssessment: boolean
      /**
       * The way from the income to the result as finished lines, in order. A summary quotes these lines;
       * nothing in them is to be added up or subtracted again (a model took § 35a off twice).
       */
      readonly breakdown?: readonly AdvisorEstimateLine<M>[]
      /**
       * Why the result is a range, in German, from the estimate's own figures; empty for a point value.
       * The owl names only these causes (real-data run: an invented reason).
       */
      readonly rangeCauses?: readonly string[] | undefined
    }
  /** Values are missing; `missing` names them. */
  | { readonly kind: 'open'; readonly missing: readonly string[] }
  | { readonly kind: 'not-possible'; readonly reason: string }

/** The fields one draft would write, main field and companions alike. */
export interface AdvisorPreviewTarget {
  readonly screen: Screen
  readonly instance: string | null
  /** `B`: the fields are the spouse's (ADR-0073); absent means the user's own. */
  readonly person?: AdvisorPerson | undefined
  /** In write order: companions (the gate of an amount) first, the main field last. */
  readonly values: ReadonlyArray<readonly [field: string, value: string]>
}

export type AdvisorPreviewEffect =
  | { readonly kind: 'conflict'; readonly hint: string }
  | { readonly kind: 'computed'; readonly beforeRefundEur: number; readonly afterRefundEur: number; readonly deltaEur: number }
  | { readonly kind: 'not-computable'; readonly hint: string }

export type AdvisorTurnUsage = AgentTurnUsage
export type AdvisorTurnTimings = AgentTurnTimings

export interface AdvisorTurnResult {
  readonly replyText: string
  readonly meta: AdvisorMessageMeta
  readonly mode: 'langgraph' | 'deterministic_fallback'
  readonly provider?: string | undefined
  readonly model?: string | undefined
  /** Reasoning summaries of all rounds, joined; absent when the model supplied none. */
  readonly reasoning?: string | undefined
  readonly usage?: AdvisorTurnUsage | undefined
  readonly timings?: AdvisorTurnTimings | undefined
  /** Set when the first model failed before its first word and the fallback model answered instead (#493). */
  readonly primaryFailure?: AdvisorModelFailure | undefined
  /** What the topic guard said; absent where no guard ran (the rules answered). */
  readonly topic?: AdvisorTopicOutcome | undefined
}

/** Status of one step of the owl's visible plan (#451 slice 6). */
export const ADVISOR_PLAN_STEP_STATUSES = ['offen', 'laeuft', 'erledigt'] as const
export type AdvisorPlanStepStatus = (typeof ADVISOR_PLAN_STEP_STATUSES)[number]
export const ADVISOR_PLAN_MAX_STEPS = 8

export interface AdvisorPlanStep {
  readonly text: string
  readonly status: AdvisorPlanStepStatus
}

/** Quick starts that change how the turn runs, sent alongside the message. */
export const ADVISOR_QUICK_ACTIONS = ['forgotten_check', 'savings_plan', 'assessment_check', 'opening'] as const
export type AdvisorQuickAction = (typeof ADVISOR_QUICK_ACTIONS)[number]

/** What only the owl sends: choices, drafts, a command to the workbench, her plan. */
export type AdvisorOwnEvent =
  | { readonly event: 'choices'; readonly data: { readonly choices: readonly string[] } }
  | { readonly event: 'action'; readonly data: AdvisorActionProposal }
  | { readonly event: 'twoPaths'; readonly data: AdvisorTwoPathsProposal }
  | { readonly event: 'ui_command'; readonly data: AdvisorUiCommand }
  /** The full current plan (never a diff), sent whenever the model updates it. */
  | { readonly event: 'plan'; readonly data: { readonly steps: readonly AdvisorPlanStep[] } }

/** The owl's stream: the events of every agent run (`common/agent-run.ts`) and her own. */
export type AdvisorStreamEvent = AgentStreamEvent<AdvisorOwnEvent, AdvisorChatMessageView, AdvisorModelFailure>

/** Tells the workbench to open a mask itself, e.g. when the model aimed at a field it may never write. */
export interface AdvisorUiCommand {
  readonly openMask: Screen
  readonly focus: string
}

export interface AdvisorSummaryRequest {
  /** The part of the conversation to condense, as plain dialogue; already free of personal data. */
  readonly transcript: string
  /** What an earlier summary of the same conversation says; the new one has to carry it on. */
  readonly previousSummary: string | null
  readonly signal?: AbortSignal | undefined
  /** Absent counts as `free` (H2-40). */
  readonly callTier?: ModelCallTier | undefined
}

export interface AdvisorEnginePort extends AgentEnginePort<AdvisorTurnRequest, AdvisorTurnResult, AdvisorStreamEvent> {
  /**
   * Condenses the older part of a conversation (#481). Null when no model is available or its
   * answer cannot be used; the caller then falls back to a summary without a model.
   */
  summarize?(input: AdvisorSummaryRequest): Promise<string | null>
}

/** The KI port in domain language. */
export interface KiPort {
  proposeFromReceipt(receiptId: string): Promise<readonly AiProposal[]>
  explainSource(sourceId: string): Promise<string>
  runAdvisorTurn?(input: AdvisorTurnRequest): Promise<AdvisorTurnResult>
}

export function acceptAiProposal(proposal: AiProposal, itemId: string): Item {
  const source: Source =
    proposal.receiptId !== undefined
      ? { kind: 'ki-vorschlag', proposalId: proposal.id, receiptId: proposal.receiptId }
      : { kind: 'ki-vorschlag', proposalId: proposal.id }
  return { id: itemId, incomeType: proposal.incomeType, amount: proposal.amount, source }
}
