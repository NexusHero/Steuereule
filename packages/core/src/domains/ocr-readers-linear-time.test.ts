// The OCR readers of the Lohnsteuerbescheinigung, the Swiss salary certificate and the Swiss insurance
// letters search for "word … other word" on a line. As `/a.*b/` or `/a\S*\s+b/` such a search is tried from
// every occurrence of `a` to the end of the line: quadratic in the length of a line that repeats `a`
// (CodeQL #105-114; ADR-0106 D1). These shapes are those repeated words.
//
// Same growth check as text-readers-linear-time.test.ts: four times the input may cost about four times
// as much for a linear reader, sixteen times for a quadratic one (they grew 15-16× before the fix).
import { describe, expect, it } from 'vitest'
import { extractLstbTaxYear, parseChPensionStatement, parseChSalaryCertificateText, parseLstbTextDeterministically, selectLstbRelevantLines } from '../index'
import { CHF_AMOUNT, DAILY_BENEFIT_AMOUNT } from './ch-salary-certificate-parser'
import { occursInOrder, wordThenWord } from './text-scan'

const SMALL = 8_000
const LARGE = 32_000
const MAX_GROWTH = 9
const FLOOR_MS = 50

const SHAPES: Record<string, string> = {
  nehmer: 'nehmer',
  period: 'Bescheinigungszeitraum',
  employeeShare: 'Arbeitnehmeranteil',
  employeeContribution: 'arbeitnehmerbeitr',
  withheld: 'einbehalten',
  zeros: '0',
  groupedZeros: "0'000 ",
}

const fill = (unit: string, length: number): string => unit.repeat(Math.ceil(length / unit.length)).slice(0, length) + 'x'

type Reader = (text: string) => unknown
const READERS: [string, Reader][] = [
  ['extractLstbTaxYear', extractLstbTaxYear],
  ['parseLstbTextDeterministically', parseLstbTextDeterministically],
  ['selectLstbRelevantLines', selectLstbRelevantLines],
  ['parseChPensionStatement', parseChPensionStatement],
  ['parseChSalaryCertificateText', parseChSalaryCertificateText],
]

function fastest(reader: Reader, text: string): number {
  const run = () => {
    try {
      reader(text)
    } catch {
      // Only the running time matters here.
    }
  }
  run()
  let best = Number.POSITIVE_INFINITY
  for (let round = 0; round < 3; round += 1) {
    const started = performance.now()
    run()
    best = Math.min(best, performance.now() - started)
  }
  return best
}

describe('OCR readers stay linear on lines that repeat a search word', () => {
  it.each(READERS)('%s', (_name, reader) => {
    const quadratic: string[] = []
    for (const [shape, unit] of Object.entries(SHAPES)) {
      const small = fastest(reader, fill(unit, SMALL))
      const large = fastest(reader, fill(unit, LARGE))
      if (large > FLOOR_MS && large > MAX_GROWTH * Math.max(small, FLOOR_MS / MAX_GROWTH)) {
        quadratic.push(`${shape}: ${small.toFixed(1)} ms at ${SMALL} → ${large.toFixed(1)} ms at ${LARGE}`)
      }
    }
    expect(quadratic).toEqual([])
  })
})

describe('occursInOrder: /first.*then/ without backtracking', () => {
  const cases: [string, RegExp, RegExp, RegExp][] = [
    ['Arbeitnehmeranteil zur Rentenversicherung', /Arbeitnehmeranteil/i, /Rentenversicherung/i, /Arbeitnehmeranteil.*Rentenversicherung/i],
    ['Rentenversicherung Arbeitnehmeranteil', /Arbeitnehmeranteil/i, /Rentenversicherung/i, /Arbeitnehmeranteil.*Rentenversicherung/i],
    ['arbeitnehmeranteilrentenversicherung', /Arbeitnehmeranteil/i, /Rentenversicherung/i, /Arbeitnehmeranteil.*Rentenversicherung/i],
    ['arbeitnehmerbeitr. arbeits-losenvers', /arbeitnehmerbeitr/, /arbeits.{0,2}osenvers/, /arbeitnehmerbeitr.*arbeits.{0,2}osenvers/],
    ['arbeitnehmerbeitr\ngesetzlichen krankenvers', /arbeitnehmerbeitr/, /gesetzlichen\s+krankenvers/, /arbeitnehmerbeitr.*gesetzlichen\s+krankenvers/],
    ['arbeitnehmerbeitr\rx\narbeitnehmerbeitr gesetzlichen  krankenvers', /arbeitnehmerbeitr/, /gesetzlichen\s+krankenvers/, /arbeitnehmerbeitr.*gesetzlichen\s+krankenvers/],
    ['', /a/, /b/, /a.*b/],
  ]
  it.each(cases)('agrees with the regex on %j', (text, first, then, regex) => {
    expect(occursInOrder(text, first, then)).toBe(regex.test(text))
  })
})

