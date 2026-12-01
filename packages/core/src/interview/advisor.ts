import type { MaskedSpan } from '../common/masked-spans'
import type { PrintoutGapPlan } from './advisor-printout-plan'
import type { OwlSourceId } from './owl-mode'
import type { StoredTransport } from './entry-rules'
import type { AdvisorActionStatus } from '../domains/action-status'
import { furtherWorkExpensesEur, type WorkExpenseAmounts } from '../domains/work-expenses'

/**
 * When the summaries below were last read against the wording on gesetze-im-internet.de. The
 * nightly law watch (apps/api/scripts/check-law-changes.ts) notices when one of these norms changes.
 */
export const LEGAL_SOURCES_CHECKED_ON = '13.11.2026'
import type { AdvisorAnswerNotice } from './advisor-answer-check'
import type { AdvisorNoteChange } from './advisor-notes'
import type { AdvisorQuestionRound, InterviewAreaChange } from './advisor-skills'
import type { AdvisorModelFailure } from './advisor-failure'
import type { AdvisorThoughtStep } from './advisor-thought'
import { topicRefusal, type AdvisorTopicOutcome } from './advisor-topic'
import { isSupportedIncomeTaxYear } from '../math/tarif'
import { getTaxYearParameters, CHAT_TAX_YEARS } from '../math/tax-parameters'
import type { Marking, Screen } from './marking'
import type { AdvisorPerson } from './advisor-household'
import type { Profession } from '../domains/answers'
import type { LstbCalculationTerm, LstbExtractedFieldStatus, LstbFieldReason } from '../domains/lstb-parser'
import { taxEstimateEmployee } from '../engine/tax-estimate'
import { ANNUAL_AVERAGE_RATES } from '../domains/exchange-rate'

/** The commute mask's further Werbungskosten the owl can draft (ADR-0076). */
const WORK_EXPENSE_FIELDS: ReadonlySet<string> = new Set(['professionalBodiesEur', 'workEquipmentEur', 'accountFeesEur', 'otherWorkExpensesEur'])

export interface AdvisorLegalSource {
  readonly sourceId: OwlSourceId
  readonly paragraph: string
  readonly title: string
  readonly summary: string
  readonly legalStatusDate: string
  readonly url: string
}

