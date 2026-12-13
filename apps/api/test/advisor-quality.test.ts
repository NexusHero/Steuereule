import { describe, it, expect, vi } from 'vitest'
import type { ToolMessage } from '@langchain/core/messages'
import { SAMPLE_DIGEST } from './fixtures/sample-digest.js'
import { createToolCallContext, type ToolRoundTurn } from '../src/ki/tools/tool-call-context.js'
import { lookupLegalSourceTool } from '../src/ki/tools/lookup-legal-source.js'
import { readLawTextTool } from '../src/ki/tools/read-law-text.js'
import { readLawForOwl } from '../src/ki/law-text.js'

vi.mock('../src/ki/law-text.js', async importOriginal => ({
  ...await importOriginal<typeof import('../src/ki/law-text.js')>(),
  readLawForOwl: vi.fn(),
}))

function context(args: Record<string, unknown>, taxYear = 2022) {
  const turn: ToolRoundTurn = {
    pendingActions: [], rejectedDrafts: [], pendingTwoPaths: null, choices: [], questionRound: null,
    situationSuggestions: [], noteChanges: [], interviewChanges: [], consentRequested: false, sources: [],
  }
  const toolMessages: ToolMessage[] = []
  const ctx = createToolCallContext({
    call: { name: 'sourceId' in args ? 'lookup_legal_source' : 'read_law_text', args },
    request: { message: 'Rechtslage?', digest: { ...SAMPLE_DIGEST, taxYear } },
    config: undefined, consent: false, makeActionId: () => 'action', turn, toolMessages,
  })
  return { ctx, turn, answer: () => JSON.parse(String(toolMessages[0]?.content)) }
}

describe('law tools', () => {
  it.each(['unknown', 'estg-4-5-6c'])('does not cite an unknown or inapplicable source %s', async sourceId => {
    const args = { sourceId }
    const { ctx, turn, answer } = context(args)
    await lookupLegalSourceTool.run({ name: 'lookup_legal_source', args }, ctx)
    expect(answer().ok).toBe(false)
    expect(turn.sources).toEqual([])
  })
  it.each(['estg-9-1', 'estg-4-5-6c', 'estg-9-1-6'])('records the applicable source %s', async sourceId => {
    const args = { sourceId }
    const { ctx, turn, answer } = context(args, 2025)
    await lookupLegalSourceTool.run({ name: 'lookup_legal_source', args }, ctx)
    expect(answer().ok).toBe(true)
    expect(turn.sources).toEqual([sourceId])
  })
  it.each(['EStG', 'AO'])('separates current wording from reviewed evidence for %s', async law => {
    const args = { law, paragraph: '4' }
    const { ctx, answer } = context(args)
    vi.mocked(readLawForOwl).mockRejectedValueOnce(new Error('offline'))
    await readLawTextTool.run({ name: 'read_law_text', args }, ctx)
    expect(answer()).toMatchObject({ ok: false, year: 2022, reviewed: law === 'EStG' ? { daily: 5 } : null })
  })
})
