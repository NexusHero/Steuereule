import { asCents } from '../common/cents'
import { describe, expect, it } from 'vitest'
import {
  capOcrSourcedExtraction,
  evaluateLstbExtraction,
  extractLstbEmployer,
  extractLstbTaxYear,
  parseGermanOcrAmount,
  parseLstbTextDeterministically,
  selectLstbRelevantLines,
} from './lstb-parser'

describe('parseGermanOcrAmount', () => {
  it('parses standard German, spaced thousands, and OCR dot-decimal amounts', () => {
    expect(parseGermanOcrAmount('54.320,00')).toBe(5432000)
    expect(parseGermanOcrAmount('4.836,40 €')).toBe(483640)
    expect(parseGermanOcrAmount('48 000,50 EUR')).toBe(4800050)
    expect(parseGermanOcrAmount('5.051.76')).toBe(505176)
    expect(parseGermanOcrAmount('48.000.00')).toBe(4800000)
    expect(parseGermanOcrAmount('48.000')).toBe(4800000)
    expect(parseGermanOcrAmount('1250')).toBe(125000)
    expect(parseGermanOcrAmount('0,00')).toBe(0)
  })

  it('rejects empty strings, percentages, dates, and gibberish', () => {
    expect(parseGermanOcrAmount('')).toBeNull()
    expect(parseGermanOcrAmount('14,6 %')).toBeNull()
    expect(parseGermanOcrAmount('01.01.2025')).toBeNull()
    expect(parseGermanOcrAmount('abc')).toBeNull()
  })
})

describe('extractLstbTaxYear', () => {
  it('prefers explicit LStB header/calendar year over print date and birthdate', () => {
    const text = [
      'Ausdruck der elektronischen Lohnsteuerbescheinigung für 2024',
      'Geburtsdatum: 14.03.1988',
      'Druckdatum: 15.01.2026',
    ].join('\n')
    expect(extractLstbTaxYear(text)).toBe(2024)
  })

  it('extracts year from Bescheinigungszeitraum or fallback non-date lines', () => {
    expect(extractLstbTaxYear('Bescheinigungszeitraum 01.01.2025 - 31.12.2025')).toBe(2025)
    // A bare year (form version, print date) is not evidence of the certificate year.
    expect(extractLstbTaxYear('Abrechnung\n2025\nBrutto 40000')).toBeNull()
    expect(extractLstbTaxYear('Formularversion 2024\nBruttoarbeitslohn 40.000,00')).toBeNull()
    expect(extractLstbTaxYear('Geburtsdatum 01.01.2024\nohne Jahr')).toBeNull()
  })
})

