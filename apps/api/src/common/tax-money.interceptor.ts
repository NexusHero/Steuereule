import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common'
import { majorText, moneyQuery, taxWire } from '@steuereule/core'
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
    query[name] = majorText(Number(amount))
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
    if (version === undefined) return next.handle()
    const url = request.url
    if (version !== taxWire.version) {
      throw new InvalidInputError('MONEY_VERSION_INVALID', 'Dieses Betragsformat wird hier nicht unterstützt.')
    }
    // Cached clients may still negotiate a tax route whose last amount was removed (ADR-0055).
    if (!taxWire.applies(url)) return next.handle()
    try {
      if (request.body != null) request.body = taxWire.decode(url, request.body)
    } catch {
      throw new InvalidInputError('MONEY_UNIT_INVALID', 'Betrag und Einheit prüfen. Erwartet werden ganze Cent oder Rappen im passenden Geldfeld.')
    }
    const reply = http.getResponse<FastifyReply>()
    reply.header(taxWire.header, taxWire.version)
    return next.handle().pipe(map(data => taxWire.encode(url, data)))
  }
}
