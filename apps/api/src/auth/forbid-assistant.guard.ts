import { Injectable, UseGuards, applyDecorators, type CanActivate, type ExecutionContext } from '@nestjs/common'
import { ForbiddenError } from '../common/domain-error.js'
import { AUTH_CONTEXT_REQUEST_KEY, type RequestWithUserId } from './user-context.guard.js'

export class AssistantForbiddenError extends ForbiddenError {
  constructor() {
    super('ASSISTANT_FORBIDDEN', 'Assistenten dürfen diesen Endpunkt nicht aufrufen.')
  }
}

/** Server-side prohibition. */
@Injectable()
export class ForbidAssistantGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithUserId>()
    const authContext = request[AUTH_CONTEXT_REQUEST_KEY]
    if (authContext?.source === 'assistent') {
      throw new AssistantForbiddenError()
    }
    return true
  }
}

export function ForbidAssistant(): MethodDecorator & ClassDecorator {
  return applyDecorators(UseGuards(ForbidAssistantGuard))
}
