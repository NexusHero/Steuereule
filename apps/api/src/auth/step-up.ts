import { providerRetired } from './recovery-key.js'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { disconnectAssistants } from '../session/oauth-grant-models.js'
import { ENROL_COOKIE } from './passkey-enrolment.js'
import type { BetterAuthPlugin } from 'better-auth'

import { assertStepUp, isFreshSession, needsStepUp, needsStepUpWithSecondFactor, StepUpRefusedError, STEP_UP_WINDOW_MS } from './step-up-policy.js'

/**
 * Step-up authentication for the better-auth endpoints the step-up rule names (`step-up-policy.ts`, ADR-0106
 * D2/D5, beta review P6).
 *
 * `session.freshAge` stays 0 because the device list depends on it (ADR-0027), so better-auth's own
 * fresh-session check never fires. These paths need either a session younger than {@link STEP_UP_WINDOW_MS}
 * (a fresh sign-in) or a password re-entered on `/verify-password` within that window, recorded for this one
 * session.
 *
 * An account with 2FA enabled gets no grant for a password alone: `/verify-password` refuses it with
 * {@link SECOND_FACTOR_REQUIRED_CODE} (403) before the password is even checked, and the web app signs in again in
 * place instead (WEB-50). That re-sign-in needs no grant either, because better-auth (1.7) ends it in a NEW session,
 * which is fresh: `/two-factor/verify-totp|verify-otp|verify-backup-code` create a session only when they complete a
 * sign-in challenge (no session on the request), and `/passkey/verify-authentication` always creates one. Called
 * with an existing session, the second-factor endpoints create nothing and do not count failed attempts, so a grant
 * recorded there would turn them into an unthrottled code oracle; they record none.
 *
 * The endpoints that manage the factor itself (`BETTER_AUTH_STEP_UP_WITH_SECOND_FACTOR`) fall under the rule
 * once the account has 2FA: the password in their body is, for such an account, the password alone again.
 */
export { isFreshSession, STEP_UP_WINDOW_MS }

export const VERIFY_PASSWORD_PATH = '/verify-password'
export const STEP_UP_REQUIRED_CODE = 'FRESH_AUTH_REQUIRED'
/** `/verify-password` answers this for an account with 2FA: a password alone is not its step-up. */
export const SECOND_FACTOR_REQUIRED_CODE = 'SECOND_FACTOR_REQUIRED'

export function stepUpIdentifier(sessionId: string): string {
  return `step-up:${sessionId}`
}

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]
type FoundSession = Awaited<ReturnType<typeof getSessionFromCtx>>

/** Refuses the request unless its session is fresh or carries a step-up grant (`assertStepUp`). */
async function requireStepUp(ctx: HookContext, found: FoundSession): Promise<void> {
  try {
    await assertStepUp({
      session: found ? { id: found.session.id, userId: found.user.id, createdAt: found.session.createdAt } : null,
      hasGrant: async (sessionId) => {
        const record = await ctx.context.internalAdapter.findVerificationValue(stepUpIdentifier(sessionId))
        return record !== null && record !== undefined && new Date(record.expiresAt).getTime() > Date.now()
      },
    })
  } catch (error) {
    if (!(error instanceof StepUpRefusedError)) throw error
    // Every endpoint under the rule needs a session; refusing here does not rely on each of them saying so.
    if (error.reason !== 'stale') throw new APIError('UNAUTHORIZED', { message: 'Dafür musst du angemeldet sein.' })
    throw new APIError('FORBIDDEN', {
      code: STEP_UP_REQUIRED_CODE,
      message: 'Bitte bestätige, dass du es bist, bevor du das änderst.',
    })
  }
}

