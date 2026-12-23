import { displayMeta, type StoredMeta, type StoredDraft } from '../common/draft-money.js'
// Pure helpers and types the parts of the owl service share: mapping records to what the API
// returns, and the small rules about titles, search and context. No state, no dependencies on the
// service itself.
import {
  PERSON_B_HANDLE,
  replaceNamesWith,
  advisorContextUsage,
  isAiWritableField,
  scrubUserMessagePii,
  type AdvisorActionProposal,
  type AdvisorHistoryEntry,
  type AdvisorMessageMeta,
  type AdvisorChatMessageView,
  type AdvisorPlanStep,
  type AdvisorOpeningStage,
  type CaseDigest,
  summaryCut,
  type AdvisorHistorySource,
  ADVISOR_MODEL_PROVIDERS,
  type AdvisorModelProvider,
  PRODUCT_LIMITS,
} from '@steuereule/core'
import { hasUnreadAnswer, type AdvisorChatMessageRecord, type AdvisorConversationRecord, type AdvisorNoteRecord } from './advisor.repository.js'
import type { AdvisorChatMessageDto } from '../common/dto/advisor-chat-message.dto.js'
import type { AdvisorContextDto, AdvisorConversationDto, AdvisorProjectDto } from './dto/advisor-conversation.dto.js'
import type { AdvisorNoteDto } from './dto/advisor-notes.dto.js'
import type { SendAdvisorMessageDto } from './dto/advisor-message.dto.js'

export interface ResolvedDraft {
  readonly messageRecord: AdvisorChatMessageRecord
  readonly action: StoredDraft
  /** The field key the draft writes (screen, instance, field), the same for A and B. */
  readonly key: string
  /** Whose data the draft writes: the user, or Person B's record that A keeps (ADR-0073). */
  readonly dataUserId: string
}

