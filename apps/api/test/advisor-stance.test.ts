import { BaseChatModel, type BaseChatModelCallOptions, type BindToolsInput } from '@langchain/core/language_models/chat_models'
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager'
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages'
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs'
import type { Runnable } from '@langchain/core/runnables'
import type { BaseLanguageModelInput } from '@langchain/core/language_models/base'
import { describe, expect, it } from 'vitest'
import type { AdvisorAssessmentBrief, AdvisorTurnRequest } from '@steuereule/core'
import { DEFAULT_AI_TURN_LIMITS, type AiRuntimeConfigService, type ResolvedAiSlotConfig } from '../src/llm/ai-runtime-config.service.js'
import { buildCaseBlock, describeTurnContext } from '../src/ki/advisor-prompt.js'
import { LangGraphAdvisorEngine } from '../src/ki/langgraph-advisor.engine.js'
import { SAMPLE_DIGEST as DIGEST } from './fixtures/sample-digest.js'

it('keeps question-specific references out of the cached case and uses only user history', () => {
  const first = { digest: DIGEST, message: 'Homeoffice 2022 Privattext' }
  const next = { digest: DIGEST, message: 'Und wie war das 2024?', history: [
    { role: 'user', content: first.message },
    { role: 'assistant', content: 'Stellplatz' },
  ] as const }
  expect(buildCaseBlock(first)).toBe(buildCaseBlock(next))
  expect(buildCaseBlock(first)).not.toContain('Geprüfte Teilfrage')
  const context = describeTurnContext({ request: next })
  expect(context).toContain('Geprüfte Teilfrage Homeoffice')
  expect(context).not.toMatch(/Privattext|BFH-Fundstellen/)
})

/** Answers once, or fails; keeps every list of messages it was asked with. */
class RecordingModel extends BaseChatModel {
  public readonly seen: BaseMessage[][] = []
  constructor(private readonly outcome: AIMessage | Error = new AIMessage('Okay.')) {
    super({})
  }
  _llmType(): string {
    return 'recording-test'
  }
  override bindTools(_tools: BindToolsInput[]): Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions> {
    return this as unknown as Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions>
  }
  async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    this.seen.push(messages)
    if (this.outcome instanceof Error) throw this.outcome
    return { generations: [{ text: String(this.outcome.content), message: this.outcome }] }
  }
  override async *_streamResponseChunks(messages: BaseMessage[], _options: this['ParsedCallOptions'], _runManager?: CallbackManagerForLLMRun): AsyncGenerator<ChatGenerationChunk> {
    const res = await this._generate(messages)
    const text = String(res.generations[0]!.message.content)
    yield new ChatGenerationChunk({ text, message: new AIMessageChunk({ content: text }) })
  }
}

function runtime(provider: ResolvedAiSlotConfig['provider'], fallback?: ResolvedAiSlotConfig['provider']): AiRuntimeConfigService {
  return {
    async resolveLimits() {
      return DEFAULT_AI_TURN_LIMITS
    },
    async isKillSwitchActive() {
      return false
    },
    async resolveSlot(slot) {
      if (slot === 'fallback') return fallback ? { slot, enabled: true, provider: fallback, model: 'second', apiKey: 'k2' } : { slot, enabled: false, provider: 'deterministic', model: 'deterministic-fallback', apiKey: null }
      return { slot, enabled: true, provider, model: 'first', apiKey: 'k1' }
    },
  }
}

// What the model was told: the rules (system) and the case in front of the question (last message).
const systemText = (messages: BaseMessage[]): string => JSON.stringify([messages[0]!.content, messages.at(-1)!.content])
const STANCE = 'Beraterhaltung (gilt immer)'
const ADVOCATE = 'keinen Euro mehr zahlt, als das Gesetz verlangt'

async function turn(engine: LangGraphAdvisorEngine, extra: Partial<AdvisorTurnRequest> = {}) {
  await engine.runTurn({ message: 'Was kann ich absetzen?', digest: DIGEST, ...extra })
}

