import { usesIntegerMoney } from './money-unit.js'
import { taxWire } from '@steuereule/core'
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpStatus, Logger } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { DomainError, type DomainErrorKind } from './domain-error.js'

const HTTP_MAPPING: Record<DomainErrorKind, { status: HttpStatus | 428; reason: string }> = {
  'invalid-input': { status: HttpStatus.BAD_REQUEST, reason: 'Bad Request' },
  'not-found': { status: HttpStatus.NOT_FOUND, reason: 'Not Found' },
  conflict: { status: HttpStatus.CONFLICT, reason: 'Conflict' },
  forbidden: { status: HttpStatus.FORBIDDEN, reason: 'Forbidden' },
  unauthenticated: { status: HttpStatus.UNAUTHORIZED, reason: 'Unauthorized' },
  unavailable: { status: HttpStatus.SERVICE_UNAVAILABLE, reason: 'Service Unavailable' },
  'rate-limited': { status: HttpStatus.TOO_MANY_REQUESTS, reason: 'Too Many Requests' },
  'too-large': { status: HttpStatus.PAYLOAD_TOO_LARGE, reason: 'Payload Too Large' },
  'payment-required': { status: HttpStatus.PAYMENT_REQUIRED, reason: 'Payment Required' },
  'precondition-required': { status: 428, reason: 'Precondition Required' },
  unprocessable: { status: HttpStatus.UNPROCESSABLE_ENTITY, reason: 'Unprocessable Entity' },
}

export interface ErrorResponseBody {
  statusCode: number
  error: string
  code: string
  message: string
  details?: Readonly<Record<string, unknown>>
  requestId?: string
  /** An error's `bodyFields` (DomainError): top-level fields older clients read. */
  readonly [field: string]: unknown
}

// Errors bypass response interceptors. Their recoverable amounts use the same contract as a successful read.
function errorDetails(error: DomainError, request: FastifyRequest) {
  const { details } = error
  if (!details || !request?.url || !taxWire.applies(request.url) || !usesIntegerMoney(taxWire.path(request.url))) return details
  const tagged = request.headers?.[taxWire.header] === taxWire.version
  const result = taxWire.toResponse(request.url, details, tagged) as Readonly<Record<string, unknown>>
  // The existing draft in a conflict follows the top-level mask schema.
  if (!details.existing) return result
  return { ...result, existing: taxWire.toResponse(request.url, details.existing, tagged) }
}

/** Translates every DomainError into one uniform HTTP error body and logs it without request data. */
@Catch(DomainError)
export class DomainErrorFilter implements ExceptionFilter<DomainError> {
  private readonly logger = new Logger(DomainErrorFilter.name)

  catch(error: DomainError, host: ArgumentsHost): void {
    const http = host.switchToHttp()
    const request = http.getRequest<FastifyRequest>()
    const reply = http.getResponse<FastifyReply>()
    const { status, reason } = HTTP_MAPPING[error.kind]
    const body: ErrorResponseBody = {
      ...error.bodyFields,
      statusCode: status,
      error: reason,
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: errorDetails(error, request)! } : {}),
      ...(request?.id ? { requestId: request.id } : {}),
    }

    this.log(error, status, request)
    // A refusal that says when to come back (an upload cap, a daily budget) carries the standard header.
    const retryAfter = error.details?.retryAfterSeconds
    if (typeof retryAfter === 'number' && retryAfter > 0) void reply.header('Retry-After', String(Math.ceil(retryAfter)))
    void reply.status(status).send(body)
  }

  private log(error: DomainError, status: number, request: FastifyRequest): void {
    const prefix = request?.id ? `[${request.id}] ` : ''
    const line = `${prefix}${request.method} ${request.routeOptions?.url ?? request.url} → ${status} ${error.code}`
    if (status >= 500) this.logger.error(line)
    else this.logger.warn(line)
  }
}