describe('parseLstbTextDeterministically', () => {
  // #450 D3: tesseract read the decimal comma of a dimmed photo as a low quote with a space
  // ("5.051 ‚76"); the line was dropped and the SV sum came out 5.051 € short.
  it('reads an OCR decimal comma that came out as a quote or with a space before it', () => {
    const ocr = [
      'Ausdruck der elektronischen Lohnsteuerbescheinigung für 2025',
      '23a Arbeitnehmeranteil zur gesetzlichen Rentenversicherung 5.051 ‚76',
      "25. Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung 4.182 ,64",
      "26. Arbeitnehmerbeiträge zur sozialen Pflegeversicherung 977'76",
      '27. Arbeitnehmerbeiträge zur Arbeitslosenversicherung 706,16',
    ].join('\n')
    const res = parseLstbTextDeterministically(ocr)
    expect(res.fields.sozialversicherung.calculation).toEqual([
      { line: '23a', amount: 505176 },
      { line: '25', amount: 418264 },
      { line: '26', amount: 97776 },
      { line: '27', amount: 70616 },
    ])
    expect(res.fields.sozialversicherung.value).toBe(1091832)
  })

  it('extracts a clean official German LStB deterministically without needing LLM fallback', () => {
    const cleanLstb = [
      'Ausdruck der elektronischen Lohnsteuerbescheinigung für 2025',
      'Arbeitgeber: Rheinpharma AG',
      'Steuerklasse: I',
      '3. Bruttoarbeitslohn einschl. Sachbezüge ohne 9. und 10.    54.320,00',
      '4. Einbehaltene Lohnsteuer von 3.                           9.810,00',
      '5. Einbehaltener Solidaritätszuschlag                         210,00',
      '22a Arbeitgeberanteil zur gesetzlichen Rentenversicherung   5.051,76',
      '23a Arbeitnehmeranteil zur gesetzlichen Rentenversicherung  5.051,76',
      '25. Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung 4.182,64',
      '26. Arbeitnehmerbeiträge zur sozialen Pflegeversicherung       977,76',
      '27. Arbeitnehmerbeiträge zur Arbeitslosenversicherung          706,16',
    ].join('\n')

    const res = parseLstbTextDeterministically(cleanLstb)
    expect(res.taxYear).toBe(2025)
    expect(res.unresolvedFields).toEqual([])
    expect(res.fields.bruttoarbeitslohn).toEqual({
      value: 5432000,
      status: 'ok',
      sourceLines: ['3'],
      calculation: [{ line: '3', amount: 5432000 }],
      reason: null,
    })
    expect(res.fields.lohnsteuer).toEqual({
      value: 981000,
      status: 'ok',
      sourceLines: ['4'],
      calculation: [{ line: '4', amount: 981000 }],
      reason: null,
    })
    // Add the printed employee cents before any form-specific rounding.
    // Does NOT add line 22a (employer share)!
    expect(res.fields.sozialversicherung.value).toBe(1091832)
    expect(res.fields.sozialversicherung.status).toBe('ok')
    expect(res.fields.sozialversicherung.sourceLines).toEqual(['23a', '25', '26', '27'])
    expect(res.fields.sozialversicherung.reason).toBeNull()
    expect(res.fields.sozialversicherung.calculation).toEqual([
      { line: '23a', amount: 505176 },
      { line: '25', amount: 418264 },
      { line: '26', amount: 97776 },
      { line: '27', amount: 70616 },
    ])
    // Zero PII keys exist in result
    expect(JSON.stringify(res)).not.toContain('Rheinpharma')
    expect(JSON.stringify(res)).not.toContain('Steuerklasse')
  })

  it('handles wrapped multiline descriptions and line 23 + 24 AG exclusion', () => {
    const multiline = [
      'Lohnsteuerbescheinigung für das Kalenderjahr 2024',
      '3. Bruttoarbeitslohn einschl. Sachbezüge',
      'ohne 9. und 10.',
      '42.000,00 EUR',
      '4. Einbehaltene Lohnsteuer von 3.',
      '6.450,00 EUR',
      '23. Arbeitnehmeranteil zur Rentenversicherung',
      '3.906,00',
      '24a Steuerfreie Arbeitgeberzuschüsse zur Krankenversicherung 3.000,00',
      '25. Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung',
      '3.255,00',
      '26. Arbeitnehmerbeiträge zur sozialen Pflegeversicherung',
      '714,00',
    ].join('\n')

    const res = parseLstbTextDeterministically(multiline)
    expect(res.taxYear).toBe(2024)
    expect(res.unresolvedFields).toEqual([])
    expect(res.fields.bruttoarbeitslohn.value).toBe(4200000)
    expect(res.fields.lohnsteuer.value).toBe(645000)
    expect(res.fields.sozialversicherung.value).toBe(787500) // 3906 + 3255 + 714, ignores line 24a!
    expect(res.fields.sozialversicherung.sourceLines).toEqual(['23', '25', '26'])
  })

  it('flags plausibility conflict when Lohnsteuer > Brutto and requests LLM fallback', () => {
    const implausible = [
      'Lohnsteuerbescheinigung für 2025',
      '3. Bruttoarbeitslohn 12.000,00',
      '4. Einbehaltene Lohnsteuer 15.000,00',
      '23a Rentenversicherung 1.116,00',
      '25. Krankenversicherung 930,00',
    ].join('\n')

    const res = parseLstbTextDeterministically(implausible)
    expect(res.unresolvedFields.length).toBeGreaterThan(0)
    expect(res.fields.lohnsteuer.status).toBe('pruefen')
    expect(res.fields.lohnsteuer.reason).toBe('plausibility_conflict')
    expect(res.fields.bruttoarbeitslohn.status).toBe('pruefen')
    expect(res.fields.bruttoarbeitslohn.reason).toBe('plausibility_conflict')
  })

  it('marks the sum as partial when only health and nursing care were read, the pension line missing (real-data run: about half the sum)', () => {
    const res = evaluateLstbExtraction({
      taxYear: 2024,
      line3Brutto: asCents(7000000),
      line4Lohnsteuer: asCents(1500000),
      svBreakdown: { line23: null, line23a: null, line23b: null, line25: asCents(560000), line26: asCents(120000), line27: null },
    })
    expect(res.fields.sozialversicherung).toMatchObject({ value: 680000, status: 'pruefen', reason: 'partial_sv_lines', sourceLines: ['25', '26'] })
    expect(res.unresolvedFields).toContain('sozialversicherung')
    const full = evaluateLstbExtraction({
      taxYear: 2024,
      line3Brutto: asCents(7000000),
      line4Lohnsteuer: asCents(1500000),
      svBreakdown: { line23: asCents(650000), line23a: null, line23b: null, line25: asCents(560000), line26: asCents(120000), line27: asCents(90000) },
    })
    expect(full.fields.sozialversicherung).toMatchObject({ value: 1420000, status: 'ok', reason: null })
  })

  it('marks single-line SV as partial_sv_lines (pruefen) and missing fields as missing', () => {
    const partial = [
      'Lohnsteuerbescheinigung für 2025',
      '3. Bruttoarbeitslohn 40.000,00',
      '23a Rentenversicherung 3.720,00',
    ].join('\n')

    const res = parseLstbTextDeterministically(partial)
    expect(res.unresolvedFields.length).toBeGreaterThan(0)
    expect(res.fields.bruttoarbeitslohn.status).toBe('ok')
    expect(res.fields.lohnsteuer).toEqual({
      value: null,
      status: 'pruefen',
      sourceLines: ['4'],
      calculation: [],
      reason: 'missing',
    })
    expect(res.fields.sozialversicherung.status).toBe('pruefen')
    expect(res.fields.sozialversicherung.reason).toBe('partial_sv_lines')
  })

  it('evaluateLstbExtraction marks unreadableFields and SV > Brutto as pruefen even on Stage 2 output', () => {
    const res = evaluateLstbExtraction({
      taxYear: 2025,
      line3Brutto: asCents(1000000),
      line4Lohnsteuer: asCents(120000),
      svBreakdown: {
        line23: null,
        line23a: asCents(800000),
        line23b: asCents(50000),
        line25: asCents(300000),
        line26: null,
        line27: null,
      },
      unreadableFields: ['lohnsteuer'],
    })

    expect(res.unresolvedFields.length).toBeGreaterThan(0)
    expect(res.fields.lohnsteuer.status).toBe('pruefen')
    expect(res.fields.lohnsteuer.reason).toBe('unreadable')
    expect(res.fields.sozialversicherung.value).toBe(1150000)
    expect(res.fields.sozialversicherung.status).toBe('pruefen')
    expect(res.fields.sozialversicherung.reason).toBe('plausibility_conflict')
  })

  it('handles keyword fallback rows, 23b, empty input, and unreadable null vs non-null fields', () => {
    expect(parseLstbTextDeterministically('').taxYear).toBeNull()
    expect(extractLstbTaxYear('')).toBeNull()

    const keywordsOnly = [
      'Lohnsteuerbescheinigung für 2025',
      'Bruttoarbeitslohn 36.000,00 EUR',
      'Einbehaltene Lohnsteuer 5.100,00',
      'Arbeitnehmeranteil Rentenversicherung 3.000,00',
      'berufsständische Arbeitnehmer 500,00',
      'Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung 2.600,00',
      'Arbeitnehmerbeiträge zur sozialen Pflegeversicherung 600,00',
      'Arbeitnehmerbeiträge zur Arbeitslosenversicherung 450,00',
      '22b Arbeitgeberzuschuss 400,00',
    ].join('\n')

    const parsed = parseLstbTextDeterministically(keywordsOnly)
    expect(parsed.unresolvedFields).toEqual([])
    expect(parsed.fields.bruttoarbeitslohn.value).toBe(3600000)
    expect(parsed.fields.lohnsteuer.value).toBe(510000)
    expect(parsed.fields.sozialversicherung.value).toBe(715000)
    expect(parsed.fields.sozialversicherung.sourceLines).toEqual(['23a', '23b', '25', '26', '27'])

    const unreadableNonNull = evaluateLstbExtraction({
      taxYear: 2010,
      line3Brutto: asCents(3000000),
      line4Lohnsteuer: asCents(-500),
      svBreakdown: { line23: null, line23a: asCents(100000), line23b: null, line25: asCents(100000), line26: null, line27: null },
      unreadableFields: ['bruttoarbeitslohn', 'lohnsteuer', 'sozialversicherung'],
    })
    expect(unreadableNonNull.taxYear).toBeNull()
    expect(unreadableNonNull.fields.bruttoarbeitslohn.reason).toBe('unreadable')
    expect(unreadableNonNull.fields.lohnsteuer.reason).toBe('unreadable')
    expect(unreadableNonNull.fields.sozialversicherung.reason).toBe('unreadable')

    const missingUnreadable = evaluateLstbExtraction({
      taxYear: 2025,
      line3Brutto: null,
      line4Lohnsteuer: null,
      svBreakdown: { line23: null, line23a: null, line23b: null, line25: null, line26: null, line27: null },
      unreadableFields: ['bruttoarbeitslohn', 'sozialversicherung'],
    })
    expect(missingUnreadable.fields.bruttoarbeitslohn.reason).toBe('unreadable')
    expect(missingUnreadable.fields.sozialversicherung.reason).toBe('unreadable')
  })

  it('flags conflicting duplicate lines across all LStB rows and breaks lookahead on next row header', () => {
    const conflicts = [
      'Lohnsteuerbescheinigung für 2025',
      '3. Bruttoarbeitslohn',
      '4. Einbehaltene Lohnsteuer 4.000,00',
      '4. Einbehaltene Lohnsteuer 4.500,00',
      '3. Bruttoarbeitslohn 30.000,00',
      '3. Bruttoarbeitslohn 32.000,00',
      '23a Rentenversicherung 1.000,00',
      '23a Rentenversicherung 1.200,00',
      '23b Berufsständisch 200,00',
      '23b Berufsständisch 300,00',
      '23. Rentenversicherung 500,00',
      '23. Rentenversicherung 600,00',
      '25. Krankenversicherung 800,00',
      '25. Krankenversicherung 900,00',
      '26. Pflegeversicherung 200,00',
      '26. Pflegeversicherung 250,00',
      '27. Arbeitslosenversicherung 150,00',
      '27. Arbeitslosenversicherung 180,00',
    ].join('\n')

    const parsed = parseLstbTextDeterministically(conflicts)
    expect(parsed.fields.bruttoarbeitslohn.reason).toBe('unreadable')
    expect(parsed.fields.lohnsteuer.reason).toBe('unreadable')
    expect(parsed.fields.sozialversicherung.reason).toBe('unreadable')
  })
})

