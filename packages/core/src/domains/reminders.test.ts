import { describe, expect, it } from 'vitest'
import { appealDeadline } from './assessment'
import { filingDeadlineFor } from './deadlines'
import {
  REMINDER_CHANNELS,
  REMINDER_KINDS,
  REMINDER_OFFSETS_DAYS,
  dueReminder,
  dueReminderOffset,
  filingReminderDeadline,
  isReminderChannel,
  isReminderKind,
  objectionReminderDeadline,
} from './reminders'

describe('reminder kinds, channels and offsets (ADR-0118 §1, §6)', () => {
  it('has the two kinds of the first cut, e-mail and push as channels, 7 and 1 day before', () => {
    expect(REMINDER_KINDS).toEqual(['objection-deadline', 'filing-deadline', 'new-tax-office-reports'])
    expect(REMINDER_CHANNELS).toEqual(['email', 'push'])
    expect(REMINDER_OFFSETS_DAYS).toEqual([7, 1])
  })

  it('reads a stored kind or channel back only when it is one', () => {
    expect(isReminderKind('filing-deadline')).toBe(true)
    expect(isReminderKind('newsletter')).toBe(false)
    expect(isReminderChannel('email')).toBe(true)
    expect(isReminderChannel('push')).toBe(true)
    expect(isReminderChannel('sms')).toBe(false)
  })
})

describe('dueReminderOffset: the window of each reminder (ADR-0118 §3)', () => {
  it.each([
    [8, null],
    [7, 7],
    [5, 7],
    [2, 7],
    [1, 1],
    [0, 1],
    [-1, null],
  ] as const)('%i days left → %s', (remaining, offset) => {
    expect(dueReminderOffset(remaining)).toBe(offset)
  })
})

describe('objectionReminderDeadline: the Einspruchsfrist the app shows (ADR-0118 §2)', () => {
  it('is the end appealDeadline computes, for a Bescheid received or checked', () => {
    for (const status of ['eingegangen', 'geprüft'] as const) {
      expect(objectionReminderDeadline({ taxYear: 2025, assessmentDate: '2026-11-02', status })).toEqual({
        kind: 'objection-deadline',
        taxYear: 2025,
        endsOn: appealDeadline('2026-11-02', '2026-11-02').endsOn,
      })
    }
  })

  it('has none without a date or once the objection is lodged', () => {
    expect(objectionReminderDeadline({ taxYear: 2025, assessmentDate: null, status: 'eingegangen' })).toBeNull()
    expect(objectionReminderDeadline({ taxYear: 2025, assessmentDate: '2026-11-02', status: 'einspruch-eingelegt' })).toBeNull()
  })

  it('has none for a date that is no ISO day', () => {
    expect(objectionReminderDeadline({ taxYear: 2025, assessmentDate: '02.11.2026', status: 'eingegangen' })).toBeNull()
  })
})

describe('filingReminderDeadline: the Abgabefrist of a year begun and not filed (ADR-0118 §2)', () => {
  it('is filingDeadlineFor for a year in draft or review', () => {
    for (const status of ['entwurf', 'pruefung'] as const) {
      expect(filingReminderDeadline({ taxYear: 2025, status })).toEqual({ kind: 'filing-deadline', taxYear: 2025, endsOn: filingDeadlineFor(2025) })
    }
  })

  it('has none once the year is filed, filed elsewhere or closed', () => {
    for (const status of ['eingereicht', 'rueckfrage', 'bescheid', 'abgeschlossen', 'extern-erledigt'] as const) {
      expect(filingReminderDeadline({ taxYear: 2025, status })).toBeNull()
    }
  })

  it('has none for a year without deadline parameters or an unknown state', () => {
    expect(filingReminderDeadline({ taxYear: 2019, status: 'entwurf' })).toBeNull()
    expect(filingReminderDeadline({ taxYear: 2025, status: 'irgendwas' })).toBeNull()
  })
})

describe('dueReminder: what is due on a day (ADR-0118 §3)', () => {
  const deadline = { kind: 'filing-deadline', taxYear: 2025, endsOn: '2026-07-31' } as const

  it('is the 7-day reminder a week before, with the days actually left', () => {
    expect(dueReminder(deadline, '2026-07-24')).toEqual({ ...deadline, offsetDays: 7, remainingDays: 7 })
    expect(dueReminder(deadline, '2026-07-27')).toEqual({ ...deadline, offsetDays: 7, remainingDays: 4 })
  })

  it('is the 1-day reminder the day before and on the day', () => {
    expect(dueReminder(deadline, '2026-07-30')).toEqual({ ...deadline, offsetDays: 1, remainingDays: 1 })
    expect(dueReminder(deadline, '2026-07-31')).toEqual({ ...deadline, offsetDays: 1, remainingDays: 0 })
  })

  it('is nothing before the first window and after the deadline', () => {
    expect(dueReminder(deadline, '2026-07-23')).toBeNull()
    expect(dueReminder(deadline, '2026-08-01')).toBeNull()
  })

  it('counts whole days across a month and a year end', () => {
    expect(dueReminder({ ...deadline, endsOn: '2027-01-02' }, '2026-12-27')).toEqual({ ...deadline, endsOn: '2027-01-02', offsetDays: 7, remainingDays: 6 })
  })
})
