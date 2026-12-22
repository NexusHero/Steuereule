import { readMeta, writeMeta, type StoredMeta } from '../common/draft-money.js'
import { minorStorageEnabled } from '../prisma/tax-money.js'
import { Inject, Injectable } from '@nestjs/common'
import {
  ADVISOR_FEEDBACK_RATINGS,
  ADVISOR_FEEDBACK_REASONS,
  ADVISOR_MESSAGE_STATUSES,
  parseInterviewProgress,
  type InterviewProgress,
  type AdvisorFeedbackRating,
  type AdvisorFeedbackReason,
  type AdvisorMessageFeedback,
  type AdvisorMessageStatus,
} from '@steuereule/core'
import { withSystemDatabaseAccess } from '../common/database-identity.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { ReceiptDraftRecord } from '../receipt/document-staging.port.js'
import {
  matchesActionId,
  receiptDraftsOf,
  type AdvisorChatMessageRecord,
  type AdvisorConversationChange,
  type AdvisorConversationRecord,
  type AdvisorMessageUsage,
  type AdvisorNoteAuthor,
  type AdvisorNoteRecord,
  type AdvisorSituationRecord,
  type AdvisorRepository,
  type CreateAdvisorMessageInput,
  type FinishAdvisorMessageInput,
} from './advisor.repository.js'

function parseJson<T>(json: string | null): T | null {
  if (!json) return null
  try {
    return JSON.parse(json) as T
  } catch {
    return null
  }
}

function loadMeta(json: string | null): StoredMeta | null {
  if (!json) return null
  const tagged = json.startsWith('ad1:')
  const meta = parseJson<unknown>(tagged ? json.slice(4) : json)
  return meta === null ? null : readMeta(meta, tagged)
}

function storeMeta(meta: StoredMeta): string {
  const tagged = minorStorageEnabled()
  const encoded = JSON.stringify(writeMeta(meta, tagged))
  return tagged && encoded !== JSON.stringify(meta) ? 'ad1:' + encoded : encoded
}

function toStatus(raw: string): AdvisorMessageStatus {
  return (ADVISOR_MESSAGE_STATUSES as readonly string[]).includes(raw) ? (raw as AdvisorMessageStatus) : 'complete'
}

function toFeedback(rating: string | null, reason: string | null): AdvisorMessageFeedback | null {
  if (!rating || !(ADVISOR_FEEDBACK_RATINGS as readonly string[]).includes(rating)) return null
  const knownReason = reason !== null && (ADVISOR_FEEDBACK_REASONS as readonly string[]).includes(reason)
  return {
    rating: rating as AdvisorFeedbackRating,
    ...(knownReason ? { reason: reason as AdvisorFeedbackReason } : {}),
  }
}

function toRecord(row: {
  id: string
  userId: string
  taxYear: number
  role: string
  content: string
  metaJson: string | null
  createdAt: Date
  status: string
  reasoning: string | null
  runId: string | null
  feedbackRating: string | null
  feedbackReason: string | null
  usageJson: string | null
  conversationId: string | null
}): AdvisorChatMessageRecord {
  return {
    id: row.id,
    userId: row.userId,
    taxYear: row.taxYear,
    // Every message carries a conversation since the migration of #481.
    conversationId: row.conversationId ?? '',
    role: row.role === 'user' ? 'user' : 'assistant',
    content: row.content,
    meta: loadMeta(row.metaJson),
    createdAt: row.createdAt,
    status: toStatus(row.status),
    reasoning: row.reasoning,
    runId: row.runId,
    feedback: toFeedback(row.feedbackRating, row.feedbackReason),
    usage: parseJson<AdvisorMessageUsage>(row.usageJson),
  }
}

function toNote(row: { id: string; userId: string; taxYear: number; text: string; author: string; createdAt: Date; updatedAt: Date }): AdvisorNoteRecord {
  return { ...row, author: row.author === 'user' ? 'user' : 'owl' }
}

/** Messages one conversation or year hands back, the newest of them (ADR-0109): a chat lives long, a screen shows the end of it. */
export const MAX_HISTORY_MESSAGES = 2_000