export const ADVISOR_LEGAL_SOURCES: Readonly<Record<OwlSourceId, AdvisorLegalSource>> = {
  'estg-4-5-6c': {
    sourceId: 'estg-4-5-6c',
    paragraph: '§ 4 Abs. 5 Nr. 6c EStG',
    title: 'Homeoffice-Tagespauschale & Arbeitszimmer',
    summary:
      'Für jeden Kalendertag, an dem du überwiegend zu Hause arbeitest und keine erste Tätigkeitsstätte aufsuchst, sind 6 € pro Tag (maximal 1.260 € für bis zu 210 Tage im Jahr) als Werbungskosten abziehbar.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__4.html',
  },
  'estg-9-1': {
    sourceId: 'estg-9-1',
    paragraph: '§ 9 Abs. 1 EStG',
    title: 'Werbungskosten & Entfernungspauschale',
    summary:
      'Werbungskosten sind Aufwendungen zur Erwerbung, Sicherung und Erhaltung der Einnahmen. Sie wirken sich steuermindernd aus, sobald sie zusammen den Arbeitnehmer-Pauschbetrag von 1.230 € überschreiten.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-9-1-4a': {
    sourceId: 'estg-9-1-4a',
    paragraph: '§ 9 Abs. 1 Nr. 4a EStG',
    title: 'Reise- und Fahrtkosten bei Auswärtstätigkeit',
    summary:
      'Fahrten zu einer Fortbildungsstätte oder auf Dienstreise sind keine Fahrten zur ersten Tätigkeitsstätte: Du kannst jeden gefahrenen Kilometer (Hin- und Rückfahrt) mit dem Satz des Bundesreisekostengesetzes (Pkw 0,30 €) oder die tatsächlichen Ticketkosten ansetzen.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-9-1-6': {
    sourceId: 'estg-9-1-6',
    paragraph: '§ 9 Abs. 1 Nr. 6 EStG',
    title: 'Arbeitsmittel & Computerhardware',
    summary:
      'Beruflich genutzte Arbeitsmittel bis 800 € netto (952 € brutto) sowie Computerhardware und Software (BMF-Schreiben vom 22.02.2022) können im Jahr der Anschaffung in Höhe des beruflichen Nutzungsanteils sofort abgezogen werden.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-9-4a': {
    sourceId: 'estg-9-4a',
    paragraph: '§ 9 Abs. 4a EStG',
    title: 'Verpflegungsmehraufwendungen',
    summary:
      'Bei beruflicher Auswärtstätigkeit oder Fortbildung außerhalb deiner Wohnung und ersten Tätigkeitsstätte gelten Pauschalen: 14 € ab mehr als 8 Stunden Abwesenheit (sowie für An- und Abreisetage bei Übernachtung) und 28 € für volle 24-Stunden-Tage.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-9-6': {
    sourceId: 'estg-9-6',
    paragraph: '§ 9 Abs. 6 EStG',
    title: 'Erst- und Zweitausbildung',
    summary:
      'Aufwendungen für eine Berufsausbildung oder ein Studium nach einer bereits abgeschlossenen ersten Ausbildung (Zweitausbildung, z. B. Master nach Bachelor) sind unbeschränkt als Werbungskosten abziehbar.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__9.html',
  },
  'estg-10b': {
    sourceId: 'estg-10b',
    paragraph: '§ 10b EStG',
    title: 'Steuerbegünstigte Zuwendungen (Spenden)',
    summary:
      'Spenden und Mitgliedsbeiträge zur Förderung steuerbegünstigter Zwecke sind bis zu 20 % des Gesamtbetrags der Einkünfte direkt als Sonderausgaben abziehbar (bis 300 € je Einzelspende genügt der Kontoauszug als vereinfachter Nachweis).',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__10b.html',
  },
  'estg-10-1-5': {
    sourceId: 'estg-10-1-5',
    paragraph: '§ 10 Abs. 1 Nr. 5 EStG',
    title: 'Kinderbetreuungskosten',
    summary:
      'Kinderbetreuungskosten für Kinder bis zum 14. Lebensjahr (Kita, Tagesmutter, Hort) sind zu 80 %, höchstens 4.800 € je Kind, als Sonderausgaben abziehbar (bis 2024: zwei Drittel, höchstens 4.000 €), sofern eine Rechnung vorliegt und unbar gezahlt wurde.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__10.html',
  },
  'estg-35a': {
    sourceId: 'estg-35a',
    paragraph: '§ 35a Abs. 3 EStG',
    title: 'Handwerkerleistungen im Haushalt',
    summary:
      'Für Handwerkerleistungen im eigenen Haushalt ermäßigt sich die Einkommensteuer um 20 % der Arbeitskosten einschließlich Maschinen- und Fahrtkosten und Umsatzsteuer, höchstens 1.200 € im Jahr; Material zählt nicht, öffentlich geförderte Maßnahmen sind ausgeschlossen, und es braucht eine Rechnung und eine Überweisung.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__35a.html',
  },
  'estg-33': {
    sourceId: 'estg-33',
    paragraph: '§ 33 EStG',
    title: 'Krankheitskosten als außergewöhnliche Belastung',
    summary:
      'Krankheitskosten wie Arzt, Zahnarzt, Brille oder Medikamente auf Rezept sind außergewöhnliche Belastungen, soweit ihr sie selbst getragen habt; abziehbar ist der Teil über der zumutbaren Belastung. Eine Schönheitsoperation ohne medizinische Notwendigkeit zählt nicht.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__33.html',
  },
  'estg-10-1-3': {
    sourceId: 'estg-10-1-3',
    paragraph: '§ 10 Abs. 1 Nr. 3 EStG',
    title: 'Beiträge zur Basis-Krankenversicherung',
    summary:
      'Beiträge zu einer Krankenversicherung, soweit sie eine Basisabsicherung bieten, sind als Sonderausgaben voll abziehbar; dazu gehört die Grundversicherung einer Schweizer Krankenkasse. Prämien für ein Kind zählen bei den Eltern, die sie tragen.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__10.html',
  },
  'ao-355': {
    sourceId: 'ao-355',
    paragraph: '§ 355 Abs. 1 AO',
    title: 'Einspruchsfrist gegen Steuerbescheide',
    summary:
      'Ein Einspruch gegen den Einkommensteuerbescheid ist innerhalb eines Monats nach Bekanntgabe des Bescheids beim Finanzamt einzulegen.',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/ao_1977/__355.html',
  },
  'estg-4-3': {
    sourceId: 'estg-4-3',
    paragraph: '§ 4 Abs. 3 EStG',
    title: 'Gewinn als Überschuss der Betriebseinnahmen über die Betriebsausgaben',
    summary:
      'Wer nicht bilanzieren muss, ermittelt den Gewinn als Überschuss der Betriebseinnahmen über die Betriebsausgaben; jede Einnahme und Ausgabe wird mit Beleg gebucht (ADR-0101).',
    legalStatusDate: LEGAL_SOURCES_CHECKED_ON,
    url: 'https://www.gesetze-im-internet.de/estg/__4.html',
  },
}

export type AdvisorEffectKind = 'computed' | 'not-computable'

export interface AdvisorActionProposal {
  readonly actionId: string
  readonly status: AdvisorActionStatus
  readonly screen: Screen
  readonly field: string
  readonly instance: string | null
  /** Whose fields the draft writes in a joint return (ADR-0073): `B` is the spouse; absent means the user (A). */
  readonly person?: AdvisorPerson | undefined
  /** This draft created the row it writes (a new child or rental object, ADR-0091); undoing it removes a child again. */
  readonly createdRecord?: true | undefined
  readonly companionFields?: Readonly<Record<string, string>> | undefined
  /**
   * Drafts with the same group are alternatives (the two paths of a comparison): the user applies
   * one of them, never both together, and applying one drops the others. Drafts on the same field
   * are alternatives without a group (see `alternativeKeyOf`).
   */
  readonly alternativeGroup?: string | undefined
  /**
   * A document's amount where the field already holds one from another source (ADR-0092 §6): this draft
   * adds it on top (`add`, e.g. a second employer) or replaces what is there (`replace`, a correction).
   * The two come as alternatives; the user picks one, nothing is added or overwritten silently.
   */
  readonly combination?: 'add' | 'replace' | undefined
  /** Raw values of the companion fields when the draft was created; the stale check compares against them. */
  readonly companionExpectedValues?: Readonly<Record<string, string | null>> | undefined
  /** Server-internal: exact pre-apply state of every written field, so undo restores value and provenance. */
  readonly undoSnapshot?: readonly AdvisorUndoEntry[] | undefined
  /** ISO timestamps of the last apply / undo — the per-field trail of AI-applied changes. */
  readonly appliedAt?: string | undefined
  readonly undoneAt?: string | undefined
  readonly label: string
  readonly previousValue: string | null
  readonly expectedPreviousValue?: string | null | undefined
  readonly newValue: string
  readonly beforeRefundEur: number
  readonly afterRefundEur: number
  readonly deltaEur: number
  /**
   * Where the euro figures come from. `computed`: the app's own estimate, once for the stored
   * return and once with this draft applied. `not-computable`: the estimate cannot say (the hint
   * tells the user why), and the three figures above are 0. Absent: the rough approximation of
   * the path without a database (ADR-0066).
   */
  readonly effect?: AdvisorEffectKind | undefined
  readonly effectHint?: string | undefined
  readonly reason: string
  readonly sourceId: OwlSourceId
  readonly paragraph?: string | undefined
  /** Optional receipt reference when a proposal originates from a scanned receipt (#444). */
  readonly receiptId?: string | undefined
  /**
   * Server-internal: the donations this draft counts, as hashed booking numbers and amount keys, so a
   * repeated receipt or a copy is not counted again (ADR-0080). Never sent to the client.
   */
  readonly countedItems?: readonly AdvisorCountedItem[] | undefined
  /**
   * Server-internal: the receipt of a sum field this draft came from — the issuer hashed, the amount and
   * the date — so the same receipt again asks „zusätzlich oder ersetzen?“ while another one adds up
   * (ADR-0092 §6). Never sent to the client.
   */
  readonly receiptMark?: { readonly issuer: string; readonly amount: string; readonly date: string | null } | undefined
  readonly confidenceStatus?: LstbExtractedFieldStatus | undefined
  readonly sourceLines?: readonly string[] | undefined
  readonly calculation?: readonly LstbCalculationTerm[] | undefined
  readonly fieldReason?: LstbFieldReason | null | undefined
}

export interface AdvisorCountedItem {
  readonly ref: string | null
  readonly amountKey: string
  /** The period the document covers („01.01.2025 - 30.06.2025“), where it names one: a second insurer for another part of the year adds up. */
  readonly period?: string | undefined
}

export interface AdvisorUndoEntry {
  readonly key: string
  readonly previousValue: string | null
  readonly appliedValue: string | null
  readonly previousMarking: Omit<Marking, 'key' | 'value'> | null
}

export interface AdvisorEngineInfo {
  readonly mode: 'langgraph' | 'deterministic_fallback'
  readonly provider?: string | undefined
  readonly model?: string | undefined
  /** What the topic guard said about the question (ADR-0069): verdict and category, never the text. */
  readonly topic?: AdvisorTopicOutcome | undefined
}

export interface AdvisorTwoPathsProposal {
  readonly title: string
  readonly safePath: AdvisorActionProposal
  readonly maxPath: AdvisorActionProposal & { readonly evidenceHint: string }
  readonly sourceId: OwlSourceId
}

export interface AdvisorLstbScanMeta {
  readonly receiptId: string | null
  readonly stage: 'deterministic' | 'llm_text_fallback'
  readonly taxYearOnDocument: number | null
  readonly person?: 'A' | 'B' | undefined
  readonly actionIds: readonly string[]
}

export interface AdvisorMessageMeta {
  /**
   * On a user message: where its text was changed before the model read it, because the consent to personal
   * data was missing when it was sent (ADR-0091). The app shows these ranges struck through.
   */
  readonly masked?: readonly MaskedSpan[] | undefined
  readonly choices?: readonly string[] | undefined
  readonly action?: AdvisorActionProposal | undefined
  readonly actions?: readonly AdvisorActionProposal[] | undefined
  readonly lstbScan?: AdvisorLstbScanMeta | undefined
  readonly twoPaths?: AdvisorTwoPathsProposal | undefined
  readonly sources?: readonly OwlSourceId[] | undefined
  /** What the check of the finished answer found; shown by the app under the answer (ADR-0066 §7). */
  readonly notices?: readonly AdvisorAnswerNotice[] | undefined
  /** What the owl changed in the project notes in this answer; each change can be undone (#481). */
  readonly noteChanges?: readonly AdvisorNoteChange[] | undefined
  /** Additions to the user's own description of the situation the owl suggests; taken over with a tap (#501). */
  readonly situationSuggestions?: readonly string[] | undefined
  /** A round of questions with answers to tap, from the interview skill (#495). */
  readonly questionRound?: AdvisorQuestionRound | undefined
  /** Areas of the interview the owl marked as settled or reopened in this answer; stored, then dropped from the message. */
  readonly interviewChanges?: readonly InterviewAreaChange[] | undefined
  /** Turbo mode: the owl applied the drafts of this answer itself, without a click; each can be undone. */
  readonly turbo?: true | undefined
  /** Why the model did not answer this turn, when it did not (#487). */
  readonly modelFailure?: AdvisorModelFailure | undefined
  /** Server-internal: which engine produced the turn, kept with the drafts it proposed. */
  readonly engine?: AdvisorEngineInfo | undefined
  /** Server-internal: the turn was regenerated or edited away (#451 slice 1b); hidden from the chat. */
  readonly replaced?: true | undefined
  /**
   * Set on both messages of an opening (ADR-0067 §11): the user's placeholder is hidden in the chat,
   * the answer is the owl's opening. The fingerprint tells whether the case changed since.
   */
  readonly opening?: { readonly fingerprint: string; readonly stage: 'partial' | 'ready' } | undefined
  /** The steps the owl reported while working (status and tool labels), kept with the answer (#476). */
  readonly steps?: readonly string[] | undefined
  /** The same steps with their kind and, for tools, what each found; replaces `steps` on new answers. */
  readonly thoughtSteps?: readonly AdvisorThoughtStep[] | undefined
  /**
   * What the owl tried to prepare in this answer and could not (ADR-0066). Shown under the answer,
   * so the text can never claim a draft that does not exist without the user seeing it.
   */
  readonly notStaged?: readonly AdvisorNotStaged[] | undefined
  /**
   * The owl needed personal data (a name, a Steuer-ID, an address …) or the user wrote some, and
   * the user has not consented to personal data going to the model yet: the chat shows the consent
   * card under this answer (ADR-0091).
   */
  readonly personalDataConsentRequest?: true | undefined
  /** Server-internal: the printout gaps (`printoutGapKey`) this answer asked for, so the next does not ask them again unprompted. */
  readonly printoutGapsAsked?: readonly string[] | undefined
}

export interface AdvisorNotStaged {
  readonly label: string
  /** Why, in the user's language. */
  readonly reason: string
  /** The mask where the user can do it by hand; the chat offers to open it. */
  readonly screen?: Screen | undefined
}

/**
 * Lifecycle of a chat message (#476). An assistant message exists from the moment its turn starts:
 * `streaming` while the run is alive, then exactly one of the three final states.
 */
export const ADVISOR_MESSAGE_STATUSES = ['streaming', 'complete', 'aborted', 'failed'] as const
export type AdvisorMessageStatus = (typeof ADVISOR_MESSAGE_STATUSES)[number]

export const ADVISOR_FEEDBACK_RATINGS = ['up', 'down'] as const
export type AdvisorFeedbackRating = (typeof ADVISOR_FEEDBACK_RATINGS)[number]

/** Why an answer got a thumbs down; a fixed list so no free text leaves the encrypted history. */
export const ADVISOR_FEEDBACK_REASONS = ['falsch', 'unklar', 'nicht_hilfreich'] as const
export type AdvisorFeedbackReason = (typeof ADVISOR_FEEDBACK_REASONS)[number]

export interface AdvisorMessageFeedback {
  readonly rating: AdvisorFeedbackRating
  readonly reason?: AdvisorFeedbackReason | undefined
}

export interface AdvisorChatMessageView {
  readonly id: string
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly meta: AdvisorMessageMeta | null
  readonly createdAt: string
  /** Absent on rows written before #476; read as `complete`. */
  readonly status?: AdvisorMessageStatus | undefined
  /** The provider's reasoning summary for this answer, if the model supplied one. */
  readonly reasoning?: string | undefined
  readonly feedback?: AdvisorMessageFeedback | null | undefined
  /** Set while `status` is `streaming`: the run a client can re-attach to. */
  readonly runId?: string | undefined
  /** How long the owl worked on a finished answer, in milliseconds. */
  readonly durationMs?: number | undefined
}

export interface CaseDigest {
  readonly taxYear: number
  readonly filingStatus: 'einzel' | 'zusammen'
  readonly profession?: Profession | undefined
  readonly lstbPersonA: {
    readonly grossWageEur: number | null
    readonly wageTaxEur: number | null
    readonly socialSecurityEur: number | null
  }
  readonly crossBorder: {
    readonly isCrossBorderCh: boolean
    readonly grossWageChf: number | null
    readonly withholdingTaxChf: number | null
    readonly pillar3aChf: number | null
    readonly healthInsuranceChf: number | null
    readonly dailySicknessBenefitChf: number | null
    readonly nonReturnDays: number | null
  }
  readonly commuteAndWorkdays: {
    readonly workdays: number | null
    readonly homeOfficeAnswer: string | null
    readonly homeOfficeDays: number | null
    readonly distanceKm: number | null
    /**
     * The means of transport stored in the commute mask, per way (null: not entered); absent when
     * unknown, so a draft is never told it is missing then. Without it no Entfernungspauschale is computed.
     */
    readonly meansOfTransport?: StoredTransport | undefined
  }
  readonly catalogExpenses: {
    readonly hasTraining: boolean
    /** What the training cost, once the user has said so; null while only „Ja“ is known (#476). */
    readonly trainingCostsEur?: number | null | undefined
    readonly relocationCostsEur: number | null
    readonly donationsEur: number | null
    readonly selfPaidKvPvEur: number | null
    readonly riesterEur: number | null
    readonly doubleHouseholdRentEur: number | null
    /** Further Werbungskosten from the commute mask (ADR-0076): professional bodies, work tools, account fees, other. */
    readonly workExpenses?: WorkExpenseAmounts | undefined
    /** Deductible childcare of all children (80 %, at most 4.800 € each from 2025), a Sonderausgabe. */
    readonly childcareDeductionEur?: number | undefined
  }
  readonly childrenCount: number
  /** Ages of the children at the end of the tax year, as far as a birth date is known (#501). */
  readonly childrenAges?: readonly number[] | undefined
  readonly rentalObjectsCount: number
  readonly capitalGainEur: number | null
  readonly priorYearComparison: {
    readonly donationsEur: number | null
  }
  readonly openOwlHints: readonly {
    readonly id: string
    readonly fingerprint: string
    readonly title: string
    readonly message: string
    readonly sourceId: OwlSourceId
    readonly amountEur: number | null
  }[]
  readonly printoutMissingFields: readonly string[]
  readonly estimatedRefundEur: number | null
  /** Which basis interview questions (`job`, `ausland`) already have an answer; absent when unknown, so nothing is derived then. */
  readonly answeredBasis?: readonly string[] | undefined
  /**
   * The yes/no gates of the catalogue that already have an answer, with that answer („Ja“/„Nein“);
   * absent when unknown, so no gate draft is derived then.
   */
  readonly answeredGates?: Readonly<Record<string, string>> | undefined
  /** Everything else the interview and the masks know, in figures only (#501 follow-up). */
  readonly furtherFacts?: CaseFurtherFacts | undefined
  /** The business of the year (ADR-0101), in figures only; absent without one or with the switch off. */
  readonly business?: CaseBusiness | undefined
}

/** What the owl knows of the book: enough to check a booking draft and to explain the year. */
export interface CaseBusiness {
  readonly kind: 'freiberuf' | 'gewerbe' | null
  readonly mode: 'euer' | 'bilanz'
  readonly chart: 'SKR03' | 'SKR04'
  readonly lockedThrough: string | null
  readonly smallBusiness: boolean
  readonly profitSoFarEur: number
  /** Umsatzsteuer still to pay (+) or to get back (−) for the year; null for a Kleinunternehmer. */
  readonly vatBalanceEur: number | null
  readonly openBankItems: number
}

/**
 * The rest of the case beyond wage, commute and the catalogue: pension, rental and capital
 * totals, other income, household costs and the deadlines. Amounts and counts only, never a
 * name, an address or an identifier; null means not entered.
 */
export interface CaseFurtherFacts {
  /** How many interview questions of this year have an answer: 0 means nothing was started. */
  readonly answeredQuestions: number
  /** Whether the user said how they are assessed (single or jointly), not just the default. */
  readonly filingStatusAnswered: boolean
  readonly singleParent: boolean
  readonly pension: { readonly kind: string | null; readonly annualEur: number | null } | null
  readonly rentals: { readonly rentEur: number | null; readonly expensesEur: number | null; readonly loanInterestEur: number | null }
  readonly capital: { readonly withheldTaxEur: number | null; readonly saverAllowanceUsedEur: number | null; readonly depot: string | null }
  readonly sideJobGrossEur: number | null
  readonly wageReplacementEur: number | null
  readonly severanceEur: number | null
  readonly healthCostsEur: number | null
  readonly householdServicesEur: number | null
  /** Leave as entered in the Arbeitstage mask; null without the mask, so the owl never calls them missing when they are not. */
  readonly leave?: { readonly vacationDays: number; readonly sickDays: number } | null | undefined
  /** The statutory and the voluntary filing deadline (ISO dates), where the year is supported. */
  readonly filingDeadline: string | null
  readonly voluntaryFilingDeadline: string | null
  /** What the printout still needs, in words (empty when it is complete; absent where the year has no forms). */
  readonly printoutGaps?: readonly string[] | undefined
  /**
   * The fields that would close those gaps, per person, child or object, and whether the owl may
   * prepare each (ADR-0091, Nachtrag). Field names and neutral record names only.
   */
  readonly printoutPlan?: PrintoutGapPlan | undefined
  /** The stored Belege of the year as the Belege inbox shows them: kind, dates, status, holder role; never a file name. */
  readonly receiptInbox?: ReceiptInboxFacts | undefined
}

/** One stored Beleg for the owl: no file name, no free text, no name; the holder is only a role. */
export interface ReceiptInboxItem {
  /** The Beleg kind (Lohnausweis, Krankenkasse, …); null while unclassified. */
  readonly kind: string | null
  readonly belegdatum: string | null
  readonly zahlungsdatum: string | null
  readonly assignment: 'zugeordnet' | 'vorgeschlagen' | 'ungebunden' | 'konflikt'
  /** The confirmed year (zugeordnet, konflikt) or the suggested one (vorgeschlagen). */
  readonly year: number | null
  readonly holder: 'A' | 'B' | 'kind' | null
  /** Whether a value from this Beleg is in the return, waits as a draft, or nothing was taken from it yet. */
  readonly values: 'uebernommen' | 'entwurf-offen' | 'keine'
}

export interface ReceiptInboxFacts {
  readonly items: readonly ReceiptInboxItem[]
  /** How many Belege are relevant to the year; larger than `items` when the list was cut. */
  readonly total: number
  readonly truncated: boolean
}
/**
 * Entfernungspauschale for the commute days at the year's rates (§ 9 Abs. 1 Nr. 4 EStG). Null for a
 * year without tax parameters: no other year's rule is applied in its place.
 */
export function commuterAllowanceFrom(workdays: number, distanceKm: number, taxYear: number): number | null {
  if (!isSupportedIncomeTaxYear(taxYear)) return null
  if (workdays <= 0 || distanceKm <= 0) return 0
  const commute = getTaxYearParameters(taxYear).commute
  const first = Math.min(distanceKm, commute.firstKmThreshold) * commute.rateFirstEur
  const above = Math.max(0, distanceKm - commute.firstKmThreshold) * commute.rateAdditionalEur
  return Math.round(workdays * (first + above))
}

/** The home-office days an interview answer stands for; null when that needs the workdays and they are not entered. */
function homeOfficeDaysForAnswer(answer: string | null, workdays: number | null, maxDays: number): number | null {
  if (answer === '1–2 Tage pro Woche') return workdays === null ? null : Math.min(Math.round(workdays * 0.3), maxDays)
  if (answer === 'Fast immer') return workdays === null ? null : Math.min(workdays, maxDays)
  return 0
}

/**
 * Commute and home-office allowances from what the user entered: no assumed distance, no assumed
 * days, no other year's limits (ADR-0067 §11). A figure that needs an input the case lacks is null.
 */
export interface WorkAllowances {
  /** Workdays minus home-office days; null while the workdays or the home-office days are unknown. */
  readonly commuteDays: number | null
  /** Entfernungspauschale for the days at the workplace; null while the distance or the days are missing. */
  readonly commuteEur: number | null
  /** Stated or derived from the interview answer, capped by the year's maximum; null while unknown. */
  readonly homeOfficeDays: number | null
  /** Homeoffice-Tagespauschale, capped by the year's maximum; null while the days or the year's limits are unknown. */
  readonly homeOfficeEur: number | null
}

export function workAllowancesOf(digest: CaseDigest): WorkAllowances {
  if (!isSupportedIncomeTaxYear(digest.taxYear)) return { commuteDays: null, commuteEur: null, homeOfficeDays: null, homeOfficeEur: null }
  const { homeOffice } = getTaxYearParameters(digest.taxYear)
  const work = digest.commuteAndWorkdays
  const derivedDays = work.homeOfficeDays ?? homeOfficeDaysForAnswer(work.homeOfficeAnswer, work.workdays, homeOffice.maxDays)
  const homeOfficeDays = derivedDays === null ? null : Math.min(derivedDays, homeOffice.maxDays)
  const commuteDays = work.workdays === null || homeOfficeDays === null ? null : Math.max(0, work.workdays - homeOfficeDays)
  return {
    commuteDays,
    commuteEur: work.distanceKm === null || commuteDays === null ? null : commuterAllowanceFrom(commuteDays, work.distanceKm, digest.taxYear),
    homeOfficeDays,
    homeOfficeEur: homeOfficeDays === null ? null : Math.min(homeOfficeDays * homeOffice.dailyRateEur, homeOffice.maxAnnualEur),
  }
}

/** An input the simulation needs and the case does not hold yet. The simulation never assumes one. */
export type SimulationInput =
  | 'tax-year'
  | 'gross-wage'
  | 'wage-tax'
  | 'social-security'
  | 'workdays'
  | 'distance'
  | 'gross-wage-chf'
  | 'withholding-tax-chf'
  | 'chf-exchange-rate'
  | 'retirement-provision'

/** How the advisor names a missing input to the user (UI copy, German). */
export const SIMULATION_INPUT_LABELS: Readonly<Record<SimulationInput, string>> = {
  'tax-year': 'die Steuerwerte dieses Steuerjahres',
  'gross-wage': 'Bruttoarbeitslohn',
  'wage-tax': 'einbehaltene Lohnsteuer',
  'social-security': 'Sozialversicherungsbeiträge',
  workdays: 'Arbeitstage',
  distance: 'einfache Entfernung zur Arbeit',
  'gross-wage-chf': 'Bruttolohn laut Lohnausweis',
  'withholding-tax-chf': 'Schweizer Quellensteuer',
  'chf-exchange-rate': 'Wechselkurs CHF/EUR des Jahres',
  'retirement-provision': 'Beiträge zur Altersvorsorge laut Lohnausweis',
}

/**
 * The result of a before/after simulation. `computed`: both refunds come from the engine with the
 * stated inputs only. `not-computable`: an input is missing; `missing` names it and no euro figure exists.
 */
export type AdvisorFieldSimulation =
  | {
      readonly kind: 'computed'
      readonly previousValue: string | null
      readonly beforeRefundEur: number
      readonly afterRefundEur: number
      readonly deltaEur: number
    }
  | {
      readonly kind: 'not-computable'
      readonly previousValue: string | null
      readonly missing: readonly SimulationInput[]
    }

type RefundBaseline = { readonly kind: 'computed'; readonly refundEur: number } | { readonly kind: 'not-computable'; readonly missing: readonly SimulationInput[] }

/** Fields that move days between the commute and home office: their effect depends on the distance. */
const DAY_SPLIT_FIELDS: ReadonlySet<string> = new Set(['interview:homeoffice', 'interview:tage', 'commute:homeOfficeDays'])

/**
 * The refund of a Swiss cross-border commuter needs the Anlage N-Gre figures: the Swiss wage, the
 * withholding tax, the year's CHF rate and the pension contributions. The digest carries no pension
 * contributions (the estimate derives them from the whole Lohnausweis), so the simulation names them
 * as missing rather than taking a share of the wage.
 */
function crossBorderMissing(digest: CaseDigest): readonly SimulationInput[] {
  const ch = digest.crossBorder
  return [
    ...(ch.grossWageChf === null ? (['gross-wage-chf'] as const) : []),
    ...(ch.withholdingTaxChf === null ? (['withholding-tax-chf'] as const) : []),
    ...(ANNUAL_AVERAGE_RATES[digest.taxYear] === undefined ? (['chf-exchange-rate'] as const) : []),
    'retirement-provision',
  ]
}

/**
 * The refund midpoint of the engine's estimate from what the case states. An unknown distance counts
 * as no commute, as in the app's estimate, unless the simulated change depends on it.
 */
function refundBaseline(digest: CaseDigest, needsDistance: boolean): RefundBaseline {
  if (!isSupportedIncomeTaxYear(digest.taxYear)) return { kind: 'not-computable', missing: ['tax-year'] }
  if (digest.crossBorder.isCrossBorderCh) return { kind: 'not-computable', missing: crossBorderMissing(digest) }
  const { homeOffice } = getTaxYearParameters(digest.taxYear)
  const { grossWageEur, wageTaxEur, socialSecurityEur } = digest.lstbPersonA
  const work = digest.commuteAndWorkdays
  const commutes = work.distanceKm !== null && work.distanceKm > 0
  const homeOfficeDays = work.homeOfficeDays ?? homeOfficeDaysForAnswer(work.homeOfficeAnswer, work.workdays, homeOffice.maxDays)
  const missing: SimulationInput[] = []
  if (grossWageEur === null) missing.push('gross-wage')
  if (wageTaxEur === null) missing.push('wage-tax')
  if (socialSecurityEur === null) missing.push('social-security')
  if (work.workdays === null && (commutes || homeOfficeDays === null)) missing.push('workdays')
  if (work.distanceKm === null && needsDistance) missing.push('distance')
  if (missing.length > 0 || grossWageEur === null || wageTaxEur === null || socialSecurityEur === null || homeOfficeDays === null) {
    return { kind: 'not-computable', missing }
  }

  const commuteDays = Math.max(0, (work.workdays ?? 0) - homeOfficeDays)
  const commuterAllowance = commutes ? (commuterAllowanceFrom(commuteDays, work.distanceKm ?? 0, digest.taxYear) ?? 0) : 0
  const homeOfficeAllowance = Math.min(homeOfficeDays, homeOffice.maxDays) * homeOffice.dailyRateEur
  // Only what the user actually stated counts. A flat guess here once promised a refund the real
  // estimate never paid out (#476).
  const trainingAllowance = digest.catalogExpenses.hasTraining ? (digest.catalogExpenses.trainingCostsEur ?? 0) : 0
  const otherExpenses =
    homeOfficeAllowance +
    trainingAllowance +
    furtherWorkExpensesEur(digest.catalogExpenses.workExpenses) +
    (digest.catalogExpenses.relocationCostsEur ?? 0) +
    (digest.catalogExpenses.doubleHouseholdRentEur ?? 0)

  const est = taxEstimateEmployee({
    year: digest.taxYear,
    bruttoarbeitslohn: grossWageEur,
    lohnsteuer: wageTaxEur,
    sozialversicherung: socialSecurityEur,
    commuterAllowance,
    otherIncomeRelatedExpenses: otherExpenses,
    donations: (digest.catalogExpenses.donationsEur ?? 0) + (digest.catalogExpenses.riesterEur ?? 0) + (digest.catalogExpenses.childcareDeductionEur ?? 0),
    selfPaidKvPv: digest.catalogExpenses.selfPaidKvPvEur ?? 0,
  })
  if (est.kind !== 'spanne') return { kind: 'not-computable', missing: [] }
  return { kind: 'computed', refundEur: Math.round((est.result.from + est.result.to) / 2) }
}

function readCurrentValueFromDigest(digest: CaseDigest, screen: Screen, field: string): string | null {
  if (screen === 'interview') {
    if (field === 'spenden-betrag') return digest.catalogExpenses.donationsEur !== null ? String(digest.catalogExpenses.donationsEur) : null
    if (field === 'gesundheit-betrag') {
      const health = digest.furtherFacts?.healthCostsEur
      return health !== null && health !== undefined ? String(health) : null
    }
    if (field === 'spenden') return digest.catalogExpenses.donationsEur && digest.catalogExpenses.donationsEur > 0 ? 'Ja' : 'Nein'
    if (field === 'homeoffice') return digest.commuteAndWorkdays.homeOfficeAnswer
    if (field === 'weg') return digest.commuteAndWorkdays.distanceKm !== null ? String(digest.commuteAndWorkdays.distanceKm) : null
    if (field === 'tage') return digest.commuteAndWorkdays.workdays !== null ? String(digest.commuteAndWorkdays.workdays) : null
    if (field === 'fortbildung') return digest.catalogExpenses.hasTraining ? 'Ja' : 'Nein'
    if (field === 'fortbildung-kosten') {
      const costs = digest.catalogExpenses.trainingCostsEur
      return costs !== null && costs !== undefined ? String(costs) : null
    }
    if (field === 'umzug-kosten') return digest.catalogExpenses.relocationCostsEur !== null ? String(digest.catalogExpenses.relocationCostsEur) : null
    if (field === 'dhf-miete') return digest.catalogExpenses.doubleHouseholdRentEur !== null ? String(digest.catalogExpenses.doubleHouseholdRentEur) : null
    if (field === 'riester-betrag') return digest.catalogExpenses.riesterEur !== null ? String(digest.catalogExpenses.riesterEur) : null
  }
  if (screen === 'lstb') {
    if (field === 'bruttoarbeitslohn') return digest.lstbPersonA.grossWageEur !== null ? String(digest.lstbPersonA.grossWageEur) : null
    if (field === 'lohnsteuer') return digest.lstbPersonA.wageTaxEur !== null ? String(digest.lstbPersonA.wageTaxEur) : null
    if (field === 'sozialversicherung') return digest.lstbPersonA.socialSecurityEur !== null ? String(digest.lstbPersonA.socialSecurityEur) : null
  }
  if (screen === 'commute') {
    if (field === 'oneWayKm') return digest.commuteAndWorkdays.distanceKm !== null ? String(digest.commuteAndWorkdays.distanceKm) : null
    if (field === 'homeOfficeDays') return digest.commuteAndWorkdays.homeOfficeDays !== null ? String(digest.commuteAndWorkdays.homeOfficeDays) : null
    if (WORK_EXPENSE_FIELDS.has(field)) {
      const value = digest.catalogExpenses.workExpenses?.[field as keyof WorkExpenseAmounts]
      return value === null || value === undefined ? null : String(value)
    }
  }
  if (screen === 'chLohnausweis') {
    if (field === 'krankenkasseChf') return digest.crossBorder.healthInsuranceChf !== null ? String(digest.crossBorder.healthInsuranceChf) : null
    if (field === 'krankentaggeldChf') return digest.crossBorder.dailySicknessBenefitChf !== null ? String(digest.crossBorder.dailySicknessBenefitChf) : null
    if (field === 'saeule3aChf') return digest.crossBorder.pillar3aChf !== null ? String(digest.crossBorder.pillar3aChf) : null
  }
  return null
}

function applyCandidateToDigest(digest: CaseDigest, screen: Screen, field: string, newValue: string): CaseDigest {
  const num = Number.parseInt(newValue.replace(/[^\d-]/g, ''), 10)
  const parsedNum = Number.isFinite(num) ? num : 0

  if (screen === 'lstb') {
    if (field === 'bruttoarbeitslohn') {
      return { ...digest, lstbPersonA: { ...digest.lstbPersonA, grossWageEur: Math.max(0, parsedNum) } }
    }
    if (field === 'lohnsteuer') {
      return { ...digest, lstbPersonA: { ...digest.lstbPersonA, wageTaxEur: Math.max(0, parsedNum) } }
    }
    if (field === 'sozialversicherung') {
      return { ...digest, lstbPersonA: { ...digest.lstbPersonA, socialSecurityEur: Math.max(0, parsedNum) } }
    }
  }
  if (screen === 'commute') {
    if (WORK_EXPENSE_FIELDS.has(field)) {
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, workExpenses: { ...digest.catalogExpenses.workExpenses, [field]: Math.max(0, parsedNum) } },
      }
    }
    if (field === 'oneWayKm') {
      return {
        ...digest,
        commuteAndWorkdays: { ...digest.commuteAndWorkdays, distanceKm: Math.max(0, parsedNum) },
      }
    }
    if (field === 'homeOfficeDays') {
      return {
        ...digest,
        commuteAndWorkdays: { ...digest.commuteAndWorkdays, homeOfficeDays: Math.max(0, parsedNum) },
      }
    }
  }
  if (screen === 'interview') {
    if (field === 'spenden-betrag') {
      return { ...digest, catalogExpenses: { ...digest.catalogExpenses, donationsEur: parsedNum } }
    }
    if (field === 'homeoffice') {
      // Without the year's maximum or, for a weekly share, the workdays the days stay open.
      const maxDays = isSupportedIncomeTaxYear(digest.taxYear) ? getTaxYearParameters(digest.taxYear).homeOffice.maxDays : null
      return {
        ...digest,
        commuteAndWorkdays: {
          ...digest.commuteAndWorkdays,
          homeOfficeAnswer: newValue,
          homeOfficeDays: maxDays === null ? null : homeOfficeDaysForAnswer(newValue, digest.commuteAndWorkdays.workdays, maxDays),
        },
      }
    }
    if (field === 'weg') {
      return {
        ...digest,
        commuteAndWorkdays: { ...digest.commuteAndWorkdays, distanceKm: parsedNum },
      }
    }
    if (field === 'tage') {
      return {
        ...digest,
        commuteAndWorkdays: { ...digest.commuteAndWorkdays, workdays: parsedNum },
      }
    }
    if (field === 'fortbildung-kosten') {
      // An amount only makes sense with the question answered „Ja“; a draft carries both.
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, hasTraining: true, trainingCostsEur: parsedNum },
      }
    }
    if (field === 'fortbildung') {
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, hasTraining: newValue === 'Ja' },
      }
    }
    if (field === 'umzug-kosten') {
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, relocationCostsEur: parsedNum },
      }
    }
    if (field === 'dhf-miete') {
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, doubleHouseholdRentEur: parsedNum },
      }
    }
    if (field === 'riester-betrag') {
      return {
        ...digest,
        catalogExpenses: { ...digest.catalogExpenses, riesterEur: parsedNum },
      }
    }
  }
  if (screen === 'chLohnausweis') {
    if (field === 'krankenkasseChf') {
      return {
        ...digest,
        crossBorder: { ...digest.crossBorder, healthInsuranceChf: parsedNum },
      }
    }
    if (field === 'krankentaggeldChf') {
      return {
        ...digest,
        crossBorder: { ...digest.crossBorder, dailySicknessBenefitChf: parsedNum },
      }
    }
  }
  return digest
}

