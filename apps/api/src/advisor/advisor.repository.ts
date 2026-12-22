import { formatEuroCents, euroFromCents, formatEur, majorText } from '@steuereule/core'
import type { StoredDraft, StoredMeta } from '../common/draft-money.js'
import { randomUUID } from 'node:crypto'
import type { AdvisorDepth, AdvisorMessageFeedback, AdvisorMessageStatus, AdvisorTurnTimings, AdvisorTurnUsage, InterviewProgress } from '@steuereule/core'
import type { ReceiptDraftRecord } from '../receipt/document-staging.port.js'

export const ADVISOR_REPOSITORY = Symbol('ADVISOR_REPOSITORY')

/** What a turn cost and how long it took (#476). Carries no message content. */
export interface AdvisorMessageUsage extends Partial<AdvisorTurnUsage>, Partial<AdvisorTurnTimings> {
  readonly traceId: string
  /** Which model answered and how deep it thought (ADR-0096): what the cost factors are measured from. */
  readonly provider?: string | undefined
  readonly model?: string | undefined
  readonly depth?: AdvisorDepth | undefined
  /** Milliseconds from the start of the turn to the first answer token; null if none arrived. */
  readonly firstTokenMs: number | null
  readonly durationMs: number
}

/** One conversation with the owl inside the project of a tax year (#481). */
export interface AdvisorConversationRecord {
  readonly id: string
  readonly userId: string
  readonly taxYear: number
  /** Null until the first question has been asked. */
  readonly title: string | null
  readonly createdAt: Date
  readonly lastUsedAt: Date
  /** What the conversation said up to `summaryUntil`; the model reads this instead of those messages. */
  readonly summary: string | null
  readonly summaryUntil: Date | null
  /** The chat model the user picked for this conversation as „provider:model“ (ADR-0096); null = the operator's. */
  readonly chatModel: string | null
  /** When the owl last finished an answer here; null before the first one. */
  readonly answeredAt: Date | null
  /** When the user last had the conversation open; null if never since an answer was tracked. */
  readonly readAt: Date | null
}

/** An answer finished after the user last looked at the conversation. */
export function hasUnreadAnswer(conversation: Pick<AdvisorConversationRecord, 'answeredAt' | 'readAt'>): boolean {
  if (conversation.answeredAt === null) return false
  return conversation.readAt === null || conversation.answeredAt.getTime() > conversation.readAt.getTime()
}

export type AdvisorNoteAuthor = 'owl' | 'user'