// A scanned, two-column certificate as a phone's or a desktop OCR reads it: the left column's
// text (address, numbers) lands before the row number, umlauts and "ß" come out wrong.
// Invented figures, in the pattern of a real scan.
describe('a scanned two-column certificate', () => {
  const scan = [
    'Ausdruck der elektronischen Lohnsteuerbescheinigung fur 2024 BEISPIEL',
    'Nachstehende Daten wurden maschinell an die Finanzverwaltung Ubertragen |',
    '1. Bescheinigungszeitraum:',
    'sO 3. Bruttoarbeitsiohn einsch!. Sachbeztige ohne 9. und 10. ; 61.234,56',
    '4. Einbehaltene Lohnsteuer von 3. 12.345,67',
    'Beispiel GmbH / 12345 Musterstadt / Hauptstr. 1 xxxx',
    'Herr 8. In 3. enthaltene Versorgungsbeztige',
    '78 1 76Bl b 10. ErmaRigt besteuerter Arbeitslohn flir mehrere Kalenderjahre (ohne 9.)',
    'Geburtsdatum: 01.02.1 990 19. Steuerpflichtige Entschadigungen und Arbeitslohn fur mehrere | |',
    'Lohnzahlungszeitraum zugrunde gelegt: | 23. Arbeitnehmer- a) zur gesetzlichen Rentenversicherung 5.678,90',
    '| 24. Steuertfreie _',
    '8 1,0 25. Arbeitnehmerbeitrage zur gesetzlichen Krankenversicherung 4.321,09',
    'StraRe: Musterstrabe 5 26. Arbeitnehmerbeitrage zur sozialen Pflegeversicherung 987,65',
    '27. Arbeitnehmerbeitrage zur Arbeitsiosenversicherung 765,43',
    'Jahreshinzu rech n ungsbetrag: 28. Beitrage zur privaten Kranken- und Pflege-Pflichtversicherung oder',
  ].join('\n')

  it('finds the row numbers behind the left column and reads all rows', () => {
    const res = parseLstbTextDeterministically(scan)
    expect(res.taxYear).toBe(2024)
    expect(res.fields.bruttoarbeitslohn.value).toBe(6123456)
    expect(res.fields.lohnsteuer.value).toBe(1234567)
    expect(res.svBreakdown).toMatchObject({ line23a: asCents(567890), line25: asCents(432109), line26: asCents(98765), line27: asCents(76543) })
    expect(res.fields.sozialversicherung.value).toBe(1175307)
  })

  it('reads thousands that OCR wrote with a comma', () => {
    const res = parseLstbTextDeterministically(scan.replace('; 61.234,56', 'i 61,234,56'))
    expect(res.fields.bruttoarbeitslohn.value).toBe(6123456)
  })

  it('does not take a number from the left column as a row', () => {
    // "8." and "10." in the left text are other rows; "1,0" before row 25 is no amount of row 25.
    const res = parseLstbTextDeterministically(scan)
    expect(res.svBreakdown.line25).toBe(432109)
  })

  it('finds the year when OCR lost the umlaut of "für"', () => {
    expect(extractLstbTaxYear('Ausdruck der elektronischen Lohnsteuerbescheinigung fiir 2023 X')).toBe(2023)
    expect(extractLstbTaxYear('Ausdruck der elektronischen Lohnsteuerbescheinigung fur 2022')).toBe(2022)
  })

  it('hands the model only the rows, never the left column’s street or numbers', () => {
    const kept = selectLstbRelevantLines(scan)
    expect(kept).toContain('26. Arbeitnehmerbeitrage zur sozialen Pflegeversicherung 987,65')
    expect(kept).not.toContain('Musterstrabe')
    expect(kept).not.toContain('Lohnzahlungszeitraum')
    expect(kept).not.toContain('Beispiel GmbH')
  })

})

