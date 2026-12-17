// The deterministic readers of three German tax documents: synthetic texts in the layout the senders print.
import { describe, expect, it } from 'vitest'
import { looksLikeCapitalCertificate, parseCapitalCertificate } from './capital-certificate'
import { classifyDocumentKind } from './document-kind'
import { looksLikePensionNotice, parsePensionNotice } from './pension-notice'
import { looksLikePrepaymentNotice, parsePrepaymentNotice } from './prepayment-notice'

const CAPITAL = `Musterbank AG
Steuerbescheinigung für Privatkunden
für 2025
Kapitalerträge nach § 20 EStG
Höhe der Kapitalerträge 3.412,57 EUR
davon: Gewinn aus Aktienveräußerungen i. S. d. § 20 Abs. 2 Satz 1 Nr. 1 EStG 1.200,00 EUR
Ersatzbemessungsgrundlage 0,00 EUR
Höhe des in Anspruch genommenen Sparer-Pauschbetrages 1.000,00 EUR
Kapitalertragsteuer 603,14 EUR
Solidaritätszuschlag 33,17 EUR
Kirchensteuer zur Kapitalertragsteuer 48,25 EUR
Summe der anrechenbaren ausländischen Steuer 12,00 EUR`

const PENSION = `Deutsche Rentenversicherung Bund
Mitteilung über die an die Finanzverwaltung gemeldeten Rentenbezüge (§ 22a EStG)
für das Jahr 2025
Leistungsart: Regelaltersrente
Rentenbeginn: 01.07.2015
Rentenbetrag im Jahr 2025: 18.234,56 EUR
darin enthaltener Rentenanpassungsbetrag: 2.734,10 EUR
Beiträge zur Kranken- und Pflegeversicherung: 2.051,40 EUR
Diese Angaben haben wir dem Finanzamt übermittelt.`

const PREPAYMENT = `Finanzamt Musterstadt
Musterstadt, 14.02.2025
Bescheid über Vorauszahlungen zur Einkommensteuer für 2025
Fälligkeit Einkommensteuer Solidaritätszuschlag Kirchensteuer
10.03.2025 1.250,00 € 0,00 € 100,00 €
10.06.2025 1.250,00 € 0,00 € 100,00 €
10.09.2025 1.300,00 € 0,00 € 104,00 €
10.12.2025 1.300,00 € 0,00 € 104,00 €`

describe('Steuerbescheinigung der Bank (§ 45a Abs. 2 EStG)', () => {
  it('reads the rows of Muster I, skipping the „davon“ split and the foreign tax', () => {
    expect(looksLikeCapitalCertificate(CAPITAL)).toBe(true)
    expect(parseCapitalCertificate(CAPITAL)).toEqual({
      taxYear: 2025,
      fields: { kapitalertraege: 341_257, sparerPauschbetrag: 100_000, kapitalertragsteuer: 60_314, solidaritaetszuschlag: 3_317, kirchensteuer: 4_825 },
    })
  })

  it('leaves a row it does not find absent, never 0', () => {
    const read = parseCapitalCertificate('Jahressteuerbescheinigung 2025\nHöhe der Kapitalerträge 250,00 EUR\nKapitalertragsteuer 0,00 EUR')
    expect(read.fields).toEqual({ kapitalertraege: 25_000, kapitalertragsteuer: 0 })
  })
})

describe('Rentenbezugsmitteilung (§ 22a EStG)', () => {
  it('reads the yearly amount and the start, not the adjustment amount or the contributions', () => {
    expect(looksLikePensionNotice(PENSION)).toBe(true)
    expect(parsePensionNotice(PENSION)).toEqual({ taxYear: 2025, kind: 'GesetzlicheRente', fields: { jahresbetrag: 1_823_456, rentenbeginnJahr: 2015 } })
  })

  it('tells a company pension from the statutory one', () => {
    expect(parsePensionNotice('Pensionskasse XY\nLeistungsmitteilung für 2025 zur Vorlage beim Finanzamt\nBetriebsrente\nLeistungsbeginn 01.01.2020\nLeistungsbetrag 2025 4.800,00 EUR').kind).toBe('Betriebsrente')
  })
})

describe('Vorauszahlungsbescheid (§ 37 EStG)', () => {
  it('reads the income tax of the four due dates and the notice date', () => {
    expect(looksLikePrepaymentNotice(PREPAYMENT)).toBe(true)
    expect(parsePrepaymentNotice(PREPAYMENT)).toEqual({ taxYear: 2025, noticeDate: '2025-02-14', amountsCent: [125_000, 125_000, 130_000, 130_000] })
  })

  it('reads source cents exactly before the whole-euro mask is applied', () => {
    expect(parsePrepaymentNotice(PREPAYMENT.replace('1.250,00', '1.234,01')).amountsCent[0]).toBe(123401)
    expect(parsePensionNotice(PENSION.replace('18.234,56', '1.234,01')).fields).toEqual({ jahresbetrag: 123401, rentenbeginnJahr: 2015 })
  })

  it('leaves a date it does not find open', () => {
    expect(parsePrepaymentNotice('Bescheid über Vorauszahlungen für 2026\n10.03.2026 900,00 €').amountsCent).toEqual([90000, null, null, null])
  })
})

describe('routing', () => {
  it('sends each document to its reader, and leaves the Einkommensteuerbescheid a Bescheid', () => {
    expect(classifyDocumentKind(CAPITAL)).toBe('kapitalbescheinigung')
    expect(classifyDocumentKind(PENSION)).toBe('rentenbezug')
    expect(classifyDocumentKind(PREPAYMENT)).toBe('vorauszahlungsbescheid')
    const bescheid = 'Bescheid für 2024 über Einkommensteuer\nzu versteuerndes Einkommen 40.000\nfestgesetzt werden 7.000,00\nDie Vorauszahlungen werden festgesetzt auf: 10.03.2025 1.000,00 €'
    expect(classifyDocumentKind(bescheid)).toBe('steuerbescheid')
  })
})
