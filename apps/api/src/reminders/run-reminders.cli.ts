import '../config/env-snapshot.js'
import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { AppModule } from '../app.module.js'
import { ReminderRunService } from './reminder-run.service.js'

/**
 * The operator command of the reminder run (ADR-0118 amendment 2026-12-04, #657): the very `ReminderRunService.run()`
 * the scheduler's route calls, started from inside the stack instead of over HTTP. The route keeps accepting only the
 * OIDC token of the Cloud Scheduler service account; this command has no route and no token, it needs a shell on the
 * running image, which is the access it is protected by. Prints the counts of the run as one JSON line.
 *
 *   node --import tsx dist/reminders/run-reminders.cli.js          (in the image: working directory /repo/apps/api)
 *   pnpm --filter @steuereule/api reminders:run                     (in a checkout, after the build)
 */
async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] })
  try {
    const result = await app.get(ReminderRunService).run()
    console.log(JSON.stringify(result))
  } finally {
    await app.close()
  }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
