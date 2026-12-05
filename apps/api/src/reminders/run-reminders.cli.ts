import '../config/env-snapshot.js'
import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { AppModule } from '../app.module.js'
import { runReminders } from './run-reminders.command.js'

/**
 * The operator command of the reminder run (ADR-0118 amendment 2026-12-04, #657): the very `ReminderRunService.run()`
 * the scheduler's route calls, started from inside the stack instead of over HTTP. The route keeps accepting only the
 * OIDC token of the Cloud Scheduler service account; this command has no route and no token, it needs a shell on the
 * running image, which is the access it is protected by. Prints the counts of the run as one JSON line.
 *
 *   node --import tsx dist/reminders/run-reminders.cli.js          (in the image: working directory /repo/apps/api)
 *   pnpm --filter @steuereule/api reminders:run                     (in a checkout, after the build)
 */
const main = () => runReminders(() => NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] }))

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
