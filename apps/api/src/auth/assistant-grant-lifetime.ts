import { createHash } from 'node:crypto'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import type { BetterAuthPlugin } from 'better-auth'

import { SESSION_ABSOLUTE_MAX_AGE_MS } from './session-lifetime.js'

/**
 * How long an assistant connection lives after the sign-in that granted it (ADR-0052 amendment 13).
 *
 * better-auth's refresh tokens slide: each refresh issues a new one valid for another `refreshTokenExpiresIn`, so a
 * connection in use never ends. The sign-in behind the grant carried the second factor (ADR-0117); a refresh does
 * not. The connection therefore lives no longer than the session that granted it may (ADR-0103), and then the
 * assistant has to send the person through the sign-in again.
 */
export const ASSISTANT_GRANT_MAX_AGE_MS = SESSION_ABSOLUTE_MAX_AGE_MS

const TOKEN_PATH = '/oauth2/token'

/**
 * Whether a grant whose sign-in happened at `authTime` may still be refreshed. A grant without a readable sign-in
 * time is refused: the limit cannot be checked, and the assistant only has to connect again.
 */
export function isAssistantGrantWithinMaxAge(authTime: Date | string | number | null | undefined, now = Date.now()): boolean {
  if (authTime === null || authTime === undefined) return false
  const signedInAt = new Date(authTime).getTime()
  if (Number.isNaN(signedInAt)) return false
  return now - signedInAt < ASSISTANT_GRANT_MAX_AGE_MS
}

/**
 * The key better-auth stores a refresh token under. The provider runs with its defaults (no `storeTokens`, no
 * `prefix`, no `formatRefreshToken`): a SHA-256 hash, base64url without padding, the same as for the access tokens
 * `UserContextGuard` looks up.
 */
function storedRefreshTokenKey(refreshToken: string): string {
  return createHash('sha256').update(refreshToken).digest('base64url')
}

/**
 * Refuses a refresh once the grant's sign-in is {@link ASSISTANT_GRANT_MAX_AGE_MS} old, with `invalid_grant`
 * (RFC 6749 §5.2), the answer on which a client starts the authorization again. An unknown token is left to the
 * provider, which answers it the same way.
 */
export const assistantGrantLifetimePlugin: BetterAuthPlugin = {
  id: 'assistant-grant-lifetime',
  hooks: {
    before: [
      {
        matcher: (context) => context.path === TOKEN_PATH,
        handler: createAuthMiddleware(async (ctx) => {
          const body = ctx.body as { grant_type?: unknown; refresh_token?: unknown } | undefined
          if (body?.grant_type !== 'refresh_token' || typeof body.refresh_token !== 'string' || body.refresh_token.length === 0) return
          const row = (await ctx.context.adapter.findOne({
            model: 'oauthRefreshToken',
            where: [{ field: 'token', value: storedRefreshTokenKey(body.refresh_token) }],
          })) as { authTime?: Date | string | null } | null
          if (!row) return
          if (isAssistantGrantWithinMaxAge(row.authTime)) return
          throw new APIError('BAD_REQUEST', {
            error: 'invalid_grant',
            error_description: 'The sign-in behind this connection is too old; authorize again.',
          })
        }),
      },
    ],
  },
}