export function parseNum(raw: string | null | undefined): number | null {
  if (!raw || !/^-?\d+(?:\.\d+)?$/.test(raw)) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

/** Strips the server-internal undo snapshot; the client never needs prior provenance rows. */
export function toPublicAction<T extends AdvisorActionProposal | StoredDraft>(action: T): T {
  if (action.undoSnapshot === undefined && action.countedItems === undefined && action.receiptMark === undefined) return action
  const { undoSnapshot: _internal, countedItems: _items, receiptMark: _mark, ...rest } = action
  return rest as T
}

export function toPublicMeta(meta: StoredMeta): StoredMeta
export function toPublicMeta(meta: AdvisorMessageMeta): AdvisorMessageMeta
export function toPublicMeta(meta: StoredMeta | AdvisorMessageMeta) {
  const { engine: _internal, printoutGapsAsked: _asked, ...rest } = meta
  return {
    ...rest,
    ...(rest.action ? { action: toPublicAction(rest.action) } : {}),
    ...(rest.actions ? { actions: rest.actions.map((a) => toPublicAction(a)) } : {}),
    ...(rest.twoPaths
      ? {
          twoPaths: {
            ...rest.twoPaths,
            safePath: toPublicAction(rest.twoPaths.safePath),
            maxPath: toPublicAction(rest.twoPaths.maxPath),
          },
        }
      : {}),
  }
}

/** The replayable event stream retains its installed wire representation. */
export function streamMessageView(message: AdvisorChatMessageDto): AdvisorChatMessageView {
  return { ...message, meta: message.meta ? displayMeta(message.meta) : null }
}

export function toMessageDto(record: AdvisorChatMessageRecord): AdvisorChatMessageDto {
  return {
    id: record.id,
    role: record.role,
    content: record.content,
    meta: record.meta ? toPublicMeta(record.meta) : null,
    createdAt: record.createdAt.toISOString(),
    status: record.status,
    ...(record.reasoning !== null ? { reasoning: record.reasoning } : {}),
    feedback: record.feedback,
    ...(record.runId !== null ? { runId: record.runId } : {}),
    ...(record.role === 'assistant' && record.status !== 'streaming' && record.usage ? { durationMs: record.usage.durationMs } : {}),
  }
}

export interface OpeningContext {
  readonly digest: CaseDigest
  readonly stage: AdvisorOpeningStage
  readonly fingerprint: string
}

/** A turn after its checks: both messages exist, the model has not been called yet. */
export interface PreparedAdvisorTurn {
  readonly runId: string
  readonly userMessage: AdvisorChatMessageRecord
  readonly assistantMessageId: string
  readonly scrubbedUserText: string
  readonly history: readonly AdvisorHistoryEntry[]
  readonly dto: SendAdvisorMessageDto
  readonly conversationId: string
  /** The chat model picked for the conversation (ADR-0096); absent = the standard model. */
  readonly chatChoice?: { readonly provider: AdvisorModelProvider; readonly model: string } | undefined
  /** The context of the conversation is full: its older part is summarised before the model is asked. */
  readonly needsSummary: boolean
  /**
   * The app wrote the message itself (an opening, a tapped choice of the last answer): the topic
   * guard does not check it (ADR-0069 §Themengrenze).
   */
  readonly fromApp: boolean
  /** The user consented to personal data for the owl (ADR-0091): nothing was masked. */
  readonly personalDataConsent?: boolean | undefined
  /** Without that consent, the message carried personal data that was masked: the answer offers the consent card. */
  readonly maskedPersonalData?: boolean | undefined
  /** The previous answer of this conversation: whether its drafts were taken over and which printout gaps it asked (ADR-0091, Nachtrag). */
  readonly pendingSwissEmployment?: boolean
  readonly previousAnswer?: { readonly draftsApplied: boolean; readonly printoutGapsAsked?: readonly string[] | undefined } | undefined
  /** The conversation's newest plan, from the newest answer that kept one; its open steps carry over. */
  readonly previousPlan?: readonly AdvisorPlanStep[] | undefined
  /** Set when the owl opens this conversation itself (ADR-0067 §11). */
  readonly opening?: { readonly marker: NonNullable<AdvisorMessageMeta['opening']>; readonly context: OpeningContext } | undefined
}

/** Said when an answer broke off on the server: by the turn itself, and by the run when the turn threw. */
export const TURN_FAILED_MESSAGE = 'Die Antwort der Eule ist unterwegs abgebrochen. Bitte versuche es erneut.'

/** More conversations in one year than anyone can keep apart are a list nobody reads. */
/** An answer older than this that is still `streaming` is an orphan, not a running answer: it must not block its conversation. */
export const ANSWERING_WINDOW_MS = 5 * 60_000

export const MAX_CONVERSATIONS_PER_YEAR = PRODUCT_LIMITS.advisorConversationsPerYear

export const TITLE_MAX_LENGTH = 60

/** What `scrubUserMessagePii` puts in place of a name, an id or a contact. */
const MASKING_PLACEHOLDER = /\[(?:[A-ZÄÖÜ]+-)+GESCHÜTZT\]|\[MANDANT\]/gu

/** A conversation title from free text: one line, cut at a word where possible. */
export function titleFrom(text: string): string | null {
  // The first question is stored masked while the consent is missing; its stand-ins („[MANDANT]“) are
  // the app's own words and read as an ellipsis in a title.
  const oneLine = text
    .replace(MASKING_PLACEHOLDER, '…')
    .replace(/…(?:\s*…)+/g, '…')
    .replace(/\s+/g, ' ')
    .trim()
  if (oneLine === '') return null
  if (oneLine.length <= TITLE_MAX_LENGTH) return oneLine
  const cut = oneLine.slice(0, TITLE_MAX_LENGTH)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > TITLE_MAX_LENGTH / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

/** The messages the model still reads verbatim: everything after the summarised part. */
export function liveMessages(conversation: AdvisorConversationRecord, records: readonly AdvisorChatMessageRecord[]): AdvisorChatMessageRecord[] {
  const until = conversation.summaryUntil
  return until === null ? [...records] : records.filter((record) => record.createdAt.getTime() > until.getTime())
}

/**
 * The history as the model may read it: the spouse is „Person B“ (the handle the owl drafts for) and
 * every other known name a stand-in. Masking the spouse as „[MANDANT]“ made the owl write that word back.
 */
export function historySources(
  records: readonly AdvisorChatMessageRecord[],
  knownNames: readonly string[],
  spouseNames: readonly string[] = [],
  /** With the consent to personal data the history goes as written (ADR-0091); without it, masked again on every read. */
  personalDataConsent = false,
): AdvisorHistorySource[] {
  const masked = (text: string): string => scrubUserMessagePii(replaceNamesWith(text, spouseNames, PERSON_B_HANDLE), [...knownNames])
  return records.map((msg) => ({
    role: msg.role,
    content: personalDataConsent ? msg.content : masked(msg.content),
    meta: msg.meta === null ? null : personalDataConsent ? displayMeta(msg.meta) : maskedDrafts(displayMeta(msg.meta), masked),
    status: msg.status,
  }))
}

/** What stands for the value of a personal field in the history while the consent is missing. */
export const PROTECTED_DRAFT_VALUE = '[GESCHÜTZT]'

/** A field the owl writes only with the consent to personal data: its value is personal whatever it reads like. */
function isPersonalField(screen: string, field: string): boolean {
  return !isAiWritableField(screen, field, false) && isAiWritableField(screen, field, true)
}

/**
 * The drafts of an answer as the model may read them without the consent (ADR-0091). The history names every
 * draft with its label and value, so a draft made while the consent stood would carry a name, a birthdate or
 * an address to the model after the consent was withdrawn. The value of a personal field is replaced as a
 * whole (a birthdate or a religion key matches no pattern); every other label and value is masked like text.
 */
function maskedDrafts(meta: AdvisorMessageMeta | null, masked: (text: string) => string): AdvisorMessageMeta | null {
  if (meta === null || (!meta.action && !meta.actions && !meta.twoPaths)) return meta
  const draft = <Draft extends AdvisorActionProposal>(action: Draft): Draft => ({
    ...action,
    label: masked(action.label),
    newValue: isPersonalField(action.screen, action.field) ? PROTECTED_DRAFT_VALUE : masked(action.newValue),
  })
  return {
    ...meta,
    ...(meta.action ? { action: draft(meta.action) } : {}),
    ...(meta.actions ? { actions: meta.actions.map(draft) } : {}),
    ...(meta.twoPaths ? { twoPaths: { ...meta.twoPaths, safePath: draft(meta.twoPaths.safePath), maxPath: draft(meta.twoPaths.maxPath) } } : {}),
  }
}

export function contextOf(conversation: AdvisorConversationRecord, records: readonly AdvisorChatMessageRecord[], knownNames: readonly string[]): AdvisorContextDto {
  const live = liveMessages(conversation, records)
  const sources = historySources(live, knownNames)
  const covered = records.filter((record) => !live.includes(record))
  return {
    ...advisorContextUsage(sources, conversation.summary),
    ...(conversation.summary ? { summary: conversation.summary } : {}),
    ...(covered.length > 0 ? { summarizedUntilMessageId: covered[covered.length - 1]!.id } : {}),
    canSummarize: summaryCut(sources) > 0,
  }
}

export const SEARCH_MIN_CHARS = 2

export const SEARCH_MAX_HITS = 30

export const SNIPPET_CONTEXT_CHARS = 60

/** Case and accents do not matter to a search: „Küchentisch“ is found by „kuchentisch“. The length stays the same. */
export function searchKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[äáàâ]/g, 'a')
    .replace(/[öóòô]/g, 'o')
    .replace(/[üúùû]/g, 'u')
    .replace(/[éèê]/g, 'e')
    .replace(/\s/g, ' ')
    .trim()
}

