import { describe, expect, it } from 'vitest'
import { ReminderRunService } from '../src/reminders/reminder-run.service.js'
import { runReminders } from '../src/reminders/run-reminders.command.js'

describe('the reminders:run command', () => {
  it('runs the reminder service once, prints the counts as one JSON line and closes the context', async () => {
    const printed: string[] = []
    let closed = 0
    const asked: unknown[] = []
    await runReminders(
      async () => ({
        get: (service) => {
          asked.push(service)
          return { run: async () => ({ sent: 3, skipped: 1 }) }
        },
        close: async () => void (closed += 1),
      }),
      (line) => printed.push(line),
    )

    expect(asked).toEqual([ReminderRunService])
    expect(printed).toEqual(['{"sent":3,"skipped":1}'])
    expect(closed).toBe(1)
  })

  it('closes the context and passes the error on when the run fails', async () => {
    let closed = 0
    const failing = runReminders(
      async () => ({ get: () => ({ run: async () => Promise.reject(new Error('database down')) }), close: async () => void (closed += 1) }),
      () => undefined,
    )
    await expect(failing).rejects.toThrow('database down')
    expect(closed).toBe(1)
  })
})
