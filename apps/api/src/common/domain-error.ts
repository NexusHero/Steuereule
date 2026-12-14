export type DomainErrorKind =
  | 'invalid-input'
  | 'not-found'
  | 'conflict'
  | 'forbidden'
  | 'unauthenticated'
  | 'unavailable'
  | 'rate-limited'
  | 'too-large'
  | 'payment-required'
  | 'precondition-required'
  | 'unprocessable'

/** A failure of the application core, free of any transport concern; the HTTP mapping lives in DomainErrorFilter. */
export abstract class DomainError extends Error {
  abstract readonly kind: DomainErrorKind

  constructor(
    readonly code: string,
    message: string,
    /** Machine-readable context the client needs to recover, e.g. the current value behind a stale conflict. */
    readonly details?: Readonly<Record<string, unknown>>,
    /**
     * Fields the body carries at its top level, beside `code`, for clients that already read them there (the
     * printout's `missing`, `tooLong`, `unprintable`). They never replace a standard field. New errors use `details`.
     */
    readonly bodyFields?: Readonly<Record<string, unknown>>,
  ) {
    super(message)
    this.name = new.target.name
  }
}

export class InvalidInputError extends DomainError {
  readonly kind = 'invalid-input'
}

export class NotFoundError extends DomainError {
  readonly kind = 'not-found'
}

export class ConflictError extends DomainError {
  readonly kind = 'conflict'
}

export class ForbiddenError extends DomainError {
  readonly kind = 'forbidden'
}

export class UnauthenticatedError extends DomainError {
  readonly kind = 'unauthenticated'
}

export class UnavailableError extends DomainError {
  readonly kind = 'unavailable'
}

export class TooManyRequestsError extends DomainError {
  readonly kind = 'rate-limited'
}

/** The request body is larger than this route accepts (HTTP 413): a client names the limit, never "check your input". */
export class PayloadTooLargeError extends DomainError {
  readonly kind = 'too-large'
}

/** The action belongs to a paid tier the user has not unlocked for this year (HTTP 402, ADR-0050). */
export class PaymentRequiredError extends DomainError {
  readonly kind = 'payment-required'
}

/** The request is well-formed, but the case is not in a state that allows it yet (HTTP 422), e.g. a printout that still lacks data. */
export class UnprocessableError extends DomainError {
  readonly kind = 'unprocessable'
}

export class PreconditionRequiredError extends DomainError {
  readonly kind = 'precondition-required'
}
