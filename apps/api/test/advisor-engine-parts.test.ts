import { describe, expect, it } from 'vitest'
import type { AdvisorStreamEvent, AdvisorTopicOutcome, AdvisorTurnRequest, AdvisorTurnResult } from '@steuereule/core'
import { AdvisorModelSlots } from '../src/llm/advisor-model-slots.js'
import { AdvisorTopicGate, type GatedTurn } from '../src/ki/advisor-topic-gate.js'
import type { AdvisorTopicGuardPort } from '../src/ki/advisor-topic-guard.js'
import { DEFAULT_AI_TURN_LIMITS, type AiRuntimeConfigService, type ResolvedAiSlotConfig } from '../src/llm/ai-runtime-config.service.js'
import type { ChatModelFactory } from '../src/llm/chat-model.factory.js'
import { SAMPLE_DIGEST } from './fixtures/sample-digest.js'

const CHAT: ResolvedAiSlotConfig = { slot: 'advisor_chat', enabled: true, provider: 'anthropic', model: 'claude-test', apiKey: 'key-a' }
const MODEL = { name: 'model' } as unknown as NonNullable<ReturnType<ChatModelFactory>>
const REQUEST = { message: 'Wie viel bringt das Homeoffice?', digest: SAMPLE_DIGEST } as AdvisorTurnRequest

function runtime(over: Partial<AiRuntimeConfigService> & { fallback?: ResolvedAiSlotConfig } = {}): AiRuntimeConfigService {
  return {
    resolveLimits: async () => DEFAULT_AI_TURN_LIMITS,
    isKillSwitchActive: async () => false,
    resolveSlot: async (slot) => (slot === 'fallback' ? (over.fallback ?? { ...CHAT, slot: 'fallback', enabled: false, provider: 'deterministic' }) : CHAT),
    ...over,
  }
}

describe('AdvisorModelSlots', () => {
  it('asks the configured model within the limits', async () => {
    expect(await new AdvisorModelSlots(runtime(), () => MODEL).primary(REQUEST)).toEqual({ kind: 'model', slot: CHAT, model: MODEL, limits: DEFAULT_AI_TURN_LIMITS })
  })

  it('lets the rules answer with the kill switch, without a model, on a broken configuration, and says so when the day’s budget is spent', async () => {
    expect(await new AdvisorModelSlots(runtime({ isKillSwitchActive: async () => true }), () => MODEL).primary(REQUEST)).toEqual({ kind: 'rules' })
    expect(await new AdvisorModelSlots(runtime(), () => null).primary(REQUEST)).toEqual({ kind: 'rules' })
    expect(await new AdvisorModelSlots(runtime({ resolveLimits: async () => Promise.reject(new Error('db')) }), () => MODEL).primary(REQUEST)).toEqual({ kind: 'rules' })
    expect(await new AdvisorModelSlots(runtime({ takeCallBudget: async () => false }), () => MODEL).primary(REQUEST)).toEqual({ kind: 'rules', failure: { reason: 'unavailable', detail: 'Tageskontingent der SteuerEule für heute aufgebraucht' } })
  })

  it('takes the conversation’s own pick over the operator’s slot', async () => {
    const picked = { ...CHAT, model: 'picked' }
    const slots = new AdvisorModelSlots(runtime({ resolveChatChoice: async () => picked }), () => MODEL)
    expect(await slots.primary({ ...REQUEST, chatChoice: { provider: 'anthropic', model: 'picked' } })).toMatchObject({ kind: 'model', slot: picked })
  })

  it('fails over to another model only, never to the same one with the same key or to the rules slot', async () => {
    const other = { ...CHAT, slot: 'fallback' as const, provider: 'google-genai' as const, model: 'gemini', apiKey: 'key-b' }
    expect(await new AdvisorModelSlots(runtime({ fallback: other }), () => MODEL).failover(CHAT, undefined)).toEqual({ config: other, model: MODEL })
    expect(await new AdvisorModelSlots(runtime({ fallback: { ...CHAT, slot: 'fallback' } }), () => MODEL).failover(CHAT, undefined)).toBeNull()
    expect(await new AdvisorModelSlots(runtime(), () => MODEL).failover(CHAT, undefined)).toBeNull()
    expect(await new AdvisorModelSlots(runtime({ resolveSlot: async () => Promise.reject(new Error('x')) }), () => MODEL).failover(CHAT, undefined)).toBeNull()
  })
})

