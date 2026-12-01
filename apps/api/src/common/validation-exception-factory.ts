import { BadRequestException } from '@nestjs/common'
import type { ValidationError } from 'class-validator'

interface FieldError {
  field: string
  message: string
}

function flatten(errors: ValidationError[], parentPath = ''): FieldError[] {
  return errors.flatMap((error) => {
    const path = parentPath ? `${parentPath}.${error.property}` : error.property
    const own = error.constraints
      ? Object.values(error.constraints).map((message) => ({ field: path, message }))
      : []
    const nested = error.children && error.children.length > 0 ? flatten(error.children, path) : []
    return [...own, ...nested]
  })
}

/** The stable code of a request that fails the DTO validation. */
export const VALIDATION_FAILED = 'VALIDATION_FAILED'

/**
 * The body of a failed DTO validation: `fields` and a code, deliberately without a `message`. The web client
 * shows the `message` of any coded body as the API's own sentence, and these constraint texts are partly
 * English; without one it shows the German field entry or its shared wording (advisorFailureText.ts). That is
 * why this stays a BadRequestException (DomainError always sends a message) and sits in the error baseline.
 */
export function validationExceptionFactory(errors: ValidationError[]): BadRequestException {
  const fields = flatten(errors)
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code: VALIDATION_FAILED,
    fields,
  })
}