// Real-data run, step 3a: a scan read by word boxes puts the number of a block (22, 23, 24) and its
// sub-rows a), b), c) on different lines. Each amount belongs to its own line of the certificate: the
// employer's share (22) and the tax-free subsidies (24) are never the employee's contributions.
describe('parseLstbTextDeterministically – lines 22 to 27 of a form read by position', () => {
  const rows = (employer: string, employee: string) =>
    [
      'Ausdruck der elektronischen Lohnsteuerbescheinigung für 2024',
      '3. Bruttoarbeitslohn einschl. Sachbezüge ohne 9. und 10. 61.234,56',
      '4. Einbehaltene Lohnsteuer von 3. 12.345,67',
      '22. Arbeitgeber-',
      `a) zur gesetzlichen Rentenversicherung ${employer}`,
      'anteil/',
      '-zuschuss b) an berufsständische Versorgungseinrichtungen',
      '23. Arbeitnehmer-',
      `a) zur gesetzlichen Rentenversicherung ${employee}`,
      'anteil b) an berufsständische Versorgungseinrichtungen',
      'a) zur gesetzlichen Krankenversicherung 2.160,50',
      '24. Steuerfreie',
      'Arbeitgeber-',
      'Zuschüsse b) zur privaten Krankenversicherung',
      'c) zur gesetzlichen Pflegeversicherung 493,80',
      '25. Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung 4.321,09',
      '26. Arbeitnehmerbeiträge zur sozialen Pflegeversicherung 987,65',
      '27. Arbeitnehmerbeiträge zur Arbeitslosenversicherung 765,43',
    ].join('\n')

  it('takes the second pension row as line 23a and leaves 22 and 24 out of the sum', () => {
    const res = parseLstbTextDeterministically(rows('5.700,00', '5.678,90'))
    expect(res.svBreakdown).toMatchObject({ line23a: asCents(567890), line23b: null, line25: asCents(432109), line26: asCents(98765), line27: asCents(76543) })
    expect(res.fields.sozialversicherung.value).toBe(1175307)
    expect(res.fields.sozialversicherung.status).toBe('ok')
  })

  it('reads the block number where it stands on the row of its sub-row', () => {
    const text = rows('5.700,00', '5.678,90')
      .replace('22. Arbeitgeber-\na) zur gesetzlichen Rentenversicherung 5.700,00', '22. Arbeitgeber- a) zur gesetzlichen Rentenversicherung 5.700,00')
      .replace('23. Arbeitnehmer-\na) zur gesetzlichen Rentenversicherung 5.678,90', '23. Arbeiinehmer- a) zur gesetzlichen Rentenversicherung 5.678,90')
    expect(parseLstbTextDeterministically(text).svBreakdown.line23a).toBe(567890)
  })

  it('asks for a check when only one pension row could be read: it may be the employer’s', () => {
    const text = rows('5.700,00', '5.678,90').replace('a) zur gesetzlichen Rentenversicherung 5.700,00\n', '').replace('22. Arbeitgeber-\n', '').replace('23. Arbeitnehmer-\n', '')
    const res = parseLstbTextDeterministically(text)
    expect(res.svBreakdown.line23a).toBe(567890)
    expect(res.fields.sozialversicherung.status).toBe('pruefen')
  })

  it('never takes the subsidy to the health insurance (24a) as line 25', () => {
    const text = rows('5.700,00', '5.678,90').replace('25. Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung 4.321,09\n', '')
    const res = parseLstbTextDeterministically(text)
    expect(res.svBreakdown.line25).toBeNull()
  })

  // Health and nursing-care contributions are withheld together: one without the other is a line the
  // scan lost (a fold through line 26 in the real-data run), and the sum is too small.
  it('marks the sum as partial when line 26 is missing beside line 25', () => {
    const text = rows('5.700,00', '5.678,90').replace('26. Arbeitnehmerbeiträge zur sozialen Pflegeversicherung 987,65\n', '')
    const res = parseLstbTextDeterministically(text)
    expect(res.svBreakdown.line26).toBeNull()
    expect(res.fields.sozialversicherung).toMatchObject({ status: 'pruefen', reason: 'partial_sv_lines' })
    expect(res.unresolvedFields).toContain('sozialversicherung')
  })
})