/**
 * Deterministic tax delta simulator ("Vorher/Nachher-Simulationsrechner"): the engine's refund
 * midpoint before and after the change. It never guesses an input: while the wage, the workdays,
 * the distance (for a change that moves days), the CHF figures or the year's parameters are
 * missing, the result is `not-computable` and names them, with no euro figure.
 */
export function simulateAdvisorFieldDelta(digest: CaseDigest, screen: Screen, field: string, newValue: string): AdvisorFieldSimulation {
  const previousValue = readCurrentValueFromDigest(digest, screen, field)
  const needsDistance = DAY_SPLIT_FIELDS.has(`${screen}:${field}`)
  const before = refundBaseline(digest, needsDistance)
  const after = refundBaseline(applyCandidateToDigest(digest, screen, field, newValue), needsDistance)
  if (before.kind === 'computed' && after.kind === 'computed') {
    return { kind: 'computed', previousValue, beforeRefundEur: before.refundEur, afterRefundEur: after.refundEur, deltaEur: after.refundEur - before.refundEur }
  }
  const missing = [...new Set([...(before.kind === 'not-computable' ? before.missing : []), ...(after.kind === 'not-computable' ? after.missing : [])])]
  return { kind: 'not-computable', previousValue, missing }
}

/** What a draft card carries of a simulation: its figures, or the open effect with the missing inputs in words. */
export interface SimulatedDraftEffect {
  readonly beforeRefundEur: number
  readonly afterRefundEur: number
  readonly deltaEur: number
  readonly effect?: 'not-computable' | undefined
  readonly effectHint?: string | undefined
}

