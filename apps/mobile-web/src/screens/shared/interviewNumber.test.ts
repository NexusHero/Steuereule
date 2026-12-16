import { describe, expect, it } from 'vitest'
import { interviewNumber } from './interviewNumber'

describe('interview numbers', () => {
  it('uses the field rule once and rejects incomplete or excessive precision', () => {
    expect(interviewNumber('spenden-betrag', '245,39')).toBe(246)
    expect(interviewNumber('spenden-betrag', '245,00')).toBe(245)
    expect(interviewNumber('spenden-betrag', '245,391')).toBe('unreadable')
    expect(interviewNumber('spenden-betrag', '1.000.000,01')).toBe('unreadable')
    expect(interviewNumber('spenden-betrag', '  ')).toBeNull()
  })

  it('never applies money conversion to day counts', () => {
    expect(interviewNumber('tage', '0')).toBe(0)
    expect(interviewNumber('tage', '366')).toBe(366)
    expect(interviewNumber('tage', '367')).toBe('unreadable')
    expect(interviewNumber('tage', '12,5')).toBe('unreadable')
  })
})
