import { describe, expect, it } from 'vitest'
import { interviewNumber, roundedInterviewAmount } from './interviewNumber'

describe('interview numbers', () => {
  it('uses the field rule once and rejects incomplete or excessive precision', () => {
    expect(interviewNumber('spenden-betrag', '245,39')).toBe(246)
    expect(interviewNumber('spenden-betrag', '245,00')).toBe(245)
    expect(interviewNumber('spenden-betrag', '245,391')).toBe('unreadable')
    expect(interviewNumber('spenden-betrag', '1.000.000,01')).toBe('unreadable')
    expect(interviewNumber('spenden-betrag', '  ')).toBeNull()
  })

  it('keeps cents in paid amounts without a rounding hint', () => {
    const paid = interviewNumber('vorauszahlungen-betrag', '1.234,56')
    expect(paid).toBe(1234.56)
    expect(roundedInterviewAmount('1.234,56', paid)).toBeNull()
    expect(interviewNumber('vorauszahlungen-betrag', '1.234,567')).toBe('unreadable')
    expect(interviewNumber('vorauszahlungen-betrag', '10.000.000,01')).toBe('unreadable')
  })

  it('never applies money conversion to day counts', () => {
    expect(interviewNumber('tage', '0')).toBe(0)
    expect(interviewNumber('tage', '366')).toBe(366)
    expect(interviewNumber('tage', '367')).toBe('unreadable')
    expect(interviewNumber('tage', '12,5')).toBe('unreadable')
  })
})