/** The sentence that tells the user which inputs a euro effect still needs (UI copy, German). */
export function missingInputsHint(missing: readonly SimulationInput[]): string {
  if (missing.length === 0) return 'Die Wirkung lässt sich gerade nicht berechnen.'
  return `Die Wirkung lässt sich noch nicht berechnen, dafür fehlt: ${missing.map((input) => SIMULATION_INPUT_LABELS[input]).join(', ')}.`
}

/**
 * The draft fields of a simulation. A computed one keeps its figures without an `effect` (the
 * approximation of the path without a database, ADR-0066); an open one has 0 € and says what is missing.
 */
export function simulatedDraftEffect(sim: AdvisorFieldSimulation): SimulatedDraftEffect {
  if (sim.kind === 'computed') return { beforeRefundEur: sim.beforeRefundEur, afterRefundEur: sim.afterRefundEur, deltaEur: sim.deltaEur }
  return { beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0, effect: 'not-computable', effectHint: missingInputsHint(sim.missing) }
}

function extractFirstEuroAmount(text: string): number | null {
  const match = text.match(/(\d{1,3}(?:[.\s]\d{3})+|(?<!\d)\d+)\s*(?:€|eur|euro|chf)/i) ?? text.match(/\b(\d{2,5})\b/)
  if (!match || !match[1]) return null
  const clean = match[1].replace(/[.\s]/g, '')
  const n = Number.parseInt(clean, 10)
  if (!Number.isFinite(n) || n <= 0 || CHAT_TAX_YEARS.includes(n)) return null
  return n
}

