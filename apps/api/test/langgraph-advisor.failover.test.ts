import { Logger } from '@nestjs/common'
import { BaseChatModel, type BaseChatModelCallOptions, type BindToolsInput } from '@langchain/core/language_models/chat_models'
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager'
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages'
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs'
import type { Runnable } from '@langchain/core/runnables'
import type { BaseLanguageModelInput } from '@langchain/core/language_models/base'
import { describe, expect, it, vi } from 'vitest'
import type { AdvisorStreamEvent, AdvisorTurnResult } from '@steuereule/core'
import { DEFAULT_AI_TURN_LIMITS, EnvAiRuntimeConfigService, type AiRuntimeConfigService, type ResolvedAiSlotConfig } from '../src/llm/ai-runtime-config.service.js'
import { CHAT_MODEL_MAX_RETRIES, createChatModelFromConfig } from '../src/llm/chat-model.factory.js'
import { LangGraphAdvisorEngine } from '../src/ki/langgraph-advisor.engine.js'
import { SAMPLE_DIGEST as DIGEST } from './fixtures/sample-digest.js'

/** Answers with one reply, or fails with the given error. */
class OneShotModel extends BaseChatModel {
  public calls = 0
  constructor(private readonly outcome: AIMessage | Error) {
    super({})
  }
  _llmType(): string {
    return 'one-shot-test'
  }
  override bindTools(_tools: BindToolsInput[]): Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions> {
    return this as unknown as Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions>
  }
  async _generate(_messages: BaseMessage[]): Promise<ChatResult> {
    this.calls++
    if (this.outcome instanceof Error) throw this.outcome
    return { generations: [{ text: String(this.outcome.content), message: this.outcome }] }
  }
  override async *_streamResponseChunks(messages: BaseMessage[], _options: this['ParsedCallOptions'], _runManager?: CallbackManagerForLLMRun): AsyncGenerator<ChatGenerationChunk> {
    const res = await this._generate(messages)
    const text = String(res.generations[0]!.message.content)
    yield new ChatGenerationChunk({ text, message: new AIMessageChunk({ content: text }) })
  }
}

const GEMINI = { provider: 'google-genai', model: 'gemini-test', apiKey: 'primary-key' } as const

function runtime(fallback: Partial<ResolvedAiSlotConfig> | null): AiRuntimeConfigService {
  return {
    async resolveLimits() {
      return DEFAULT_AI_TURN_LIMITS
    },
    async isKillSwitchActive() {
      return false
    },
    async resolveSlot(slot) {
      if (slot === 'fallback') {
        return fallback === null
          ? { slot, enabled: false, provider: 'deterministic', model: 'deterministic-fallback', apiKey: null }
          : ({ slot, enabled: true, provider: 'anthropic', model: 'claude-test', apiKey: 'second-key', ...fallback } as ResolvedAiSlotConfig)
      }
      return { slot, enabled: true, ...GEMINI }
    },
  }
}

async function run(engine: LangGraphAdvisorEngine) {
  const events: AdvisorStreamEvent[] = []
  for await (const ev of engine.streamTurn({ message: 'Was ist mit Spenden?', digest: DIGEST })) events.push(ev)
  return { events, done: events.find((e) => e.event === 'done')?.data as AdvisorTurnResult }
}

