import { Logger } from '@nestjs/common'
import { fieldsOfScreen } from '@steuereule/core'
import { describe, expect, it, vi } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import * as reader from '../src/mcp/tools/document-reader.js'
import { registerReceiptTools } from '../src/mcp/tools/receipt-tools.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { connectMcpTools } from './support/mcp-client.js'

// Short excerpts of the synthetic document layouts in packages/core/src/domains.
describe('beleg_auslesen', () => {
  it.each([
    ['kapitalbescheinigung', 'kapital', 'kapitalertragsteuer', { cent: 60314 },
      'Steuerbescheinigung für Privatkunden\nfür 2025\nHöhe der Kapitalerträge 3.412,57 EUR\nKapitalertragsteuer 603,14 EUR'],
    ['kapitalbescheinigung', 'kapital', 'kapitalertraege', { cent: 341200 },
      'Steuerbescheinigung für Privatkunden\nfür 2025\nKapitalerträge nach § 20 EStG\nHöhe der Kapitalerträge 3.412,57 EUR\nKapitalertragsteuer 603,14 EUR'],
    ['rentenbezug', 'rente', 'jahresbetrag', { cent: 1823400 },
      'Deutsche Rentenversicherung Bund\nMitteilung über die an die Finanzverwaltung gemeldeten Rentenbezüge (§ 22a EStG)\nfür das Jahr 2025\nLeistungsart: Regelaltersrente\nRentenbetrag im Jahr 2025: 18.234,56 EUR'],
    ['vorauszahlungsbescheid', 'vorauszahlung', 'amount1', { cent: 125000 },
      'Bescheid über Vorauszahlungen zur Einkommensteuer für 2025\n10.03.2025 1.250,00 € 0,00 € 100,00 €'],
    ['steuerbescheid', 'assessment', 'erstattung', { cent: 80901 },
      'Bescheid für 2025 über Einkommensteuer\nfestgesetzt werden 12.170,00 €\nErstattung 809,01 €\nzu versteuerndes Einkommen 71.271'],
    ['chLohnausweis', 'chLohnausweis', 'bruttolohn-total', { rappen: 10380000 },
      'Lohnausweis - Certificat de salaire - Certificato di salario\n8 Bruttolohn total / Rente - Salaire brut total / Rente = 103.800\n9. Beiträge AHV/IV/EO/ALV/NBUV - 6.900'],
    ['chPensionskasse', 'chLohnausweis', 'pkArbeitnehmerChf', { rappen: 260000 },
      'Pensionskasse Beispiel\nNachweis obligatorischer und überobligatorischer Beiträge\nBeiträge Arbeitnehmer Arbeitgeber\nDavon Beiträge BVG\nSparbeitrag BVG (obligatorischer Anteil)  2\'000.00  2\'000.00\nRisikobeitrag BVG (obligatorischer Anteil)  600.00  600.00'],
    ['chPraemien', 'chLohnausweis', 'nbuvArbeitgeberChf', { rappen: 49815 },
      'Bestätigung Krankentaggeld- und Nichtberufsunfallversicherung 2025\nWir bestätigen Ihnen hiermit, dass die Firma folgende Prämien zur Krankentaggeld- und\nNichtberufsunfallversicherung im Jahr 2025 für Sie geleistet hat:\nKrankentaggeld: 412,35 CHF\nNichtberufsunfall: 498,15 CHF'],
  ] as const)('maps %s into catalogue fields', (art, screen, feld, wert, text) => {
    const result = reader.readDocument(text, 2025)
    expect(result).toMatchObject({ art, screen })
    expect(result.felder).toContainEqual({ feld, wert })
    const catalogue = fieldsOfScreen(screen).map((spec) => spec.field)
    for (const item of result.felder) expect(catalogue).toContain(item.feld)
  })

  it.each(['5.000', '7'])('separates swapped or truncated certificate figures from proposed fields (net %s)', (net) => {
    const text = [
      'Lohnausweis - Certificat de salaire - Certificato di salario',
      '8 Bruttolohn total / Rente - Salaire brut total / Rente = 100.000',
      '9. Beiträge AHV/IV/EO/ALV/NBUV - 89.000',
      '10 Berufliche Vorsorge 10.1 Ordentliche Beiträge - 6.000',
      '11. Nettolohn / Rente - Salaire net / Rente = ' + net,
    ].join('\n')
    const result = reader.readDocument(text, 2025)
    expect(result.felder.map(f => f.feld)).not.toContain('ahv-beitraege')
    expect(result.felder.map(f => f.feld)).not.toContain('nettolohn')
    expect(result).toMatchObject({ pruefen: expect.arrayContaining([expect.objectContaining({ feld: 'nettolohn' })]) })
  })

  it('reports the exact invoice and labour separately from the whole-euro mask value', () => {
    const rows = 'Rechnung vom 12.06.2025\nArbeitslohn inkl. MwSt. 300,49 EUR\nAnfahrt inkl. MwSt. 50,02 EUR\nEndsumme in EUR 940,01 EUR'
    expect(reader.readDocument(rows, 2025)).toMatchObject({
      kategorie: 'handwerker', originalAmount: { cent: 94001 }, arbeitskosten: { cent: 35051 },
      felder: [{ feld: 'haushalt-handwerker-betrag', wert: { cent: 35100 } }],
    })
  })

  it('uses the invoice labour and travel lines even when the bill names computer hardware', () => {
    const rows = 'Hardware für Wallbox\nArbeitslohn inkl. MwSt. 300,00 EUR\nAnfahrt inkl. MwSt. 50,00 EUR\nEndsumme in EUR 940,00 EUR'
    const result = reader.readDocument('Rechnung vom 12.06.2025\n' + rows, 2025)
    expect(result).toMatchObject({ kategorie: 'handwerker', originalAmount: { cent: 94000 }, felder: [{ feld: 'haushalt-handwerker-betrag', wert: { cent: 35000 } }] })
    expect(reader.readDocument('Auftragsbestätigung\n' + rows, 2025)).toMatchObject({ felder: [], arbeitskosten: null })
  })

  it('does not suggest a second labour amount when the bill settles an advance', () => {
    const text = 'Schlussrechnung vom 12.06.2025\nArbeitslohn inkl. MwSt. 300,00 EUR\nAbzüglich Abschlag 100,00 EUR\nEndsumme 200,00 EUR'
    expect(reader.readDocument(text, 2025)).toMatchObject({ felder: [], arbeitskosten: null, klaeren: [expect.stringMatching(/Abschlag/)] })
  })

  it('keeps Swiss premiums separate until the household is matched', () => {
    const text = 'Helsana Versicherungen AG\nAuszug fur die Steuererklarung 2025\nMia Beispiel, 01.02.1990, Versicherten Nr. 100 000 001\nTotal selbstgetragene Krankheits- und Unfallkosten 120.50\n01.01.2025 - 30.06.2025 Pramie Grundversicherung (KVG) 2\'001.00'
    const result = reader.readDocument(text, 2025)
    expect(result).toMatchObject({ art: 'chKrankenkasse', felder: [], versicherte: [{ praemieRappen: 200100, selbstGetragenRappen: 12050 }] })
    expect(JSON.stringify(result)).not.toContain('Mia')
  })

  it('distinguishes an unknown year from a matching year', () => {
    const result = reader.readDocument('Monitor 480 EUR', 2025)
    expect(result).toMatchObject({ belegjahr: null, jahreskonflikt: false, hinweis: expect.stringContaining('Belegjahr nicht erkannt') })
  })

  it('keeps document text out of the audit and error logs, even if a parser throws it', async () => {
    const repo = new FakeAuditRepository()
    const { client } = await connectMcpTools(registerReceiptTools, { deps: { audit: new AuditService(repo) } })
    const marker = 'Lieferant-Musterbetrieb-771'
    const args = { name: 'beleg_auslesen', arguments: { taxYear: 2025, rawText: marker + ' Monitor 480 EUR' } }
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
    const parser = vi.spyOn(reader, 'readDocument')
    try {
      expect((await client.callTool(args)).isError).not.toBe(true)
      parser.mockImplementationOnce(() => { throw new Error(marker) })
      const failed = await client.callTool(args)
      expect(failed.isError).toBe(true)
      expect(JSON.stringify(failed)).toContain('DOCUMENT_READ_FAILED')
      const rows = repo.all()
      expect(rows.filter((row) => row.resource === args.name)).toHaveLength(2)
      expect(JSON.stringify([rows, log.mock.calls, failed])).not.toContain(marker)
    } finally {
      parser.mockRestore()
      log.mockRestore()
      await client.close()
    }
  })
})