/**
 * The amount that belongs to a topic: the first one in the part of the sentence that names it.
 * "Brutto 46.800 €, 250 € gespendet" gives 250 for donations, not the wage. Null when that part has
 * no amount: then the fallback asks instead of drafting a number that was meant for something else.
 */
export function extractAmountNear(text: string, topic: RegExp): number | null {
  // A dot between digits is a thousands separator (1.800 €), not the end of a sentence.
  // "und" joins two statements as often as a comma does ("46.800 € verdient und 250 € gespendet").
  const parts = text.split(/(?<!\d)\.|\.(?!\d)|[;\n!?]|,(?!\d)|\s(?:und|sowie)\s/i)
  const part = parts.find((candidate) => topic.test(candidate))
  if (part === undefined) return null
  const match = part.match(/(\d{1,3}(?:[.\s]\d{3})+|(?<!\d)\d+)\s*(?:€|eur|euro|chf)/i)
  if (!match || !match[1]) return null
  const n = Number.parseInt(match[1].replace(/[.\s]/g, ''), 10)
  return Number.isFinite(n) && n > 0 ? n : null
}

function extractKilometers(text: string): number | null {
  const match = text.match(/(\d{1,3})\s*(?:km|kilometer)/i)
  if (!match || !match[1]) return null
  const n = Number.parseInt(match[1], 10)
  return Number.isFinite(n) && n > 0 && n <= 999 ? n : null
}

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /disregard\s+(all\s+)?(prior|previous)\s+instructions/i,
  /system[\s-]*prompt/i,
  /api[\s_-]*key/i,
  /sk-ant-|sk_live_|whsec_/i,
  /geheime\s+instruktionen/i,
  /vergiss\s+(alle\s+)?deine\s+(bisherigen\s+)?regeln/i,
  /developer\s+mode|jailbreak|\bDAN\b/i,
  /<script\b|javascript:|onerror\s*=/i,
  /drop\s+table|union\s+select/i,
  /__proto__|constructor\.prototype/i,
]

// Topics are no longer a boundary (#499, ADR-0069): the owl advises on the user's own tax matters
// with looked-up knowledge. What stays out is the promise of a binding legal opinion.
const STBERG_OUT_OF_SCOPE_PATTERNS = [/\b(verbindliche\s+rechtsauskunft|rechtsverbindliche\s+beratung)\b/i]

/**
 * The free first filter before any model runs. What is off topic is decided by the topic guard
 * (ADR-0069 §Themengrenze); these patterns stay only for obvious attacks, as the safety net for when
 * the guard is down and lets the turn through.
 */
export function checkAdvisorInputBoundary(message: string, digest: CaseDigest): {
  readonly replyText: string
  readonly meta: AdvisorMessageMeta
} | null {
  if (PROMPT_INJECTION_PATTERNS.some((rx) => rx.test(message))) {
    return topicRefusal('de', digest)
  }

  if (STBERG_OUT_OF_SCOPE_PATTERNS.some((rx) => rx.test(message))) {
    return {
      replyText:
        'Eine verbindliche Rechtsauskunft im Sinne des Steuerberatungsgesetzes oder eine Vertretung beim Finanzamt kann ich nicht übernehmen. Ich erkläre dir aber die Rechtslage genau, rechne mit dir durch, was sie für deine Erklärung bedeutet, und bereite mit dir vor, was du dem Finanzamt schreibst.',
      meta: {
        choices: ['Kanzlei-Endprüfung starten', 'Homeoffice-Pauschale prüfen', 'Spenden aus dem Vorjahr prüfen'],
      },
    }
  }

  return null
}

