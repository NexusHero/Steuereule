import { createParamDecorator, type ExecutionContext } from '@nestjs/common'
import { InvalidInputError } from './domain-error.js'

/**
 * One optional text query parameter, read straight from the parsed query.
 *
 * `@Query('q') q?: string` does not make `q` a string: a client that repeats the parameter
 * (`?q=a&q=b`) sends an array, and the global ValidationPipe would quietly join it to `"a,b"`.
 * This decorator checks the type itself before any pipe runs: an absent parameter is
 * `undefined`, a single value is passed on unchanged, anything else is refused with 400 and the code
 * QUERY_PARAMETER_REPEATED (a domain error, like every refusal of the API).
 * Document the parameter with `@ApiQuery`, since this decorator adds nothing to the OpenAPI spec.
 */
export const QueryText = createParamDecorator((name: string, context: ExecutionContext): string | undefined => {
  const query = context.switchToHttp().getRequest<{ query?: Record<string, unknown> }>().query
  const value = query !== undefined && Object.hasOwn(query, name) ? query[name] : undefined
  if (value === undefined) return undefined
  if (typeof value === 'string') return value
  throw new InvalidInputError('QUERY_PARAMETER_REPEATED', `${name} must be given at most once, as text`)
})