@Injectable()
export class PrismaAdvisorRepository implements AdvisorRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  /** The newest rows of a query ordered newest first, handed back oldest first as every caller reads them. */
  private async newest(query: Promise<Parameters<typeof toRecord>[0][]>): Promise<AdvisorChatMessageRecord[]> {
    const rows = await query
    return rows.map((_, index) => toRecord(rows[rows.length - 1 - index]!))
  }

  async listForUserAndYear(userId: string, taxYear: number): Promise<AdvisorChatMessageRecord[]> {
    return this.newest(this.prisma.advisorChatMessage.findMany({ where: { userId, taxYear }, orderBy: { createdAt: 'desc' }, take: MAX_HISTORY_MESSAGES }))
  }

  async listStreamingForUserAndYear(userId: string, taxYear: number): Promise<AdvisorChatMessageRecord[]> {
    // Rarely more than one row: the orphan check must not decrypt the whole year to find them (OPS-4).
    const rows = await this.prisma.advisorChatMessage.findMany({ where: { userId, taxYear, status: 'streaming' }, orderBy: { createdAt: 'asc' } })
    return rows.map(toRecord)
  }

  async listReceiptDrafts(userId: string, messageIds?: readonly string[], taxYear?: number): Promise<ReceiptDraftRecord[]> {
    // Only the drafts' metadata column of the owl's answers: the message text is never selected.
    const rows = await this.prisma.advisorChatMessage.findMany({
      where: { userId, role: 'assistant', metaJson: { not: null }, ...(taxYear === undefined ? {} : { taxYear }), ...(messageIds ? { id: { in: [...messageIds] } } : {}) },
      orderBy: { createdAt: 'asc' },
      select: { id: true, taxYear: true, metaJson: true },
    })
    return rows.flatMap((row) => receiptDraftsOf(row.taxYear, loadMeta(row.metaJson), row.id))
  }

  async recentUsage(limit: number): Promise<AdvisorMessageUsage[]> {
    // Only the plain usage column (tokens, timings, model): no text, no user id leaves this query. The model
    // profiles are measured over every user's answers, so the query crosses users under its own reason.
    const rows = await withSystemDatabaseAccess('model-usage-stats', () =>
      this.prisma.advisorChatMessage.findMany({
        where: { role: 'assistant', usageJson: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: { usageJson: true },
      }),
    )
    return rows.flatMap((row) => {
      const usage = parseJson<AdvisorMessageUsage>(row.usageJson)
      return usage ? [usage] : []
    })
  }

  async countUserMessagesSince(userId: string, since: Date): Promise<number> {
    return this.prisma.advisorChatMessage.count({
      where: {
        userId,
        role: 'user',
        createdAt: { gte: since },
      },
    })
  }

  async listForConversation(conversationId: string, userId: string): Promise<AdvisorChatMessageRecord[]> {
    return this.newest(this.prisma.advisorChatMessage.findMany({ where: { conversationId, userId }, orderBy: { createdAt: 'desc' }, take: MAX_HISTORY_MESSAGES }))
  }

  async listAllConversations(userId: string): Promise<AdvisorConversationRecord[]> {
    return this.prisma.advisorConversation.findMany({ where: { userId }, orderBy: { lastUsedAt: 'desc' } })
  }

  async answeringConversationIds(userId: string, since: Date): Promise<string[]> {
    const rows = await this.prisma.advisorChatMessage.findMany({ where: { userId, status: 'streaming', createdAt: { gte: since } }, select: { conversationId: true }, distinct: ['conversationId'] })
    return rows.map((row) => row.conversationId).filter((id): id is string => id !== null)
  }

  async listConversations(userId: string, taxYear: number): Promise<AdvisorConversationRecord[]> {
    return this.prisma.advisorConversation.findMany({ where: { userId, taxYear }, orderBy: { lastUsedAt: 'desc' } })
  }

  async findConversation(id: string, userId: string): Promise<AdvisorConversationRecord | null> {
    return this.prisma.advisorConversation.findFirst({ where: { id, userId } })
  }

  async createConversation(userId: string, taxYear: number, title: string | null = null): Promise<AdvisorConversationRecord> {
    return this.prisma.advisorConversation.create({ data: { userId, taxYear, title } })
  }

  async defaultConversation(userId: string, taxYear: number): Promise<AdvisorConversationRecord> {
    const latest = await this.latestConversation(this.prisma, userId, taxYear)
    if (latest) return latest
    // A new user's owl asks for the year's conversation from several requests at once (session, list, the first
    // question). Without a lock each one found none and created its own, and the answer landed in a conversation
    // the screen did not show. The lock per user and year lets one create it; the others wait and read it.
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`advisor-conversation:${userId}:${taxYear}`}, 0))`
      return (await this.latestConversation(tx, userId, taxYear)) ?? tx.advisorConversation.create({ data: { userId, taxYear, title: null } })
    })
  }

  private latestConversation(client: Pick<EncryptedPrismaClient, 'advisorConversation'>, userId: string, taxYear: number): Promise<AdvisorConversationRecord | null> {
    return client.advisorConversation.findFirst({ where: { userId, taxYear }, orderBy: { lastUsedAt: 'desc' } })
  }

  async updateConversation(id: string, userId: string, change: AdvisorConversationChange): Promise<AdvisorConversationRecord | null> {
    const { count } = await this.prisma.advisorConversation.updateMany({ where: { id, userId }, data: change })
    return count === 1 ? this.findConversation(id, userId) : null
  }

  async deleteConversation(id: string, userId: string): Promise<number | null> {
    if (!(await this.findConversation(id, userId))) return null
    const [messages] = await this.prisma.$transaction([
      this.prisma.advisorChatMessage.deleteMany({ where: { conversationId: id, userId } }),
      this.prisma.advisorConversation.deleteMany({ where: { id, userId } }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'berater_gespraech_loeschen' } }),
    ])
    return messages.count
  }

  async findSituation(userId: string): Promise<AdvisorSituationRecord | null> {
    const row = await this.prisma.advisorSituation.findUnique({ where: { userId } })
    return row ? { text: row.text, updatedAt: row.updatedAt } : null
  }

  async saveSituation(userId: string, text: string): Promise<AdvisorSituationRecord> {
    const updatedAt = new Date()
    const [row] = await this.prisma.$transaction([
      this.prisma.advisorSituation.upsert({ where: { userId }, create: { userId, text, updatedAt }, update: { text, updatedAt } }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'berater_situation' } }),
    ])
    return { text: row.text, updatedAt: row.updatedAt }
  }

  async findInterview(userId: string, taxYear: number): Promise<InterviewProgress> {
    const row = await this.prisma.advisorInterview.findUnique({ where: { userId_taxYear: { userId, taxYear } } })
    if (!row) return {}
    try {
      return parseInterviewProgress(JSON.parse(row.progress))
    } catch {
      return {}
    }
  }

  async saveInterview(userId: string, taxYear: number, progress: InterviewProgress): Promise<void> {
    const updatedAt = new Date()
    const text = JSON.stringify(progress)
    await this.prisma.$transaction([
      this.prisma.advisorInterview.upsert({ where: { userId_taxYear: { userId, taxYear } }, create: { userId, taxYear, progress: text, updatedAt }, update: { progress: text, updatedAt } }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'berater_interview' } }),
    ])
  }

  async listNotes(userId: string, taxYear: number): Promise<AdvisorNoteRecord[]> {
    return (await this.prisma.advisorNote.findMany({ where: { userId, taxYear }, orderBy: { createdAt: 'asc' } })).map(toNote)
  }

  async findNote(id: string, userId: string): Promise<AdvisorNoteRecord | null> {
    const row = await this.prisma.advisorNote.findFirst({ where: { id, userId } })
    return row ? toNote(row) : null
  }

  async createNote(userId: string, taxYear: number, text: string, author: AdvisorNoteAuthor): Promise<AdvisorNoteRecord> {
    const [row] = await this.prisma.$transaction([
      this.prisma.advisorNote.create({ data: { userId, taxYear, text, author } }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'berater_notiz' } }),
    ])
    return toNote(row)
  }

  async updateNote(id: string, userId: string, text: string, author: AdvisorNoteAuthor): Promise<AdvisorNoteRecord | null> {
    // The change and its WRITE row in one transaction, as createNote does (H2-11). The callers look the note up first.
    const [{ count }] = await this.prisma.$transaction([
      this.prisma.advisorNote.updateMany({ where: { id, userId }, data: { text, author, updatedAt: new Date() } }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'berater_notiz' } }),
    ])
    return count === 1 ? this.findNote(id, userId) : null
  }

  async deleteNote(id: string, userId: string): Promise<boolean> {
    const [{ count }] = await this.prisma.$transaction([
      this.prisma.advisorNote.deleteMany({ where: { id, userId } }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'berater_notiz' } }),
    ])
    return count === 1
  }

  async deleteMessagesOfConversation(id: string, userId: string): Promise<number> {
    const [{ count }] = await this.prisma.$transaction([
      this.prisma.advisorChatMessage.deleteMany({ where: { conversationId: id, userId } }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'berater_nachricht_loeschen' } }),
    ])
    return count
  }

  async createMessage(input: CreateAdvisorMessageInput): Promise<AdvisorChatMessageRecord> {
    const conversationId = input.conversationId ?? (await this.defaultConversation(input.userId, input.taxYear)).id
    const [row] = await this.prisma.$transaction([
      this.prisma.advisorChatMessage.create({
        data: {
          conversationId,
          userId: input.userId,
          taxYear: input.taxYear,
          role: input.role,
          content: input.content,
          metaJson: input.meta ? storeMeta(input.meta) : null,
          status: input.status ?? 'complete',
          runId: input.runId ?? null,
        },
      }),
      this.prisma.taxDataAccessLog.create({
        data: { userId: input.userId, action: 'WRITE', resource: 'berater_nachricht' },
      }),
    ])
    return toRecord(row)
  }

  async findMessageByActionId(
    userId: string,
    taxYear: number,
    actionId: string,
  ): Promise<AdvisorChatMessageRecord | null> {
    const rows = await this.listForUserAndYear(userId, taxYear)
    return rows.find((r) => matchesActionId(r.meta, actionId)) ?? null
  }

  async updateMessageMeta(
    id: string,
    userId: string,
    meta: StoredMeta,
  ): Promise<AdvisorChatMessageRecord> {
    // Scoped by owner in the WHERE clause (ADR-0104 L1), so a foreign id changes nothing instead of being
    // written and only rejected afterwards — matching the sibling finishMessage/setFeedback below.
    const { count } = await this.prisma.advisorChatMessage.updateMany({
      where: { id, userId },
      data: { metaJson: storeMeta(meta) },
    })
    const row = count === 1 ? await this.prisma.advisorChatMessage.findFirst({ where: { id, userId } }) : null
    if (!row) throw new Error('Unauthorized message update')
    return toRecord(row)
  }

  async findMessage(id: string, userId: string): Promise<AdvisorChatMessageRecord | null> {
    const row = await this.prisma.advisorChatMessage.findFirst({ where: { id, userId } })
    return row ? toRecord(row) : null
  }

  async finishMessage(id: string, userId: string, input: FinishAdvisorMessageInput): Promise<AdvisorChatMessageRecord> {
    // Scoped by owner in the WHERE clause, so a foreign id changes nothing instead of being rolled back.
    const { count } = await this.prisma.advisorChatMessage.updateMany({
      where: { id, userId },
      data: {
        content: input.content,
        metaJson: input.meta ? storeMeta(input.meta) : null,
        status: input.status,
        reasoning: input.reasoning,
        runId: null,
        usageJson: input.usage ? JSON.stringify(input.usage) : null,
      },
    })
    const row = count === 1 ? await this.prisma.advisorChatMessage.findFirst({ where: { id, userId } }) : null
    if (!row) throw new Error(`AdvisorChatMessage ${id} not found`)
    return toRecord(row)
  }

  async setFeedback(id: string, userId: string, feedback: AdvisorMessageFeedback | null): Promise<AdvisorChatMessageRecord | null> {
    const { count } = await this.prisma.advisorChatMessage.updateMany({
      where: { id, userId },
      data: { feedbackRating: feedback?.rating ?? null, feedbackReason: feedback?.reason ?? null },
    })
    if (count !== 1) return null
    return this.findMessage(id, userId)
  }

  async deleteForUserAndYear(userId: string, taxYear: number): Promise<number> {
    const [{ count }] = await this.prisma.$transaction([
      this.prisma.advisorChatMessage.deleteMany({ where: { userId, taxYear } }),
      this.prisma.advisorConversation.deleteMany({ where: { userId, taxYear } }),
      this.prisma.taxDataAccessLog.create({
        data: { userId, action: 'WRITE', resource: 'berater_nachricht_loeschen' },
      }),
    ])
    return count
  }
}
