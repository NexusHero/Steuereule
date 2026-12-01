import type { BetterAuthPlugin } from 'better-auth'
import { APIError } from 'better-auth/api'

/**
 * Every endpoint of the OAuth provider that writes a client's metadata. The update endpoints carry it under `update`.
 * Client ID Metadata Documents cannot carry a back-channel logout target at all (the plugin refuses it there).
 */
const CLIENT_WRITE_PATHS: Readonly<Record<string, 'body' | 'update'>> = {
  '/oauth2/register': 'body',
  '/oauth2/create-client': 'body',
  '/admin/oauth2/create-client': 'body',
  '/oauth2/update-client': 'update',
  '/admin/oauth2/update-client': 'update',
}

const BACKCHANNEL_FIELDS = ['backchannel_logout_uri', 'backchannel_logout_session_required'] as const

/**
 * Back-channel logout is off for every client (ADR-0052 amendment 12). On logout the plugin POSTs a token to the
 * address the client registered, through the global `fetch`, from inside the VPC that reaches the database and
 * Redis. Its own check reads the host name as written and never resolves it, and the delivery has no seam where
 * the resolved address could be checked, so a name pointed at a private address (at registration or later) would
 * be reached. No assistant uses back-channel logout, so the field is refused instead of being checked.
 */
export function refuseBackchannelLogout(path: string, body: unknown): void {
  const carrier = CLIENT_WRITE_PATHS[path]
  if (!carrier || typeof body !== 'object' || body === null) return
  const metadata = carrier === 'update' ? (body as { update?: unknown }).update : body
  if (typeof metadata !== 'object' || metadata === null) return
  if (BACKCHANNEL_FIELDS.some((field) => (metadata as Record<string, unknown>)[field] !== undefined)) {
    throw new APIError('BAD_REQUEST', { error: 'invalid_client_metadata', error_description: 'Back-channel logout is not supported.' })
  }
}

/** Metadata as the server behaves: the plugin advertises back-channel logout whenever the jwt plugin is on. */
export function withoutBackchannelLogout<T extends object>(metadata: T): T & { backchannel_logout_supported: false; backchannel_logout_session_supported: false } {
  return { ...metadata, backchannel_logout_supported: false, backchannel_logout_session_supported: false }
}

/**
 * The OAuth provider plugin with its discovery documents corrected. The plugin answers
 * `/api/auth/.well-known/{oauth-authorization-server,openid-configuration}` from its own `onRequest`, which runs
 * before any hook, so the answer is rewritten where it is produced.
 */
export function withBackchannelLogoutOff<P extends BetterAuthPlugin>(plugin: P): P {
  const onRequest = plugin.onRequest
  if (!onRequest) return plugin
  return {
    ...plugin,
    async onRequest(request, ctx) {
      const answered = await onRequest(request, ctx)
      if (!answered || !('response' in answered)) return answered
      const { response } = answered
      if (!response.ok || request.method !== 'GET' || !response.headers.get('content-type')?.includes('application/json')) return answered
      const metadata = (await response.json()) as object
      const headers = new Headers(response.headers)
      headers.delete('content-length')
      return { response: new Response(JSON.stringify(withoutBackchannelLogout(metadata)), { status: response.status, headers }) }
    },
  }
}