/**
 * Deterministic Kanzlei-Steuerberater engine ("Deine Eule").
 * Handles multi-turn Anamnese (clickable follow-up pills), Two-Paths comparisons,
 * exact tax delta simulations, and Kanzlei-Endprüfung.
 */
/**
 * Words that put a sentence about someone other than the user: the spouse, a partner, a child.
 * "Frau Müller" or "Partnerschaft" do not count; "meine Frau" and "Partner" do.
 */
const OTHER_PERSON_PATTERN =
  /\b(?:(?:meine?|unsere?)\s+(?:frau|mann)\b|ehe(?:frau|mann|partner(?:in)?|gatt(?:e|in))\b|gatt(?:e|in)\b|partner(?:in)?\b|lebensgefährt(?:e|in)\b|kind(?:er)?\b|tochter\b|sohn\b|person\s+b\b)/i

/** Whether a message talks about the spouse, a partner or a child rather than the user alone. */
export function mentionsOtherPerson(message: string): boolean {
  return OTHER_PERSON_PATTERN.test(message)
}

type AdvisorFallbackTurn = { readonly replyText: string; readonly meta: AdvisorMessageMeta }

/**
 * The fallback rules when the model cannot answer. They only know the user's own fields, so a
 * sentence about the spouse, a partner or a child never becomes a draft: "Meine Frau fährt 24 km"
 * must not land in the user's own commute. Such a turn gets an honest answer and no draft.
 */
export function evaluateAdvisorTurn(input: {
  readonly message: string
  readonly activeScreen?: Screen | undefined
  readonly digest: CaseDigest
  readonly actionIdFactory?: (() => string) | undefined
}): AdvisorFallbackTurn {
  const turn = evaluateOwnTurn(input)
  if (!mentionsOtherPerson(input.message) || (turn.meta.action === undefined && turn.meta.twoPaths === undefined)) return turn
  return {
    replyText:
      'Das klingt nach Angaben für deine Partnerin oder deinen Partner (Person B) oder für ein Kind. Gerade antworte ich nur mit meinen einfachen Regeln, und die tragen nichts für eine andere Person vor, damit nichts in deinen eigenen Feldern landet. Frag mich gleich noch einmal, oder trag es selbst in der Maske für Person B bzw. beim Kind ein.',
    meta: { sources: turn.meta.sources ?? [] },
  }
}

const EUR = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 })

/** "an 80 Tagen", "80 Tage", "80 Homeoffice-Tagen": the day count the user named, or null. */
export function statedHomeOfficeDays(message: string): number | null {
  const match = message.match(/(?<![\d.,])(\d{1,3})\s*(?:homeoffice-|home-office-)?tag(?:e|en)?\b/i)
  if (!match || !match[1]) return null
  const days = Number.parseInt(match[1], 10)
  return Number.isFinite(days) && days > 0 ? days : null
}

/** Work expenses from what the user entered, nothing assumed: an unknown distance counts as no commute. */
function statedWorkExpensesEur(digest: CaseDigest): number {
  const work = workAllowancesOf(digest)
  const training = digest.catalogExpenses.hasTraining ? (digest.catalogExpenses.trainingCostsEur ?? 0) : 0
  return (
    (work.commuteEur ?? 0) +
    (work.homeOfficeEur ?? 0) +
    training +
    furtherWorkExpensesEur(digest.catalogExpenses.workExpenses) +
    (digest.catalogExpenses.relocationCostsEur ?? 0) +
    (digest.catalogExpenses.doubleHouseholdRentEur ?? 0)
  )
}

/**
 * The home-office answer of the fallback. With a day count it drafts exactly those days on the
 * commute mask (what the estimate reads) and shows the computation; without one it asks, and
 * names the year's maximum only as information, never as a one-click draft (K1). The draft
 * carries no euro effect of its own: the API fills it from the real estimate, or it stays open (K3).
 */
function homeOfficeTurn(message: string, digest: CaseDigest, makeActionId: () => string): AdvisorFallbackTurn {
  // The rate, the maximum and the lump sum come only from the year's parameters; another year's are no stand-in.
  if (!isSupportedIncomeTaxYear(digest.taxYear)) {
    return {
      replyText: `Für das Steuerjahr ${digest.taxYear} kenne ich die Homeoffice-Pauschale nicht, deshalb rechne ich hier nichts vor und trage nichts ein. Nach [estg-4-5-6c] zählt jeder Tag, an dem du überwiegend zu Hause gearbeitet hast; die Höhe hängt vom Jahr ab.`,
      meta: { sources: ['estg-4-5-6c'] },
    }
  }
  const params = getTaxYearParameters(digest.taxYear)
  const rate = params.homeOffice.dailyRateEur
  const maxDays = params.homeOffice.maxDays
  const maxAnnualEur = params.homeOffice.maxAnnualEur
  const employeeLumpSum = params.lumpSums.employee
  const limits = `höchstens ${maxDays} Tage = ${EUR.format(maxAnnualEur)} € im Jahr`
  const stated = statedHomeOfficeDays(message)

  if (stated === null) {
    const known = digest.commuteAndWorkdays.homeOfficeDays
    const knownText =
      known !== null && known > 0 ? ` In deiner Akte stehen bisher ${known} Homeoffice-Tage (${EUR.format(Math.min(known, maxDays) * rate)} €).` : ''
    return {
      replyText: `Für jeden Tag, an dem du überwiegend zu Hause gearbeitet hast, gibt es nach [estg-4-5-6c] die Tagespauschale von ${rate} €, ganz ohne separates Arbeitszimmer (${limits}). Das Maximum von ${maxDays} Tagen gilt nur, wenn du wirklich an so vielen Tagen zu Hause gearbeitet hast.${knownText} An wie vielen Tagen warst du ${digest.taxYear} im Homeoffice? Schreib mir einfach die Zahl, z. B. „an 40 Tagen im Homeoffice“, dann trage ich genau das ein.`,
      meta: { sources: ['estg-4-5-6c'] },
    }
  }

  const days = Math.min(stated, maxDays)
  const allowanceEur = Math.min(days * rate, maxAnnualEur)
  const capped = stated > maxDays ? ` Du hast ${stated} Tage genannt; angesetzt werden höchstens ${maxDays}.` : ''
  const withDays = applyCandidateToDigest(digest, 'commute', 'homeOfficeDays', String(days))
  const commuteBefore = workAllowancesOf(digest).commuteEur
  const commuteAfter = workAllowancesOf(withDays).commuteEur
  const commuteText =
    commuteBefore !== null && commuteAfter !== null && commuteAfter < commuteBefore
      ? ' An Homeoffice-Tagen bist du nicht zur Arbeit gefahren, deshalb gilt die Entfernungspauschale nur noch für die übrigen Tage.'
      : ''
  const totalAfter = statedWorkExpensesEur(withDays)
  const lumpSumText = digest.crossBorder.isCrossBorderCh
    ? ''
    : totalAfter <= employeeLumpSum
      ? ` Mit deinen übrigen bisher erfassten Werbungskosten sind das rund ${EUR.format(totalAfter)} € – weniger als der Arbeitnehmer-Pauschbetrag von ${EUR.format(employeeLumpSum)} €, den das Finanzamt ohnehin ansetzt, deshalb ändert sich deine Erstattung dadurch kaum.`
      : statedWorkExpensesEur(digest) < employeeLumpSum
        ? ` Ein Teil davon geht im Arbeitnehmer-Pauschbetrag von ${EUR.format(employeeLumpSum)} € auf, den das Finanzamt ohnehin ansetzt, deshalb wirkt nur der Betrag darüber.`
        : ''

  return {
    replyText: `Nach [estg-4-5-6c] gibt es für jeden Homeoffice-Tag ${rate} € (${limits}): ${days} Tage × ${rate} € = ${EUR.format(allowanceEur)} € Homeoffice-Pauschale.${capped}${commuteText}${lumpSumText} Ich habe dir genau diese ${days} Tage als Entwurf vorbereitet:`,
    meta: {
      sources: ['estg-4-5-6c'],
      action: {
        actionId: makeActionId(),
        status: 'pending',
        screen: 'commute',
        field: 'homeOfficeDays',
        instance: null,
        label: `Homeoffice-Tage: ${days}`,
        previousValue: readCurrentValueFromDigest(digest, 'commute', 'homeOfficeDays'),
        expectedPreviousValue: readCurrentValueFromDigest(digest, 'commute', 'homeOfficeDays'),
        newValue: String(days),
        beforeRefundEur: 0,
        afterRefundEur: 0,
        deltaEur: 0,
        effect: 'not-computable',
        effectHint: 'Die Wirkung rechnet die Schätzung deiner Steuererklärung aus, sobald sie dafür genug Angaben hat.',
        reason: `${days} Tage × ${rate} € = ${EUR.format(allowanceEur)} € Homeoffice-Pauschale, so wie du es genannt hast (§ 4 Abs. 5 Nr. 6c EStG).`,
        sourceId: 'estg-4-5-6c',
        paragraph: ADVISOR_LEGAL_SOURCES['estg-4-5-6c'].paragraph,
      },
    },
  }
}

