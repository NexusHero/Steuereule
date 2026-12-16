import { describe, expect, it } from 'vitest'
import { AIMessageChunk } from '@langchain/core/messages'
import { LangGraphAdvisorEngine } from '../src/ki/langgraph-advisor.engine.js'
import { runtime, ScriptedModel } from './fakes/scripted-model.js'
import { buildAdvisorTestKit, collect } from './fakes/advisor-test-kit.js'

describe('mixed Swiss non-return days before the model', () => {
  it.each([59, 60, 61, 29, 30, 35])('asks about private nights instead of giving a country for %i mixed days', async days => {
    const model = new ScriptedModel([new AIMessageChunk({ content: 'Deutschland.' })])
    const { service } = buildAdvisorTestKit(new LangGraphAdvisorEngine(runtime, () => model))
    const period = days < 40 ? 'Halbjahr' : 'Volljahr'
    const message = 'Wohnsitz Deutschland. Grenzgänger Schweiz im ' + period + ' mit ' + days + ' Nichtrückkehrtagen, teils privat und 20 Homeoffice-Tagen. Wo versteuern?'
    const events = await collect(service.streamMessage('local-a', 2025, { message }))
    expect(model.seen).toHaveLength(0)
    expect(events.some(e => e.event === 'action' || e.event === 'twoPaths')).toBe(false)
    const text = events.flatMap(e => e.event === 'token' ? [e.data.text] : []).join('')
    for (const word of ['Wohnsitz', 'Zeitraum', 'Arbeitstage', 'Arbeitsort', 'beruflich', 'privat', 'Homeoffice', 'Nachweis']) expect(text).toContain(word)
    expect(text).not.toContain('Deutschland')
  })

  it.each([
    'Wie wird Schweizer Quellensteuer angerechnet?',
    '60 berufliche Nichtrückkehrtage, keine privaten Übernachtungen. Wo versteuern?',
  ])('does not block a separate or already clarified question: %s', async message => {
    const model = new ScriptedModel([new AIMessageChunk({ content: 'Verstanden.' })])
    const { service } = buildAdvisorTestKit(new LangGraphAdvisorEngine(runtime, () => model))
    await collect(service.streamMessage('local-a', 2025, { message }))
    expect(model.seen).toHaveLength(1)
  })
})