describe('model failover (#493)', () => {
  it('never sends the primary provider’s generic credential to a different provider', async () => {
    const env = { AI_ADVISOR_PROVIDER: 'google-genai', AI_API_KEY: 'test-primary', AI_FALLBACK_PROVIDER: 'anthropic' }
    const config = new EnvAiRuntimeConfigService(env)
    expect((await config.resolveSlot('advisor_chat')).apiKey).toBe('test-primary')
    expect(await config.resolveSlot('fallback')).toMatchObject({ enabled: false, apiKey: null })
    const same = new EnvAiRuntimeConfigService({ ...env, AI_FALLBACK_PROVIDER: 'google-genai' })
    expect((await same.resolveSlot('fallback')).apiKey).toBe('test-primary')
  })

  it('uses the Anthropic key unless a dedicated fallback override is set', async () => {
    const env = { GEMINI_API_KEY: 'test-primary', AI_FALLBACK_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-claude' }
    const standard = new EnvAiRuntimeConfigService(env)
    const separate = new EnvAiRuntimeConfigService({ ...env, AI_FALLBACK_API_KEY: 'test-override' })
    expect((await standard.resolveSlot('fallback')).apiKey).toBe('test-claude')
    expect((await separate.resolveSlot('fallback')).apiKey).toBe('test-override')
    expect((await separate.resolveSlot('advisor_chat')).apiKey).toBe('test-primary')
  })

  it('records both attempts for operations without logging the question, exception or key', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {})
    try {
      const first = new OneShotModel(new Error('[429 Too Many Requests] private-value'))
      const second = new OneShotModel(new AIMessage('Spenden sind abziehbar.'))
      await run(new LangGraphAdvisorEngine(runtime({}), config => config.provider === 'google-genai' ? first : second))
      const results = log.mock.calls.map(args => String(args[0])).filter(line => line.startsWith('advisor-model-v1 '))
      expect(results).toHaveLength(2)
      expect(results[0]).toContain('google-genai gemini-test quota')
      expect(results[1]).toContain('anthropic claude-test ok')
      expect(results.join(' ')).not.toMatch(/Spenden|private-value|primary-key|second-key/)
    } finally { log.mockRestore() }
  })

  it('keeps the original timeout and the sanitized Claude 401 when both providers fail', async () => {
    const primary = new OneShotModel(new Error('timeout'))
    const second = new OneShotModel(Object.assign(new Error('invalid x-api-key: private-value'), { status: 401 }))
    const engine = new LangGraphAdvisorEngine(runtime({}), config => config.provider === 'google-genai' ? primary : second)
    const { done, events } = await run(engine)
    expect(done.mode).toBe('deterministic_fallback')
    expect(done.primaryFailure?.reason).toBe('timeout')
    expect(done.meta.modelFailure).toEqual({ reason: 'not-configured', detail: 'Claude · HTTP 401' })
    expect([primary.calls, second.calls]).toEqual([1, 1])
    expect(events.filter(event => event.event === 'done')).toHaveLength(1)
    expect(JSON.stringify(events)).not.toContain('private-value')
  })

  it('asks the fallback model when the first one fails before its first word, and says so', async () => {
    const primary = new OneShotModel(new Error('[429 Too Many Requests] quota'))
    const second = new OneShotModel(new AIMessage('Spenden sind abziehbar.'))
    const engine = new LangGraphAdvisorEngine(runtime({}), (config) => (config.provider === 'google-genai' ? primary : second))
    const { events, done } = await run(engine)
    expect(done.mode).toBe('langgraph')
    expect(done.provider).toBe('anthropic')
    expect(done.replyText).toContain('Spenden sind abziehbar')
    expect(done.primaryFailure).toMatchObject({ reason: 'quota' })
    expect(events.some((e) => e.event === 'status' && e.data.text.includes('Gemini antwortet nicht. Die Eule fragt Claude'))).toBe(true)
    expect(primary.calls).toBe(1)
    expect(second.calls).toBe(1)
  })

  it('does not fail over to the same model with the same key', async () => {
    const primary = new OneShotModel(new Error('503 unavailable'))
    const engine = new LangGraphAdvisorEngine(runtime(GEMINI), () => primary)
    const { done } = await run(engine)
    expect(done.mode).toBe('deterministic_fallback')
    expect(primary.calls).toBe(1)
  })

  it('answers from the rules, with the reason, when no fallback model is set up', async () => {
    const engine = new LangGraphAdvisorEngine(runtime(null), () => new OneShotModel(new Error('[503] overloaded')))
    const { done } = await run(engine)
    expect(done.mode).toBe('deterministic_fallback')
    expect(done.meta.modelFailure).toMatchObject({ reason: 'unavailable' })
  })

  it('answers from the rules when the fallback model fails too', async () => {
    const engine = new LangGraphAdvisorEngine(runtime({}), () => new OneShotModel(new Error('[503] overloaded')))
    const { done } = await run(engine)
    expect(done.mode).toBe('deterministic_fallback')
  })

  it('stops after the designated fallback has no credit and never logs provider payloads', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
    try {
      const primary = new OneShotModel(new Error('timeout, Bruttolohn 123499'))
      const second = new OneShotModel(Object.assign(new Error('Your credit balance is too low, payroll 123499'), { status: 400 }))
      const engine = new LangGraphAdvisorEngine(runtime({}), config => config.provider === 'google-genai' ? primary : second)
      const { done, events } = await run(engine)
      expect(done.primaryFailure?.reason).toBe('timeout')
      expect(done.meta.modelFailure).toEqual({ reason: 'billing', detail: 'Claude · HTTP 400' })
      expect(done.mode).toBe('deterministic_fallback')
      expect([primary.calls, second.calls]).toEqual([1, 1])
      expect(JSON.stringify(warn.mock.calls)).toContain('billing')
      expect(JSON.stringify([events, warn.mock.calls])).not.toContain('123499')
    } finally {
      warn.mockRestore()
    }
  })

  it('does not hand a blocked question to another model', async () => {
    const second = new OneShotModel(new AIMessage('Antwort'))
    const engine = new LangGraphAdvisorEngine(runtime({}), (config) => (config.provider === 'google-genai' ? new OneShotModel(new Error('response was blocked by safety')) : second))
    await run(engine)
    expect(second.calls).toBe(0)
  })
})

describe('retries', () => {
  it('does not send a second Gemini request after the turn timed out or the user cancelled', async () => {
    const controller = new AbortController()
    const send = vi.fn(async () => {
      controller.abort()
      throw new DOMException('Aborted', 'AbortError')
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.stubGlobal('fetch', send)
    try {
      const model = createChatModelFromConfig({ slot: 'advisor_chat', enabled: true, ...GEMINI })!
      await expect(model.stream('Test', { signal: controller.signal })).rejects.toThrow()
      // The SDK may keep retrying in the background after the caller has seen the abort.
      await vi.advanceTimersByTimeAsync(10_000)
      expect(send).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })

  it('every provider client is built to retry short failures before a turn counts as failed', () => {
    expect(CHAT_MODEL_MAX_RETRIES).toBeGreaterThan(0)
    for (const provider of ['google-genai', 'anthropic', 'openai'] as const) {
      const model = createChatModelFromConfig({ slot: 'advisor_chat', enabled: true, provider, model: 'm', apiKey: 'k' }) as unknown as { maxRetries?: number; caller?: { maxRetries?: number } }
      expect(model.maxRetries ?? model.caller?.maxRetries, provider).toBe(CHAT_MODEL_MAX_RETRIES)
    }
  })
})
