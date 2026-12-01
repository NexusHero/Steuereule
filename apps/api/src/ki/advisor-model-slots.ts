import { depthSetting, type AdvisorDepth, type AdvisorModelFailure, type AdvisorTurnRequest } from '@steuereule/core'
import { DEFAULT_AI_TURN_LIMITS, type AiRuntimeConfigService, type AiTurnLimits, type ResolvedAiSlotConfig } from '../llm/ai-runtime-config.service.js'
import type { ChatModelFactory } from '../llm/chat-model.factory.js'

/** A chat model as the factory makes it (kept free of the LangChain import, ADR-0038). */
type ChatModel = NonNullable<ReturnType<ChatModelFactory>>

/**
 * Max (ADR-0096): room for the answer after deep thinking, kept below what the Anthropic SDK still
 * allows without streaming (about 21k tokens), and the time of a task, since thinking at Max took
 * longer than the 60 s of one question and the turn fell back.
 */
export const MAX_DEPTH_OUTPUT_TOKENS = 20_000

/** The model a turn asks, or why the fixed rules answer instead. */
export type PrimaryModel =
  | { readonly kind: 'model'; readonly slot: ResolvedAiSlotConfig; readonly model: ChatModel; readonly limits: AiTurnLimits }
  /** `failure` is set when the rules answer because the model may not be asked (the day's budget), so the answer says so. */
  | { readonly kind: 'rules'; readonly failure?: AdvisorModelFailure }

/**
 * Which model answers the owl (ADR-0096, #493, ADR-0109): the conversation's own pick or the operator's slot,
 * at the asked depth and pace, within the day's call budget; and the fallback slot when that model fails.
 */
export class AdvisorModelSlots {
  constructor(
    private readonly runtimeConfig: AiRuntimeConfigService,
    private readonly resolveChatModel: ChatModelFactory,
  ) {}

  /**
   * The primary model of a turn. The rules answer when the kill switch is on, no model is configured, the
   * configuration cannot be read, or the day's model calls across all users are spent.
   */
  async primary(request: AdvisorTurnRequest): Promise<PrimaryModel> {
    let slot: ResolvedAiSlotConfig | null = null
    let model: ChatModel | null = null
    let limits: AiTurnLimits = DEFAULT_AI_TURN_LIMITS
    try {
      limits = await this.runtimeConfig.resolveLimits()
      if (!(await this.runtimeConfig.isKillSwitchActive())) {
        slot = withSpokenPace(withDepth(await this.chatSlotFor(request), request.depth), request.spoken === true && request.depth !== 'max')
        model = this.resolveChatModel(slot)
        // The day's model calls across all users are spent (ADR-0109): the rules answer, and say why.
        if (model && slot.enabled && slot.provider !== 'deterministic' && slot.provider !== 'fake' && !((await this.runtimeConfig.takeCallBudget?.(request.callTier ?? 'free')) ?? true)) {
          return { kind: 'rules', failure: { reason: 'unavailable', detail: 'Tageskontingent der SteuerEule für heute aufgebraucht' } }
        }
      }
    } catch {
      model = null
    }
    if (!model || !slot || !slot.enabled || slot.provider === 'deterministic') return { kind: 'rules' }
    return { kind: 'model', slot, model, limits }
  }

  /**
   * The model to ask when the first one fails: the fallback slot, if it is set up and is not the
   * same model with the same key (asking the same thing again helps nobody).
   */
  async failover(primary: ResolvedAiSlotConfig, depth: AdvisorDepth | undefined): Promise<{ readonly config: ResolvedAiSlotConfig; readonly model: ChatModel } | null> {
    try {
      // A Max question stays Max: the fallback thinks at its own deepest level (ADR-0096).
      const config = withDepth(await this.runtimeConfig.resolveSlot('fallback'), depth)
      if (!config.enabled || config.provider === 'deterministic') return null
      if (config.provider === primary.provider && config.model === primary.model && config.apiKey === primary.apiKey) return null
      const model = this.resolveChatModel(config)
      return model ? { config, model } : null
    } catch {
      return null
    }
  }

  /** The conversation's own model, when the user picked one and its provider has a key; else the operator's. */
  private async chatSlotFor(request: AdvisorTurnRequest): Promise<ResolvedAiSlotConfig> {
    const choice = request.chatChoice
    const chosen = choice !== undefined && this.runtimeConfig.resolveChatChoice ? await this.runtimeConfig.resolveChatChoice(choice.provider, choice.model) : null
    return chosen ?? this.runtimeConfig.resolveSlot('advisor_chat')
  }
}

/**
 * In a spoken conversation the wait before the first word is silence (ADR-0115): the model thinks at its
 * lowest level, where the provider offers levels. A question asked with Max keeps its depth.
 */
export function withSpokenPace(config: ResolvedAiSlotConfig, spoken: boolean): ResolvedAiSlotConfig {
  return spoken && config.enabled ? { ...config, thinkingLevel: 'low' } : config
}

/**
 * Max sets the deepest level the model offers (ADR-0096); Gründlich keeps the slot as configured,
 * which is the chat's standard. A provider without a level of its own is left as it is.
 */
export function withDepth(config: ResolvedAiSlotConfig, depth: AdvisorDepth | undefined): ResolvedAiSlotConfig {
  if (depth !== 'max' || !config.enabled) return config
  if (config.provider !== 'anthropic' && config.provider !== 'google-genai' && config.provider !== 'openai') return config
  const setting = depthSetting(config.provider, config.model, 'max')
  if (Object.keys(setting).length === 0) return config
  // Thinking at Max used up the usual 4096 tokens before a word was said: the answer came back empty.
  return { ...config, ...setting, maxTokens: Math.max(config.maxTokens ?? 0, MAX_DEPTH_OUTPUT_TOKENS) }
}
