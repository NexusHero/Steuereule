import { APP_UPDATE_REQUIRED_CODE, APP_VERSION_HEADER, isAppVersionBelow } from '@steuereule/core'
import type { FastifyInstance } from 'fastify'

/** Earlier 2.0.0 binaries include builds without revision headers. A write rollback cannot make them safe. */
const FIRST_REVISION_BUILD = '2.0.1'
export function resolveMinimumAppVersion(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const value = env.MIN_APP_VERSION?.trim()
  if (env.NODE_ENV === 'production' && (!value || isAppVersionBelow(value, FIRST_REVISION_BUILD))) return FIRST_REVISION_BUILD
  return value === undefined || value === '' ? undefined : value
}

/** Probes keep answering for an app that is too old: a deploy must not be marked down by a version rule. */
const EXEMPT_PATH_PREFIX = '/v1/health'

const UPDATE_REQUIRED_MESSAGE = 'Diese Version der SteuerEule-App ist zu alt. Bitte aktualisiere die App im Store.'

/**
 * ADR-0122 rule 12: the API knows a minimum app version and refuses an older app with HTTP 426 and a request to
 * update. Over-the-air updates mean a binary can fall behind the API (tax-rule fixes reach the app without store
 * review), so the protection has to sit in front of every route, the sign-in included: a hook on the root instance,
 * before the guards and the better-auth mount.
 *
 * Only a request that names its version is judged. The web sends no version header and is never affected; a native
 * app that sends one it cannot make sense of is treated as too old (`isAppVersionBelow`).
 */
export function installMinimumAppVersion(fastify: FastifyInstance, minimum: string | undefined): void {
  if (minimum === undefined) return
  fastify.addHook('onRequest', async (request, reply) => {
    const header = request.headers[APP_VERSION_HEADER]
    const version = Array.isArray(header) ? header[0] : header
    if (version === undefined) return
    if ((request.url.split('?')[0] ?? '').startsWith(EXEMPT_PATH_PREFIX)) return
    if (!isAppVersionBelow(version, minimum)) return
    return reply.status(426).send({
      statusCode: 426,
      error: 'Upgrade Required',
      code: APP_UPDATE_REQUIRED_CODE,
      message: UPDATE_REQUIRED_MESSAGE,
      minVersion: minimum,
    })
  })
}
