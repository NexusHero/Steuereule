import { describe, expect, it } from 'vitest'
import { readLstbBundle, splitLstbCertificates } from './lstb-bundle'

const first = [
  'Ausdruck der elektronischen Lohnsteuerbescheinigung für 2025',
  'Arbeitnehmer: Eva Muster',
  'Bescheinigungszeitraum 01.01.2025 - 30.06.2025',
  'Steuerklasse: III',
  '3. Bruttoarbeitslohn 21.000,49',
  '4. Einbehaltene Lohnsteuer 3.000,30',
  '5. Solidaritätszuschlag 10,05',
  '23a. Arbeitnehmeranteil 1.350,28',
].join('\n')
const second = first.replace('01.01.2025 - 30.06.2025','01.07.2025 - 31.12.2025').replace('III','IV').replace('21.000','23.000')
const joined = [first, first, second].join('\n')

describe('bundled annual certificates', () => {
  it('reads both headings and optional separators with whitespace', () => {
    const pages = splitLstbCertificates(' \t' + first + '\n\t' + second.replace('Ausdruck der elektronischen ', '')
      .replace('zeitraum ', 'zeitraum \t:  ').replace('Steuerklasse: ', 'Steuerklasse \t'))
    expect(pages.map(c => c.taxClass)).toEqual(['III', 'IV'])
    expect(pages[1]?.period).toContain('01.07.2025 - 31.12.2025')
  })
  it('keeps printed cents in every sum and skips an identical copy', () => {
    const { extraction, splitRequired } = readLstbBundle(joined)
    expect(splitRequired).toBe(false)
    expect(extraction.fields.bruttoarbeitslohn.value).toBe(4400098)
    expect(extraction.fields.sozialversicherung.value).toBe(270056)
    expect(extraction.lines.rvArbeitnehmer.value).toBe(270056)
    expect(extraction.svBreakdown.line23a).toBe(270056)
    expect(extraction.fields.lohnsteuer.value).toBe(600060)
    expect(extraction.lines.solidaritaetszuschlag.value).toBe(2010)
    expect(extraction.fields.lohnsteuer.calculation.map(term => term.amount)).toEqual([300030, 300030])
    expect(JSON.stringify(extraction)).not.toMatch(/Eva|III|IV|Steuerklasse/)
    expect(splitLstbCertificates(joined).map(c => c.taxClass)).toEqual(['III','IV'])
  })
  it.each([
    second.replace('Eva', 'Evi'), second.replaceAll('2025','2024'),
    second.replace('01.07','01.06'), second.replace('01.07','41.07'),
    second.replace('IV','VI'), second.replace('3. Bruttoarbeitslohn','Unbekannt'),
  ])('does not silently combine different people, years, corrections or incomplete wages', (other) => {
    const result = readLstbBundle(first + '\n' + other)
    expect(result.splitRequired).toBe(true)
    expect(result.extraction.fields.bruttoarbeitslohn.value).toBeNull()
  })
})
