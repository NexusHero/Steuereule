import { expect, it, vi } from 'vitest'
import type { AdvisorTurnResult } from '@steuereule/core'
import { LangGraphAdvisorEngine } from '../../src/ki/langgraph-advisor.engine.js'
import { EnvAiRuntimeConfigService } from '../../src/llm/ai-runtime-config.service.js'
import { SAMPLE_DIGEST } from '../fixtures/sample-digest.js'

// Explicit opt-in. The Gemini outage is local. Claude receives the synthetic fixture through
// the normal model factory, prompts, tools and streaming client. No database or real user data.
const key = process.env.AI_EVAL_ANTHROPIC_API_KEY?.trim()

it.skipIf(!key)('streams a real Claude answer after a Gemini timeout', { retry: 0 }, async () => {
  const runtime = new EnvAiRuntimeConfigService({
    AI_ADVISOR_PROVIDER: 'google-genai',
    GEMINI_API_KEY: 'offline-primary',
    AI_FALLBACK_PROVIDER: 'anthropic',
    AI_FALLBACK_MODEL: process.env.AI_EVAL_ANTHROPIC_MODEL,
    ANTHROPIC_API_KEY: key,
  })
  const fallback = await runtime.resolveSlot('fallback')
  const send = globalThis.fetch
  let outage = false
  let switched = false
  let tokens = 0
  const statuses: number[] = []
  const results: AdvisorTurnResult[] = []
  vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.origin === 'https://generativelanguage.googleapis.com') {
      outage = true
      return Response.json({ error: { code: 408, message: 'request timed out' } }, { status: 408 })
    }
    if (url.origin !== 'https://api.anthropic.com' || url.pathname !== '/v1/messages') throw new Error('Unexpected provider request')
    const response = await send(input, { ...init, redirect: 'error' })
    statuses.push(response.status)
    return response
  })
  try {
    const engine = new LangGraphAdvisorEngine(runtime)
    for await (const event of engine.streamTurn({ message: 'Welches Steuerjahr ist in meiner Steuerakte aktiv? Bitte antworte kurz.', digest: SAMPLE_DIGEST })) {
      if (event.event === 'status' && event.data.text.includes('Die Eule fragt Claude')) switched = true
      if (event.event === 'token' && switched) tokens++
      if (event.event === 'done') results.push(event.data as AdvisorTurnResult)
    }
  } finally {
    vi.unstubAllGlobals()
  }
  expect(outage).toBe(true)
  expect(switched).toBe(true)
  expect(statuses.at(-1)).toBe(200)
  expect(results).toHaveLength(1)
  expect(results[0]).toMatchObject({ mode: 'langgraph', provider: 'anthropic', model: fallback.model, primaryFailure: { reason: 'timeout' } })
  expect(results[0]?.replyText).toContain(String(SAMPLE_DIGEST.taxYear))
  expect(tokens).toBeGreaterThan(0)
})