/** A project note of one tax year (#481). */
export interface AdvisorNoteRecord {
  readonly id: string
  readonly userId: string
  readonly taxYear: number
  readonly text: string
  readonly author: AdvisorNoteAuthor
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** What may change on a conversation after it was created. */
export interface AdvisorConversationChange {
  readonly title?: string | null
  readonly lastUsedAt?: Date
  readonly summary?: string | null
  readonly summaryUntil?: Date | null
  readonly chatModel?: string | null
  readonly answeredAt?: Date
  readonly readAt?: Date
}

export interface AdvisorChatMessageRecord {
  readonly id: string
  readonly userId: string
  readonly taxYear: number
  readonly conversationId: string
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly meta: StoredMeta | null
  readonly createdAt: Date
  readonly status: AdvisorMessageStatus
  readonly reasoning: string | null
  readonly runId: string | null
  readonly feedback: AdvisorMessageFeedback | null
  readonly usage: AdvisorMessageUsage | null
}

export interface CreateAdvisorMessageInput {
  readonly userId: string
  readonly taxYear: number
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly meta: StoredMeta | null
  /** Defaults to `complete`. */
  readonly status?: AdvisorMessageStatus | undefined
  readonly runId?: string | undefined
  /** Defaults to the conversation of that year used last (created when there is none). */
  readonly conversationId?: string | undefined
}

/** The final state of an answer that was created as `streaming`. */
export interface FinishAdvisorMessageInput {
  readonly content: string
  readonly meta: StoredMeta | null
  readonly status: Exclude<AdvisorMessageStatus, 'streaming'>
  readonly reasoning: string | null
  readonly usage: AdvisorMessageUsage | null
}

export interface AdvisorSituationRecord {
  readonly text: string
  readonly updatedAt: Date
}

function sourceLabel(action: StoredDraft, receiptId: string): string {
  const part = action.countedItems?.find(item => item.receiptId === receiptId)?.contributionCents
  return part === undefined || part === action.newValue
    ? action.label
    : `Dieser Beleg ${formatEur(euroFromCents(part))} · ${action.label}`
}

/** The drafts of one message that carry a Beleg id. */
export function receiptDraftsOf(taxYear: number, meta: StoredMeta | null, messageId: string): ReceiptDraftRecord[] {
  const actions: StoredDraft[] = [...(meta?.action ? [meta.action] : []), ...(meta?.actions ?? [])]
  return actions.flatMap((action) => {
    if (!action.receiptId) return []
    const sources = new Set([action.receiptId, ...(action.countedItems ?? []).flatMap(item => item.receiptId ?? [])])
    return Array.from(sources, receiptId => ({
      ...(action.status === 'pending' ? { review: {
        choice: action.combination ?? (action.previousValue != null ? 'manual' as const : 'confirm' as const),
        prior: typeof action.previousValue === 'number' ? majorText(action.previousValue) : action.previousValue,
        effect: action.effect === 'computed' ? formatEuroCents(euroFromCents(action.deltaEur)) : null,
        period: action.countedItems?.find(item => item.receiptId === receiptId)?.period ?? null,
      } } : {}),
      messageId,
      receiptId,
      taxYear,
      actionId: action.actionId,
      status: action.status,
      screen: action.screen,
      field: action.field,
      instance: action.instance ?? null,
      person: action.person ?? 'A' as const,
      label: sourceLabel(action, receiptId),
      newValue: typeof action.newValue === 'number' ? majorText(action.newValue) : action.newValue,
    }))
  })
}

export interface AdvisorRepository {
  /**
   * The drafts from the requested year (default all years) that came from a Beleg (ADR-0097): read from the drafts' metadata only,
   * never from the message text, oldest first.
   */
  listReceiptDrafts(userId: string, messageIds?: readonly string[], taxYear?: number): Promise<ReceiptDraftRecord[]>
  /** Every message of the year, across all its conversations: drafts belong to the return. */
  listForUserAndYear(userId: string, taxYear: number): Promise<AdvisorChatMessageRecord[]>
  /** The answers of the year still marked as being written, oldest first: what the orphan check looks at. */
  listStreamingForUserAndYear(userId: string, taxYear: number): Promise<AdvisorChatMessageRecord[]>
  /** The messages of one conversation, oldest first. */
  listForConversation(conversationId: string, userId: string): Promise<AdvisorChatMessageRecord[]>
  /** Most recently used first. */
  listConversations(userId: string, taxYear: number): Promise<AdvisorConversationRecord[]>
  /** The conversations of every tax year, most recently used first: the years are the projects (#503). */
  listAllConversations(userId: string): Promise<AdvisorConversationRecord[]>
  /** The conversations in which an answer is being written right now (started after `since`). */
  answeringConversationIds(userId: string, since: Date): Promise<string[]>
  /** Null when the conversation does not exist or belongs to someone else. */
  findConversation(id: string, userId: string): Promise<AdvisorConversationRecord | null>
  createConversation(userId: string, taxYear: number, title?: string | null): Promise<AdvisorConversationRecord>
  /** The conversation of that year used last; created when the year has none yet. */
  defaultConversation(userId: string, taxYear: number): Promise<AdvisorConversationRecord>
  /** Null when the conversation does not exist or belongs to someone else. */
  updateConversation(id: string, userId: string, change: AdvisorConversationChange): Promise<AdvisorConversationRecord | null>
  /** Deletes the conversation with its messages; returns how many messages went, null when not found. */
  deleteConversation(id: string, userId: string): Promise<number | null>
  /** Empties one conversation and keeps it; returns how many messages went. */
  deleteMessagesOfConversation(id: string, userId: string): Promise<number>
  /** The project notes of a tax year, oldest first. */
  /** The user's own description of the situation; null while nothing was written (#501). */
  findSituation(userId: string): Promise<AdvisorSituationRecord | null>
  saveSituation(userId: string, text: string): Promise<AdvisorSituationRecord>
  listNotes(userId: string, taxYear: number): Promise<AdvisorNoteRecord[]>
  /** Where the Berater-Interview stands for the year; empty while nothing is settled. */
  findInterview(userId: string, taxYear: number): Promise<InterviewProgress>
  saveInterview(userId: string, taxYear: number, progress: InterviewProgress): Promise<void>
  findNote(id: string, userId: string): Promise<AdvisorNoteRecord | null>
  createNote(userId: string, taxYear: number, text: string, author: AdvisorNoteAuthor): Promise<AdvisorNoteRecord>
  /** Null when the note does not exist or belongs to someone else. */
  updateNote(id: string, userId: string, text: string, author: AdvisorNoteAuthor): Promise<AdvisorNoteRecord | null>
  /** False when the note does not exist or belongs to someone else. */
  deleteNote(id: string, userId: string): Promise<boolean>
  countUserMessagesSince(userId: string, since: Date): Promise<number>
  /** Token and timing records of the latest answers of all users, newest first: no content, no user (ADR-0096). */
  recentUsage(limit: number): Promise<AdvisorMessageUsage[]>
  createMessage(input: CreateAdvisorMessageInput): Promise<AdvisorChatMessageRecord>
  findMessageByActionId(userId: string, taxYear: number, actionId: string): Promise<AdvisorChatMessageRecord | null>
  updateMessageMeta(id: string, userId: string, meta: StoredMeta): Promise<AdvisorChatMessageRecord>
  /** Null when the message does not exist or belongs to someone else. */
  findMessage(id: string, userId: string): Promise<AdvisorChatMessageRecord | null>
  finishMessage(id: string, userId: string, input: FinishAdvisorMessageInput): Promise<AdvisorChatMessageRecord>
  /** Null when the message does not exist or belongs to someone else. */
  setFeedback(id: string, userId: string, feedback: AdvisorMessageFeedback | null): Promise<AdvisorChatMessageRecord | null>
  /** Deletes every conversation of one tax year; returns how many messages went. */
  deleteForUserAndYear(userId: string, taxYear: number): Promise<number>
}

export function matchesActionId(meta: StoredMeta | null, actionId: string): boolean {
  if (!meta) return false
  if (meta.action?.actionId === actionId) return true
  if (meta.actions?.some((a) => a.actionId === actionId)) return true
  if (meta.twoPaths?.safePath.actionId === actionId) return true
  if (meta.twoPaths?.maxPath.actionId === actionId) return true
  return false
}

export class InMemoryAdvisorRepository implements AdvisorRepository {
  private rows: AdvisorChatMessageRecord[] = []
  private conversations: AdvisorConversationRecord[] = []
  /** Keeps "used last" stable for conversations touched within the same millisecond. */
  private clock = 0

