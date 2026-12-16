import { usesIntegerMoney } from './money-unit.js'
import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common'
import { validationExceptionFactory } from './validation-exception-factory.js'
import { moneyQuery, TaxMoneyFieldError, taxWire } from '@steuereule/core'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { map } from 'rxjs'
import { InvalidInputError } from './domain-error.js'

function decodeMoneyQuery(request: FastifyRequest, version: unknown) {
  const fields = moneyQuery(request.url)
  if (!fields) return
  const query = request.query as Record<string, unknown>
  for (const [name, step] of Object.entries(fields)) {
    const key = name + 'Cent'
    const amount = query[key]
    if (amount === undefined && (version === undefined || query[name] === undefined)) continue
    if (version !== taxWire.version || query[name] !== undefined || typeof amount !== 'string' ||
        !/^\d{1,16}$/.test(amount) || !Number.isSafeInteger(Number(amount)) || Number(amount) % step !== 0) {
      throw new InvalidInputError('MONEY_UNIT_INVALID', 'Das Einkommen in der vorgesehenen Schrittweite in Cent angeben.')
    }
    query[name] = Number(amount)
    delete query[key]
  }
}

// Session cards are already cents, while historical message DTOs still use the v1 presentation.
// Convert the two subtrees independently so neither can pass through the other one's adapter.
function sessionResponse(url: string, data: unknown, tagged: boolean) {
  if (!data || typeof data !== 'object' || !('openCards' in data)) return data
  const { openCards, ...rest } = data
  const cards = taxWire.toResponse(url, { openCards }, tagged)
  const session = tagged ? taxWire.encode(url, rest) : rest
  return Object.assign({}, session, cards)
}

/** Negotiate before validation. Only legacy callers omit the header. Never reinterpret a bare integer. */
@Injectable()
export class TaxMoneyInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== 'http') return next.handle()
    const http = context.switchToHttp()
    const request = http.getRequest<FastifyRequest>()
    const version = request.headers[taxWire.header]
    decodeMoneyQuery(request, version)
    const url = request.url
    const path = taxWire.path(url)
    const canonical = usesIntegerMoney(path)
    const session = path.join('/') === 'advisor/session' && request.method === 'GET'
    const tagged = version === taxWire.version
    if (version === undefined && !canonical && !session) return next.handle()
    if (version !== undefined && !tagged) {
      throw new InvalidInputError('MONEY_VERSION_INVALID', 'Dieses Betragsformat wird hier nicht unterstützt.')
    }
    // Cached clients may still negotiate a tax route whose last amount was removed (ADR-0055).
    if (!taxWire.applies(url)) return next.handle()
    try {
      if (request.body != null) request.body = canonical ? taxWire.fromRequest(url, request.body, tagged) : taxWire.decode(url, request.body)
    } catch (error) {
      const field = error instanceof TaxMoneyFieldError ? error.field : 'value'
      if (!tagged) {
        const name = field.split('.').at(-1)
        throw validationExceptionFactory([{ property: field, constraints: {
          isNumber: name + ' must be a number conforming to the specified constraints',
        } }])
      }
      const message = 'Betrag und Einheit prüfen. Erwartet werden ganze Cent oder Rappen im passenden Geldfeld.'
      throw new InvalidInputError('MONEY_UNIT_INVALID', message, undefined, { fields: [{ field, message }] })
    }
    const reply = http.getResponse<FastifyReply>()
    if (tagged) reply.header(taxWire.header, taxWire.version)
    if (session) return next.handle().pipe(map(data => sessionResponse(url, data, tagged)))
    return next.handle().pipe(map(data => canonical ? taxWire.toResponse(url, data, tagged) : taxWire.encode(url, data)))
  }
}
