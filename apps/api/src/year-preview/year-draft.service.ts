import { LetterRelease } from './letter-release.js'
import { Optional } from '@nestjs/common'
import { Inject, Injectable } from '@nestjs/common'
import { DRAFT_AREAS, LETTER_LIMITS as limits, isIsoDate, planningKinds, todayIso } from '@steuereule/core'
import { z } from 'zod'
import { AuditService } from '../audit/audit.service.js'
import { ConflictError, InvalidInputError } from '../common/domain-error.js'
import { TRANSACTION_RUNNER, type TransactionRunner } from '../common/transaction-runner.js'

export const DRAFT_STORE = Symbol('DRAFT_STORE')
export const draftAreas = DRAFT_AREAS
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
const amount = z.number().int().min(0).max(99_999_999_999)
function monthlyPlan(year: number) {
  const date = z.string().refine(value => isIsoDate(value) && value.startsWith(year + '-'))
  const pay = z.union([
    z.strictObject({ cent: amount }),
    z.strictObject({ rappen: amount, rate: z.number().min(0.01).max(10).nullable(), rateSource: z.enum(['model', 'document']) }),
  ])
  return z.strictObject({
    saved: amount,
    rates: z.array(z.strictObject({ due: date, set: amount, paid: amount })).max(60),
    income: z.array(z.strictObject({
      from: date, to: date, kind: z.enum(planningKinds), job: z.string().trim().min(1).max(60),
      source: z.enum(['actual','plan','annual','bonus']), pay, percent: z.number().int().min(0).max(100),
    }).refine(r => r.from <= r.to && (r.source !== 'bonus' || r.from === r.to))).max(120),
  })
}
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const page = z.number().int().min(0).max(100)
const reply = z.strictObject({
  year: z.number().int(),
  kind: z.enum(['advance','assessment','request','other']), years: z.array(z.number().int().min(2000).max(2099)).max(100),
  office: z.string().max(limits.address), ref: z.string().max(80), due: z.string().max(10),
  duePage: page, dueQuote: z.string().max(limits.excerpt), confirmed: z.boolean(),
  items: z.array(z.strictObject({
    task: z.string().max(limits.excerpt), page, excerpt: z.string().max(limits.excerpt), person: z.enum(['A','B']),
    object: z.string().max(120), text: z.string().max(4000), without: z.boolean(), checked: z.boolean(),
    files: z.array(z.strictObject({id:z.string().min(1).max(100),hash})).max(limits.items),
  })).max(limits.items),
  sent: z.strictObject({day: z.string().refine(value => isIsoDate(value) && value <= todayIso()), proof: z.string().max(300), version: hash}).nullable(),
}).refine(value => !value.sent || (value.confirmed && value.kind === 'request' && value.items.length > 0 &&
  value.items.every(t => t.checked && !!t.task.trim() && !!t.text.trim() && t.without !== !!t.files.length)))

// Project the very same strict validators into the OpenAPI contract. The year itself is checked at the route.
export function draftShapes() {
  return [calendar,monthlyPlan(0),reply].map(schema => {
    const { $schema: _schema, ...shape } = z.toJSONSchema(schema,{target:'openapi-3.0',unrepresentable:'throw'})
    return shape
  })
}

function validate(key: DraftKey, payload: string | null) {
  if (payload === null) return null
  const invalid = () => new InvalidInputError('DRAFT_INVALID', 'Prüfe die Angaben und das Steuerjahr des Entwurfs.')
  let raw: unknown
  try { raw = JSON.parse(payload) } catch { throw invalid() }
  if (key.area === 'plan') {
    const plan = monthlyPlan(key.taxYear).safeParse(raw)
    if (!plan.success) throw invalid()
    return JSON.stringify(plan.data)
  }
  if (key.area === 'letter') {
    const parsed = reply.safeParse(raw)
    if (!parsed.success || parsed.data.year !== key.taxYear) throw invalid()
    return JSON.stringify(parsed.data)
  }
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
    @Optional() @Inject(LetterRelease) private readonly release?: LetterRelease,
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
      if (key.area === 'letter' && payload) {
        const letter = reply.parse(JSON.parse(payload))
        const previous = current.payload ? reply.parse(JSON.parse(current.payload)) : null
        if (previous?.sent || (letter.sent && (!previous || !this.release ||
            JSON.stringify({...letter,sent:null}) !== JSON.stringify(previous) || !await this.release.valid(key.userId,letter)))) {
          throw new ConflictError('LETTER_CHANGED','Bitte die aktuelle Fassung und alle Anlagen erneut prüfen.')
        }
      }
      const next = { revision: current.revision + 1, payload }
      await this.store.replace(key, next)
      await this.audit.append({ userId: key.userId, action: 'WRITE', resource: 'entwurf-' + key.area })
      return next
    })
  }
}
