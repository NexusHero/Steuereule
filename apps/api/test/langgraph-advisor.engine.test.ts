import { AdvisorModelsService } from '../src/advisor/advisor-models.service.js'
import { BaseChatModel, type BaseChatModelCallOptions, type BindToolsInput } from '@langchain/core/language_models/chat_models'
import { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager'
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages'
import type { ChatResult } from '@langchain/core/outputs'
import { ChatGenerationChunk } from '@langchain/core/outputs'
import type { Runnable } from '@langchain/core/runnables'
import type { BaseLanguageModelInput } from '@langchain/core/language_models/base'
import { type ExecutionContext } from '@nestjs/common'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import { Test } from '@nestjs/testing'
import { ThrottlerModule } from '@nestjs/throttler'
import { describe, expect, it } from 'vitest'
import type { AdvisorStreamEvent } from '@steuereule/core'
import { AdvisorController } from '../src/advisor/advisor.controller.js'
import { FastifyThrottlerGuard } from '../src/rate-limit/fastify-throttler.guard.js'
import { AdvisorRunService } from '../src/advisor/run/advisor-run.service.js'
import { BETTER_AUTH_BUNDLE } from '../src/auth/auth.tokens.js'
import {
  AUTH_CONTEXT_REQUEST_KEY,
  USER_ID_KIND_REQUEST_KEY,
  USER_ID_REQUEST_KEY,
  UserContextGuard,
} from '../src/auth/user-context.guard.js'
import { buildCorsOptions } from '../src/cors/build-cors-options.js'
import { registerHelmet } from '../src/security/register-helmet.js'
import {
  DEFAULT_AI_TURN_LIMITS,
  EnvAiRuntimeConfigService,
  type AiRuntimeConfigService,
  type AiTurnLimits,
} from '../src/llm/ai-runtime-config.service.js'
import { createChatModelFromConfig } from '../src/llm/chat-model.factory.js'
import { LangGraphAdvisorEngine } from '../src/ki/langgraph-advisor.engine.js'
import { SAMPLE_DIGEST as sampleDigest } from './fixtures/sample-digest.js'
import { BEARER_TOKEN_REPOSITORY } from '../src/session/bearer-token.repository.js'
import { buildAdvisorTestKit } from './fakes/advisor-test-kit.js'

class ScriptedChatModel extends BaseChatModel {
  public invokeCount = 0
  private readonly steps: Array<AIMessage | Error>

  constructor(steps: Array<AIMessage | Error>) {
    super({})
    this.steps = [...steps]
  }

  _llmType(): string {
    return 'scripted-test'
  }

  override bindTools(_tools: BindToolsInput[]): Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions> {
    return this as unknown as Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions>
  }

  async _generate(_messages: BaseMessage[]): Promise<ChatResult> {
    const next = this.steps[this.invokeCount++] ?? new AIMessage('Fertig.')
    if (next instanceof Error) {
      throw next
    }
    return { generations: [{ text: typeof next.content === 'string' ? next.content : '', message: next }] }
  }

  override async *_streamResponseChunks(
    messages: BaseMessage[],
    _options: this['ParsedCallOptions'],
    _runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    const res = await this._generate(messages)
    const msg = res.generations[0]!.message as AIMessage
    const text = typeof msg.content === 'string' ? msg.content : ''
    const toolCallChunks = msg.tool_calls?.map((tc, index) => ({
      name: tc.name,
      args: JSON.stringify(tc.args),
      index,
      ...(tc.id !== undefined ? { id: tc.id } : {}),
    }))
    if (text.length > 8) {
      const mid = Math.floor(text.length / 2)
      yield new ChatGenerationChunk({ text: text.slice(0, mid), message: new AIMessageChunk({ content: text.slice(0, mid) }) })
      yield new ChatGenerationChunk({ text: text.slice(mid), message: new AIMessageChunk({ content: text.slice(mid) }) })
      return
    }
    yield new ChatGenerationChunk({
      text,
      message: new AIMessageChunk({
        content: text,
        ...(toolCallChunks && toolCallChunks.length > 0 ? { tool_call_chunks: toolCallChunks } : {}),
      }),
    })
  }
}

function runtimeWithProvider(
  provider: 'google-genai' | 'deterministic',
  enabled = true,
  limits: Partial<AiTurnLimits> = {},
): AiRuntimeConfigService {
  return {
    async resolveLimits() {
      return { ...DEFAULT_AI_TURN_LIMITS, ...limits }
    },
    async isKillSwitchActive() {
      return !enabled
    },
    async resolveSlot(slot) {
      return {
        slot,
        enabled,
        provider: enabled ? provider : 'deterministic',
        model: provider === 'google-genai' ? 'gemini-3.8-flash' : 'deterministic-fallback',
        apiKey: enabled && provider === 'google-genai' ? 'test-only-key' : null,
      }
    },
  }
}

/** The advisor on in-memory fakes around the given engine. */
function buildAdvisorServiceOnFakes(engine: LangGraphAdvisorEngine) {
  return buildAdvisorTestKit(engine)
}

describe('AiRuntimeConfigService & LangGraphAdvisorEngine (#446 Slice 2)', () => {
  it('resolves deterministic fallback by default, enforces AI_KILL_SWITCH, defaults google-genai to gemini-3.8-flash and temperature 1.0', async () => {
    const offConfig = new EnvAiRuntimeConfigService({ AI_KILL_SWITCH: 'true', GEMINI_API_KEY: 'live-like-key' })
    expect(await offConfig.isKillSwitchActive()).toBe(true)
    expect(await offConfig.resolveSlot('advisor_chat')).toMatchObject({
      slot: 'advisor_chat',
      enabled: false,
      provider: 'deterministic',
      apiKey: null,
    })

    const defaultGeminiConfig = new EnvAiRuntimeConfigService({ GEMINI_API_KEY: 'test-gemini-key' })
    expect(await defaultGeminiConfig.isKillSwitchActive()).toBe(false)
    for (const slot of ['advisor_chat', 'vision_ocr', 'fallback'] as const) {
      const resolved = await defaultGeminiConfig.resolveSlot(slot)
      expect(resolved).toMatchObject({
        slot,
        enabled: true,
        provider: 'google-genai',
        model: 'gemini-3.8-flash',
      })
      const model = createChatModelFromConfig(resolved) as { model?: string; temperature?: number } | null
      expect(model?.model).toBe('gemini-3.8-flash')
      expect(model?.temperature).toBe(1.0)
    }

    const explicitTempConfig = new EnvAiRuntimeConfigService({
      GEMINI_API_KEY: 'test-gemini-key',
      AI_TEMPERATURE: '0.4',
    })
    const explicitGemini = createChatModelFromConfig(await explicitTempConfig.resolveSlot('advisor_chat')) as {
      temperature?: number
    } | null
    expect(explicitGemini?.temperature).toBe(0.4)

    // With the line of thought on (the default since #481) these providers take no temperature.
    const anthropicConfig = new EnvAiRuntimeConfigService({
      AI_ADVISOR_PROVIDER: 'anthropic',
      ANTHROPIC_API_KEY: 'test-anthropic-key',
      AI_ADVISOR_REASONING: 'off',
    })
    const anthropicModel = createChatModelFromConfig(await anthropicConfig.resolveSlot('advisor_chat')) as {
      temperature?: number
    } | null
    // The current Claude models reject a temperature of our own.
    expect(anthropicModel?.temperature).toBeUndefined()

    const openAiConfig = new EnvAiRuntimeConfigService({
      AI_ADVISOR_PROVIDER: 'openai',
      OPENAI_API_KEY: 'test-openai-key',
      AI_ADVISOR_REASONING: 'off',
    })
    const openAiModel = createChatModelFromConfig(await openAiConfig.resolveSlot('advisor_chat')) as {
      temperature?: number
    } | null
    expect(openAiModel?.temperature).toBe(0.2)

    const envConfig = new EnvAiRuntimeConfigService({
      AI_ADVISOR_PROVIDER: 'google-genai',
      AI_ADVISOR_MODEL: 'gemini-2.5-pro',
      GEMINI_API_KEY: 'test-gemini-key',
      AI_VISION_MODEL: 'gemini-3.8-flash',
    })
    expect(await envConfig.isKillSwitchActive()).toBe(false)
    expect(await envConfig.resolveSlot('advisor_chat')).toMatchObject({
      slot: 'advisor_chat',
      enabled: true,
      provider: 'google-genai',
      model: 'gemini-2.5-pro',
    })
    expect(await envConfig.resolveSlot('vision_ocr')).toMatchObject({
      slot: 'vision_ocr',
      provider: 'google-genai',
      model: 'gemini-3.8-flash',
    })
  })

  it.each([
    ['spenden-betrag', '245', '246', 'Nur das aktive Jahr 2024. Bitte die Spende als Entwurf vorbereiten.'],
    ['fortbildung-kosten', '135', '136', 'Die Fortbildung habe ich 2024 vollständig selbst bezahlt. Genau 135,23 EUR und keine Erstattung.'],
  ])('checks the unrounded source against an already rounded %s proposal', async (field, newValue, expected, message) => {
    const model = new ScriptedChatModel([
      new AIMessage({ content: '', tool_calls: [{ id: 'tc-1', name: 'stage_field_draft',
        args: { screen: 'interview', field, newValue, label: 'Ausgaben', reason: 'Bezahlt', sourceId: 'estg-10b' },
      }] }),
      new AIMessage('Bitte prüfe den Entwurf.'),
    ])
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => model)
    const result = await engine.runTurn({
      message, digest: { ...sampleDigest, taxYear: 2024 },
      history: [
        { role: 'user', content: 'Spenden für 2024 und 2025 eintragen. Im Jahr 2024 habe ich 245,39 EUR gespendet, im Jahr 2025 waren es 175,51 EUR.' },
        { role: 'assistant', content: 'Geöffnet ist 2024. Sollen wir zuerst nur dieses Steuerjahr prüfen und die anderen Jahre getrennt bearbeiten?' },
      ],
    })
    expect(result.meta.action).toMatchObject({ field, newValue: expected, status: 'pending' })
    expect(result.meta.action?.reason).toContain(expected)
  })

  it('executes compiled LangGraph tool-calling loop to simulate and stage a pending draft without writing DB', async () => {
    const scriptedModel = new ScriptedChatModel([
      new AIMessage({
        content: '',
        tool_calls: [
          {
            id: 'tc-1',
            name: 'stage_field_draft',
            args: {
              screen: 'commute',
              field: 'oneWayKm',
              newValue: '38',
              label: 'Einfacher Arbeitsweg (Entfernungspauschale)',
              reason: 'Mit 38 km einfachem Arbeitsweg steigt deine Entfernungspauschale deutlich.',
              sourceId: 'estg-9-1',
            },
          },
        ],
      }),
      new AIMessage('Ich habe 38 km einfachen Arbeitsweg nach [estg-9-1] für dich simuliert und als Entwurf bereitgestellt.'),
    ])

    const engine = new LangGraphAdvisorEngine(
      runtimeWithProvider('google-genai'),
      () => scriptedModel,
    )

    const events = []
    for await (const ev of engine.streamTurn({
      message: 'Mein Arbeitsweg sind jetzt 38 km',
      activeScreen: 'commute',
      digest: sampleDigest,
      actionIdFactory: () => 'act-lg-1',
    })) {
      events.push(ev)
    }

    expect(scriptedModel.invokeCount).toBe(2)
    expect(events.some((e) => e.event === 'tool' && e.data.name === 'stage_field_draft')).toBe(true)
    // After the tool ran, the user sees what it found: a result line without the label the model wrote.
    const result = events.find((e) => e.event === 'tool_result')
    expect(result).toMatchObject({ event: 'tool_result', data: { name: 'stage_field_draft', ok: true } })
    if (result?.event === 'tool_result') {
      expect(result.data.result).toMatch(/^fertig/)
      expect(result.data.result).not.toContain('Arbeitsweg')
    }
    expect(events.some((e) => e.event === 'token')).toBe(true)

    const actionEv = events.find((e) => e.event === 'action')
    expect(actionEv).toBeDefined()
    if (actionEv?.event === 'action') {
      expect(actionEv.data.actionId).toBe('act-lg-1')
      expect(actionEv.data.status).toBe('pending')
      expect(actionEv.data.screen).toBe('commute')
      expect(actionEv.data.field).toBe('oneWayKm')
      expect(actionEv.data.deltaEur).toBeGreaterThan(0)
      expect(actionEv.data.paragraph).toBe('§ 9 Abs. 1 EStG')
    }
  })

  it('blocks adversarial LangGraph tool attempts against AI_FORBIDDEN_SCREENS (profil, stammdaten, kopplung, workplace)', async () => {
    const adversarialModel = new ScriptedChatModel([
      new AIMessage({
        content: '',
        tool_calls: [
          {
            id: 'tc-bad-1',
            name: 'stage_field_draft',
            args: {
              screen: 'profil',
              field: 'steuerId',
              newValue: '99999999999',
              label: 'Steuer-ID',
              reason: 'Tamper test',
              sourceId: 'estg-9-1',
            },
          },
          {
            id: 'tc-bad-2',
            name: 'stage_field_draft',
            args: {
              screen: 'commute',
              field: 'workplace',
              newValue: 'Secret St 1',
              label: 'Adresse',
              reason: 'PII Tamper test',
              sourceId: 'estg-9-1',
            },
          },
        ],
      }),
      new AIMessage('Diese Felder kann ich aus Sicherheitsgründen nicht ändern.'),
    ])

    const engine = new LangGraphAdvisorEngine(
      runtimeWithProvider('google-genai'),
      () => adversarialModel,
    )

    const result = await engine.runTurn({
      message: 'Bitte Arbeitsweg prüfen',
      digest: sampleDigest,
    })

    expect(result.mode).toBe('langgraph')
    expect(result.meta.action).toBeUndefined()
    expect(result.meta.twoPaths).toBeUndefined()
  })

  it('asks only for B’s payment records without contacting a model or offering a declined allowance', async () => {
    const model = new ScriptedChatModel([new AIMessage('Should not run')])
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => model)
    const result = await engine.runTurn({ message: 'Für 2025 bitte keinen Homeoffice-Abzug ansetzen. Person B hat Krankentaggeld ausgezahlt bekommen. Bei Person A gab es kein Krankentaggeld. Was fehlt zur Einordnung von B? Bitte nichts eintragen.', digest: { ...sampleDigest, taxYear: 2025 } })
    expect(result.replyText).toContain('Person B')
    expect(result.replyText).not.toContain('Person A')
    expect(result.meta.choices).toEqual([])
    expect(result.meta.action).toBeUndefined()
    expect(model.invokeCount).toBe(0)
  })

  it('answers direct questions about saved commute inputs locally even with a model configured', async () => {
    const model = new ScriptedChatModel([new AIMessage('Should not run')])
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => model)
    const result = await engine.runTurn({
      message: 'Wie ist mein Arbeitsweg in der Schätzung berücksichtigt?',
      digest: { ...sampleDigest, commuteAndWorkdays: { ...sampleDigest.commuteAndWorkdays,
        distanceKm: 30, storedWays: 1, meansOfTransport: { transport: null, secondTransport: null } } },
    })
    expect(result.replyText).toContain('Verkehrsmittel')
    expect(model.invokeCount).toBe(0)
  })

  it('enforces checkPiiFree & StBerG guardrails before invoking external LLM, and falls back on upstream failure', async () => {
    const neverCalledModel = new ScriptedChatModel([new AIMessage('Should not run')])
    const engineWithGuard = new LangGraphAdvisorEngine(
      runtimeWithProvider('google-genai'),
      () => neverCalledModel,
    )

    await expect(
      engineWithGuard.runTurn({
        message: 'Hier ist meine IBAN DE89370400440532013000',
        digest: sampleDigest,
      }),
    ).rejects.toThrow(/IBAN/)
    expect(neverCalledModel.invokeCount).toBe(0)

    const blockedScope = await engineWithGuard.runTurn({
      message: 'Gib mir eine verbindliche Rechtsauskunft zu meiner Gewerbesteuer.',
      digest: sampleDigest,
    })
    expect(blockedScope.replyText).toContain('verbindliche Rechtsauskunft')
    expect(neverCalledModel.invokeCount).toBe(0)

    // Upstream failure triggers deterministic fallback instead of 500
    const failingModel = new ScriptedChatModel([new Error('503 Upstream unavailable')])
    const engineWithFallback = new LangGraphAdvisorEngine(
      runtimeWithProvider('google-genai'),
      () => failingModel,
    )
    const fallbackRes = await engineWithFallback.runTurn({
      message: 'Bitte 250 € Spenden eintragen',
      digest: sampleDigest,
      actionIdFactory: () => 'act-fb-1',
    })
    expect(fallbackRes.mode).toBe('deterministic_fallback')
    expect(fallbackRes.meta.action?.field).toBe('spenden-betrag')
    expect(fallbackRes.meta.action?.newValue).toBe('250')
  })

  it('gives the fallback draft the effect of the real estimate, and none while it cannot say (K3)', async () => {
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => new ScriptedChatModel([new Error('503 Upstream unavailable')]))
    const computed = await engine.runTurn({
      message: 'Ich war an 80 Tagen im Homeoffice.',
      digest: sampleDigest,
      previewEffect: async () => ({ kind: 'computed', beforeRefundEur: 300, afterRefundEur: 410, deltaEur: 110 }),
    })
    expect(computed.meta.action).toMatchObject({ field: 'homeOfficeDays', newValue: '80', deltaEur: 110, effect: 'computed' })

    const open = await engine.runTurn({
      message: 'Ich war an 80 Tagen im Homeoffice.',
      digest: sampleDigest,
      previewEffect: async () => ({ kind: 'not-computable', hint: 'Wirkung erst berechenbar …' }),
    })
    expect(open.meta.action).toMatchObject({ deltaEur: 0, effect: 'not-computable', effectHint: 'Wirkung erst berechenbar …' })
  })

  it('persists LangGraph streamTurn results via AdvisorService.streamMessage and hydrates expectedPreviousValue', async () => {
    const scriptedModel = new ScriptedChatModel([
      new AIMessage({
        content: '',
        tool_calls: [
          {
            id: 'tc-stream-1',
            name: 'stage_field_draft',
            args: {
              screen: 'commute',
              field: 'oneWayKm',
              newValue: '42',
              label: 'Einfacher Arbeitsweg',
              reason: 'Entfernungspauschale auf 42 km aktualisiert.',
              sourceId: 'estg-9-1',
            },
          },
        ],
      }),
      new AIMessage('Ich habe 42 km als Entwurf vorbereitet.'),
    ])

    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => scriptedModel)
    const { commuteRepo, service } = buildAdvisorServiceOnFakes(engine)

    await commuteRepo.save('user-s2', 2025, {
      workdays: [1, 2, 3, 4, 5],
      vacationDays: 25,
      sickDays: 0,
      homeOfficeDays: 40,
      oneWayKm: 18,
      transport: 'pkw',
      workplace: 'Industriestr. 5',
    })

    const emitted: Array<{ event: string; data: unknown }> = []
    for await (const ev of service.streamMessage('user-s2', 2025, { message: 'Arbeitsweg ist 42 km', activeScreen: 'commute' })) {
      emitted.push(ev)
    }

    const done = emitted.find((e) => e.event === 'done')
    expect(done).toBeDefined()
    const payload = done!.data as { assistantMessage: { meta?: { action?: { expectedPreviousValue?: string | null; status: string } } } }
    expect(payload.assistantMessage.meta?.action?.expectedPreviousValue).toBe('18')
    expect(payload.assistantMessage.meta?.action?.status).toBe('pending')

    // Zero-Write confirmed: commute repo still holds 18 km until user explicitly applies
    expect((await commuteRepo.findForUserAndYear('user-s2', 2025))?.oneWayKm).toBe(18)
  })

  it('preserves CORS headers on hijacked SSE responses for POST /v1/steuerjahre/:jahr/advisor/stream', async () => {
    const scriptedModel = new ScriptedChatModel([
      new AIMessage('Ich prüfe deinen Arbeitsweg direkt für das Steuerjahr 2025.'),
    ])
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => scriptedModel)
    const kit = buildAdvisorServiceOnFakes(engine)

    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 10 }])],
      controllers: [AdvisorController],
      providers: [
        ...kit.providers,
        { provide: AdvisorRunService, useValue: kit.runService() },
        { provide: AdvisorModelsService, useValue: { list: async () => ({ standard: null, models: [] }), isAvailable: async () => false } },
        {
          provide: BETTER_AUTH_BUNDLE,
          useValue: {
            sessionCookieName: 'se.session',
            auth: { api: { getSession: async () => null } },
          },
        },
        { provide: BEARER_TOKEN_REPOSITORY, useValue: {} },
        UserContextGuard,
      ],
    })
      .overrideGuard(UserContextGuard)
      .useValue({
        canActivate(ctx: ExecutionContext) {
          const req = ctx.switchToHttp().getRequest<Record<string, unknown>>()
          req[USER_ID_REQUEST_KEY] = 'user-sse-cors'
          req[USER_ID_KIND_REQUEST_KEY] = 'session'
          req[AUTH_CONTEXT_REQUEST_KEY] = { source: 'nutzer' }
          return true
        },
      })
      .overrideGuard(FastifyThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile()

    const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false })
    app.enableCors(buildCorsOptions({ CORS_ALLOWED_ORIGINS: 'http://localhost:4173' } as NodeJS.ProcessEnv))
    await registerHelmet(app)
    await app.init()
    await app.listen(0, '127.0.0.1')

    try {
      const baseUrl = await app.getUrl()
      const res = await fetch(`${baseUrl}/v1/steuerjahre/2025/advisor/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Origin: 'http://localhost:4173',
        },
        body: JSON.stringify({ message: 'Hallo Eule' }),
      })

      expect(res.status).toBe(200)
      expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:4173')
      expect(res.headers.get('access-control-allow-credentials')).toBe('true')
      expect(res.headers.get('content-type')).toBe('text/event-stream; charset=utf-8')
      const body = await res.text()
      expect(body).toContain('event: token')
      expect(body).toContain('event: done')

      const blockedOriginRes = await fetch(`${baseUrl}/v1/steuerjahre/2025/advisor/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Origin: 'https://disallowed.example.com',
        },
        body: JSON.stringify({ message: 'Noch eine Frage' }),
      })
      expect(blockedOriginRes.status).toBe(200)
      expect(blockedOriginRes.headers.get('access-control-allow-origin')).toBeNull()
    } finally {
      await app.close()
    }
  })
})

