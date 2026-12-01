// The tariff coefficients read straight from the BMF's own pseudocode of the Programmablaufplan (the XML the
// BMF Steuerrechner publishes, copied unchanged into __fixtures__/bmf-pap-xml/), not from a transcription.
// For every year with such a file the coefficients must equal both the core (tarif.ts) and the PDF transcription
// (bmf-pap.ts). So a coefficient typed wrong in both places, which the every-euro comparison cannot see, fails here.
// The routine's shape is checked first: if the BMF restructures UPTAB, the test fails instead of reading numbers
// from the wrong places. scripts/ci/bmf-pap-watch.mjs reports a new or changed pseudocode.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PAP_TARIFFS } from './__fixtures__/bmf-pap'
import { soliExemptionLimits } from './tarif'
import { TAX_YEARS, type IncomeTaxYear } from './tax-years'

interface ManifestEntry {
  readonly name: string
  readonly year: IncomeTaxYear
  readonly file: string
  readonly url: string
  readonly stand: string
  readonly sha256: string
}
const DIR = new URL('./__fixtures__/bmf-pap-xml/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('manifest.json', DIR), 'utf8')) as { readonly pseudocodes: readonly ManifestEntry[] }

/** The numbers of BigDecimal.valueOf(…) in order, and the routine text, of METHOD name="UPTAByy". */
function uptab(xml: string, year: number): { readonly numbers: readonly number[]; readonly text: string } {
  const name = `UPTAB${String(year).slice(2)}`
  const start = xml.indexOf(`<METHOD name="${name}">`)
  const end = xml.indexOf('</METHOD>', start)
  if (start === -1 || end === -1) throw new Error(`${name} not found`)
  const text = xml.slice(start, end)
  return { text, numbers: [...text.matchAll(/(?:BigDecimal\.valueOf|new BigDecimal)\s*\(\s*(-?[\d.]+)\s*\)/g)].map((m) => Number(m[1])) }
}

/**
 * A value the PAP sets in its parameter routine MPARA: `GFB = BigDecimal.valueOf(12348)` (2026) or
 * `GFB = new BigDecimal(12096)` (2025); the BMF writes both forms.
 */
function parameter(xml: string, name: string): number {
  const values = [...xml.matchAll(new RegExp(`\\b${name}\\s*=\\s*(?:BigDecimal\\.valueOf|new BigDecimal)\\s*\\(\\s*([\\d.]+)\\s*\\)`, 'g'))].map((m) => Number(m[1]))
  if (values.length !== 1) throw new Error(`${name}: expected one assignment, found ${values.length}`)
  return values[0]!
}

describe('BMF pseudocode (PAP XML) — the official files', () => {
  it('lists at least the current years, each with its source and checksum', () => {
    expect(manifest.pseudocodes.map((e) => e.year)).toEqual(expect.arrayContaining([2025, 2026]))
    for (const entry of manifest.pseudocodes) {
      expect(entry.url).toMatch(/^https:\/\/www\.bmf-steuerrechner\.de\//)
      const bytes = readFileSync(new URL(entry.file, DIR))
      expect(createHash('sha256').update(bytes).digest('hex'), `${entry.file} is the file as published`).toBe(entry.sha256)
      expect(bytes.toString('utf8')).toContain(`Stand: ${entry.stand}`)
    }
  })
})

describe('BMF pseudocode (PAP XML) — tariff coefficients against the core and the transcription', () => {
  for (const entry of manifest.pseudocodes) {
    const xml = readFileSync(new URL(entry.file, DIR), 'utf8')
    const year = entry.year

    it(`${entry.name}: UPTAB has the five-zone shape the comparison reads`, () => {
      const { text, numbers } = uptab(xml, year)
      // Zone 1 by GFB; zone 2: threshold, factor, 1400; zone 3: threshold, start, factor, 2397, constant;
      // zones 4 and 5: threshold, 0.42, subtrahend, 0.45, subtrahend.
      expect(text).toMatch(/X\.compareTo\s*\(\s*GFB\.add\s*\(\s*ZAHL1\s*\)\s*\)\s*==\s*-1/)
      expect(numbers).toHaveLength(13)
      expect([numbers[2], numbers[6], numbers[9], numbers[11]]).toEqual([1400, 2397, 0.42, 0.45])
      expect(text).toMatch(/divide\s*\(\s*ZAHL10000\s*,\s*6\s*,\s*BigDecimal\.ROUND_DOWN\)/)
      expect(text).toMatch(/ST\s*=\s*ST\.multiply\s*\(\s*BigDecimal\.valueOf\s*\(\s*KZTAB\s*\)\s*\)/)
    })

    it(`${entry.name}: Grundfreibetrag, zone limits, coefficients and SOLZFREI equal tarif.ts and bmf-pap.ts`, () => {
      const [zone3From, zone2Factor, , zone4From, zone3Start, zone3Factor, , zone3Constant, zone5From, , zone4Sub, , zone5Sub] = uptab(xml, year).numbers
      const official = {
        gfb: parameter(xml, 'GFB'),
        zone3From,
        zone4From,
        zone5From,
        zone3Start,
        zone2Factor,
        zone3Factor,
        zone3Constant,
        zone4Sub,
        zone5Sub,
        solzFrei: parameter(xml, 'SOLZFREI'),
      }
      const c = TAX_YEARS[year]
      expect(official, 'core (tarif.ts)').toEqual({
        gfb: c.basicAllowance,
        zone3From: c.zone2Upper + 1,
        zone4From: c.zone3Upper + 1,
        zone5From: c.zone4Upper + 1,
        zone3Start: c.zone2Upper,
        zone2Factor: c.zone2C1,
        zone3Factor: c.zone3C1,
        zone3Constant: c.zone3Const,
        zone4Sub: c.zone4Sub,
        zone5Sub: c.zone5Sub,
        solzFrei: soliExemptionLimits(year).single,
      })
      const t = PAP_TARIFFS[year]
      expect(official, 'transcription (bmf-pap.ts)').toEqual({
        gfb: t.gfb,
        zone3From: t.zone3From,
        zone4From: t.zone4From,
        zone5From: t.zone5From,
        zone3Start: t.zone3From - 1,
        zone2Factor: t.zone2Factor / 100,
        zone3Factor: t.zone3Factor / 100,
        zone3Constant: t.zone3Constant / 100,
        zone4Sub: t.zone4Subtrahend / 100,
        zone5Sub: t.zone5Subtrahend / 100,
        solzFrei: t.solzFrei,
      })
    })
  }
})
