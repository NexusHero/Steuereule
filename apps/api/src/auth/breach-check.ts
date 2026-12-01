import { Logger } from '@nestjs/common'
import { APIError, type BetterAuthPlugin } from 'better-auth'
import { hashPassword } from 'better-auth/crypto'

const logger = new Logger('HibpFailOpen')

/**
 * How long a sign-up, password change or reset waits for the Have I Been Pwned range lookup. better-auth's plugin
 * sets no bound of its own, and the lookup runs while the user's request waits. The range API is served from a CDN
 * and answers in well under a second; 3 s leaves room for a slow path, and past it the check fails open (ADR-0012
 * §5) so a slow provider costs the user at most 3 s. The abandoned lookup is ended by Node's own fetch limits
 * (undici: 300 s for headers and for the body); nothing waits on it.
 */
export const BREACH_CHECK_TIMEOUT_MS = 3_000

export function isBreachedPasswordError(error: unknown): boolean {
  return (
    error instanceof APIError &&
    error.status === 'BAD_REQUEST' &&
    (error.body as { code?: string } | undefined)?.code === 'PASSWORD_COMPROMISED'
  )
}

class BreachCheckTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`no answer within ${timeoutMs} ms`)
    this.name = 'BreachCheckTimeoutError'
  }
}

/**
 * Wraps the hash that haveIBeenPwned() installed (it must come right after that plugin): a confirmed breach is
 * refused, any other failure of the check, a timeout included, fails open and hashes the password unchecked
 * (ADR-0012 §5).
 */
export function createHibpFailOpenPlugin({ timeoutMs = BREACH_CHECK_TIMEOUT_MS }: { timeoutMs?: number } = {}): BetterAuthPlugin {
  return {
    id: 'hibp-fail-open',
    init(ctx) {
      const checked = ctx.password.hash
      return {
        context: {
          password: {
            ...ctx.password,
            async hash(password: string): Promise<string> {
              const check = checked(password)
              // Past the deadline nobody awaits the check; its late failure must not surface as an unhandled rejection.
              check.catch(() => {})
              let timer: NodeJS.Timeout | undefined
              const deadline = new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new BreachCheckTimeoutError(timeoutMs)), timeoutMs)
              })
              try {
                return await Promise.race([check, deadline])
              } catch (error) {
                if (isBreachedPasswordError(error)) throw error
                logger.warn(`HIBP breach check failed (treated as a provider outage) — failing open per ADR-0012 §5: ${String(error)}`)
                return hashPassword(password)
              } finally {
                clearTimeout(timer)
              }
            },
          },
        },
      }
    },
  }
}

export const hibpFailOpenPlugin: BetterAuthPlugin = createHibpFailOpenPlugin()