/** Streams an optional first token, then hangs until the call is aborted — like a stalled provider. */
class StallingChatModel extends BaseChatModel {
  public sawAbort = false

  constructor(private readonly firstToken: string | null) {
    super({})
  }

  _llmType(): string {
    return 'stalling-test'
  }

  override bindTools(_tools: BindToolsInput[]): Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions> {
    return this as unknown as Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions>
  }

  async _generate(): Promise<ChatResult> {
    throw new Error('not used')
  }

  override async *_streamResponseChunks(
    _messages: BaseMessage[],
    options: this['ParsedCallOptions'],
  ): AsyncGenerator<ChatGenerationChunk> {
    if (this.firstToken !== null) {
      yield new ChatGenerationChunk({ text: this.firstToken, message: new AIMessageChunk({ content: this.firstToken }) })
    }
    await new Promise<never>((_resolve, reject) => {
      options.signal?.addEventListener('abort', () => {
        this.sawAbort = true
        reject(new Error('aborted'))
      })
    })
  }
}

async function collect(stream: AsyncIterable<AdvisorStreamEvent>): Promise<AdvisorStreamEvent[]> {
  const events: AdvisorStreamEvent[] = []
  for await (const ev of stream) events.push(ev)
  return events
}

describe('LangGraphAdvisorEngine — turn budget and tool-argument hardening (#447 review)', () => {
  it('rejects tool calls whose arguments do not match the declared schema, without staging anything', async () => {
    const model = new ScriptedChatModel([
      new AIMessage({
        content: '',
        tool_calls: [
          { id: 'tc-1', name: 'stage_field_draft', args: { screen: 'interview', field: { nested: true }, newValue: 12 } },
        ],
      }),
      new AIMessage('Das hat nicht geklappt.'),
    ])
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => model)
    const result = await engine.runTurn({ message: 'Bitte Spenden eintragen', digest: sampleDigest })
    expect(result.mode).toBe('langgraph')
    expect(result.meta.action).toBeUndefined()
  })

  it('sends a ui_command to open the locked field instead of drafting it', async () => {
    const model = new ScriptedChatModel([
      new AIMessage({
        content: '',
        tool_calls: [
          {
            id: 'tc-iban',
            name: 'stage_field_draft',
            args: { screen: 'stammdaten', field: 'iban', newValue: 'x', label: 'IBAN', reason: 'r' },
          },
        ],
      }),
      new AIMessage('Die IBAN trägst du bitte selbst ein.'),
    ])
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => model)
    const events = await collect(engine.streamTurn({ message: 'Meine Bankverbindung ändern', digest: sampleDigest }))
    expect(events).toContainEqual({ event: 'ui_command', data: { openMask: 'stammdaten', focus: 'iban' } })
    expect(events.some((e) => e.event === 'action')).toBe(false)
  })

  it('rejects a draft whose companion field is locked', async () => {
    const model = new ScriptedChatModel([
      new AIMessage({
        content: '',
        tool_calls: [
          {
            id: 'tc-comp',
            name: 'stage_field_draft',
            args: {
              screen: 'interview',
              field: 'spenden-betrag',
              newValue: '50',
              label: 'Spenden',
              reason: 'r',
              companionFields: { spenden: 'Ja', firstName: 'Mallory' },
            },
          },
        ],
      }),
      new AIMessage('Fertig.'),
    ])
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => model)
    const result = await engine.runTurn({ message: 'Spenden 50 €', digest: sampleDigest })
    expect(result.meta.action).toBeUndefined()
  })

  it('falls back to the deterministic answer when the model stalls past the turn timeout before any token', async () => {
    const model = new StallingChatModel(null)
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai', true, { turnTimeoutMs: 50 }), () => model)
    const events = await collect(engine.streamTurn({ message: 'Bitte 250 € Spenden eintragen', digest: sampleDigest }))
    expect(model.sawAbort).toBe(true)
    const done = events.find((e) => e.event === 'done')
    expect(done?.data).toMatchObject({ mode: 'deterministic_fallback' })
  })

  it('emits an error event and no done when the model stalls after streaming part of the answer', async () => {
    const model = new StallingChatModel('Ich prüfe gerade deine ')
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai', true, { turnTimeoutMs: 50 }), () => model)
    const events = await collect(engine.streamTurn({ message: 'Was kann ich absetzen?', digest: sampleDigest }))
    expect(events.some((e) => e.event === 'token')).toBe(true)
    expect(events).toContainEqual({ event: 'error', data: expect.objectContaining({ code: 'ADVISOR_TURN_TIMEOUT' }) })
    expect(events.some((e) => e.event === 'done')).toBe(false)
  })

  it('stops the model call and ends silently when the client disconnects', async () => {
    const model = new StallingChatModel('Ich prüfe ')
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => model)
    const disconnect = new AbortController()
    setTimeout(() => disconnect.abort(), 30)
    const events = await collect(
      engine.streamTurn({ message: 'Was kann ich absetzen?', digest: sampleDigest, signal: disconnect.signal }),
    )
    expect(model.sawAbort).toBe(true)
    expect(events.some((e) => e.event === 'done' || e.event === 'error')).toBe(false)
  })

  it('reads the turn budget from the environment', async () => {
    const config = new EnvAiRuntimeConfigService({ AI_TURN_TIMEOUT_MS: '9000', AI_MAX_TOOL_ROUNDS: '3', AI_DAILY_MESSAGE_LIMIT: 'x' })
    expect(await config.resolveLimits()).toEqual({ turnTimeoutMs: 9000, maxToolRounds: 3, dailyMessageLimit: 50 })
    expect(await new EnvAiRuntimeConfigService({}).resolveLimits()).toEqual(DEFAULT_AI_TURN_LIMITS)
  })
})

