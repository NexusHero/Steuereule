// The dev sender logs a reminder with a masked address and its unsubscribe link, never the full address.
import { Logger } from '@nestjs/common'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LoggingEmailSender } from '../src/auth/logging-email-sender.js'

afterEach(() => vi.restoreAllMocks())

describe('LoggingEmailSender.sendReminder', () => {
  it('logs the subject and the unsubscribe link for a masked address', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    await new LoggingEmailSender().sendReminder({
      to: 'erika@beispiel.de',
      subject: 'Einspruchsfrist für deinen Steuerbescheid 2025 endet morgen',
      text: 'Text',
      html: '<p>Text</p>',
      listUnsubscribe: 'http://localhost:3000/v1/erinnerungen/abmelden?token=abc.def',
    })
    const [line] = warn.mock.calls[0]!
    expect(line).toContain('e***@beispiel.de')
    expect(line).not.toContain('erika@')
    expect(line).toContain('Einspruchsfrist für deinen Steuerbescheid 2025 endet morgen')
    expect(line).toContain('http://localhost:3000/v1/erinnerungen/abmelden?token=abc.def')
  })
})
