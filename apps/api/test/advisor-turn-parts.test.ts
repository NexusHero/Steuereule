import { Logger } from '@nestjs/common'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InMemoryAdvisorRepository } from '../src/advisor/advisor.repository.js'
import type { AdvisorCaseDigest } from '../src/advisor/advisor-case-digest.js'
import type { AdvisorDrafts } from '../src/advisor/advisor-drafts.js'
import type { AdvisorProjectNotes } from '../src/advisor/advisor-project-notes.js'
import type { PreparedAdvisorTurn } from '../src/advisor/advisor-shared.js'
import type { ModelCallTiers } from '../src/advisor/model-call-tier.js'
import { TurnBudget } from '../src/advisor/turn/turn-budget.js'
import { TurnContextBuilder } from '../src/advisor/turn/turn-context-builder.js'
import { TurnInputMasking } from '../src/advisor/turn/turn-input-masking.js'
import { TurnPersistence } from '../src/advisor/turn/turn-persistence.js'
import type { AssessmentService } from '../src/assessment/assessment.service.js'
import { passThroughTransactionRunner } from '../src/common/transaction-runner.js'
import { EnvAiRuntimeConfigService } from '../src/llm/ai-runtime-config.service.js'
import type { LinkService } from '../src/link/link.service.js'
import type { OwlModeService } from '../src/owl-mode/owl-mode.service.js'
import type { PersonalDataConsentService } from '../src/owl-mode/personal-data-consent.service.js'
import { FakeChildRepository } from './fakes/fake-child.repository.js'
import { FakeProfileRepository } from './fakes/fake-profile.repository.js'

const USER = 'u1'
const YEAR = 2025

async function repoWithUserMessages(count: number): Promise<InMemoryAdvisorRepository> {
  const repo = new InMemoryAdvisorRepository()
  for (let i = 0; i < count; i += 1) await repo.createMessage({ userId: USER, taxYear: YEAR, role: 'user', content: `Frage ${i}`, meta: null })
  return repo
}

describe('TurnBudget', () => {
  const limits = new EnvAiRuntimeConfigService({ AI_DAILY_MESSAGE_LIMIT: '2' })

  it('counts the day’s messages against the cap and refuses the one over it', async () => {
    expect(await new TurnBudget(await repoWithUserMessages(1), limits).remainingToday(USER)).toEqual({ limit: 2, remaining: 1 })
    await expect(new TurnBudget(await repoWithUserMessages(2), limits).remainingToday(USER)).rejects.toMatchObject({ code: 'ADVISOR_DAILY_LIMIT_EXCEEDED', kind: 'rate-limited' })
  })

  it('takes a summary from the messages left on the shared counter', async () => {
    const consume = vi.fn(async (_key: string, rule: { max: number }) => ({ allowed: rule.max > 0, retryAfterSeconds: 0 }))
    const shared = { rateLimitStorage: { consume } } as never
    await new TurnBudget(await repoWithUserMessages(1), limits, undefined, shared).takeSummaryAllowance(USER)
    expect(consume).toHaveBeenCalledWith(expect.stringMatching(/^advisor-summaries:\d{4}-\d{2}-\d{2}:u1$/), { window: 86_400, max: 1 })
    consume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 10 })
    await expect(new TurnBudget(await repoWithUserMessages(1), limits, undefined, shared).takeSummaryAllowance(USER)).rejects.toMatchObject({ code: 'ADVISOR_DAILY_LIMIT_EXCEEDED' })
  })

  it('is a free call without the tiers, and asks them when they are there', async () => {
    const repo = await repoWithUserMessages(0)
    expect(await new TurnBudget(repo, limits).callTier(USER, YEAR)).toBe('free')
    expect(await new TurnBudget(repo, limits, { tierOf: async () => 'paid' } as unknown as ModelCallTiers).callTier(USER, YEAR)).toBe('paid')
  })
})

describe('TurnInputMasking', () => {
  async function masking(consent: boolean) {
    const profiles = new FakeProfileRepository()
    await profiles.upsert(USER, { firstName: 'Erika', lastName: 'Muster' } as never)
    return new TurnInputMasking(
      { hasConsent: async () => consent } as unknown as PersonalDataConsentService,
      { knownNamesForScrubbing: async () => ['Erika', 'Muster'] } as unknown as AdvisorCaseDigest,
      { spouseForAdvisor: async () => ({ firstName: 'Max', lastName: 'Beispiel', recordable: true }) } as unknown as LinkService,
      profiles,
    )
  }

  it('without consent: known names and the spouse leave the text, and the answer will offer the consent', async () => {
    const input = await (await masking(false)).mask(USER, YEAR, '  Erika und Max Beispiel fragen  ', false)
    expect(input.scrubbedUserText).not.toContain('Erika')
    expect(input.scrubbedUserText).toContain('Person B')
    expect(input.maskedPersonalData).toBe(true)
    expect(input.masked.length).toBeGreaterThan(0)
  })

  it('with consent: the text as written, nothing masked', async () => {
    const input = await (await masking(true)).mask(USER, YEAR, '  Erika fragt  ', false)
    expect(input).toMatchObject({ consent: true, knownNames: [], spouseNames: [], scrubbedUserText: 'Erika fragt', maskedPersonalData: false, masked: [] })
  })

  it('an opening is the app’s placeholder, never masked', async () => {
    const input = await (await masking(false)).mask(USER, YEAR, 'egal', true)
    expect(input.masked).toEqual([])
    expect(input.maskedPersonalData).toBe(false)
  })
})

