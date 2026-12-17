import { describe, expect, it } from 'vitest'
import { assessmentExplanations, looksLikeAssessmentNotice, parseAssessmentNotice } from './assessment-notice'
import { classifyDocumentKind } from './document-kind'

// A synthetic joint notice shaped like the mock's 2024 (ADR-0098 §4, §8); no real person's data.
const NOTICE_2024 = `Finanzamt Musterstadt                                     02.11.2026
Steuernummer 000/000/00000
Bescheid für 2024 über Einkommensteuer, Solidaritätszuschlag und Kirchensteuer
Festsetzung                       Einkommensteuer   Solidaritätszuschlag   Kirchensteuer
festgesetzt werden                12.170,00 €       0,00 €                 0,00 €
abzüglich einbehaltene Lohnsteuer 12.979,00 €
Erstattung                        809,00 €
Berechnung der Besteuerungsgrundlagen        Ehemann      Ehefrau
Einkünfte aus nichtselbständiger Arbeit
Bruttoarbeitslohn                            54.900       39.000
Entfernungspauschale                          1.320        1.050
Homeoffice-Pauschale                          1.080          720
Arbeitsmittel                                   260          160
Werbungskosten                                2.660        1.930
Vorsorgeaufwendungen                                      17.968
Sonderausgaben-Pauschbetrag                                   72
zu versteuerndes Einkommen                                71.271
Gegen diesen Bescheid ist der Einspruch zulässig.
Erläuterungen
Die Tätigkeit in der häuslichen Wohnung wurde an 180 statt 210 Tagen berücksichtigt.

Aufwendungen für das Mobiltelefon wurden wegen privater Mitbenutzung zu 50 % anerkannt.
`

describe('the tax notice as a document', () => {
  it('is told apart from the LStB whose rows it quotes', () => {
    expect(looksLikeAssessmentNotice(NOTICE_2024)).toBe(true)
    expect(classifyDocumentKind(NOTICE_2024)).toBe('steuerbescheid')
    expect(classifyDocumentKind('Ausdruck der elektronischen Lohnsteuerbescheinigung\n3. Bruttoarbeitslohn 54.900')).toBe('lstb')
  })
})

describe('parseAssessmentNotice', () => {
  const read = parseAssessmentNotice(NOTICE_2024)

  it('reads the year and the date the deadline runs from', () => {
    expect(read.taxYear).toBe(2024)
    expect(read.assessmentDate).toBe('2026-11-02')
  })

  it('reads both columns of a joint notice and the household figures', () => {
    expect(read.positions).toEqual({
      festgesetzteSteuer: 1217000,
      solidaritaetszuschlag: 0,
      kirchensteuer: 0,
      anrechnung: 1297900,
      erstattung: 80900,
      bruttoarbeitslohnA: 5490000,
      bruttoarbeitslohnB: 3900000,
      fahrtwegA: 132000,
      fahrtwegB: 105000,
      homeofficeA: 108000,
      homeofficeB: 72000,
      arbeitsmittelA: 26000,
      arbeitsmittelB: 16000,
      werbungskostenA: 266000,
      werbungskostenB: 193000,
      vorsorgeaufwand: 1796800,
      sonderausgaben: 7200,
      zuVersteuerndesEinkommen: 7127100,
    })
  })

  it('reads the income-tax credit from the first payroll column and preserves settlement cents', () => {
    const payroll = parseAssessmentNotice('Bescheid für 2025 über Einkommensteuer\nFestgesetzt werden 10.000,00 123,45 678,91\nab Steuerabzug vom Lohn 9.810,50 111,10 567,45\nNachzahlung 13,01')
    expect(payroll.positions).toMatchObject({ festgesetzteSteuer: 1000000, solidaritaetszuschlag: 12345, kirchensteuer: 67891, anrechnung: 981050, erstattung: -1301 })
  })

  it('reads a back payment as negative', () => {
    expect(parseAssessmentNotice('Bescheid für 2023 über Einkommensteuer\nfestgesetzt werden 9.000,00\nNachzahlung 60,00 €').positions.erstattung).toBe(-6000)
  })

  it('reads amounts in linear time and skips a digit run that is no amount (Sonar S8786)', () => {
    const longRun = '9'.repeat(50_000)
    const started = performance.now()
    const longNotice = parseAssessmentNotice(`Bescheid für 2024 über Einkommensteuer\nBruttoarbeitslohn ${longRun}. 54.900 39.000\n`)
    expect(performance.now() - started).toBeLessThan(500)
    expect(longNotice.positions.bruttoarbeitslohnA).not.toBe(Number(longRun))
  })

  it('leaves what it cannot find out instead of reading 0', () => {
    const partial = parseAssessmentNotice('Bescheid für 2021 über Einkommensteuer\nfestgesetzt werden 6.410,00 €')
    expect(partial.positions).toEqual({ festgesetzteSteuer: 641000 })
    expect(partial.explanations).toEqual([])
  })

  it('keeps the explanations, one per paragraph', () => {
    expect(read.explanations).toEqual([
      'Die Tätigkeit in der häuslichen Wohnung wurde an 180 statt 210 Tagen berücksichtigt.',
      'Aufwendungen für das Mobiltelefon wurden wegen privater Mitbenutzung zu 50 % anerkannt.',
    ])
  })
})