it('keeps printed cents in review when a notice line expects whole euros', () => {
  const result = reader.readDocument('Bescheid für 2025 über Einkommensteuer\nfestgesetzt werden 10.000,00\nBruttoarbeitslohn 54.900,55\nEntfernungspauschale 1.320,90', 2025)
  expect(result).toMatchObject({
    pruefen: [
      { feld: 'bruttoarbeitslohnA', wert: { cent: 5490055 } },
      { feld: 'fahrtwegA', wert: { cent: 132090 } },
    ],
    felder: [{ feld: 'festgesetzteSteuer', wert: { cent: 1000000 } }],
  })
})

it('returns the exact instalment for the prepayment mask', () => {
  const result = reader.readDocument('Bescheid über Vorauszahlungen zur Einkommensteuer für 2025\n10.03.2025 1.250,01 €', 2025)
  expect(result).toMatchObject({ felder: [{ feld: 'amount1', wert: { cent: 125001 } }] })
  expect(result).not.toHaveProperty('pruefen')
})

it('flags negative line 7 for review in signed rappen without proposing it as an ordinary wage', () => {
  const report = reader.readDocument("Lohnausweis - Certificat de salaire - Certificato di salario\n1. Lohn 100'000\n7. Andere Leistungen -118.40\n8 Bruttolohn total = 99'881.60", 2025)
  expect(report).toMatchObject({ pruefen: expect.arrayContaining([{ feld: 'andere-leistungen', wert: { rappen: -11840 }, grund: 'negative' }]) })
})

