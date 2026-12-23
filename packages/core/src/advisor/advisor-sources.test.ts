import { describe, expect, it } from 'vitest'
import { ADVISOR_LEGAL_SOURCES, legalSourceForYear } from './advisor-sources'

describe('year of the source opened from a proposal', () => {
  it('switches between 2024 and 2025 without changing the shared catalogue', () => {
    const source = ADVISOR_LEGAL_SOURCES['estg-10-1-5']
    const older = legalSourceForYear(source, 2024)
    expect(older.summary).toMatch(/2024.*zwei Drittel.*4\.000/)
    expect(older.summary).not.toContain('4.800')
    expect(older.url).toContain('/2024/')
    const current = legalSourceForYear(source, 2025)
    expect(current.summary).toMatch(/2025.*80 %.*4\.800/)
    expect(current.summary).not.toContain('4.000')
    expect(legalSourceForYear(source, 2024)).toEqual(older)
    expect(legalSourceForYear(source, undefined)).toBe(source)
  })
})