// Real-data run 4: a certificate read from a PDF or a photo gave the mask only lines 3, 4 and the sum;
// the user typed Soli, church tax, the insurance lines, the subsidies and the employer. Every line the
// mask has a field for is read now, with the printed cents.
// Invented figures and names, numbered as on the printed form.
describe('parseLstbTextDeterministically – every line of the mask', () => {
  const official = [
    'Ausdruck der elektronischen Lohnsteuerbescheinigung für 2025',
    'Anschrift und Steuernummer des Arbeitgebers:',
    'Beispielwerke GmbH',
    'Industriestraße 7, 12345 Musterstadt',
    '3. Bruttoarbeitslohn einschl. Sachbezüge ohne 9. und 10.    48.000,00',
    '4. Einbehaltene Lohnsteuer von 3.                           7.200,00',
    '5. Einbehaltener Solidaritätszuschlag von 3.                   12,34',
    '6. Einbehaltene Kirchensteuer des Arbeitnehmers von 3.        576,40',
    '7. Einbehaltene Kirchensteuer des Ehegatten/Lebenspartners von 3. (nur bei konfessionsverschiedener Ehe) 120,50',
    '22a Arbeitgeberanteil zur gesetzlichen Rentenversicherung   4.464,00',
    '22b Arbeitgeberanteil an berufsständische Versorgungseinrichtungen 10,40',
    '23a Arbeitnehmeranteil zur gesetzlichen Rentenversicherung  4.464,49',
    '24a Steuerfreie Arbeitgeberzuschüsse zur gesetzlichen Krankenversicherung 1.800,30',
    '24b Steuerfreie Arbeitgeberzuschüsse zur privaten Krankenversicherung 0,00',
    '24c Steuerfreie Arbeitgeberzuschüsse zur gesetzlichen Pflegeversicherung 450,60',
    '25. Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung 3.650,50',
    '26. Arbeitnehmerbeiträge zur sozialen Pflegeversicherung       816,20',
    '27. Arbeitnehmerbeiträge zur Arbeitslosenversicherung          624,00',
  ].join('\n')

  // The same certificate as a text layer that puts each amount on the line below its label.
  const separate = [
    'Ausdruck der elektronischen Lohnsteuerbescheinigung für 2025',
    'Arbeitgeber:',
    'Beispielwerke GmbH',
    '3. Bruttoarbeitslohn einschl. Sachbezüge ohne 9. und 10.',
    '48.000,00',
    '4. Einbehaltene Lohnsteuer von 3.',
    '7.200,00',
    '5. Einbehaltener Solidaritätszuschlag von 3.',
    '12,34',
    '6. Einbehaltene Kirchensteuer des Arbeitnehmers von 3.',
    '576,40',
    '7. Einbehaltene Kirchensteuer des Ehegatten/Lebenspartners von 3.',
    '(nur bei konfessionsverschiedener Ehe)',
    '120,50',
    '22a Arbeitgeberanteil zur gesetzlichen Rentenversicherung',
    '4.464,00',
    '22b Arbeitgeberanteil an berufsständische Versorgungseinrichtungen',
    '10,40',
    '23a Arbeitnehmeranteil zur gesetzlichen Rentenversicherung',
    '4.464,49',
    '24a Steuerfreie Arbeitgeberzuschüsse zur gesetzlichen Krankenversicherung',
    '1.800,30',
    '24b Steuerfreie Arbeitgeberzuschüsse zur privaten Krankenversicherung',
    '0,00',
    '24c Steuerfreie Arbeitgeberzuschüsse zur gesetzlichen Pflegeversicherung',
    '450,60',
    '25. Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung',
    '3.650,50',
    '26. Arbeitnehmerbeiträge zur sozialen Pflegeversicherung',
    '816,20',
    '27. Arbeitnehmerbeiträge zur Arbeitslosenversicherung',
    '624,00',
  ].join('\n')

  const expected = {
    solidaritaetszuschlag: 1234,
    kirchensteuer: 57640,
    kirchensteuerEhegatte: 12050,
    rvArbeitgeber: 447440,
    rvArbeitnehmer: 446449,
    zuschuesseKvPv: 225090,
    zuschussPv: 45060,
    kvArbeitnehmer: 365050,
    pvArbeitnehmer: 81620,
    avArbeitnehmer: 62400,
  }

  for (const [layout, text] of [
    ['the official layout', official],
    ['a layout with label and amount on separate lines', separate],
  ] as const) {
    it(`reads Soli, church tax, lines 22 to 27 and the subsidies from ${layout}`, () => {
      const res = parseLstbTextDeterministically(text)
      const values = Object.fromEntries(Object.entries(res.lines).map(([line, field]) => [line, field.value]))
      expect(values).toEqual(expected)
      for (const field of Object.values(res.lines)) expect(field).toMatchObject({ status: 'ok', reason: null })
      expect(res.lines.rvArbeitgeber.calculation).toEqual([
        { line: '22a', amount: 446400 },
        { line: '22b', amount: 1040 },
      ])
      expect(res.lines.zuschussPv.sourceLines).toEqual(['24c'])
      expect(res.fields.bruttoarbeitslohn.value).toBe(4800000)
      expect(res.fields.lohnsteuer.value).toBe(720000)
      expect(res.fields.sozialversicherung).toMatchObject({ value: 955519, status: 'ok' })
    })

    it(`reads the employer’s name from ${layout}`, () => {
      expect(extractLstbEmployer(text)).toEqual({ value: 'Beispielwerke GmbH', status: 'ok', reason: null })
    })
  }

  it('leaves a line the certificate does not print empty, never 0', () => {
    const res = parseLstbTextDeterministically(official.split('\n').filter((line) => !/^(5|6|7|22b|24[abc])\b/.test(line)).join('\n'))
    expect(res.lines.solidaritaetszuschlag).toMatchObject({ value: null, reason: 'missing' })
    expect(res.lines.kirchensteuer.value).toBeNull()
    expect(res.lines.zuschussPv.value).toBeNull()
    expect(res.lines.rvArbeitgeber.value).toBe(446400)
  })

  // ADR-0093: once line 25 or 26 holds a contribution, line 24 has to be answered, „0, wenn die Zeile leer
  // ist“. A certificate that prints 25 and 26 but no 24 proposes that 0, to be confirmed: OCR may have lost it.
  it('proposes 0 for an empty line 24 beside lines 25 and 26, to be checked', () => {
    const res = parseLstbTextDeterministically(official.split('\n').filter((line) => !/^24[abc]\b/.test(line)).join('\n'))
    expect(res.lines.zuschuesseKvPv).toMatchObject({ value: 0, status: 'pruefen', reason: 'empty_line', sourceLines: ['24'] })
    expect(parseLstbTextDeterministically('3. Bruttoarbeitslohn 48.000,00').lines.zuschuesseKvPv.value).toBeNull()
  })

  it('marks a line printed twice with different amounts „bitte prüfen“', () => {
    const res = parseLstbTextDeterministically(`${official}\n6. Einbehaltene Kirchensteuer des Arbeitnehmers von 3. 600,00`)
    expect(res.lines.kirchensteuer).toMatchObject({ status: 'pruefen', reason: 'unreadable' })
    expect(res.lines.solidaritaetszuschlag.status).toBe('ok')
  })

  it('never takes a line read by OCR as green', () => {
    const res = capOcrSourcedExtraction(parseLstbTextDeterministically(official))
    for (const field of Object.values(res.lines)) {
      if (field.value !== null) expect(field).toMatchObject({ status: 'pruefen', reason: 'ocr_source' })
    }
  })

  it('reads the employer’s share and the subsidies of a form read by position', () => {
    const text = [
      'Ausdruck der elektronischen Lohnsteuerbescheinigung für 2024',
      '22. Arbeitgeber-',
      'a) zur gesetzlichen Rentenversicherung 5.700,00',
      '23. Arbeitnehmer-',
      'a) zur gesetzlichen Rentenversicherung 5.678,90',
      'a) zur gesetzlichen Krankenversicherung 2.160,50',
      '24. Steuerfreie',
      'c) zur gesetzlichen Pflegeversicherung 493,80',
    ].join('\n')
    const res = parseLstbTextDeterministically(text)
    expect(res.lines.rvArbeitgeber.value).toBe(570000)
    expect(res.lines.rvArbeitnehmer.value).toBe(567890)
    expect(res.lines.zuschuesseKvPv.value).toBe(265430)
    expect(res.lines.zuschussPv.value).toBe(49380)
  })

  it('still hands the text fallback only rows 3, 4 and 23–27', () => {
    const kept = selectLstbRelevantLines(official)
    for (const row of ['Solidarit', 'Kirchensteuer', '22a', '24a', '24c', 'Beispielwerke']) expect(kept).not.toContain(row)
    expect(kept).toContain('23a Arbeitnehmeranteil')
  })

  it('reads no employer from a certificate that names none, and no row as one', () => {
    expect(extractLstbEmployer('3. Bruttoarbeitslohn 48.000,00')).toEqual({ value: null, status: 'pruefen', reason: 'missing' })
    expect(extractLstbEmployer('Arbeitgeber:\n3. Bruttoarbeitslohn 48.000,00').value).toBeNull()
    expect(extractLstbEmployer('22. Arbeitgeber-\na) zur gesetzlichen Rentenversicherung 5.700,00').value).toBeNull()
  })
})