it('keeps employer premiums and the share inferred from Swiss remarks separate for review', () => {
  const certificate = "Lohnausweis - Certificat de salaire - Certificato di salario\n1. Lohn 85 000.01 CHF\n8 Bruttolohn total = 85 000.01\n"
  const report = reader.readDocument(certificate + '15. Bemerkungen Krankentaggeld 1.234,56 vom Arbeitgeber übernommen\nNBU 608,40 vom Arbeitgeber übernommen', 2025)
  expect(report).toMatchObject({ pruefen: [
    { feld: 'krankentaggeldArbeitgeberProzent', wert: '100' },
    { feld: 'krankentaggeldArbeitgeberChf', wert: { rappen: 123456 } },
    { feld: 'nbuvArbeitgeberProzent', wert: '100' },
    { feld: 'nbuvArbeitgeberChf', wert: { rappen: 60840 } },
  ] })
  expect(report.felder.some(item => item.feld.includes('Arbeitgeber'))).toBe(false)
  expect(reader.readDocument(certificate + 'NBU 608,40', 2025)).toMatchObject({ pruefen: [] })
})

it('reports grouped Swiss amounts and family allowances directly in Rappen', () => {
  const report = reader.readDocument("Lohnausweis - Certificat de salaire - Certificato di salario\n1. Lohn 85 000.01 CHF\n8 Bruttolohn total = 85 000.01\n15. Bemerkungen Kinderzulagen 200,01", 2025)
  expect(report.felder).toEqual(expect.arrayContaining([
    { feld: 'lohn', wert: { rappen: 8500001 } },
    { feld: 'bruttolohn-total', wert: { rappen: 8500001 } },
    { feld: 'familienzulagenChf', wert: { rappen: 20001 } },
  ]))
})

it('sums cents across non-overlapping German certificates without scaling the result twice', () => {
  const first = [
    'Ausdruck der elektronischen Lohnsteuerbescheinigung für 2025', 'Arbeitnehmer: Eva Muster',
    'Bescheinigungszeitraum 01.01.2025 - 30.06.2025', 'Steuerklasse: III',
    '3. Bruttoarbeitslohn 21.000,49', '4. Einbehaltene Lohnsteuer 3.000,30',
    '5. Solidaritätszuschlag 10,05', '6. Einbehaltene Kirchensteuer des Arbeitnehmers von 3. 80,01',
  ].join('\n')
  const second = first.replace('01.01.2025 - 30.06.2025', '01.07.2025 - 31.12.2025').replace('21.000', '23.000')
  const report = reader.readDocument([first, second].join('\n'), 2025)
  expect(report.felder).toEqual(expect.arrayContaining([
    { feld: 'bruttoarbeitslohn', wert: { cent: 4400098 } },
    { feld: 'lohnsteuer', wert: { cent: 600060 } },
    { feld: 'solidaritaetszuschlag', wert: { cent: 2010 } },
    { feld: 'kirchensteuer', wert: { cent: 16002 } },
  ]))
})