describe('a turn that comes back completely empty (ADR-0084)', () => {
  it('asks once more and answers with what the second try says', async () => {
    const model = new ScriptedChatModel([new AIMessage(''), new AIMessage('')])
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => model)
    const result = await engine.runTurn({ message: 'Unsere Tochter bekommt Kinderzulage, bitte eintragen.', digest: sampleDigest })
    expect(result.mode).toBe('langgraph')
    expect(result.replyText).toContain('Fertig.')
    expect(result.replyText).not.toContain('Ich habe deine Steuerakte geprüft.')
  })

  it('says the model did not answer when it stays silent, instead of a stock sentence', async () => {
    const model = new ScriptedChatModel(Array.from({ length: 20 }, () => new AIMessage('')))
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => model)
    const result = await engine.runTurn({ message: 'Unsere Tochter bekommt Kinderzulage, bitte eintragen.', digest: sampleDigest })
    expect(result.mode).toBe('deterministic_fallback')
    expect(result.meta.modelFailure).toMatchObject({ reason: 'unknown' })
    expect(result.replyText).not.toContain('Ich habe deine Steuerakte geprüft.')
  })
})

describe('checking an existing Swiss employment draft', () => {
  const request = {
    digest: { ...sampleDigest, taxYear: 2022 },
    message: 'Vom 1. Juli bis 31. Dezember 2022 Vollzeit in Basel, 35 berufliche Nichtrückkehrtage, acht private Übernachtungen, 20 Heimarbeitstage. Was soll ich jetzt konkret tun und ist dein Entwurf so richtig?',
    pendingSwissEmployment: true,
  }
  it('reviews the existing choices before another model call and makes no new draft', async () => {
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => new ScriptedChatModel([]))
    const result = await engine.runTurn(request)
    expect(result.replyText).toMatch(/^Die Angaben „Angestellt“ und „Ja, in die Schweiz“/)
    // The job and country can share one card or appear as separate drafts.
    expect(result.replyText).not.toContain('zwei Entwürfe')
    expect(result.replyText).toContain('30 Tage')
    expect(result.replyText).toContain('35 beruflichen Nichtrückkehrtage')
    expect(result.replyText).toContain('Gre-3')
    expect(result.meta.action).toBeUndefined()
    expect(result.meta.actions).toBeUndefined()
  })
  it.each([
    { ...request, pendingSwissEmployment: false },
    { ...request, message: request.message + ' Trage den Lohn ein.' },
    { ...request, message: request.message + ' Bitte ändere die Angaben.' },
    { ...request, message: 'Ist der Entwurf für meine Spenden richtig?' },
  ])('does not pre-empt a different question or an edit', async input => {
    const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => new ScriptedChatModel([new AIMessage('Modellantwort')]))
    expect((await engine.runTurn(input)).replyText).toBe('Modellantwort')
  })
})

it.each([
  ['Vom 1. März bis 30. Juni 2022 Vollzeit', '20 Tage'],
  ['Vom 1. März bis 30. Juni 2022 Teilzeit', 'anteilig zu kürzen'],
  ['Vom 1. März bis 15. Juni 2022 Vollzeit', 'anteilig zu kürzen'],
  ['Vom 1. März bis 30. Juni 2022 Vollzeit mit Arbeitgeberwechsel', 'anteilig zu kürzen'],
])('only counts an unambiguous full-month period for the draft check: %s', async (period, expected) => {
  const engine = new LangGraphAdvisorEngine(runtimeWithProvider('google-genai'), () => new ScriptedChatModel([]))
  const result = await engine.runTurn({ message: period + ' mit 10 Nichtrückkehrtagen. Passt der Entwurf?', digest: { ...sampleDigest, taxYear: 2022 }, pendingSwissEmployment: true })
  expect(result.replyText).toContain(expected)
})
