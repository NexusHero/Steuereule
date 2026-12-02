import { describe, expect, it, vi } from 'vitest'
import { createResettableRateLimitStorage, isFailClosedKey } from '../src/auth/rate-limit-storage.js'

// ADR-0107 H5 (pentest 2026-11-23): a Redis error used to be swallowed silently, dropping every
// better-auth limit, the per-account sign-in limit (D9) and the guest-write limit (D8) to a weaker
// per-process in-memory fallback with no operator signal. The fallback must stay (a Redis blip must
// not lock everyone out), but it must never be silent.
describe('rate-limit storage — Redis fallback is signalled, not silent (ADR-0107 H5)', () => {
  const rule = { window: 10, max: 3 }

  it('calls onDegraded when the configured Redis is unreachable, and still answers from memory', async () => {
    const onDegraded = vi.fn()
    // Port 1 refuses immediately — a dead Redis.
    const storage = createResettableRateLimitStorage({ redisUrl: 'redis://127.0.0.1:1', onDegraded })

    const result = await storage.consume('guest-write:victim', rule)

    expect(result.allowed).toBe(true) // graceful degradation — not fail-closed
    expect(onDegraded).toHaveBeenCalledTimes(1)
    expect(onDegraded.mock.calls[0]![0]).toBeInstanceOf(Error)
  })

  it('sign-in and password-reset limits refuse while Redis is down (audit 2026-12-02)', async () => {
    const storage = createResettableRateLimitStorage({ redisUrl: 'redis://127.0.0.1:1', onDegraded: vi.fn() })
    for (const key of ['sign-in-account:a@example.com', 'password-reset-email:a@example.com', '203.0.113.9/sign-in/email', '203.0.113.9/request-password-reset', '203.0.113.9/reset-password']) {
      const result = await storage.consume(key, rule)
      expect(result.allowed, key).toBe(false)
      expect(result.retryAfter, key).toBeGreaterThan(0)
    }
  })

  it('other keys are not classified as credential limits', () => {
    for (const key of ['guest-write:abc', '203.0.113.9/get-session', '203.0.113.9/oauth2/register', 'verify-password-account:u1']) expect(isFailClosedKey(key), key).toBe(false)
  })

  it('the in-memory fallback still enforces the limit (degraded, but not open)', async () => {
    const onDegraded = vi.fn()
    const storage = createResettableRateLimitStorage({ redisUrl: 'redis://127.0.0.1:1', onDegraded })

    const key = 'guest-write:bruteforce'
    const outcomes = []
    for (let i = 0; i < rule.max + 1; i += 1) outcomes.push((await storage.consume(key, rule)).allowed)

    expect(outcomes.slice(0, rule.max)).toEqual([true, true, true])
    expect(outcomes[rule.max]).toBe(false) // the (max+1)th attempt is still blocked
    expect(onDegraded).toHaveBeenCalled()
  })

  it('without a Redis URL it uses memory directly and never signals degradation', async () => {
    const onDegraded = vi.fn()
    const storage = createResettableRateLimitStorage({ onDegraded })

    await storage.consume('x', rule)

    expect(onDegraded).not.toHaveBeenCalled()
  })
})