describe('assessmentExplanations', () => {
  it('ties each explanation to the position it talks about', () => {
    expect(assessmentExplanations(parseAssessmentNotice(NOTICE_2024).explanations.join('\n'))).toEqual([
      { position: 'homeofficeA', text: 'Die Tätigkeit in der häuslichen Wohnung wurde an 180 statt 210 Tagen berücksichtigt.' },
      { position: 'arbeitsmittelA', text: 'Aufwendungen für das Mobiltelefon wurden wegen privater Mitbenutzung zu 50 % anerkannt.' },
    ])
  })

  it('gives Person B what names the spouse, and nothing for no text', () => {
    expect(assessmentExplanations('Arbeitsmittel der Ehefrau wurden gekürzt.')[0]!.position).toBe('arbeitsmittelB')
    expect(assessmentExplanations(null)).toEqual([])
  })
})

it.each([
  ['Vorauszahlungen 1.200,00', 'Erstattung 200,00', 200],
  ['Vorauszahlungen\n1.200,00', 'Erstattung\n200,00', 200],
  ['abzüglich Vorauszahlungen 800,00', 'Nachzahlung\n200,00', -200],
  ['Festsetzung der Vorauszahlungen\nBitte zahlen Sie 700,00', 'Erstattung 200,00', 200],
])('distinguishes settlement rows from instalment schedules for %s', (advance, result, expected) => {
  const read = parseAssessmentNotice(['Abrechnung', 'Festgesetzt werden 6.000,00', 'abzüglich Steuerabzug vom Lohn 5.000,00', advance, result].join('\n'))
  expect(read.positions).toMatchObject({ festgesetzteSteuer: 600000, anrechnung: 500000, erstattung: expected * 100 })
})

it.each(['Vorauszahlungen ab 2026', 'Vorauszahlungen für 2026 und folgende Jahre', 'Festsetzung der Vorauszahlungen'])('ignores future demands under %s', header => {
  expect(parseAssessmentNotice(header + '\nBitte zahlen Sie 700,00').positions.erstattung).toBeUndefined()
})

it('does not infer an unheaded income line inside an advance payment schedule', () => {
  const test = 'Festsetzung der Vorauszahlungen\nBitte zahlen Sie 700,00\nZu versteuerndes Einkommen 42.000,00\nFestgesetzt werden 6.000,00\nAbrechnung\nErstattung 200,00'
  expect(parseAssessmentNotice(test).positions).toMatchObject({ festgesetzteSteuer: 600000, erstattung: 20000 })
  expect(parseAssessmentNotice(test).positions.zuVersteuerndesEinkommen).toBeUndefined()
})

it.each([true, false])('excludes the basis for future instalments, schedule first %s', first => {
  const schedule = 'Festsetzung der Vorauszahlungen\nDen Vorauszahlungen liegen folgende Beträge zugrunde:\nWerbungskosten 3.500,00\nSonderausgaben 2.000,00\nZu versteuerndes Einkommen 52.000,00'
  const assessment = 'Abrechnung\nZu versteuerndes Einkommen 40.000,00\nErstattung 200,00'
  const rows = first ? [schedule, assessment] : [assessment, schedule]
  expect(parseAssessmentNotice(rows.join('\n')).positions).toEqual({ zuVersteuerndesEinkommen: 4000000, erstattung: 20000 })
})

it('never assigns the total column to church tax on a notice without church tax', () => {
  const notice = parseAssessmentNotice('Einkommensteuer    Solidaritätszuschlag   Insgesamt\n€   €   €\nfestgesetzt werden 10.000,00   123,45   10.123,45')
  expect(notice.positions).toEqual({ festgesetzteSteuer: 1000000, solidaritaetszuschlag: 12345 })
})