describe('the advisor stance is in every model call (#499, #501)', () => {
  const REQUESTS: readonly [string, Partial<AdvisorTurnRequest>][] = [
    ['a plain question', {}],
    ['with a mask open', { activeScreen: 'lstb' }],
    ['with the interview skill', { skill: 'berater-interview' }],
    ['the forgotten check', { planRequired: true }],
    ['the savings plan', { planRequired: true, task: 'savings-plan' }],
    ['the assessment check', { planRequired: true, task: 'assessment-check' }],
    ['with a history', { history: [{ role: 'user', content: 'Hallo' }, { role: 'assistant', content: 'Hallo!' }] }],
  ]

  it.each(REQUESTS)('%s', async (_name, extra) => {
    for (const provider of ['google-genai', 'anthropic', 'openai'] as const) {
      const model = new RecordingModel()
      await turn(new LangGraphAdvisorEngine(runtime(provider), () => model), extra)
      expect(model.seen.length, provider).toBeGreaterThan(0)
      for (const messages of model.seen) {
        expect(systemText(messages), provider).toContain(STANCE)
        expect(systemText(messages), provider).toContain(ADVOCATE)
      }
    }
  })

  it('builds the taxable income openly and names what the tax office asks for (steuerberater skill)', async () => {
    const model = new RecordingModel()
    await turn(new LangGraphAdvisorEngine(runtime('google-genai'), () => model))
    const text = systemText(model.seen[0]!)
    expect(text).toContain('Gesamtbetrag der Einkünfte')
    expect(text).toContain('nur wenn sie günstiger sind als das Kindergeld (§ 31 EStG)')
    expect(text).toContain('Für die Erklärung dieses Nutzers gilt die Schätzung der App')
    expect(text).toContain('was das Finanzamt bei solchen Angaben typischerweise nachfragt')
    // Days actually travelled have their own field and are never turned into days off (ADR-0093).
    expect(text).toContain('trägst du genau diese Zahl als `commute.travelDays` ein')
    expect(text).not.toContain('Trage dann die Differenz')
    expect(text).toContain('kürzeste Straßenverbindung')
    // Found by the eval: after a draft the owl answered with nothing but „draft prepared“.
    expect(text).toContain('Ein Entwurf ersetzt nie die Antwort')
    // Further Werbungskosten and childcare have their fields (ADR-0076).
    expect(text).toContain('commute.workEquipmentEur')
    expect(text).toContain('commute.accountFeesEur')
    expect(text).toContain('kind.childcareEur')
    // Laws change: a norm that carries the answer is read in today's wording first.
    expect(text).toContain('liest du vorher ihren heutigen Wortlaut mit `read_law_text`')
    expect(text).toContain('für dieses Jahr eine andere Fassung gelten kann')
  })

  it('also when the fallback model answers', async () => {
    const first = new RecordingModel(new Error('[503] overloaded'))
    const second = new RecordingModel()
    await turn(new LangGraphAdvisorEngine(runtime('google-genai', 'anthropic'), (config) => (config.model === 'first' ? first : second)))
    expect(second.seen.length).toBe(1)
    expect(systemText(second.seen[0]!)).toContain(STANCE)
  })
})

describe('the situation is the start of every case prompt (#501)', () => {
  it('comes first, with the user’s own words', () => {
    const text = buildCaseBlock({ digest: DIGEST, situation: 'Wir bauen 2027 ein Haus.' })
    expect(text.startsWith('Situation des Haushalts')).toBe(true)
    expect(text).toContain('Wir bauen 2027 ein Haus.')
  })

  it('reaches the model in a turn', async () => {
    const model = new RecordingModel()
    await turn(new LangGraphAdvisorEngine(runtime('google-genai'), () => model), { situation: 'Elternzeit ab März 2026.' })
    expect(systemText(model.seen[0]!)).toContain('Elternzeit ab März 2026.')
  })
})

describe('the figures of the tax year are in every case prompt', () => {
  it('come from the verified table, for the year of the case', () => {
    const text = buildCaseBlock({ digest: DIGEST })
    expect(text).toContain('Werte für das Steuerjahr 2025')
    expect(text).toContain('- Kindergeld je Kind/Monat: 255')
    expect(text).toContain('- Kinderbetreuung: 80 %, max. 4.800')
    expect(buildCaseBlock({ digest: { ...DIGEST, taxYear: 2024 } })).toContain('- Kinderbetreuung: 2/3, max. 4.000')
  })
})