describe('TurnContextBuilder', () => {
  const turn = { scrubbedUserText: 'Hallo', personalDataConsent: false, maskedPersonalData: true } as unknown as PreparedAdvisorTurn
  function builder(children = new FakeChildRepository()) {
    const digest = { loadRecordHandles: async () => ({}), advisorHousehold: async () => ({ personB: null }) } as unknown as AdvisorCaseDigest
    return new TurnContextBuilder(new InMemoryAdvisorRepository(), digest, {} as AdvisorProjectNotes, {} as AssessmentService, children, new TurnBudget(new InMemoryAdvisorRepository(), new EnvAiRuntimeConfigService({})))
  }

  it('offers the consent card when something was masked, never once the consent is given', async () => {
    expect(await builder().offersConsentCard(USER, YEAR, turn, 'Antwort', false)).toBe(true)
    expect(await builder().offersConsentCard(USER, YEAR, { ...turn, personalDataConsent: true }, 'Antwort', false)).toBe(false)
  })

  it('names the children only with the consent', async () => {
    const children = new FakeChildRepository()
    await children.create(USER, YEAR, { firstName: 'Mia', lastName: 'Muster', geburtsdatum: '2021-03-14' } as never)
    expect(await builder(children).childLabels(USER, YEAR, false)).toBeUndefined()
    expect(await builder(children).childLabels(USER, YEAR, true)).toEqual({ 'Kind 1': 'Mia' })
  })
})

describe('TurnPersistence', () => {
  afterEach(() => vi.restoreAllMocks())

  function persistence(repo: InMemoryAdvisorRepository, drafts: Partial<AdvisorDrafts> = {}) {
    const owlMode = { getSetting: async () => ({ enabled: true }), setSetting: vi.fn() } as unknown as OwlModeService
    return new TurnPersistence(repo, owlMode, passThroughTransactionRunner, drafts as AdvisorDrafts, {} as AdvisorProjectNotes)
  }

  it('finishes an answer once, with its usage record, steps and the log line, and marks a complete one as answered', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {})
    const repo = new InMemoryAdvisorRepository()
    const conversation = await repo.createConversation(USER, YEAR)
    const answer = await repo.createMessage({ userId: USER, taxYear: YEAR, conversationId: conversation.id, role: 'assistant', content: '', meta: null, status: 'streaming', runId: 'run-1' })
    const turn = { runId: 'run-1', assistantMessageId: answer.id, conversationId: conversation.id, dto: { message: 'x' } } as unknown as PreparedAdvisorTurn
    const rec = persistence(repo).recorder(USER, turn)
    rec.markFirstToken()
    const first = rec.firstTokenMs
    rec.markFirstToken()
    expect(rec.firstTokenMs).toBe(first)
    rec.reasoning = 'weil'
    const record = await rec.finish('complete', 'Fertig.', { engine: { mode: 'langgraph', provider: 'anthropic', model: 'm' } })
    expect(rec.finished).toBe(true)
    expect(record).toMatchObject({ content: 'Fertig.', status: 'complete' })
    expect(JSON.parse(String(log.mock.calls.at(-1)![0]))).toMatchObject({ msg: 'advisor_turn', traceId: 'run-1', status: 'complete', provider: 'anthropic' })
    expect((await repo.findConversation(conversation.id, USER))?.answeredAt).toBeInstanceOf(Date)
  })

  it('lets Turbo fail quietly: the drafts then wait for the user', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
    const repo = new InMemoryAdvisorRepository()
    const p = persistence(repo, { applyPendingOf: async () => Promise.reject(new Error('conflict')) })
    expect(await p.applyTurbo(USER, YEAR, 'run', { message: 'x', turbo: true } as never, {} as never)).toBeNull()
    expect(await p.applyTurbo(USER, YEAR, 'run', { message: 'x' } as never, {} as never)).toBeNull()
  })

  it('replaces only the latest question, dismissing its pending drafts', async () => {
    const repo = new InMemoryAdvisorRepository()
    const conversation = await repo.createConversation(USER, YEAR)
    const first = await repo.createMessage({ userId: USER, taxYear: YEAR, conversationId: conversation.id, role: 'user', content: 'eins', meta: null })
    const latest = await repo.createMessage({ userId: USER, taxYear: YEAR, conversationId: conversation.id, role: 'user', content: 'zwei', meta: null })
    await expect(persistence(repo).replaceLatestTurn(USER, conversation.id, first.id)).rejects.toMatchObject({ code: 'ADVISOR_REPLACE_NOT_LATEST' })
    await persistence(repo).replaceLatestTurn(USER, conversation.id, latest.id)
    const records = await repo.listForConversation(conversation.id, USER)
    expect(records.find((r) => r.id === latest.id)?.meta).toMatchObject({ replaced: true })
    expect(records.find((r) => r.id === first.id)?.meta?.replaced).toBeUndefined()
  })
})