  private now(): Date {
    this.clock = Math.max(this.clock + 1, Date.now())
    return new Date(this.clock)
  }

  async listForConversation(conversationId: string, userId: string): Promise<AdvisorChatMessageRecord[]> {
    return this.rows
      .filter((r) => r.conversationId === conversationId && r.userId === userId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  }

  async listAllConversations(userId: string): Promise<AdvisorConversationRecord[]> {
    return this.conversations.filter((c) => c.userId === userId).sort((a, b) => b.lastUsedAt.getTime() - a.lastUsedAt.getTime())
  }

  async answeringConversationIds(userId: string, since: Date): Promise<string[]> {
    return [...new Set(this.rows.filter((r) => r.userId === userId && r.status === 'streaming' && r.createdAt >= since).map((r) => r.conversationId))]
  }

  async listConversations(userId: string, taxYear: number): Promise<AdvisorConversationRecord[]> {
    return this.conversations
      .filter((c) => c.userId === userId && c.taxYear === taxYear)
      .sort((a, b) => b.lastUsedAt.getTime() - a.lastUsedAt.getTime())
  }

  async findConversation(id: string, userId: string): Promise<AdvisorConversationRecord | null> {
    return this.conversations.find((c) => c.id === id && c.userId === userId) ?? null
  }

  async createConversation(userId: string, taxYear: number, title: string | null = null): Promise<AdvisorConversationRecord> {
    const at = this.now()
    const conversation: AdvisorConversationRecord = { id: randomUUID(), userId, taxYear, title, createdAt: at, lastUsedAt: at, summary: null, summaryUntil: null, chatModel: null, answeredAt: null, readAt: null }
    this.conversations.push(conversation)
    return conversation
  }

  async defaultConversation(userId: string, taxYear: number): Promise<AdvisorConversationRecord> {
    return (await this.listConversations(userId, taxYear))[0] ?? this.createConversation(userId, taxYear)
  }

  async updateConversation(id: string, userId: string, change: AdvisorConversationChange): Promise<AdvisorConversationRecord | null> {
    const index = this.conversations.findIndex((c) => c.id === id && c.userId === userId)
    if (index === -1) return null
    // Two touches within one millisecond still need an order; the in-memory clock never repeats.
    const updated = {
      ...this.conversations[index]!,
      ...change,
      ...(change.lastUsedAt ? { lastUsedAt: this.now() } : {}),
      ...(change.answeredAt ? { answeredAt: this.now() } : {}),
      ...(change.readAt ? { readAt: this.now() } : {}),
    }
    this.conversations[index] = updated
    return updated
  }

  async deleteConversation(id: string, userId: string): Promise<number | null> {
    if (!(await this.findConversation(id, userId))) return null
    const deleted = await this.deleteMessagesOfConversation(id, userId)
    this.conversations = this.conversations.filter((c) => c.id !== id)
    return deleted
  }

  private situations = new Map<string, AdvisorSituationRecord>()
  private interviews = new Map<string, InterviewProgress>()

  async findInterview(userId: string, taxYear: number): Promise<InterviewProgress> {
    return this.interviews.get(`${userId}:${taxYear}`) ?? {}
  }

  async saveInterview(userId: string, taxYear: number, progress: InterviewProgress): Promise<void> {
    this.interviews.set(`${userId}:${taxYear}`, progress)
  }

  async findSituation(userId: string): Promise<AdvisorSituationRecord | null> {
    return this.situations.get(userId) ?? null
  }

  async saveSituation(userId: string, text: string): Promise<AdvisorSituationRecord> {
    const record = { text, updatedAt: this.now() }
    this.situations.set(userId, record)
    return record
  }

  private notes: AdvisorNoteRecord[] = []

  async listNotes(userId: string, taxYear: number): Promise<AdvisorNoteRecord[]> {
    return this.notes.filter((n) => n.userId === userId && n.taxYear === taxYear).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  }

  async findNote(id: string, userId: string): Promise<AdvisorNoteRecord | null> {
    return this.notes.find((n) => n.id === id && n.userId === userId) ?? null
  }

  async createNote(userId: string, taxYear: number, text: string, author: AdvisorNoteAuthor): Promise<AdvisorNoteRecord> {
    const at = this.now()
    const note: AdvisorNoteRecord = { id: randomUUID(), userId, taxYear, text, author, createdAt: at, updatedAt: at }
    this.notes.push(note)
    return note
  }

  async updateNote(id: string, userId: string, text: string, author: AdvisorNoteAuthor): Promise<AdvisorNoteRecord | null> {
    const index = this.notes.findIndex((n) => n.id === id && n.userId === userId)
    if (index === -1) return null
    const updated = { ...this.notes[index]!, text, author, updatedAt: this.now() }
    this.notes[index] = updated
    return updated
  }

  async deleteNote(id: string, userId: string): Promise<boolean> {
    const before = this.notes.length
    this.notes = this.notes.filter((n) => !(n.id === id && n.userId === userId))
    return this.notes.length < before
  }

  async deleteMessagesOfConversation(id: string, userId: string): Promise<number> {
    const before = this.rows.length
    this.rows = this.rows.filter((r) => !(r.conversationId === id && r.userId === userId))
    return before - this.rows.length
  }

  async listReceiptDrafts(userId: string, messageIds?: readonly string[], taxYear?: number): Promise<ReceiptDraftRecord[]> {
    return this.rows
      .filter((r) => r.userId === userId && r.role === 'assistant' && (taxYear === undefined || r.taxYear === taxYear) && (!messageIds || messageIds.includes(r.id)))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .flatMap((r) => receiptDraftsOf(r.taxYear, r.meta, r.id))
  }

  async listForUserAndYear(userId: string, taxYear: number): Promise<AdvisorChatMessageRecord[]> {
    return this.rows
      .filter((r) => r.userId === userId && r.taxYear === taxYear)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  }

  async listStreamingForUserAndYear(userId: string, taxYear: number): Promise<AdvisorChatMessageRecord[]> {
    return this.rows
      .filter((r) => r.userId === userId && r.taxYear === taxYear && r.status === 'streaming')
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  }

  async recentUsage(limit: number): Promise<AdvisorMessageUsage[]> {
    return [...this.rows]
      .filter((r) => r.role === 'assistant' && r.usage !== null && r.usage !== undefined)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((r) => r.usage as AdvisorMessageUsage)
  }

  async countUserMessagesSince(userId: string, since: Date): Promise<number> {
    return this.rows.filter(
      (r) => r.userId === userId && r.role === 'user' && r.createdAt.getTime() >= since.getTime(),
    ).length
  }

  async createMessage(input: CreateAdvisorMessageInput): Promise<AdvisorChatMessageRecord> {
    const conversationId = input.conversationId ?? (await this.defaultConversation(input.userId, input.taxYear)).id
    const record: AdvisorChatMessageRecord = {
      id: randomUUID(),
      userId: input.userId,
      taxYear: input.taxYear,
      conversationId,
      role: input.role,
      content: input.content,
      meta: input.meta,
      // Never two messages at the same instant: the summary boundary is a point in time.
      createdAt: this.now(),
      status: input.status ?? 'complete',
      reasoning: null,
      runId: input.runId ?? null,
      feedback: null,
      usage: null,
    }
    this.rows.push(record)
    return record
  }

  async findMessageByActionId(
    userId: string,
    taxYear: number,
    actionId: string,
  ): Promise<AdvisorChatMessageRecord | null> {
    const found = this.rows.find(
      (r) => r.userId === userId && r.taxYear === taxYear && matchesActionId(r.meta, actionId),
    )
    return found ?? null
  }

  private patch(id: string, userId: string, change: Partial<AdvisorChatMessageRecord>): AdvisorChatMessageRecord | null {
    const idx = this.rows.findIndex((r) => r.id === id && r.userId === userId)
    if (idx === -1) return null
    const updated: AdvisorChatMessageRecord = { ...this.rows[idx]!, ...change }
    this.rows[idx] = updated
    return updated
  }

  async updateMessageMeta(
    id: string,
    userId: string,
    meta: StoredMeta,
  ): Promise<AdvisorChatMessageRecord> {
    const updated = this.patch(id, userId, { meta })
    if (!updated) throw new Error(`AdvisorChatMessage ${id} not found`)
    return updated
  }

  async findMessage(id: string, userId: string): Promise<AdvisorChatMessageRecord | null> {
    return this.rows.find((r) => r.id === id && r.userId === userId) ?? null
  }

  async finishMessage(id: string, userId: string, input: FinishAdvisorMessageInput): Promise<AdvisorChatMessageRecord> {
    const updated = this.patch(id, userId, { ...input, runId: null })
    if (!updated) throw new Error(`AdvisorChatMessage ${id} not found`)
    return updated
  }

  async setFeedback(id: string, userId: string, feedback: AdvisorMessageFeedback | null): Promise<AdvisorChatMessageRecord | null> {
    return this.patch(id, userId, { feedback })
  }

  async deleteForUserAndYear(userId: string, taxYear: number): Promise<number> {
    const before = this.rows.length
    this.rows = this.rows.filter((r) => !(r.userId === userId && r.taxYear === taxYear))
    this.conversations = this.conversations.filter((c) => !(c.userId === userId && c.taxYear === taxYear))
    return before - this.rows.length
  }
}
