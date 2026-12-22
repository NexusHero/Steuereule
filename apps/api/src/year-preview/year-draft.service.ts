import { Inject, Injectable } from '@nestjs/common'
import { isIsoDate } from '@steuereule/core'
import { z } from 'zod'
import { AuditService } from '../audit/audit.service.js'
import { ConflictError, InvalidInputError } from '../common/domain-error.js'
import { TRANSACTION_RUNNER, type TransactionRunner } from '../common/transaction-runner.js'

export const DRAFT_STORE = Symbol('DRAFT_STORE')
export const draftAreas = ['calendar', 'plan', 'letter'] as const
export type DraftKey = { userId: string; taxYear: number; area: typeof draftAreas[number] }
export type YearDraft = { revision: number; payload: string | null }
export interface YearDraftRepository {
  read(key: DraftKey): Promise<YearDraft>
  replace(key: DraftKey, next: YearDraft): Promise<void>
}

const day = z.strictObject({
  date: z.string().refine(isIsoDate), job: z.union([z.literal(1), z.literal(2)]),
  kind: z.enum(['office', 'home', 'trip', 'leave', 'sick', 'free', 'unknown']),
  country: z.enum(['DE', 'CH', 'other', 'unknown']), returned: z.boolean().nullable(), night: z.boolean().nullable(),
  origin: z.enum(['manual', 'pattern', 'ics']), separate: z.boolean(),
})
const calendar = z.strictObject({
  days: z.array(day).max(732),
  applied: z.array(day).max(732).nullable(),
})
function validate(key: DraftKey, payload: string | null) {
  if (payload === null) return null
  const invalid = () => new InvalidInputError('DRAFT_INVALID', 'Prüfe die Angaben und das Steuerjahr des Entwurfs.')
  let raw: unknown
  try { raw = JSON.parse(payload) } catch { throw invalid() }
  if (key.area !== 'calendar') throw invalid()
  const parsed = calendar.safeParse(raw)
  if (!parsed.success) throw invalid()
  for (const days of [parsed.data.days, parsed.data.applied ?? []]) {
    if (days.some(d => !d.date.startsWith(key.taxYear + '-')) || new Set(days.map(d => d.date + d.job)).size !== days.length) throw invalid()
  }
  return JSON.stringify(parsed.data)
}

@Injectable()
export class YearDraftService {
  constructor(
    @Inject(DRAFT_STORE) private readonly store: YearDraftRepository,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(TRANSACTION_RUNNER) private readonly tx: TransactionRunner,
  ) {}

  async read(key: DraftKey) {
    const row = await this.store.read(key)
    await this.audit.append({ userId: key.userId, action: 'READ', resource: 'entwurf-' + key.area })
    return row
  }

  async save(key: DraftKey, draft: YearDraft) {
    const payload = validate(key, draft.payload)
    return this.tx.run(async () => {
      const current = await this.store.read(key)
      if (current.revision !== draft.revision) throw new ConflictError('DRAFT_CHANGED', 'Der Entwurf hat sich geändert. Bitte öffne ihn erneut.')
      const next = { revision: current.revision + 1, payload }
      await this.store.replace(key, next)
      await this.audit.append({ userId: key.userId, action: 'WRITE', resource: 'entwurf-' + key.area })
      return next
    })
  }
}
