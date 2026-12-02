import type { FastifyInstance } from 'fastify'

/**
 * `Cache-Control: no-store` on every answer whose handler set no cache policy of its own. The API answers with
 * the user's tax data (and, on a refusal, with details about it); without the header a browser may keep an
 * answer in its disk cache, where it outlives the sign-out on a shared computer. A handler that wants an answer
 * cached (the empty form templates) sets its own header and keeps it. Responses a handler writes to the raw
 * socket itself (the event stream, the MCP transport, better-auth) do not pass here and set their own.
 * Must be installed before the routes are registered.
 */
export function installNoStoreDefault(fastify: FastifyInstance): void {
  fastify.addHook('onSend', async (_request, reply) => {
    if (!reply.hasHeader('cache-control')) void reply.header('Cache-Control', 'no-store')
  })
}
