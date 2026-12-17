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
    const tagged = version === taxWire.version
    if (version !== undefined && !tagged) {
      throw new InvalidInputError('MONEY_VERSION_INVALID', 'Dieses Betragsformat wird hier nicht unterstützt.')
    }
    // Cached clients may still negotiate a tax route whose last amount was removed (ADR-0055).
    if (!taxWire.applies(url)) return next.handle()
    try {
      if (request.body != null) request.body = taxWire.fromRequest(url, request.body, tagged)
    } catch (error) {
      const field = error instanceof TaxMoneyFieldError ? error.field : 'value'
      if (!tagged) {
        const quarter = /^amountsEur\.([0-3])$/.exec(field)
        const message = quarter
          ? `Gib die ${Number(quarter[1]) + 1}. Rate in Euro mit höchstens zwei Nachkommastellen an.`
          : 'Prüfe den Betrag. Er darf höchstens zwei Nachkommastellen haben.'
        throw validationExceptionFactory([{ property: field, constraints: { isNumber: message } }])
      }
      const message = 'Betrag und Einheit prüfen. Erwartet werden ganze Cent oder Rappen im passenden Geldfeld.'
      throw new InvalidInputError('MONEY_UNIT_INVALID', message, undefined, { fields: [{ field, message }] })
    }
    const reply = http.getResponse<FastifyReply>()
    if (tagged) reply.header(taxWire.header, taxWire.version)
    return next.handle().pipe(map(data => taxWire.toResponse(url, data, tagged)))
  }
}
