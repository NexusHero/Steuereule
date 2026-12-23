import { describe, expect, it } from 'vitest'
import { ASSISTANT_GRANT_MAX_AGE_MS, isAssistantGrantWithinMaxAge } from '../src/session/assistant-grant-lifetime.js'
import { SESSION_ABSOLUTE_MAX_AGE_MS } from '../src/session/session-lifetime.js'

describe('assistant grant lifetime (ADR-0052 amendment 13)', () => {
  const now = Date.parse('2026-12-07T12:00:00Z')

  it('lasts as long as a session may: the sign-in behind both carried the second factor', () => {
    expect(ASSISTANT_GRANT_MAX_AGE_MS).toBe(SESSION_ABSOLUTE_MAX_AGE_MS)
  })

  it('accepts a grant whose sign-in is younger than the limit', () => {
    expect(isAssistantGrantWithinMaxAge(new Date(now - ASSISTANT_GRANT_MAX_AGE_MS + 1000), now)).toBe(true)
  })

  it('refuses a grant whose sign-in is as old as the limit or older', () => {
    expect(isAssistantGrantWithinMaxAge(new Date(now - ASSISTANT_GRANT_MAX_AGE_MS), now)).toBe(false)
    expect(isAssistantGrantWithinMaxAge(new Date(now - ASSISTANT_GRANT_MAX_AGE_MS - 1), now)).toBe(false)
  })

  it('refuses a grant without a sign-in time or with one that cannot be read', () => {
    expect(isAssistantGrantWithinMaxAge(null, now)).toBe(false)
    expect(isAssistantGrantWithinMaxAge(undefined, now)).toBe(false)
    expect(isAssistantGrantWithinMaxAge('not a date', now)).toBe(false)
  })
})