/** The passage around a hit, on one line, with an ellipsis where text was cut. */
export function snippetAround(text: string, at: number, length: number): string {
  const offset = text.length - text.trimStart().length
  const start = Math.max(0, at + offset - SNIPPET_CONTEXT_CHARS)
  const end = Math.min(text.length, at + offset + length + SNIPPET_CONTEXT_CHARS)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`
}

export function toNoteDto(note: AdvisorNoteRecord): AdvisorNoteDto {
  return { id: note.id, text: note.text, author: note.author, updatedAt: note.updatedAt.toISOString() }
}

/** The tax years as projects: every year that has conversations, and always the one that is open, newest first. */
export function projectsOf(openYear: number, conversations: readonly AdvisorConversationRecord[], answering: ReadonlySet<string>): AdvisorProjectDto[] {
  const years = [...new Set([openYear, ...conversations.map((c) => c.taxYear)])].sort((a, b) => b - a)
  return years.map((taxYear) => ({ taxYear, conversations: conversations.filter((c) => c.taxYear === taxYear).map((c) => toConversationDto(c, answering.has(c.id))) }))
}

export function toConversationDto(conversation: AdvisorConversationRecord, answering = false): AdvisorConversationDto {
  return {
    id: conversation.id,
    title: conversation.title,
    answering,
    createdAt: conversation.createdAt.toISOString(),
    lastUsedAt: conversation.lastUsedAt.toISOString(),
    chatModel: parseChatModel(conversation.chatModel),
    unread: hasUnreadAnswer(conversation),
  }
}

/** „provider:model“ as stored for a conversation (ADR-0096); null for the standard model or anything unreadable. */
export function parseChatModel(stored: string | null): { readonly provider: AdvisorModelProvider; readonly model: string } | null {
  if (stored === null) return null
  const at = stored.indexOf(':')
  const provider = stored.slice(0, at)
  const model = stored.slice(at + 1)
  return at > 0 && model !== '' && (ADVISOR_MODEL_PROVIDERS as readonly string[]).includes(provider) ? { provider: provider as AdvisorModelProvider, model } : null
}

// Review the actual live draft, never text copied from an older conversation.
export function pendingSwissEmployment(meta: StoredMeta | null | undefined): boolean {
  if (!meta || meta.twoPaths) return false
  const actions = meta.action ? [meta.action] : meta.actions ?? []
  const fields = new Map<string, unknown>()
  for (const draft of actions) {
    if (draft.screen !== 'interview' || draft.status !== 'pending' || draft.person === 'B') return false
    for (const [field, value] of [[draft.field, draft.newValue] as const, ...Object.entries(draft.companionFields ?? {})]) {
      if (fields.has(field) && fields.get(field) !== value) return false
      fields.set(field, value)
    }
  }
  return fields.size === 2 && fields.get('job') === 'Angestellt' && fields.get('ausland') === 'Ja, in die Schweiz'
}