describe('dates that can save or cost money', () => {
  it('are in the case prompt with today’s date, from the law only', () => {
    const text = buildCaseBlock({ digest: DIGEST, today: '2026-11-13' })
    expect(text).toContain('Heute ist der 13.11.2026.')
    expect(text).toContain('15.12.2026: Verlustbescheinigung')
    expect(text).toContain('31.12.2026: Letzter Tag für Zahlungen, die noch für 2026 zählen')
  })
})

describe('tasks of the owl (#501)', () => {
  const prompt = (task: 'savings-plan' | 'assessment-check', assessment?: AdvisorAssessmentBrief) => buildCaseBlock({ digest: DIGEST, task, assessment })

  it('the savings plan works through the levers the app found, in a fixed outline', () => {
    const text = prompt('savings-plan')
    expect(text).toContain('Sparplan')
    expect(text).toContain('Handwerker und haushaltsnahe Dienste')
    expect(text).toContain('Das kannst du jetzt mitnehmen')
    expect(text).toContain('Für das laufende und das nächste Jahr')
    expect(text).toContain('Nenne keinen Betrag, den kein Werkzeug gerechnet hat')
  })

  it('the assessment check invents nothing while no notice is recorded', () => {
    const text = prompt('assessment-check')
    expect(text).toContain('noch nicht in der App erfasst')
    expect(text).toContain('Erfinde keine Abweichungen')
  })

  it('the assessment check gets the app’s own figures and the deadline', () => {
    const text = prompt('assessment-check', { recorded: true, status: 'erfasst', deviations: [{ field: 'werbungskosten', assessedEur: 1230, calculatedEur: 2100, differenceEur: -870 }], calculationIncomplete: false, appealDaysLeft: 12 })
    expect(text).toContain('Abweichung „werbungskosten“: Bescheid 1230 €, Erklärung 2100 €, Unterschied -870 €')
    expect(text).toContain('noch 12 Tage')
    expect(text).toContain('formuliere den Einspruch aus')
  })

  it('says so when the deadline has passed', () => {
    expect(prompt('assessment-check', { recorded: true, status: 'erfasst', deviations: [], calculationIncomplete: false, appealDaysLeft: 0 })).toContain('abgelaufen')
  })

  it('no task, no task text', () => {
    expect(buildCaseBlock({ digest: DIGEST })).not.toContain('Aufgabe für diese Antwort')
  })
})

it('refreshes current interview values after chat history when users change a field by hand', () => {
  const context = describeTurnContext({ request: {
    digest: { ...DIGEST, catalogExpenses: { ...DIGEST.catalogExpenses, donationsEur: 185.09 }, interviewChoices: { einkuenfte: 'Beides' } },
    message: 'Wie ist der aktuelle Stand?',
    history: [{ role: 'assistant', content: 'Es sind 180 € erfasst.' }],
  } })
  expect(context).toContain('"donationsEur":185.09')
  expect(context).toContain('"einkuenfte":"Beides"')
  expect(context).not.toContain('180 €')
})

it('does not infer cash receipts from invoices and a single late payment', () => {
  const request = {
    digest: DIGEST,
    message: 'Ich ermittle per EÜR. Eine Zahlung kam erst im Januar des Folgejahrs.',
    history: [{ role: 'user' as const, content: 'Ich schrieb Rechnungen über 38.000 Euro. Privattext' }],
  }
  const context = describeTurnContext({ request })
  expect(context).toContain('Restbetrag nur unter der ausdrücklichen Annahme')
  expect(context).toContain('regelmäßig wiederkehrende')
  expect(context).toContain('[estg-11-1]')
  expect(context).not.toMatch(/38.000|Privattext/)
  expect(describeTurnContext({ request: { ...request, message: 'Mein Weg zur Arbeit?' } })).not.toContain('Restbetrag')
})
