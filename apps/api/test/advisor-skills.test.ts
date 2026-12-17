import { BaseChatModel, type BaseChatModelCallOptions, type BindToolsInput } from '@langchain/core/language_models/chat_models'
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager'
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages'
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs'
import type { Runnable } from '@langchain/core/runnables'
import type { BaseLanguageModelInput } from '@langchain/core/language_models/base'
import { describe, expect, it } from 'vitest'
import { ADVISOR_SKILL_IDS, INTERVIEW_AREA_IDS, isAdvisorSkillId, type AdvisorTurnResult } from '@steuereule/core'
import { DEFAULT_AI_TURN_LIMITS, type AiRuntimeConfigService } from '../src/llm/ai-runtime-config.service.js'
import { LangGraphAdvisorEngine } from '../src/ki/langgraph-advisor.engine.js'
import { skillPrompt } from '../src/ki/advisor-skills.js'
import { SAMPLE_DIGEST as DIGEST } from './fixtures/sample-digest.js'

/** Plays the given replies in order and keeps what it was asked. */
class ScriptedModel extends BaseChatModel {
  public readonly seen: BaseMessage[][] = []
  private index = 0
  constructor(private readonly replies: AIMessage[]) {
    super({})
  }
  _llmType(): string {
    return 'scripted-skill-test'
  }
  override bindTools(_tools: BindToolsInput[]): Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions> {
    return this as unknown as Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions>
  }
  async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    this.seen.push(messages)
    const next = this.replies[this.index++] ?? new AIMessage('Fertig.')
    return { generations: [{ text: String(next.content), message: next }] }
  }
  override async *_streamResponseChunks(messages: BaseMessage[], _options: this['ParsedCallOptions'], _runManager?: CallbackManagerForLLMRun): AsyncGenerator<ChatGenerationChunk> {
    const res = await this._generate(messages)
    const msg = res.generations[0]!.message as AIMessage
    const toolCallChunks = msg.tool_calls?.map((tc, index) => ({ name: tc.name, args: JSON.stringify(tc.args), index, ...(tc.id !== undefined ? { id: tc.id } : {}) }))
    yield new ChatGenerationChunk({
      text: String(msg.content),
      message: new AIMessageChunk({ content: String(msg.content), ...(toolCallChunks && toolCallChunks.length > 0 ? { tool_call_chunks: toolCallChunks } : {}) }),
    })
  }
}

const runtime: AiRuntimeConfigService = {
  async resolveLimits() {
    return DEFAULT_AI_TURN_LIMITS
  },
  async isKillSwitchActive() {
    return false
  },
  async resolveSlot(slot) {
    return { slot, enabled: true, provider: 'google-genai', model: 'gemini-test', apiKey: 'test-key' }
  },
}

const ROUND = {
  questions: [
    { text: 'Zusammen veranlagen?', options: ['Ja', 'Nein'], kind: 'decision', recommended: 'Ja', reason: 'Spart euch 340 €.' },
    { text: 'Gab es einen Umzug?', options: ['Ja', 'Nein', 'Teils'], kind: 'decision', recommended: 'Vielleicht', reason: 'Weil.' },
    { text: 'Hattest du Fortbildungskosten?', options: ['Ja', 'Nein'], recommended: 'Ja', reason: 'Meistens.' },
    { text: 'Was davon hattest du?', options: ['Handwerker', 'Putzhilfe', 'Nichts davon'], kind: 'fact', multiple: true },
  ],
}

async function run(model: ScriptedModel, skill?: 'berater-interview') {
  const engine = new LangGraphAdvisorEngine(runtime, () => model)
  return (await engine.runTurn({ message: 'Fang bitte an.', digest: DIGEST, ...(skill ? { skill } : {}) })) as AdvisorTurnResult
}

// What the model was told: the rules (system) and the case in front of the question (last message).
const systemText = (messages: BaseMessage[]): string => JSON.stringify([messages[0]!.content, messages.at(-1)!.content])

describe('the interview keeps its standing per tax year', () => {
  it('tells the model which areas are still open, only while the interview is on', async () => {
    const on = new ScriptedModel([new AIMessage('Okay.')])
    const engine = new LangGraphAdvisorEngine(runtime, () => on)
    await engine.runTurn({ message: 'Weiter.', digest: DIGEST, skill: 'berater-interview', interview: { kinder: 'not_applicable', arbeit: 'done' } })
    const text = systemText(on.seen[0]!)
    expect(text).toContain('Stand des Interviews')
    expect(text).toMatch(/Noch offen:\\n- grunddaten/)
    expect(text).toMatch(/Trifft nicht zu:\\n- kinder/)
    const off = new ScriptedModel([new AIMessage('Okay.')])
    await new LangGraphAdvisorEngine(runtime, () => off).runTurn({ message: 'Hallo.', digest: DIGEST, interview: { kinder: 'done' } })
    expect(systemText(off.seen[0]!)).not.toContain('Stand des Interviews')
  })

  it('reports the areas the owl settled in this answer, the last word per area winning', async () => {
    const model = new ScriptedModel([
      new AIMessage({
        content: '',
        tool_calls: [
          { name: 'mark_interview_area', args: { area: 'kinder', status: 'done' }, id: 'm1', type: 'tool_call' },
          { name: 'mark_interview_area', args: { area: 'kinder', status: 'not_applicable' }, id: 'm2', type: 'tool_call' },
          { name: 'mark_interview_area', args: { area: 'geheim', status: 'done' }, id: 'm3', type: 'tool_call' },
        ],
      }),
      new AIMessage('Kinder hast du keine, weiter mit der Arbeit.'),
    ])
    const result = await run(model, 'berater-interview')
    expect(result.meta.interviewChanges).toEqual([{ area: 'kinder', status: 'not_applicable' }])
  })
})

