import { ReminderRunService } from './reminder-run.service.js'

/** The part of a Nest application context the command needs. */
export interface ReminderCommandContext {
  get(service: typeof ReminderRunService): { run(): Promise<unknown> }
  close(): Promise<void>
}

/**
 * Runs the reminder service once and prints the counts as one JSON line; the context is closed whatever happens.
 * Split from the entry point (`run-reminders.cli.ts`, which boots the whole app) so it is testable without a database.
 */
export async function runReminders(open: () => Promise<ReminderCommandContext>, print: (line: string) => void = console.log): Promise<void> {
  const app = await open()
  try {
    print(JSON.stringify(await app.get(ReminderRunService).run()))
  } finally {
    await app.close()
  }
}