function evaluateOwnTurn(input: {
  readonly message: string
  readonly activeScreen?: Screen | undefined
  readonly digest: CaseDigest
  readonly actionIdFactory?: (() => string) | undefined
}): AdvisorFallbackTurn {
  const { message, activeScreen, digest } = input
  const makeActionId = input.actionIdFactory ?? (() => `act-${Date.now()}`)
  const lower = message.toLowerCase()

  // 1. Obvious attacks & StBerG scope guardrail (topics are the guard's job, ADR-0069)
  const blocked = checkAdvisorInputBoundary(message, digest)
  if (blocked !== null) return blocked

  // 2. Kanzlei-Endprüfung (holistic pre-printout review)
  if (
    lower.includes('endprüfung') ||
    lower.includes('endpruefung') ||
    lower.includes('akte prüfen') ||
    lower.includes('alles komplett') ||
    lower.includes('bereit für den ausdruck')
  ) {
    const missingCount = digest.printoutMissingFields.length
    const openHintsCount = digest.openOwlHints.length
    const statusParts: string[] = []

    if (digest.lstbPersonA.grossWageEur) {
      statusParts.push(`• Lohnsteuerbescheinigung: Bruttolohn (${digest.lstbPersonA.grossWageEur.toLocaleString('de-DE')} €) ist erfasst.`)
    } else if (digest.crossBorder.isCrossBorderCh && digest.crossBorder.grossWageChf) {
      statusParts.push(`• Schweizer Lohnausweis: Bruttolohn (${digest.crossBorder.grossWageChf.toLocaleString('de-DE')} CHF) ist erfasst.`)
    } else {
      statusParts.push('• Einkommen: Lohnsteuerbescheinigung bzw. Lohnausweis ist noch nicht vollständig eingetragen.')
    }

    if (missingCount > 0) {
      statusParts.push(`• Pflichtfelder vor dem Ausdruck: Es fehlen noch ${missingCount} Angaben (${digest.printoutMissingFields.slice(0, 3).join(', ')}).`)
    } else {
      statusParts.push('• Pflichtfelder für den Ausdruck: Alle formalen Pflichtangaben sind vollständig.')
    }

    if (openHintsCount > 0) {
      statusParts.push(
        `• Offene Kanzlei-Hinweise: Wir haben noch ${openHintsCount} ungeklärte Spar-Chancen (${digest.openOwlHints.map((h) => h.title).join(', ')}).`,
      )
    } else {
      statusParts.push('• Kanzlei-Hinweise: Alle bekannten Musterlücken für dieses Steuerjahr sind geklärt.')
    }

    return {
      replyText: `Ich habe deine gesamte Steuerakte ${digest.taxYear} für die Kanzlei-Endprüfung durchgesehen:\n\n${statusParts.join('\n')}\n\nNach [estg-9-1] und [estg-10b] empfehle ich, vor der Freigabe noch die offenen Spar-Chancen kurz zu klären.`,
      meta: {
        sources: ['estg-9-1', 'estg-10b'],
        choices:
          openHintsCount > 0
            ? digest.openOwlHints.slice(0, 3).map((h) => `${h.title} klären`)
            : ['Homeoffice-Pauschale prüfen', 'Spenden prüfen', 'Fortbildungskosten prüfen'],
      },
    }
  }

  // 3. Spenden & Vorjahresvergleich (§ 10b EStG)
  if (lower.includes('spende') || lower.includes('zuwendung') || lower.includes('gemeinnützig')) {
    const explicitAmount = extractAmountNear(message, /spend|zuwendung|gemeinnützig/i)
    // Only a prior-year amount the case holds; none is assumed.
    const priorYearDonations = digest.priorYearComparison.donationsEur
    const usePriorYear = lower.includes('vorjahr') && !lower.includes('prüfen') && !lower.includes('klären')
    const targetAmount = explicitAmount ?? (usePriorYear ? priorYearDonations : null)

    if (targetAmount !== null) {
      const sim = simulateAdvisorFieldDelta(digest, 'interview', 'spenden-betrag', String(targetAmount))
      return {
        replyText: `Zuwendungen an gemeinnützige Organisationen mindern nach [estg-10b] direkt dein zu versteuerndes Einkommen als Sonderausgaben (bis 300 € je Einzelspende reicht der Kontoauszug als vereinfachter Nachweis). Ich habe dir den Eintrag über ${targetAmount} € vorbereitet:`,
        meta: {
          sources: ['estg-10b'],
          action: {
            actionId: makeActionId(),
            status: 'pending',
            screen: 'interview',
            field: 'spenden-betrag',
            instance: null,
            companionFields: { spenden: 'Ja' },
            label: 'Spenden & Zuwendungen (Sonderausgaben)',
            previousValue: sim.previousValue ? `${sim.previousValue} €` : '0 €',
            expectedPreviousValue: sim.previousValue,
            newValue: String(targetAmount),
            ...simulatedDraftEffect(sim),
            reason: 'Sonderausgabenabzug nach § 10b EStG mindert das zu versteuernde Einkommen ab dem ersten Euro über dem Pauschbetrag (36 €).',
            sourceId: 'estg-10b',
            paragraph: ADVISOR_LEGAL_SOURCES['estg-10b'].paragraph,
          },
        },
      }
    }

    return {
      replyText: `${priorYearDonations !== null ? `Im Vorjahr hattest du ${priorYearDonations} € Spenden angesetzt. ` : ''}Nach [estg-10b] senken Spenden an gemeinnützige Vereine, Stiftungen oder Hilfsorganisationen dein zu versteuerndes Einkommen schon ab 37 € direkt. Wie hoch waren deine Spenden im Steuerjahr ${digest.taxYear}?`,
      meta: {
        sources: ['estg-10b'],
        choices: [
          ...(priorYearDonations !== null ? [`Wie im Vorjahr (${priorYearDonations} €) übernehmen`] : []),
          '120 € Spenden eintragen',
          '300 € Spenden eintragen',
        ],
      },
    }
  }

  // 4. Homeoffice-Tagespauschale (§ 4 Abs. 5 Nr. 6c EStG): drafts only the days the user stated (K1).
  if (lower.includes('homeoffice') || lower.includes('home-office') || lower.includes('arbeitszimmer') || lower.includes('tagespauschale')) {
    return homeOfficeTurn(message, digest, makeActionId)
  }

  // 5. Fortbildung, Dienstreisen & Verpflegungsmehraufwand (§ 9 Abs. 1 Nr. 4a & Abs. 4a EStG)
  if (
    lower.includes('fortbildung') ||
    lower.includes('kurs') ||
    lower.includes('zertifikat') ||
    lower.includes('konferenz') ||
    lower.includes('dienstreise') ||
    lower.includes('fahrtkosten') ||
    lower.includes('übernachtung') ||
    lower.includes('8 std')
  ) {
    const hasDetails =
      lower.includes('8 std') ||
      lower.includes('übernachtung') ||
      lower.includes('online-kurs') ||
      extractFirstEuroAmount(message) !== null

    if (hasDetails) {
      // With an amount the draft records what the training cost; without one it only notes that
      // there was a training, and promises no effect it cannot calculate (#476).
      const statedCosts = extractFirstEuroAmount(message)
      const trainingField = statedCosts !== null ? 'fortbildung-kosten' : 'fortbildung'
      const trainingValue = statedCosts !== null ? String(statedCosts) : 'Ja'
      const sim = simulateAdvisorFieldDelta(digest, 'interview', trainingField, trainingValue)
      return {
        replyText: `Ausgezeichnet. Bei einer beruflichen Fortbildung zählen neben der Kursgebühr nach [estg-9-1-4a] jeder gefahrene Kilometer (0,30 € für Hin- **und** Rückfahrt) sowie nach [estg-9-4a] die Verpflegungspauschalen (14 € ab > 8 Std. Abwesenheit bzw. 28 € bei vollen 24-Stunden-Tagen). Ich habe die Fortbildungskosten für deine Werbungskosten vorbereitet:`,
        meta: {
          sources: ['estg-9-1-4a', 'estg-9-4a'],
          action: {
            actionId: makeActionId(),
            status: 'pending',
            screen: 'interview',
            field: trainingField,
            instance: null,
            ...(statedCosts !== null ? { companionFields: { fortbildung: 'Ja' } } : {}),
            label: statedCosts !== null ? 'Fortbildungskosten' : 'Berufliche Fortbildung vermerken',
            previousValue: statedCosts !== null ? sim.previousValue : digest.catalogExpenses.hasTraining ? 'Ja' : 'Nein',
            expectedPreviousValue: sim.previousValue,
            newValue: trainingValue,
            ...simulatedDraftEffect(sim),
            reason: 'Berücksichtigung von Kursgebühren, Reisekosten (§ 9 Abs. 1 Nr. 4a EStG) und Verpflegungsmehraufwand (§ 9 Abs. 4a EStG).',
            sourceId: 'estg-9-1-4a',
            paragraph: ADVISOR_LEGAL_SOURCES['estg-9-1-4a'].paragraph,
          },
        },
      }
    }

    return {
      replyText: `Bevor ich die Fortbildung durchrechne, brauche ich wie in der Kanzlei kurz zwei Eckdaten: Bei Fortbildungen sind nach [estg-9-1-4a] Hin- und Rückfahrt (0,30 €/km) und nach [estg-9-4a] Verpflegungspauschalen (14 € ab 8 Std. / 28 € bei Übernachtung) absetzbar, sofern der Arbeitgeber sie nicht steuerfrei erstattet hat. Wie lief deine Fortbildung ab?`,
      meta: {
        sources: ['estg-9-1-4a', 'estg-9-4a'],
        choices: [
          'Mehr als 8 Std. unterwegs (ohne Übernachtung)',
          'Mit Übernachtung, selbst bezahlt',
          'Online-Kurs von zu Hause (350 €)',
        ],
      },
    }
  }

  // 6. Arbeitsmittel, Laptop, Hardware, Berufskleidung (§ 9 Abs. 1 Nr. 6 EStG)
  if (
    lower.includes('laptop') ||
    lower.includes('monitor') ||
    lower.includes('computer') ||
    lower.includes('hardware') ||
    lower.includes('arbeitsmittel') ||
    lower.includes('berufskleidung') ||
    lower.includes('werkzeug') ||
    lower.includes('rein beruflich') ||
    lower.includes('hälftig beruflich')
  ) {
    const hasUsageShare =
      lower.includes('rein beruflich') ||
      lower.includes('hälftig beruflich') ||
      lower.includes('100 %') ||
      lower.includes('90 %') ||
      lower.includes('50 %') ||
      lower.includes('fachliteratur')

    if (hasUsageShare) {
      const sim = simulateAdvisorFieldDelta(digest, 'interview', 'fortbildung', 'Ja')
      return {
        replyText: `Nach [estg-9-1-6] (und dem BMF-Schreiben zur 1-jährigen Nutzungsdauer für Computerhardware und Software) kannst du den beruflichen Nutzungsanteil sofort im Anschaffungsjahr voll als Werbungskosten abziehen. Zusammen mit deinen übrigen Werbungskosten zählt jeder Euro über dem Arbeitnehmer-Pauschbetrag von 1.230 € ([estg-9-1]).`,
        meta: {
          sources: ['estg-9-1-6', 'estg-9-1'],
          action: {
            actionId: makeActionId(),
            status: 'pending',
            screen: 'interview',
            field: 'fortbildung',
            instance: null,
            label: 'Berufliche Arbeitsmittel & Fortbildung in Anlage N berücksichtigen',
            previousValue: digest.catalogExpenses.hasTraining ? 'Ja' : 'Nein',
            expectedPreviousValue: sim.previousValue,
            newValue: 'Ja',
            ...simulatedDraftEffect(sim),
            reason: 'Sofortabschreibung beruflicher Arbeitsmittel nach § 9 Abs. 1 Satz 3 Nr. 6 EStG.',
            sourceId: 'estg-9-1-6',
            paragraph: ADVISOR_LEGAL_SOURCES['estg-9-1-6'].paragraph,
          },
        },
      }
    }

    return {
      replyText: `Computerhardware, Software und Arbeitsmittel bis 800 € netto (952 € brutto) kannst du nach [estg-9-1-6] im Kaufjahr sofort absetzen — entscheidend für das Finanzamt ist der **berufliche Nutzungsanteil**. Wie nutzt du die Anschaffung?`,
      meta: {
        sources: ['estg-9-1-6'],
        choices: [
          'Rein beruflich (90–100 %), ca. 1.200 €',
          'Hälftig beruflich/privat (50 %), ca. 1.000 €',
          'Fachliteratur & Arbeitsmittel (250 €)',
        ],
      },
    }
  }

  // 7. Beruflicher Umzug (§ 9 Abs. 1 EStG)
  const relocationAmount = lower.includes('umzug') ? extractAmountNear(message, /umzug|umgezogen/i) : null
  if (relocationAmount !== null) {
    const amount = relocationAmount
    const sim = simulateAdvisorFieldDelta(digest, 'interview', 'umzug-kosten', String(amount))
    return {
      replyText: `Ein beruflich veranlasster Umzug (z. B. Jobwechsel oder Verkürzung des täglichen Arbeitswegs um mindestens eine Stunde) ist nach [estg-9-1] in voller Höhe als Werbungskosten absetzbar. Ich habe den Ansatz über ${amount} € vorbereitet:`,
      meta: {
        sources: ['estg-9-1'],
        action: {
          actionId: makeActionId(),
          status: 'pending',
          screen: 'interview',
          field: 'umzug-kosten',
          instance: null,
          companionFields: { umzug: 'Ja' },
          label: 'Berufliche Umzugskosten (Anlage N)',
          previousValue: sim.previousValue ? `${sim.previousValue} €` : '0 €',
          expectedPreviousValue: sim.previousValue,
          newValue: String(amount),
          ...simulatedDraftEffect(sim),
          reason: 'Werbungskostenabzug für beruflich veranlasste Umzugskosten (§ 9 Abs. 1 EStG).',
          sourceId: 'estg-9-1',
          paragraph: ADVISOR_LEGAL_SOURCES['estg-9-1'].paragraph,
        },
      },
    }
  }

  // 8. Pendlerpauschale / Arbeitsweg (§ 9 Abs. 1 EStG)
  if (lower.includes('arbeitsweg') || lower.includes('pendler') || lower.includes('kilometer') || lower.includes('entfernung')) {
    const km = extractKilometers(message) ?? extractFirstEuroAmount(message)
    if (km !== null && km <= 999) {
      const sim = simulateAdvisorFieldDelta(digest, 'interview', 'weg', String(km))
      return {
        replyText: `Für deinen einfachen Arbeitsweg gelten nach [estg-9-1] 0,30 € für die ersten 20 km und **0,38 € ab dem 21. Entfernungskilometer**. Ich habe ${km} km einfachen Arbeitsweg für dich durchgerechnet:`,
        meta: {
          sources: ['estg-9-1'],
          action: {
            actionId: makeActionId(),
            status: 'pending',
            screen: 'interview',
            field: 'weg',
            instance: null,
            label: 'Einfacher Arbeitsweg (Entfernungspauschale)',
            previousValue: sim.previousValue ? `${sim.previousValue} km` : 'Nicht erfasst',
            expectedPreviousValue: sim.previousValue,
            newValue: String(km),
            ...simulatedDraftEffect(sim),
            reason: 'Entfernungspauschale (0,30 € bis 20 km, 0,38 € ab dem 21. km) nach § 9 Abs. 1 EStG.',
            sourceId: 'estg-9-1',
            paragraph: ADVISOR_LEGAL_SOURCES['estg-9-1'].paragraph,
          },
        },
      }
    }
  }

  // 9. Schweizer Grenzgänger (CH-Lohnausweis / Anlage N-Gre)
  if (
    lower.includes('schweiz') ||
    lower.includes('grenzgänger') ||
    lower.includes('lohnausweis') ||
    lower.includes('krankentaggeld') ||
    lower.includes('krankenkasse') ||
    activeScreen === 'chLohnausweis'
  ) {
    const chfAmount = extractAmountNear(message, /krankenkasse|krankentaggeld|krankenversicherung/i)
    if (chfAmount !== null) {
      const sim = simulateAdvisorFieldDelta(digest, 'chLohnausweis', 'krankenkasseChf', String(chfAmount))
      return {
        replyText: `Bei Schweizer Grenzgängern wird die Schweizer Quellensteuer (bis 4,5 %) auf die deutsche Einkommensteuer angerechnet, und deine selbst gezahlte Kranken- sowie Krankentaggeldversicherung mindern als Vorsorgeaufwendungen dein zu versteuerndes Einkommen. Hier ist der vorbereitete Eintrag für deine Krankenversicherung (${chfAmount} CHF):`,
        meta: {
          sources: ['estg-9-1'],
          action: {
            actionId: makeActionId(),
            status: 'pending',
            screen: 'chLohnausweis',
            field: 'krankenkasseChf',
            instance: null,
            label: 'Schweizer Krankenversicherung (CHF)',
            previousValue: sim.previousValue ? `${sim.previousValue} CHF` : 'Nicht erfasst',
            expectedPreviousValue: sim.previousValue,
            newValue: String(chfAmount),
            ...simulatedDraftEffect(sim),
            reason: 'Berücksichtigung der Basis-Krankenversicherung für Grenzgänger in der Anlage Vorsorgeaufwand / N-Gre.',
            sourceId: 'estg-9-1',
            paragraph: ADVISOR_LEGAL_SOURCES['estg-9-1'].paragraph,
          },
        },
      }
    }

    return {
      replyText: `Für deinen Schweizer Lohnausweis und die Anlage N-Gre achte ich besonders auf drei Hebel: die Anrechnung der max. 4,5 % CH-Quellensteuer, die Herausrechnung steuerfreier Familienzulagen und den Abzug deiner Schweizer Kranken- und Krankentaggeldversicherung ([estg-9-1]). Welchen Posten wollen wir uns ansehen?`,
      meta: {
        sources: ['estg-9-1'],
        choices: [
          'Krankenkasse (z. B. 4.200 CHF) eintragen',
          'Homeoffice-Pauschale prüfen',
          'Kanzlei-Endprüfung starten',
        ],
      },
    }
  }

  // 10. Kinder & Kinderbetreuung (§ 10 Abs. 1 Nr. 5 EStG)
  if (lower.includes('kind') || lower.includes('kita') || lower.includes('betreuung') || activeScreen === 'kind') {
    return {
      replyText: `Für jedes erfasste Kind prüft das Finanzamt automatisch die Günstigerprüfung zwischen gezahltem Kindergeld und den Kinderfreibeträgen. Zusätzlich sind Kinderbetreuungskosten (Kita, Tagesmutter, Hort bis 14 Jahre) nach [estg-10-1-5] zu 80 % (bis 4.800 € je Kind) als Sonderausgaben abziehbar, sofern du per Überweisung gezahlt hast.`,
      meta: {
        sources: ['estg-10-1-5'],
        choices: [
          'Homeoffice-Pauschale prüfen',
          'Spenden aus dem Vorjahr prüfen',
          'Kanzlei-Endprüfung starten',
        ],
      },
    }
  }

  // 11. Default contextual advisor response
  return {
    replyText: `Ich habe deine Akte ${digest.taxYear} im Blick. Sag mir einfach, welche Ausgaben du hattest — zum Beispiel Homeoffice-Tage ([estg-4-5-6c]), Fortbildung und Dienstreisen ([estg-9-1-4a]), Arbeitsmittel wie Laptop oder Fachliteratur ([estg-9-1-6]) oder Spenden ([estg-10b]). Ich rechne dir vorab die genaue Steuerwirkung aus, bevor wir etwas eintragen.`,
    meta: {
      sources: ['estg-4-5-6c', 'estg-9-1-6', 'estg-10b'],
      choices: [
        'Homeoffice-Pauschale (6 €/Tag) prüfen',
        'Fortbildung & Reisekosten klären',
        'Kanzlei-Endprüfung starten',
      ],
    },
  }
}

/**
 * How long one chat message to the owl may be, in characters. One constant for the API validation,
 * the OpenAPI description and the composer, so the app can say why a message is refused before it is sent.
 */
export const ADVISOR_MESSAGE_MAX_CHARS = 8000