export const stepUpPlugin: BetterAuthPlugin = {
  id: 'step-up',
  hooks: {
    before: [
      {
        matcher: (context) => needsStepUp(context.path),
        handler: createAuthMiddleware(async (ctx) => {
          // Declining an assistant takes nothing away from the account: only approving it needs the step-up.
          if (ctx.path === '/oauth2/consent' && (ctx.body as { accept?: unknown } | undefined)?.accept !== true) return
          const current = await getSessionFromCtx(ctx)
          // A new account has no session. The passkey plugin requires the short-lived
          // registration permit on both calls and binds the ceremony to its source.
          if (!current && (ctx.path === '/passkey/generate-register-options' || ctx.path === '/passkey/verify-registration') && ctx.getCookie(ENROL_COOKIE)) return
          await requireStepUp(ctx, current)
          if (current && ctx.path === '/passkey/delete-passkey') {
            const owner = current.user.id
            const accounts = await ctx.context.internalAdapter.findAccounts(owner)
            if (accounts.length === 0 || await providerRetired(ctx.context.internalAdapter, owner)) {
              const count = await ctx.context.adapter.count({ model: 'passkey', where: [{ field: 'userId', value: owner }] })
              if (count <= 1) throw new APIError('BAD_REQUEST', { code: 'LAST_PASSKEY', message: 'Richte zuerst einen weiteren Passkey ein.' })
            }
          }
        }),
      },
      {
        // The endpoints that manage the second factor: stepped up once the account has one.
        matcher: (context) => needsStepUpWithSecondFactor(context.path),
        handler: createAuthMiddleware(async (ctx) => {
          const found = await getSessionFromCtx(ctx)
          // Without a session the endpoint refuses on its own; without 2FA the password in the body is the proof.
          if ((found?.user as { twoFactorEnabled?: unknown } | undefined)?.twoFactorEnabled !== true) return
          await requireStepUp(ctx, found)
        }),
      },
      {
        matcher: (context) => context.path === VERIFY_PASSWORD_PATH,
        handler: createAuthMiddleware(async (ctx) => {
          const found = await getSessionFromCtx(ctx)
          if ((found?.user as { twoFactorEnabled?: unknown } | undefined)?.twoFactorEnabled !== true) return
          throw new APIError('FORBIDDEN', {
            code: SECOND_FACTOR_REQUIRED_CODE,
            message: 'Bestätige mit deinem zweiten Faktor: melde dich dafür kurz neu an.',
          })
        }),
      },
    ],
    after: [
      {
        matcher: (context) => context.path === VERIFY_PASSWORD_PATH,
        handler: createAuthMiddleware(async (ctx) => {
          if (ctx.context.returned instanceof APIError) return
          const session = ctx.context.newSession ?? ctx.context.session ?? (await getSessionFromCtx(ctx))
          if (!session) return
          const identifier = stepUpIdentifier(session.session.id)
          await ctx.context.internalAdapter.deleteVerificationByIdentifier(identifier)
          await ctx.context.internalAdapter.createVerificationValue({
            identifier,
            value: session.user.id,
            expiresAt: new Date(Date.now() + STEP_UP_WINDOW_MS),
          })
        }),
      },
    ],
  },
}

/**
 * A password change ends every assistant connection of the account (ADR-0106 D5): its refresh tokens can
 * no longer mint access tokens, and deleting the consent stops the access tokens already issued, because
 * every bearer request re-checks it (ADR-0052 §10). The user links an assistant again afterwards.
 */
export { OAUTH_GRANT_MODELS } from '../session/oauth-grant-models.js'

export const revokeOauthGrantsOnPasswordChangePlugin: BetterAuthPlugin = {
  id: 'revoke-oauth-grants-on-password-change',
  hooks: {
    after: [
      {
        matcher: (context) => context.path === '/change-password',
        handler: createAuthMiddleware(async (ctx) => {
          if (ctx.context.returned instanceof APIError) return
          const userId = ctx.context.newSession?.user.id ?? ctx.context.session?.user.id
          if (!userId) return
          await disconnectAssistants(ctx.context.adapter, userId)
        }),
      },
    ],
  },
}
