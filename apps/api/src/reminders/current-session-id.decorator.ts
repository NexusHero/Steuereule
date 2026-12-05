import { createParamDecorator, type ExecutionContext } from '@nestjs/common'
import { UnauthenticatedError } from '../common/domain-error.js'
import { SESSION_ID_REQUEST_KEY, type RequestWithUserId } from '../auth/user-context.guard.js'

/**
 * The id of the better-auth session the request came with, as `UserContextGuard` established it (ADR-0122 rule 11:
 * a push device or web-push subscription lives as long as the session that registered it). A request without one
 * (a guest, an assistant token) is refused; the routes using it require an account anyway.
 */
export const CurrentSessionId = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const sessionId = context.switchToHttp().getRequest<RequestWithUserId>()[SESSION_ID_REQUEST_KEY]
  if (typeof sessionId !== 'string' || sessionId.length === 0) throw new UnauthenticatedError('SIGN_IN_REQUIRED', 'Dafür musst du angemeldet sein.')
  return sessionId
})
