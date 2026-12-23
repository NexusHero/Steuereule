import { describe, expect, it } from 'vitest'
import { assessmentSources } from './assessmentSources'
import { homeOfficeLine, maskTargetForAcroField } from '../../documents/formLineMapping'

describe('reviewing the position behind a deviation in the assessment', () => {
  it('uses the person of the notice or the suffix and opens only relevant sources', () => {
    expect(assessmentSources('homeofficeA', null)).toEqual([{ form: 'anlage-n', commutePerson: 'A' }])
    expect(assessmentSources('fahrtwegB', null)[0]?.commutePerson).toBe('B')
    expect(assessmentSources('arbeitsmittelA', 'B')[0]?.commutePerson).toBe('B')
    expect(assessmentSources('anrechnung', null).map(row => row.form)).toEqual(['anlage-n', 'anlage-n-gre', 'anlage-kap'])
    expect(assessmentSources('sonderausgaben', null)[0]?.form).toBe('anlage-sonderausgaben')
    expect(assessmentSources('unknown', null)).toEqual([])
  })
  it('does not extrapolate a second workplace field to 2022 or unknown years', () => {
    expect(homeOfficeLine(2022, true, true)).toBe(41)
    expect(homeOfficeLine(2022, false, true)).toBe(45)
    expect(homeOfficeLine(2022, true, false)).toBeNull()
    expect(homeOfficeLine(2026, true, false)).toBeNull()
  })
  it('only names a verified line for recorded form layouts and localises the wage label', () => {
    for (const year of [undefined, 2021, 2026]) expect(maskTargetForAcroField('anlN.kz141', year).label).not.toContain('Zeile')
    expect(maskTargetForAcroField('anlN.kz141', 2025, 'en').label).toBe('Anlage N · Line 6 (Kz 141 Wage tax)')
    expect(maskTargetForAcroField('anlN.kz111Brutto', 2024).field).toBe('wageColumns')
    expect(maskTargetForAcroField('anlN.kz111', 2024).field).toBe('oneWayKm')
  })
  it.each([
    ['anlN.kz110Tage', 2022, 'travelDays', 35],
    ['anlN.kz131', 2022, 'secondOneWayKm', 36],
    ['anlNGre.kz132', 2025, 'secondTransport', 44],
    ['anlN.kz111', 2025, 'oneWayKm', 30],
    ['anlN.kz130Tage', 2024, 'secondTravelDays', 40],
    ['anlN.kz150', 2022, 'solidaritaetszuschlag', 8],
    ['anlN.kz150', 2025, 'solidaritaetszuschlag', 7],
    ['anlN.kz142', 2025, 'kirchensteuer', 8],
    ['anlN.kz144', 2024, 'kirchensteuerEhegatte', 9],
    ['anlN.kz143', 2025, 'wageColumns', 8],
    ['anlN.kz145', 2022, 'wageColumns', 10],
  ] as const)('maps %s in %i back to the right mask and line', (id, year, field, line) => {
    const target = maskTargetForAcroField(id, year)
    expect(target.field).toBe(field)
    expect(target.label).toContain('Zeile ' + line)
  })
})
