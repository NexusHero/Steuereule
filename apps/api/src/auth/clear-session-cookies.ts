import { getCookies } from 'better-auth/cookies'
import type { FastifyReply } from 'fastify'
import type { BetterAuthBundle } from './better-auth.js'

/** Expire the original cookie on its own path and domain, including the Secure prefix on HTTPS. */
export function clearSessionCookies(reply: FastifyReply, bundle: BetterAuthBundle, cookies: Record<string, string | undefined>) {
  const { sessionToken, sessionData, dontRememberToken } = getCookies(bundle.auth.options)
  function expire(name: string, { secure, httpOnly, sameSite, path, domain, partitioned }: typeof sessionToken.attributes) {
    void reply.clearCookie(name, {
      path, secure, httpOnly, sameSite: sameSite.toLowerCase() as 'lax' | 'strict' | 'none',
      ...(domain ? { domain } : {}), ...(partitioned ? { partitioned } : {}),
    })
  }
  expire(bundle.sessionCookieName, sessionToken.attributes)
  for (const name of Object.keys(cookies)) {
    if (name === dontRememberToken.name) expire(name, dontRememberToken.attributes)
    if (name === sessionData.name || (name.startsWith(sessionData.name + '.') && /^\d+$/.test(name.slice(sessionData.name.length + 1)))) {
      expire(name, sessionData.attributes)
    }
  }
}
