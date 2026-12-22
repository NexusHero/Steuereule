import { Inject, Injectable, Logger, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { defer, lastValueFrom, tap } from 'rxjs'
import { currentDatabaseIdentity } from './database-identity.js'
import { CaseWrites } from './case-writes.js'
import { ConflictError, PreconditionRequiredError } from './domain-error.js'
import { caseRoute, revisionHeader } from './case-contract.js'

const log = new Logger('CaseRevision')

function checkPresence(request: FastifyRequest) {
  if (request.headers[revisionHeader] !== undefined) return
  const body = request.body as { revision?: unknown } | undefined
  if (request.routeOptions.url === '/v1/stammdaten' && typeof body?.revision === 'string') return
  // Count one event per request. No URI parameters, user, payload or revision.
  // The HTTP server enables only warn and error in production.
  log.warn(request.routeOptions.url === '/v1/stammdaten' ? 'legacy_master_put' : 'unversioned_case_write')
  const required = process.env.REQUIRE_WRITE_REVISION ?? String(process.env.NODE_ENV === 'production')
  if (required === 'true') {
    throw new PreconditionRequiredError('REVISION_REQUIRED',
      'Nicht gespeichert. Bitte Eingaben kopieren, die App aktualisieren oder die Webseite neu laden und die Angaben erneut prüfen.')
  }
}

// Remote retrieval, submission and provider calls must never keep a PostgreSQL
// transaction open across the network. The upload is additive and cannot replace a receipt.
function externalOperation(path: string) {
  return path === '/v1/belege/upload' || /\/(uebermittlung|belegabruf|bescheid\/abholung)(\/|$)/.test(path)
}

function validate(path: string, supplied: string | string[], reply: FastifyReply) {
  return (current: string) => {
    if (supplied === current) return
    // A multipart upload creates a new receipt. It cannot replace an existing field.
    if (path === '/v1/belege/upload') return 'preserve-baseline' as const
    if (path.includes('/advisor/actions/') && path.includes('apply')) {
      reply.header(revisionHeader, current)
      throw new ConflictError('ADVISOR_CASE_CHANGED', 'Steuerdaten wurden zwischenzeitlich geändert. Bitte vor der Übernahme prüfen.')
    }
    if (path.includes('/bestaetigung/')) throw new ConflictError('CONFIRMATION_STALE', 'Bitte die aktualisierten Angaben prüfen.')
    throw new ConflictError('CASE_CHANGED', 'Die Daten wurden inzwischen geändert. Bitte neu laden.')
  }
}

@Injectable()
export class CaseRevisionInterceptor implements NestInterceptor {
  constructor(@Inject(CaseWrites) private readonly writes: CaseWrites) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== 'http') return next.handle()
    const http = context.switchToHttp()
    const request = http.getRequest<FastifyRequest>()
    const identity = currentDatabaseIdentity()
    const owner = identity?.kind === 'user' ? identity.userId : null
    const path = request.routeOptions.url
    if (!owner || !path || !caseRoute(path, request.method)) return next.handle()
    const reply = http.getResponse<FastifyReply>()
    const writing = !['GET', 'HEAD'].includes(request.method)
    if (writing) checkPresence(request)
    // Preserve the form's own baseline through background reads and the three-way merge.
    if (path === '/v1/stammdaten') {
      const header = request.headers[revisionHeader]
      if (writing && typeof header === 'string' && request.body && typeof request.body === 'object') {
        const body = request.body as { revision?: string }
        if (body.revision !== undefined && body.revision !== header) throw new ConflictError('MASTER_DATA_CHANGED', 'Bitte neu laden.')
        body.revision = header
      }
      return next.handle().pipe(tap((value: { revision: string }) => { reply.header(revisionHeader, value.revision) }))
    }
    return defer(async () => {
      // Read the token before the payload. A concurrent commit can cause a conservative
      // conflict, never a new token paired with an older payload.
      // A preview uses a POST body to keep financial details out of the URL. It never advances the case.
      if (!writing || path.endsWith('/steuerschaetzung/vorschau')) {
        const revision = await this.writes.current(owner)
        const baseline = request.headers[revisionHeader]
        if (writing && baseline !== undefined) validate(path, baseline, reply)(revision)
        reply.header(revisionHeader, revision)
        return lastValueFrom(next.handle())
      }
      const supplied = request.headers[revisionHeader]
      const check = supplied === undefined ? undefined : validate(path, supplied, reply)
      const { result, revision } = await this.writes.write(owner, () => lastValueFrom(next.handle()), check, externalOperation(path))
      if (revision) reply.header(revisionHeader, revision)
      return result
    })
  }
}
