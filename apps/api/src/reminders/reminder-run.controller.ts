import { Controller, Headers, HttpCode, Inject, Optional, Post } from '@nestjs/common'
import { ApiExcludeController } from '@nestjs/swagger'
import { NotFoundError, UnauthenticatedError } from '../common/domain-error.js'
import type { ReminderRunResult } from './reminder-planner.js'
import { ReminderRunService } from './reminder-run.service.js'
import { SchedulerTokenVerifier } from './scheduler-token.js'

export const SCHEDULER_TOKEN_VERIFIER = Symbol('SCHEDULER_TOKEN_VERIFIER')

/**
 * The scheduled reminder run (ADR-0118 §8): called hourly by Cloud Scheduler with an OIDC token of its service
 * account. Without the configuration the route does not exist for the caller (404); a call without a valid token is
 * refused (401). It is not part of the app's API, so it is not in the OpenAPI document.
 */
@ApiExcludeController()
@Controller('internal/reminders')
export class ReminderRunController {
  constructor(
    @Inject(ReminderRunService) private readonly reminders: ReminderRunService,
    @Optional() @Inject(SCHEDULER_TOKEN_VERIFIER) private readonly verifier: SchedulerTokenVerifier | null,
  ) {}

  @Post('run')
  @HttpCode(200)
  async run(@Headers('authorization') authorization: string | undefined): Promise<ReminderRunResult> {
    if (!this.verifier) throw new NotFoundError('NOT_FOUND', 'Not found.')
    if (!(await this.verifier.verify(authorization))) throw new UnauthenticatedError('SCHEDULER_TOKEN_INVALID', 'The reminder run needs the scheduler’s token.')
    return this.reminders.run()
  }
}
