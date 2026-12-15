import type { ArgumentsHost } from '@nestjs/common'
import { Logger } from '@nestjs/common'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DomainErrorFilter } from '../src/common/domain-error.filter.js'
import { ConflictError, type DomainError, InvalidInputError, NotFoundError, PayloadTooLargeError, PaymentRequiredError, UnavailableError, UnprocessableError } from '../src/common/domain-error.js'

function fakeHost(headers: Record<string, string> = {}) {
  const reply = { statusCode: 0, body: undefined as unknown }
  const response = {
    status(code: number) {
      reply.statusCode = code
      return response
    },
    send(body: unknown) {
      reply.body = body
      return response
    },
  }
  const request = { headers, method: 'PUT', url: '/v1/steuerjahre/2025/kapital/x?y=1', routeOptions: { url: '/v1/steuerjahre/:jahr/kapital/:feld' } }
  const host = { switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }) } as unknown as ArgumentsHost
  return { host, reply, request }
}

describe('DomainErrorFilter', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each([false, true])('uses the negotiated unit for existing wages and conflicts (minor-v1: %s)', tagged => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
    const { host, reply, request } = fakeHost(tagged ? { 'x-tax-money': 'minor-v1' } : {})
    request.url = '/v1/steuerjahre/2025/lstb'
    const amount = tagged ? { cent: 123401 } : 1234.01
    const filter = new DomainErrorFilter()
    filter.catch(new ConflictError('LSTB_EXISTING_VALUES_CONFLICT', 'duplicate', { existing: { lohnsteuer: 123401 } }), host)
    expect(reply.body).toMatchObject({ details: { existing: { lohnsteuer: amount } } })
    filter.catch(new InvalidInputError('LSTB_PLAUSIBILITY_CONFLICT', 'too much', { conflicts: [{ lohnsteuer: 123401 }] }), host)
    expect(reply.body).toMatchObject({ details: { conflicts: [{ lohnsteuer: amount }] } })
  })

  it.each<[DomainError, number]>([
    [new InvalidInputError('FIELD_VALUE_INVALID', 'bad'), 400],
    [new NotFoundError('BELEG_NOT_FOUND', 'missing'), 404],
    [new ConflictError('ALREADY_TAKEN_OVER', 'twice'), 409],
    [new UnavailableError('PAYMENT_NOT_CONFIGURED', 'off'), 503],
    // WEB-10: an oversize upload is a 413, so the client names the limit instead of "check your input".
    [new PayloadTooLargeError('RECEIPT_FILE_TOO_LARGE', 'too big'), 413],
    [new PaymentRequiredError('PRINTOUT_NOT_UNLOCKED', 'not paid'), 402],
    [new UnprocessableError('PRINTOUT_INCOMPLETE', 'missing data'), 422],
  ])('maps %s to HTTP %i with a stable code in the body', (error, status) => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {})
    const { host, reply } = fakeHost()

    new DomainErrorFilter().catch(error, host)

    expect(reply.statusCode).toBe(status)
    expect(reply.body).toMatchObject({ statusCode: status, code: error.code, message: error.message })
  })

  it('carries bodyFields at the top level for older clients, without letting them replace a standard field', () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
    const { host, reply } = fakeHost()

    new DomainErrorFilter().catch(new UnprocessableError('PRINTOUT_INCOMPLETE', 'Es fehlt etwas.', undefined, { missing: ['iban'], code: 'OVERRIDE', statusCode: 200 }), host)

    expect(reply.statusCode).toBe(422)
    expect(reply.body).toEqual({ statusCode: 422, error: 'Unprocessable Entity', code: 'PRINTOUT_INCOMPLETE', message: 'Es fehlt etwas.', missing: ['iban'] })
  })

  it('logs the route pattern and code, never the concrete URL', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
    const { host } = fakeHost()

    new DomainErrorFilter().catch(new InvalidInputError('FIELD_VALUE_INVALID', 'bad'), host)

    expect(warn).toHaveBeenCalledWith('PUT /v1/steuerjahre/:jahr/kapital/:feld → 400 FIELD_VALUE_INVALID')
  })

  it('logs server-side unavailability as an error', () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {})
    const { host } = fakeHost()

    new DomainErrorFilter().catch(new UnavailableError('PAYMENT_NOT_CONFIGURED', 'off'), host)

    expect(error).toHaveBeenCalledOnce()
  })
})