describe('parseLstbTextDeterministically – rows written „22. a)“', () => {
  it('reads the employer’s share and a subsidy numbered with a point and a parenthesis', () => {
    const res = parseLstbTextDeterministically(
      [
        '22. a) Arbeitgeberanteil zur gesetzlichen Rentenversicherung 5.051,76',
        '23. a) Arbeitnehmeranteil zur gesetzlichen Rentenversicherung 5.051,76',
        '24. c) Steuerfreie Arbeitgeberzuschüsse zur gesetzlichen Pflegeversicherung 300,00',
      ].join('\n'),
    )
    expect(res.lines.rvArbeitgeber.value).toBe(505176)
    expect(res.lines.rvArbeitnehmer.value).toBe(505176)
    expect(res.lines.zuschussPv.value).toBe(30000)
  })
})

describe('conflicting and incomplete wage certificate lines', () => {
  it('flags a duplicate insurance row even if it differs by only one cent', () => {
    const result = parseLstbTextDeterministically([
      '25. Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung 1.300,21',
      '25. Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung 1.300,22',
    ].join('\n'))
    expect(result.lines.kvArbeitnehmer).toMatchObject({ value: 130021, status: 'pruefen' })
    expect(result.fields.sozialversicherung.status).toBe('pruefen')
  })

  const empty = { line23: null, line23a: null, line23b: null, line25: null, line26: null, line27: null }
  const input = { taxYear: 2025, line3Brutto: asCents(10000), line4Lohnsteuer: asCents(10100), svBreakdown: empty }

  it('preserves line 3 cents and compares tax and contributions against the unrounded amount', () => {
    const gross = { ...input, line3Brutto: asCents(5200050), line4Lohnsteuer: asCents(5200050) }
    const exact = evaluateLstbExtraction(gross)
    expect(exact.fields.bruttoarbeitslohn).toMatchObject({ value: 5200050, status: 'ok' })
    expect(exact.fields.lohnsteuer.status).toBe('ok')
    const tax = evaluateLstbExtraction({ ...gross, line4Lohnsteuer: asCents(5200051) })
    expect(tax.fields.lohnsteuer.reason).toBe('plausibility_conflict')
    const sv = evaluateLstbExtraction({ ...gross, svBreakdown: { ...empty, line23a: asCents(5200051) } })
    expect(sv.fields.sozialversicherung.reason).toBe('plausibility_conflict')
  })

  it('keeps the ambiguous gross wage distinct from tax that exceeds it', () => {
    const { fields } = evaluateLstbExtraction({ ...input, hasAmbiguity: ['bruttoarbeitslohn', 'lohnsteuer'] })
    expect(fields.bruttoarbeitslohn.reason).toBe('unreadable')
    expect(fields.lohnsteuer.reason).toBe('plausibility_conflict')
    expect(fields.sozialversicherung).toEqual({ value: null, status: 'pruefen', sourceLines: [], calculation: [], reason: 'missing' })
  })

  it('accepts a printed zero, including a zero without a pension contribution', () => {
    const { fields } = evaluateLstbExtraction({ ...input, line4Lohnsteuer: asCents(0), svBreakdown: { ...empty, line27: asCents(0) } })
    expect(fields.sozialversicherung).toMatchObject({ status: 'ok', value: 0, reason: null })
  })

  it('accepts exactly two complete contribution categories', () => {
    const { fields } = evaluateLstbExtraction({ ...input, line4Lohnsteuer: asCents(0), svBreakdown: { ...empty, line23: asCents(800), line27: asCents(200) } })
    expect(fields.sozialversicherung).toMatchObject({ status: 'ok', value: 1000, reason: null })
  })
})
