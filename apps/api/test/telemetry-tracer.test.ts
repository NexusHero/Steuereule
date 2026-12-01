import { describe, expect, it } from 'vitest'
import { SpanStatusCode } from '@opentelemetry/api'
import { errorStatus, getTracer, withSpan } from '../src/telemetry/tracer.js'

describe('OpenTelemetry Tracer Integration', () => {
  it('returns a valid OpenTelemetry tracer instance', () => {
    const tracer = getTracer()
    expect(tracer).toBeDefined()
    expect(typeof tracer.startActiveSpan).toBe('function')
  })

  it('executes the wrapped callback and returns its result under withSpan', async () => {
    const result = await withSpan('test_operation', async () => {
      return 42 * 2
    }, { 'tax.year': 2026 })

    expect(result).toBe(84)
  })

  it('propagates errors while terminating the span correctly', async () => {
    await expect(
      withSpan('failing_operation', async () => {
        throw new Error('Simulation failed')
      }),
    ).rejects.toThrow('Simulation failed')
  })

  it('refuses an attribute that names a person, so no exporter can ever ship one', async () => {
    const fn = async () => 1
    await expect(withSpan('op', fn, { 'user.id': 'u1' })).rejects.toThrow('user.id')
    await expect(withSpan('op', fn, { 'enduser.id': 'u1' })).rejects.toThrow('enduser.id')
    await expect(withSpan('op', fn, { 'tax.year': 2025 })).resolves.toBe(1)
  })

  it('puts only the error class name into a failed span, never its message', () => {
    class PayloadTooLargeError extends Error {}
    expect(errorStatus(new PayloadTooLargeError('the text the user typed'))).toEqual({ code: SpanStatusCode.ERROR, message: 'PayloadTooLargeError' })
    expect(errorStatus(new TypeError('secret'))).toEqual({ code: SpanStatusCode.ERROR, message: 'TypeError' })
    expect(errorStatus('a thrown string with text')).toEqual({ code: SpanStatusCode.ERROR, message: 'string' })
  })
})
