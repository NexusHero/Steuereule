import { trace, type Tracer, type Span, SpanStatusCode } from '@opentelemetry/api'

export const TRACER_NAME = 'steuereule-api'

export function getTracer(): Tracer {
  return trace.getTracer(TRACER_NAME)
}

/**
 * Attribute keys that identify a person (OpenTelemetry's `user.*` and `enduser.*`). Only the API package is
 * installed, so spans go nowhere today; once an exporter exists, an id here would leave the process with them.
 */
const PERSONAL_ATTRIBUTE = /^(user|enduser)\./

/**
 * The status of a failed span: the error's class name only. A message can carry what the user typed or a
 * value from the return (an exception text quoting a field), and a span must not leave the process with it.
 */
export function errorStatus(error: unknown): { readonly code: SpanStatusCode; readonly message: string } {
  const name = error instanceof Error ? error.constructor.name || error.name : typeof error
  return { code: SpanStatusCode.ERROR, message: name }
}

/**
 * Executes a function within an active OpenTelemetry trace span.
 * Captures status and exceptions automatically, no-oping cleanly when no exporter is attached.
 */
export async function withSpan<T>(
  name: string,
  fn: (span: Span) => Promise<T> | T,
  attributes?: Record<string, string | number | boolean>,
): Promise<T> {
  const personal = Object.keys(attributes ?? {}).filter((key) => PERSONAL_ATTRIBUTE.test(key))
  if (personal.length > 0) throw new Error(`Span attributes must not identify a person: ${personal.join(', ')}`)
  const tracer = getTracer()
  return tracer.startActiveSpan(name, async (span) => {
    if (attributes) {
      span.setAttributes(attributes)
    }
    try {
      const result = await fn(span)
      span.setStatus({ code: SpanStatusCode.OK })
      return result
    } catch (error) {
      span.setStatus(errorStatus(error))
      throw error
    } finally {
      span.end()
    }
  })
}
