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
  isWageTaxCertificateNoticeDue,
  objectionReminderDeadline,
  prepaymentReminderDeadlines,
  wageTaxAllowanceExpiryDeadlines,
  wageTaxAllowanceValidUntil,
  wageTaxCertificateNoticeDay,
} from './reminders'
import { prepaymentDueDates } from './prepayment-adjustment'

describe('reminder kinds, channels and offsets (ADR-0118 §1, §6)', () => {
  it('has the kinds of the amendment, e-mail and push as channels, 7 and 1 day before', () => {
    expect(REMINDER_KINDS).toEqual(['objection-deadline', 'filing-deadline', 'prepayment-due', 'wage-tax-allowance-expiry', 'new-tax-office-reports', 'wage-tax-certificate'])
    expect(REMINDER_CHANNELS).toEqual(['email', 'push', 'web-push'])
    expect(REMINDER_OFFSETS_DAYS).toEqual([30, 7, 1])
  })

  it('reads a stored kind or channel back only when it is one', () => {
    expect(isReminderKind('filing-deadline')).toBe(true)
    expect(isReminderKind('newsletter')).toBe(false)
    expect(isReminderChannel('email')).toBe(true)
    expect(isReminderChannel('push')).toBe(true)
    expect(isReminderChannel('web-push')).toBe(true)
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
    expect(dueReminder(deadline, '2026-06-30')).toBeNull()
    expect(dueReminder(deadline, '2026-08-01')).toBeNull()
  })

  it('counts whole days across a month and a year end', () => {
    expect(dueReminder({ ...deadline, endsOn: '2027-01-02' }, '2026-12-27')).toEqual({ ...deadline, endsOn: '2027-01-02', offsetDays: 7, remainingDays: 6 })
  })
})

describe('the times of each kind (ADR-0118 amendment 2026-12-04)', () => {
  it('gives the Abgabefrist a third time 30 days ahead and leaves the Einspruchsfrist at 7 and 1', () => {
    const filing = { kind: 'filing-deadline' as const, taxYear: 2025, endsOn: filingDeadlineFor(2025) }
    const daysBefore = (days: number) => {
      const day = new Date(`${filing.endsOn}T00:00:00Z`)
      day.setUTCDate(day.getUTCDate() - days)
      return day.toISOString().slice(0, 10)
    }
    expect(dueReminder(filing, daysBefore(31))).toBeNull()
    expect(dueReminder(filing, daysBefore(30))?.offsetDays).toBe(30)
    expect(dueReminder(filing, daysBefore(8))?.offsetDays).toBe(30)
    expect(dueReminder(filing, daysBefore(7))?.offsetDays).toBe(7)
    expect(dueReminder(filing, daysBefore(1))?.offsetDays).toBe(1)
    const objection = { kind: 'objection-deadline' as const, taxYear: 2025, endsOn: filing.endsOn }
    expect(dueReminder(objection, daysBefore(30))).toBeNull()
    expect(dueReminder(objection, daysBefore(7))?.offsetDays).toBe(7)
  })

  it('reminds of a prepayment date 7 days ahead, from the very dates the Vorauszahlungen screen shows, only when prepayments are set', () => {
    const deadlines = prepaymentReminderDeadlines({ taxYear: 2026, setsPrepayments: true })
    expect(deadlines.map((deadline) => deadline.endsOn)).toEqual(prepaymentDueDates(2026))
    expect(prepaymentReminderDeadlines({ taxYear: 2026, setsPrepayments: false })).toEqual([])
    expect(dueReminder(deadlines[0]!, '2026-03-03')).toMatchObject({ kind: 'prepayment-due', offsetDays: 7, remainingDays: 7 })
    expect(dueReminder(deadlines[0]!, '2026-03-02')).toBeNull()
    expect(dueReminder(deadlines[0]!, '2026-03-10')).toMatchObject({ offsetDays: 7, remainingDays: 0 })
    expect(dueReminder(deadlines[0]!, '2026-03-11')).toBeNull()
  })

  it('reminds of the end of an allowance 30 days ahead, once per end, from the end the app shows', () => {
    const deadlines = wageTaxAllowanceExpiryDeadlines([{ taxYear: 2026, validThroughYear: 2027 }, { taxYear: 2027, validThroughYear: 2027 }])
    expect(deadlines).toEqual([{ kind: 'wage-tax-allowance-expiry', taxYear: 2027, endsOn: wageTaxAllowanceValidUntil(2027) }])
    expect(wageTaxAllowanceValidUntil(2027)).toBe('2027-12-31')
    expect(dueReminder(deadlines[0]!, '2027-12-01')).toMatchObject({ offsetDays: 30, remainingDays: 30 })
    expect(dueReminder(deadlines[0]!, '2027-11-30')).toBeNull()
    expect(dueReminder(deadlines[0]!, '2027-12-31')).toMatchObject({ offsetDays: 30, remainingDays: 0 })
  })

  it('sends the wage-tax certificate notice on 1 March after the tax year, and for a week after', () => {
    expect(wageTaxCertificateNoticeDay(2025)).toBe('2026-03-01')
    expect(isWageTaxCertificateNoticeDue(2025, '2026-02-28')).toBe(false)
    expect(isWageTaxCertificateNoticeDue(2025, '2026-03-01')).toBe(true)
    expect(isWageTaxCertificateNoticeDue(2025, '2026-03-07')).toBe(true)
    expect(isWageTaxCertificateNoticeDue(2025, '2026-03-08')).toBe(false)
  })

  it('finds the window of any set of times: the nearest one not yet passed', () => {
    expect(dueReminderOffset(30, [30, 7, 1])).toBe(30)
    expect(dueReminderOffset(0, [30])).toBe(30)
    expect(dueReminderOffset(31, [30])).toBeNull()
    expect(dueReminderOffset(-1, [30])).toBeNull()
  })
})