describe('skills (#495)', () => {
  it('knows its skills by id', () => {
    expect(ADVISOR_SKILL_IDS).toContain('berater-interview')
    expect(isAdvisorSkillId('berater-interview')).toBe(true)
    expect(isAdvisorSkillId('shell')).toBe(false)
    expect(skillPrompt('berater-interview')).toContain('ask_questions')
  })

  it('the interview works through the intake checklist of the steuerberater skill, without asking for personal data', () => {
    const text = skillPrompt('berater-interview')
    for (const area of INTERVIEW_AREA_IDS) expect(text).toContain(`${area}:`)
    expect(text).toContain('Das Interview ist erst fertig, wenn unter „Noch offen“ kein Bereich mehr steht')
    expect(text).toContain('du empfiehlst keine Antwort')
    expect(text).toContain('Frage nie nach Namen, Steuer-ID, IBAN, Adresse oder Geburtsdatum')
    expect(text).not.toContain('Geburtsdaten')
  })

  it('tells the model about the skill only while it is on', async () => {
    const on = new ScriptedModel([new AIMessage('Okay.')])
    await run(on, 'berater-interview')
    expect(systemText(on.seen[0]!)).toContain('Berater-Interview')
    const off = new ScriptedModel([new AIMessage('Okay.')])
    await run(off)
    expect(systemText(off.seen[0]!)).not.toContain('Berater-Interview')
  })

  it('turns a round of questions into answers to tap: a recommendation only on a decision, and only one of the answers', async () => {
    const model = new ScriptedModel([
      new AIMessage({ content: '', tool_calls: [{ name: 'ask_questions', args: ROUND, id: 'call-1', type: 'tool_call' }] }),
      new AIMessage('Los geht’s mit der ersten Runde.'),
    ])
    const result = await run(model, 'berater-interview')
    const questions = result.meta.questionRound?.questions
    expect(questions).toHaveLength(4)
    expect(questions?.[0]).toEqual({ text: 'Zusammen veranlagen?', options: ['Ja', 'Nein'], kind: 'decision', recommended: 'Ja', reason: 'Spart euch 340 €.' })
    // A pick that is not an answer goes, and its reason with it.
    expect(questions?.[1]).toEqual({ text: 'Gab es einen Umzug?', options: ['Ja', 'Nein', 'Teils'], kind: 'decision' })
    // A fact never carries a recommendation, also when the model sends one.
    expect(questions?.[2]).toEqual({ text: 'Hattest du Fortbildungskosten?', options: ['Ja', 'Nein'], kind: 'fact' })
    expect(questions?.[3]).toEqual({ text: 'Was davon hattest du?', options: ['Handwerker', 'Putzhilfe', 'Nichts davon'], kind: 'fact', multiple: true })
  })

  it('keeps facts about days and unrelated decisions but never recommends a waived deduction', async () => {
    const questions = [
      { text: 'Möchtest du die Homeoffice-Pauschale ansetzen?', kind: 'decision', options: ['Ja', 'Nein'], recommended: 'Ja' },
      { text: 'Soll Person B ihre Homeoffice-Pauschale nutzen?', kind: 'decision', options: ['Ja', 'Nein'] },
      { text: 'An wie vielen Tagen warst du im Homeoffice?', kind: 'fact', options: ['Nie', '80 Tage'] },
      { text: 'Zusammen veranlagen?', kind: 'decision', options: ['Ja', 'Nein'] },
    ]
    const model = new ScriptedModel([
      new AIMessage({ content: '', tool_calls: [{ name: 'ask_questions', args: { questions }, id: 'ask', type: 'tool_call' }] }),
      new AIMessage('Deine nächsten Fragen.'),
    ])
    const digest = { ...DIGEST, commuteAndWorkdays: { ...DIGEST.commuteAndWorkdays, claimHomeOffice: false } }
    const result = await new LangGraphAdvisorEngine(runtime, () => model).runTurn({ message: 'Weiter.', digest, skill: 'berater-interview' })
    expect(result.meta.questionRound?.questions).toEqual(questions.slice(1))
    expect(systemText(model.seen[0]!)).toContain('ausdrücklich abgewählt')
  })

  it('refuses a round with too few answers instead of showing it', async () => {
    const model = new ScriptedModel([
      new AIMessage({ content: '', tool_calls: [{ name: 'ask_questions', args: { questions: [{ text: 'Ja?', options: ['Ja'] }] }, id: 'call-2', type: 'tool_call' }] }),
      new AIMessage('Dann so.'),
    ])
    const result = await run(model, 'berater-interview')
    expect(result.meta.questionRound).toBeUndefined()
  })
})