const done = (replyText: string): AdvisorStreamEvent => ({ event: 'done', data: { replyText, meta: {}, mode: 'langgraph', timings: { prepMs: 0 } } as unknown as AdvisorTurnResult })

async function collect(events: AsyncIterable<AdvisorStreamEvent>): Promise<AdvisorStreamEvent[]> {
  const out: AdvisorStreamEvent[] = []
  for await (const ev of events) out.push(ev)
  return out
}

function turn(calls: { model: { grayZone?: boolean; held: boolean }[] }): GatedTurn {
  return {
    async *model(_request, options) {
      calls.model.push({ ...(options.grayZone ? { grayZone: true } : {}), held: options.beforeTools !== undefined })
      if (options.beforeTools) await options.beforeTools()
      yield { event: 'token', data: { text: options.grayZone ? 'Steuerlich gilt …' : 'Antwort' } }
      yield done(options.grayZone ? 'grau' : 'Antwort')
    },
    async *refusal(topic) {
      yield { event: 'token', data: { text: `refused:${topic.language}` } }
      yield done('refused')
    },
  }
}

const guard = (outcome: AdvisorTopicOutcome | Error): AdvisorTopicGuardPort => ({ check: async () => (outcome instanceof Error ? Promise.reject(outcome) : outcome) }) as AdvisorTopicGuardPort

describe('AdvisorTopicGate', () => {
  it('without a guard or for a question of the app: the model answers at once, tagged with why nothing was checked', async () => {
    const calls = { model: [] as { held: boolean }[] }
    const events = await collect(new AdvisorTopicGate().run(REQUEST, turn(calls)))
    expect(calls.model).toEqual([{ held: false }])
    expect((events.at(-1)!.data as AdvisorTurnResult).topic).toEqual({ verdict: 'unavailable', reason: 'not_configured' })
    const skipped = await collect(new AdvisorTopicGate(guard({ verdict: 'off_topic', category: 'other', language: 'de' } as AdvisorTopicOutcome)).run({ ...REQUEST, topicCheck: 'skip' }, turn({ model: [] })))
    expect((skipped.at(-1)!.data as AdvisorTurnResult).topic).toEqual({ verdict: 'skipped' })
  })

  it('a tax question: the speculative turn is passed on, with the verdict and the guard’s time', async () => {
    const calls = { model: [] as { held: boolean }[] }
    const events = await collect(new AdvisorTopicGate(guard({ verdict: 'tax', category: 'tax', language: 'de' } as AdvisorTopicOutcome)).run(REQUEST, turn(calls)))
    expect(calls.model).toEqual([{ held: true }])
    expect(events.map((ev) => ev.event)).toEqual(['token', 'done'])
    const result = events.at(-1)!.data as AdvisorTurnResult
    expect(result.topic).toMatchObject({ verdict: 'tax' })
    expect(result.timings?.guardMs).toBeGreaterThanOrEqual(0)
  })

  it('off topic: the started turn is dropped and the refusal answers in the user’s language', async () => {
    const calls = { model: [] as { held: boolean }[] }
    const events = await collect(new AdvisorTopicGate(guard({ verdict: 'off_topic', category: 'other', language: 'en' } as AdvisorTopicOutcome)).run(REQUEST, turn(calls)))
    expect(events[0]).toEqual({ event: 'token', data: { text: 'refused:en' } })
    expect(events.some((ev) => ev.event === 'token' && ev.data.text === 'Antwort')).toBe(false)
  })

  it('a grey zone starts the turn again with its own instruction; a broken guard counts as unavailable', async () => {
    const calls = { model: [] as { grayZone?: boolean; held: boolean }[] }
    const gray = await collect(new AdvisorTopicGate(guard({ verdict: 'gray', category: 'other', language: 'de' } as AdvisorTopicOutcome)).run(REQUEST, turn(calls)))
    expect(calls.model).toEqual([{ held: true }, { grayZone: true, held: false }])
    expect((gray.at(-1)!.data as AdvisorTurnResult).replyText).toBe('grau')
    const broken = await collect(new AdvisorTopicGate(guard(new Error('down'))).run(REQUEST, turn({ model: [] })))
    expect((broken.at(-1)!.data as AdvisorTurnResult).topic).toEqual({ verdict: 'unavailable', reason: 'error' })
  })
})