describe('the CHF amount patterns start only where a digit run starts (CodeQL #106, #107)', () => {
  // The patterns as they were: the new ones must find exactly the same amounts.
  const BEFORE_CHF = /(\d{1,3}(?:['’.\s]\d{3})+|\d+)(?:[.,](\d{2}))?(?!\s*%)/
  const BEFORE_DAILY = /(\d{1,3}(?:(?:['’\s]|\.(?=\d{3}(?!\d)))\d{3})+|\d+)(?:[.,](\d{2}))?(?!\s*%)/
  const ALPHABET = ['0', '1', '9', "'", '’', '.', ',', ' ', '%', 'a', 'CHF']
  let seed = 7
  const random = (): number => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
    return seed / 2_147_483_648
  }
  const samples = [
    "CHF 12'345.00",
    'Taggeld 3.853,10',
    'AG 50 %',
    '12 %',
    '5 %',
    "0'000 000.000,00 %",
    ...Array.from({ length: 5_000 }, () => Array.from({ length: 1 + Math.floor(random() * 14) }, () => ALPHABET[Math.floor(random() * ALPHABET.length)]).join('')),
  ]
  it.each([
    ['CHF_AMOUNT', CHF_AMOUNT, BEFORE_CHF],
    ['DAILY_BENEFIT_AMOUNT', DAILY_BENEFIT_AMOUNT, BEFORE_DAILY],
  ] as const)('%s finds what the old pattern found', (_name, now, before) => {
    const found = (pattern: RegExp, text: string) => { const m = pattern.exec(text); return m === null ? null : JSON.stringify([m.index, ...m]) }
    const differing = samples.filter((text) => found(now, text) !== found(before, text))
    expect(differing).toEqual([])
  })
})

describe('the tax year after „Bescheinigungszeitraum“ (CodeQL #108)', () => {
  it.each([
    ['Bescheinigungszeitraum 01.01.-31.12.2025', 2025],
    ['BESCHEINIGUNGSZEITRAUM vom 01.01. bis 31.12.2024 (2099)', 2024],
    ['Bescheinigungszeitraum\n31.12.2025', null],
    ['Bescheinigungszeitraum offen Bescheinigungszeitraum 2023', 2023],
    ['Bescheinigungszeitraum 20250\nBescheinigungszeitraum 2022', 2022],
    ['Bescheinigungszeitraum 1999', null],
  ] as const)('%j → %s', (text, year) => {
    expect(extractLstbTaxYear(text)).toBe(year)
  })
})

describe('wordThenWord:/a\\S*\\s+b/ without backtracking', () => {
  const cases: [string, RegExp, RegExp, RegExp][] = [
    ['einbehaltene solidaritatszuschlag', /einbehalten/, /^solidaritatszuschlag/, /einbehalten\S*\s+solidaritatszuschlag/],
    ['xeinbehalten\t\nsolidaritatszuschlagx', /einbehalten/, /^solidaritatszuschlag/, /einbehalten\S*\s+solidaritatszuschlag/],
    ['einbehalten kirchen solidaritatszuschlag', /einbehalten/, /^solidaritatszuschlag/, /einbehalten\S*\s+solidaritatszuschlag/],
    ['einbehaltensolidaritatszuschlag', /einbehalten/, /^solidaritatszuschlag/, /einbehalten\S*\s+solidaritatszuschlag/],
    [' einbehalten', /einbehalten/, /^solidaritatszuschlag/, /einbehalten\S*\s+solidaritatszuschlag/],
    ['Arbeitnehmer   Arbeitgeber', /nehmer/i, /^arbeitgeber/i, /nehmer\S*\s+arbeitgeber/i],
    ['ARBEITNEHMER-ANTEIL ARBEITGEBER-ANTEIL', /nehmer/i, /^arbeitgeber/i, /nehmer\S*\s+arbeitgeber/i],
    ['Arbeitgeber Arbeitnehmer', /nehmer/i, /^arbeitgeber/i, /nehmer\S*\s+arbeitgeber/i],
  ]
  it.each(cases)('agrees with the regex on %j', (text, inWord, nextWord, regex) => {
    expect(wordThenWord(text, inWord, nextWord)).toBe(regex.test(text))
  })
})
