import { describe, expect, it } from 'vitest'
import {
  dailyBenefitIn,
  employerPremiumsIn,
  familyAllowancesIn,
  applyChCertificateTextFallback,
  certificateHolderPerson,
  parseChSalaryCertificateText,
  selectChCertificateRelevantLines,
} from './ch-salary-certificate-parser'

// The official Swiss form (Form 11) as a payroll system's PDF text layer gives it. Invented person,
// employer and figures, in the layout of a real certificate.
const PDF = [
  'A     X          Lohnausweis - Certificat de salaire - Certificato di salario',
  'B                Rentenbescheinigung - Attestation de rentes - Attestazione delle rendite',
  'C                                                                                                             F                Unentgeltiche Beförderung zwischen Wohn- und Arbeitsort',
  '      756.1234.5678.97                                 01.02.1990                                                              Transport gratuit entre le domicile et le lieu de travail',
  '    AHV-Nr. - No AVS - N. AVS                       Geburtsdatum - Date de naissance - Data do nascita                         Trasporto gratuito dal domicilio al luogo di lavoro',
  '                                                                                                                               Kantinenverpflegung / Lunch-Checks',
  'D     2025                          E      01.01.2025                 31.12.2025                              G        X       Repas à la cantine / chèques-repas',
  '    Jahr - Année - Anno                  von - du - dal             bis - au - al                                              Pasti alla mensa / buoni pasto',
  '',
  'H',
  '          - PERSÖNLICH -',
  '          Muster Anna',
  '          Beispielweg 3',
  '          79999 MUSTERDORF',
  '          DEUTSCHLAND',
  '',
  ' 1. Lohn soweit nicht unter Ziffer 2-7 aufzuführen                   / Rente                                                                                                               CHF',
  '    Salaire qui ne concerne pas les chiffres 2 à 7 ci-dessous        / Rente',
  '    Salario se non da indicare sotto cifre da 2 a 7 più sotto        / Rendita                                                                                                  100.000',
  ' 2. Gehaltsnebenleistungen            2.1 Verpflegung, Unterkunft - Pension, logement - Vitto, alloggio                                                      +',
  '    Prestations salariales accessoires',
  '    Prestazioni accessorie al salario 2.2 Privatanteil Geschäftswagen - P.privée voit. Serv. - Quota privata automobile di servizio                          +                      2.400',
  '                                            2.3 Andere - Autres - Altre                                                                                      +',
  '                                                 Art - Genre - Genere',
  '',
  ' 3. Unregelmässige Leistungen - Prestations non périodiques - Prestazioni aperiodiche                             Art - Genre - Genere',
  '',
  '     See Supplementary Sheet                                                                                                                                +                      1.500',
  ' 4. Kapitalleistungen - Prestations en capital - Prestazioni in capitale                                          Art - Genre - Genere           +',
  ' 5. Beteiligungrechte gemäss Beiblatt - Droits de participation selon annexe - Diritti di partecipazione secondo allegato                              +',
  ' 6. Verwaltungsratsentschädigungen - Indemnités des membres de l\'administration - Indennità dei membri di consigli d\'amministrazione                   +',
  ' 7. Andere Leistungen - Autres prestations - Altre prestazioni                                                  Art - Genre - Genere           +                        -100',
  '',
  ' 8 Bruttolohn total / Rente - Salaire brut total / Rente - Salario lordo totale / Rendita                                                             =                  103.800',
  ' 9. Beiträge AHV/IV/EO/ALV/NBUV - Cotisations AVS/AI/APG/AC/AANP - Contributi AVS/AI/IPG/AD/AINP                                                      -                      6.900',
  '10 Berufliche Vorsorge        2. Säule 10.1 Ordentliche Beiträge - Cotisations ordinaries - Contributi ordinari                                              -                      6.000',
  '   Prévoyance professionnelle 2epilier',
  '   Previdenza professionale 2 pilastro 10.2 Beiträge für den Einkauf - Cotisations pour le rachat - Contributi per il riscatto                               -                      1.000',
  '',
  '11. Nettolohn / Rente - Salaire net / Rente - Salario netto / Rendita                                                                                 =                   89.900',
  '    In die Steuererklärung übertragen - A reporter sur la déclaration d\'impôt - Da riportare nella dichiarazione d\'imposta',
  '',
  '12. Quellensteuerabzug - Retenue de I\'impôt à la source - Ritenuta d\'imposta alla fonte                                                                                             4.321',
  '13. Spesenvergütungen - Allocations pour frais - Indennità per spese',
  '    13.1 Effektive Spesen         13.1.1 Reise, Verpflegung, Übernachtung - Voyage, repas, nuitées - Viaggio, vitto, alloggio',
  '14. Weitere Gehaltsnebenleistungen            Art',
  '15. Bemerkungen         See Supplementary Sheet',
  '',
  'I   Ort und Datum - Lieu et date - Luogo e data                  Die Richtigkeit und Vollständigkeit bestätigt                           Beispiel AG',
  '     Zürich,, 05.01.2026                                         Certifié exact et complet                                               Musterstrasse 1',
].join('\n')

describe('parseChSalaryCertificateText', () => {
  it('keeps printed amounts in Rappen including a spaced thousands group, a sign and a paid benefit', () => {
    const read = parseChSalaryCertificateText([
      '1. Lohn 85 000.01 CHF', '7. Andere Leistungen -118,40', '8. Bruttolohn total 84 881,61',
      '15. Bemerkungen', 'KK-Taggeld Verrechnung 4’820.60 CHF', 'Kinderzulagen 200,01',
    ].join('\n'))
    expect(read.amounts).toMatchObject({ lohn: 8500001, 'andere-leistungen': -11840, 'bruttolohn-total': 8488161 })
    expect(read.fields['andere-leistungen']).toMatchObject({ value: -11840, reason: 'negative' })
    expect(read.checks.gross).toBe('ok')
    expect(read.dailyBenefit).toEqual({ kind: 'sickness', amountRappen: 482060 })
    expect(read.familyAllowancesRappen).toBe(20001)
    expect(parseChSalaryCertificateText('1. Lohn für 2025 85\u202f000.01').amounts.lohn).toBe(8500001)
    expect(parseChSalaryCertificateText('1. Lohn 85\u00a0000.01').amounts.lohn).toBe(8500001)
  })

  it('keeps the existing one-franc tolerance and checks a model amount against the printed Rappen', () => {
    const read = parseChSalaryCertificateText('1. Lohn 1’234.01\n8. Bruttolohn total 1’235.01')
    expect(read.checks.gross).toBe('ok')
    expect(parseChSalaryCertificateText('1. Lohn 1’234.01\n8. Bruttolohn total 1’235.02').checks.gross).toBe('conflict')
    const merged = applyChCertificateTextFallback(read, { quellensteuer: 55.01, nettolohn: 55.001 }, 'Steuer 55,01')
    expect(merged.fields.quellensteuer).toEqual({ value: 5501, status: 'pruefen', reason: 'llm_suggested' })
    expect(merged.fields.nettolohn).toBeUndefined()
  })

  it('keeps printed rappen for both Swiss and German notation, including pension subtotals', () => {
    const form = PDF.replace('103.800', "103'800.01").replace('6.000', '6.000,10').replace('1.000', "1'000.20")
    const read = parseChSalaryCertificateText(form)
    expect(read.amounts['bruttolohn-total']).toBe(10380001)
    expect(read.amounts['berufliche-vorsorge']).toBe(700030)
    expect(familyAllowancesIn(["Kinderzulagen 1'234.01", 'Ausbildungszulagen 200,10'])).toBe(143411)
    expect(familyAllowancesIn(['Kinderzulagen 1234.01'])).toBe(123401)
  })

  it('reads the head and every Ziffer of a PDF text layer', () => {
    const read = parseChSalaryCertificateText(PDF)
    expect(read.taxYear).toBe(2025)
    expect(read.period).toEqual({ from: '2025-01-01', to: '2025-12-31' })
    expect(read.canteen).toBe(true)
    expect(read.freeTransport).toBe(false)
    expect(read.holder).toBe('Muster Anna')
    expect(read.amounts).toEqual({
      lohn: 10000000,
      gehaltsnebenleistungen: 240000,
      'unregelmaessige-leistungen': 150000,
      'andere-leistungen': -10000,
      'bruttolohn-total': 10380000,
      'ahv-beitraege': 690000,
      'berufliche-vorsorge': 700000,
      nettolohn: 8990000,
      quellensteuer: 432100,
    })
    expect(read.pension).toEqual({ ordinary: 600000, buyIn: 100000 })
  })

  it('checks itself: Ziffer 8 is 1 to 7, Ziffer 11 is 8 less 9 and 10', () => {
    const read = parseChSalaryCertificateText(PDF)
    expect(read.checks).toEqual({ gross: 'ok', net: 'ok' })
    expect(read.fields['bruttolohn-total']).toMatchObject({ value: 10380000, status: 'ok' })
  })

  it('marks the figures of a sum that does not add up for checking', () => {
    const read = parseChSalaryCertificateText(PDF.replace('6.900', '6.090'))
    expect(read.checks.net).toBe('conflict')
    for (const id of ['bruttolohn-total', 'ahv-beitraege', 'berufliche-vorsorge', 'nettolohn'] as const) {
      expect(read.fields[id]?.status).toBe('pruefen')
    }
    expect(read.fields.lohn?.status).toBe('ok')
  })

  it('requires confirmation of signed line 7 before any transfer', () => {
    const read = parseChSalaryCertificateText(PDF)
    expect(read.fields['andere-leistungen']).toMatchObject({ value: -10000, status: 'pruefen', reason: 'negative' })
  })

  it('reads amounts with an apostrophe and amounts OCR moved to the next line', () => {
    const ocr = [
      'D 2024 E 01.11.2024 31.12.2024',
      '1. Lohn soweit nicht unter Ziffer 2-7 aufzufuhren',
      "19'900",
      "8 Bruttolohn total / Rente = 19'900",
      '9. Beitrage AHV/IV/EO/ALV/NBUV - 1.347',
      '10 Berufliche Vorsorge 2. Saule 10.1 Ordentliche Beitrage - 1.181',
      '11. Nettolohn / Rente = 17.372',
      '12. Quellensteuerabzug -896',
    ].join('\n')
    const read = parseChSalaryCertificateText(ocr)
    expect(read.taxYear).toBe(2024)
    // The withholding tax is a deduction: its "-" is no negative figure (the adviser files 896).
    expect(read.amounts).toMatchObject({ lohn: 1990000, 'bruttolohn-total': 1990000, 'ahv-beitraege': 134700, 'berufliche-vorsorge': 118100, nettolohn: 1737200, quellensteuer: 89600 })
    expect(read.checks).toEqual({ gross: 'ok', net: 'ok' })
  })

  it('reads a noisy scan: noise above the form, a lost "D", "41." for "1.", a torn figure', () => {
    const scan = [
      '5 oe a 2 SE Soo',
      '| a xX Lohnausweis - Certificat de salaire - Certificato di salario',
      'p 2025 E 01.01.2025 31.12.2025 c X Repas a la cantine / chéques-repas',
      'H',
      '*38267*0004497"16* Bas',
      'Frau',
      'Muster Anna',
      'Beispielweg 3',
      '41. Lohn _ soweit nicht unter Ziffer 2-7 aufzufthren / Rente Unicamente importi interi',
      'Salario se non da indicare sotto cifre da 2 a 7 pit sotto / Rendita 1 0 0 500',
      '2. Gehaltsnebenleistungen 2.1 Verpflegung, Unterkunft - Pension, logement - Vitto, alloggio +',
      '3. Unregelmassige Leistungen - Prestations non périodiques - Prestazioni aperiodiche Art - Genre - Genere',
      'siehe Zusatzblatt + 3000',
      '5. Beteiligungrechte gemdss Beiblatt - Droits de participation selon annexe *',
      '7. Andere Leistungen - Autres prestations - Altre prestazioni sjehe Zusatzblatt + 500',
      '8. Bruttolohn total / Rente - Salaire brut total / Rente = 104000',
      '9. Beitrage AHV/IV/EO/ALV/NBUV - Cotisations AVS/Al/APG/AC/AANP - 6500',
      '10. Berufliche Vorsorge 2,Saule — 10.1 Ordentliche Beitrage - 4500',
      'Previdenza professionale 2 pilastro 40.2 Beitrage fiir den Einkauf - Cotisations pour le rachat .',
      '11. Nettolohn / Rente - Salaire net /Rente => = 93000',
      '12. Quellensteuerabzug - Retenue de I\'impét a la source 4800',
      '13. Spesenvergiitungen - Allocations pour frais - Indennita per spese',
      '13.1 Effektive Spesen 43.4.4 Reise, Verpflegung, Ubernachtung x',
      '14, Weitere Gehaltsnebenleistungen Art',
      '15.Bemerkungen siehe Zusatzblatt',
    ].join('\n')
    const read = parseChSalaryCertificateText(scan)
    expect(read.taxYear).toBe(2025)
    expect(read.canteen).toBe(true)
    expect(read.holder).toBe('Muster Anna')
    expect(read.amounts).toEqual({
      lohn: 10050000,
      'unregelmaessige-leistungen': 300000,
      'andere-leistungen': 50000,
      'bruttolohn-total': 10400000,
      'ahv-beitraege': 650000,
      'berufliche-vorsorge': 450000,
      nettolohn: 9300000,
      quellensteuer: 480000,
    })
    expect(read.checks).toEqual({ gross: 'ok', net: 'ok' })
  })

  // Real-data run, step 3a: the text layer of a payroll system's PDF, joined in reading order. The
  // amount stands on the last of a Ziffer's three language lines, an empty Ziffer prints a dash, and the
  // supplementary sheet repeats Ziffer headings with their detail lines.
  it('reads a text layer joined by position: dashes for empty Ziffern, a negative Ziffer 7, a supplementary sheet', () => {
    const text = [
      'A  X Lohnausweis - Certificat de salaire - Certificato di salario',
      'B  Rentenbescheinigung - Attestation de rentes - Attestazione delle rendite',
      'Unentgeltiche Beförderung zwischen Wohn- und Arbeitsort',
      'C  756.1234.5678.97  01.02.1990 F',
      'Transport gratuit entre le domicile et le lieu de travail',
      'Kantinenverpflegung / Lunch-Checks',
      'D  2025  E  01.01.2025  31.12.2025  G X Repas à la cantine / chèques-repas',
      'Jahr - Année - Anno  von - du - dal  bis - au - al',
      'H',
      '- PERSÖNLICH -',
      'Muster Anna',
      'Beispielweg 3',
      '79999 MUSTERDORF',
      '1.  Lohn  soweit nicht unter Ziffer 2-7 aufzuführen  / Rente  CHF',
      'Salaire  qui ne concerne pas les chiffres 2 à 7 ci-dessous  / Rente',
      'Salario  se non da indicare sotto cifre da 2 a 7 più sotto  / Rendita 100.000',
      '2.  Gehaltsnebenleistungen  2.1  Verpflegung, Unterkunft - Pension, logement - Vitto, alloggio  + –',
      'Prestazioni accessorie al salario  2.2  Privatanteil Geschäftswagen - P.privée voit. Serv.  + –',
      '3.  Unregelmässige Leistungen - Prestations non périodiques - Prestazioni aperiodiche  Art - Genre - Genere',
      'See Supplementary Sheet  + 1.500',
      '4.  Kapitalleistungen - Prestations en capital - Prestazioni in capitale  + –',
      '7.  Andere Leistungen - Autres prestations - Altre prestazioni  See Supplementary Sheet  + −100',
      '8  Bruttolohn total / Rente - Salaire brut total / Rente - Salario lordo totale / Rendita  = 101.400',
      '9.  Beiträge AHV/IV/EO/ALV/NBUV - Cotisations AVS/AI/APG/AC/AANP - Contributi AVS/AI/IPG/AD/AINP  - 6.900',
      '10  Berufliche Vorsorge  2. Säule  10.1  Ordentliche Beiträge - Cotisations ordinaries - Contributi ordinari  - 6.000',
      'Previdenza professionale  2 o pilastro  10.2  Beiträge für den Einkauf - Cotisations pour le rachat  - –',
      '11. Nettolohn / Rente - Salaire net / Rente - Salario netto / Rendita  = 88.500',
      '12.  Quellensteuerabzug - Retenue de I\'impôt à la source - Ritenuta d\'imposta alla fonte 4.321',
      '13.  Spesenvergütungen - Allocations pour frais - Indennità per spese',
      '15.  Bemerkungen See Supplementary Sheet',
      'Seite - Page - Pagina 2 /  2',
      '3.  Unregelmässige Leistungen - Prestations non périodiques - Prestazioni aperiodiche',
      '5753  1.500,00 CHF',
      '7.  Andere Leistungen - Autres prestations - Altre prestazioni',
      'Reduction  100,05- CHF',
    ].join('\n')
    const read = parseChSalaryCertificateText(text)
    expect(read).toMatchObject({ taxYear: 2025, period: { from: '2025-01-01', to: '2025-12-31' }, canteen: true, freeTransport: false, holder: 'Muster Anna' })
    expect(read.amounts).toEqual({
      lohn: 10000000,
      'unregelmaessige-leistungen': 150000,
      'andere-leistungen': -10000,
      'bruttolohn-total': 10140000,
      'ahv-beitraege': 690000,
      'berufliche-vorsorge': 600000,
      nettolohn: 8850000,
      quellensteuer: 432100,
    })
    expect(read.pension).toEqual({ ordinary: 600000, buyIn: null })
    expect(read.checks).toEqual({ gross: 'ok', net: 'ok' })
    expect(read.missing).toEqual([])
  })

  // Real-data run: a scan read by word boxes. The box letters D, E, G and H are lost or misread, the
  // cross of box G stands on the line above, and the name follows the salutation without an „H“.
  it('reads the head of a scan without the box letters', () => {
    const text = [
      'A X Lohnausweis - Certificat de salaire - Certificato di salario —',
      '| Rentenbescheinigung - Attestation de rentes - Attestazione delle rendite',
      '756.1234.5678.97 01.02.1990 Unentgeltliche Beförderung zwischen Wohn- und Arbeitsort',
      'X Kantinenverpflegung / Lunch-Checks',
      'p 2025 e 01.01.2025 31.12.2025 6 Repas ä la cantine / chéques-repas',
      'Jahr - Année - Anno von - du - dal bis - au - al Pasti alla mensa/buoni pasto',
      '*38267*0004497*16* i',
      'Frau',
      'Muster Anna',
      'Beispielweg 3',
      '79999 MUSTERDORF',
      'DEUTSCHLAND',
      'Nur ganze Frankenbetrdge',
      'Que des montants entiers',
      'Unicamente import interi',
      '1. Lohn soweit nicht unter Ziffer 2-7 aufzuführen / Rente',
      'Salaire qui ne concerne pas les chiffres 2 ä 7 ci-dessous / Rente 100500',
      'Salario se non da indicare sotto cifre da 2 a 7 piu sotto / Rendita',
      '8. Bruttolohn total / Rente - Salaire brut total / Rente = 100500',
    ].join('\n')
    const read = parseChSalaryCertificateText(text)
    expect(read).toMatchObject({ taxYear: 2025, period: { from: '2025-01-01', to: '2025-12-31' }, canteen: true, freeTransport: false, holder: 'Muster Anna' })
    expect(read.amounts).toMatchObject({ lohn: 10050000, 'bruttolohn-total': 10050000 })
  })

  // Real-data run: margin noise before „14.“ hid the heading, and a figure of the pages behind the form
  // was taken as Ziffer 13.
  it('ends a Ziffer at the next heading although the scan put margin noise before its number', () => {
    const text = [
      '12. Quellensteuerabzug - Retenue de I\'impôt à la source 4321',
      '13. Spesenvergütungen - Allocations pour frais - Indennità per spese',
      '13.1 Effektive Spesen 13.1.1 Reise, Verpflegung, Übernachtung X',
      'oO 14. Weitere Gehaltsnebenleistungen Art',
      'wn',
      '15. Bemerkungen siehe Zusatzblatt',
      'Beitragssatz 9.00 % im Jahr 25',
    ].join('\n')
    const read = parseChSalaryCertificateText(text)
    expect(read.amounts.spesen).toBeUndefined()
    expect(read.amounts['weitere-nebenleistungen']).toBeUndefined()
    expect(read.amounts.quellensteuer).toBe(432100)
  })

  it('reads the cross of box F where it stands beside the free transport', () => {
    const head = ['C 756.1234.5678.97 01.02.1990 F X Unentgeltliche Beförderung zwischen Wohn- und Arbeitsort', 'D 2025 E 01.01.2025 31.12.2025 G Repas à la cantine'].join('\n')
    expect(parseChSalaryCertificateText(head)).toMatchObject({ freeTransport: true, canteen: false })
    expect(parseChSalaryCertificateText('X Transport gratuit entre le domicile et le lieu de travail').freeTransport).toBe(true)
  })

  it('repairs a torn figure only when the form’s sum asks for exactly its digits', () => {
    const torn = PDF.replace('100.000', '1 0 0 000')
    expect(parseChSalaryCertificateText(torn).amounts.lohn).toBe(10000000)
    const wrong = PDF.replace('100.000', '1 0 7 000')
    const read = parseChSalaryCertificateText(wrong)
    expect(read.amounts.lohn).toBe(0)
    expect(read.checks.gross).toBe('conflict')
  })

  it('leaves a Ziffer it cannot read empty instead of guessing', () => {
    const read = parseChSalaryCertificateText(PDF.replace(/^12\..*$/m, '12. Quellensteuerabzug'))
    expect(read.amounts.quellensteuer).toBeUndefined()
    expect(read.missing).toContain('quellensteuer')
  })
})

describe('selectChCertificateRelevantLines', () => {
  it('keeps the Ziffer rows and never the name, address, AHV number or employer', () => {
    const kept = selectChCertificateRelevantLines(PDF)
    expect(kept).toContain('Bruttolohn total')
    expect(kept).toContain('103.800')
    for (const secret of ['Muster Anna', 'Beispielweg', '756.1234', '01.02.1990', 'Beispiel AG', 'Musterstrasse']) {
      expect(kept).not.toContain(secret)
    }
  })
})

describe('applyChCertificateTextFallback', () => {
  it('repairs torn digits with a CHF suffix only if the other rows corroborate them', () => {
    const read = parseChSalaryCertificateText('1. Lohn 1 23 456.01 CHF\n8. Bruttolohn total 123 456.01 CHF')
    expect(read.amounts.lohn).toBe(12345601)
    expect(read.checks.gross).toBe('ok')
    expect(parseChSalaryCertificateText('1. Lohn 1 24 456.01 CHF\n8. Bruttolohn total 123 456.01 CHF').checks.gross).toBe('conflict')
  })

  it('requires the printed sign of a suggested line 7 and keeps it for review', () => {
    const empty = parseChSalaryCertificateText('')
    const suggested = (value: number, printed: string) => applyChCertificateTextFallback(empty, { 'andere-leistungen': value }, printed).fields['andere-leistungen']
    for (const printed of ['-118.40', '−118,40', '118.40-']) {
      expect(suggested(-118.4, printed)).toEqual({ value: -11840, status: 'pruefen', reason: 'llm_suggested' })
      expect(suggested(118.4, printed)).toBeUndefined()
    }
    expect(suggested(-118.4, '118.40')).toBeUndefined()
    expect(applyChCertificateTextFallback(empty, { lohn: -118.4 }, '-118.40').amounts.lohn).toBeUndefined()
    expect(applyChCertificateTextFallback(empty, { 'ahv-beitraege': 118.4 }, '-118.40').amounts['ahv-beitraege']).toBe(11840)
  })

  it('fills only empty Ziffern, only with amounts printed in the text it saw, never as done', () => {
    const read = parseChSalaryCertificateText(PDF.replace(/^12\..*$/m, '12. Quellensteuerabzug'))
    const grounding = `${selectChCertificateRelevantLines(PDF)}`
    const merged = applyChCertificateTextFallback(read, { quellensteuer: 4321, lohn: 1, nettolohn: 99999 }, grounding)
    expect(merged.fields.quellensteuer).toMatchObject({ value: 432100, status: 'pruefen', reason: 'llm_suggested' })
    expect(merged.fields.lohn).toMatchObject({ value: 10000000 })
    expect(merged.amounts.nettolohn).toBe(8990000)
  })
})

describe('certificateHolderPerson', () => {
  const people = { A: { firstName: 'Kemal', lastName: 'Muster' }, B: { firstName: 'Anna', lastName: 'Muster' } }

  it('finds whose certificate it is by first and last name', () => {
    expect(certificateHolderPerson('Muster Anna', people)).toBe('B')
    expect(certificateHolderPerson('MUSTER KEMAL', people)).toBe('A')
  })

  it('matches names written without umlauts', () => {
    expect(certificateHolderPerson('Mueller Juergen', { A: { firstName: 'Kemal', lastName: 'Müller' }, B: { firstName: 'Jürgen', lastName: 'Müller' } })).toBe('B')
  })

  it('asks rather than guesses when the name fits nobody or both', () => {
    expect(certificateHolderPerson('Muster', people)).toBeNull()
    expect(certificateHolderPerson('Someone Else', people)).toBeNull()
    expect(certificateHolderPerson(null, people)).toBeNull()
  })
})

describe('familyAllowancesIn (both parents Grenzgänger, ADR-0088)', () => {
  it('reads the allowances the remarks name, and adds several up', () => {
    expect(familyAllowancesIn(['15. Bemerkungen   Kinderzulagen CHF 2\'580, im Lohn enthalten'])).toBe(258000)
    expect(familyAllowancesIn(['Familienzulagen: 3\'870.00', 'davon Ausbildungszulagen 1\'200'])).toBe(387000)
    expect(familyAllowancesIn(['Kinderzulagen 2\'400', 'Ausbildungszulagen 1\'200'])).toBe(360000)
  })
  it('gives nothing when the remark only says they are included', () => {
    expect(familyAllowancesIn(['15. Bemerkungen   Kinderzulagen im Lohn enthalten'])).toBeNull()
    expect(familyAllowancesIn(['15. Bemerkungen   See Supplementary Sheet'])).toBeNull()
  })
})

describe('dailyBenefitIn: a paid-out daily benefit named in the remarks (real-data run)', () => {
  it('reads a sickness benefit with its exact amount including rappen', () => {
    expect(dailyBenefitIn(["15. Bemerkungen   KK-Taggeld Verrechnung: 12'345.00 CHF"])).toEqual({ kind: 'sickness', amountRappen: 1234500 })
    expect(dailyBenefitIn(['Krankentaggeld CHF 4’820.60 in Ziffer 1 enthalten'])).toEqual({ kind: 'sickness', amountRappen: 482060 })
    expect(dailyBenefitIn(['Bemerkungen', 'Taggelder 3100'])).toEqual({ kind: 'sickness', amountRappen: 310000 })
    // German grouping (real case): „3.853,10“ includes ten rappen.
    expect(dailyBenefitIn(['KK-Taggeld Verrechnung: 3.853,10 CHF'])).toEqual({ kind: 'sickness', amountRappen: 385310 })
    expect(dailyBenefitIn(['KK-Taggeld Verrechnung: 20.843 CHF'])).toEqual({ kind: 'sickness', amountRappen: 2084300 })
    expect(dailyBenefitIn(['KK-Taggeld Verrechnung 3853.10'])).toEqual({ kind: 'sickness', amountRappen: 385310 })
  })

  it('tells an accident benefit apart', () => {
    expect(dailyBenefitIn(["Unfalltaggeld 2'250.00"])).toEqual({ kind: 'accident', amountRappen: 225000 })
    expect(dailyBenefitIn(['UVG-Taggeld CHF 900'])).toEqual({ kind: 'accident', amountRappen: 90000 })
    expect(dailyBenefitIn(['Taggeld SUVA verrechnet'])).toEqual({ kind: 'accident', amountRappen: null })
  })

  it('keeps the kind when no amount is readable', () => {
    expect(dailyBenefitIn(['KK-Taggeld Verrechnung'])).toEqual({ kind: 'sickness', amountRappen: null })
  })

  it('reads nothing from a premium, an insurance or an ordinary certificate', () => {
    expect(dailyBenefitIn(['Krankentaggeldversicherung: Prämie Arbeitnehmer 310.00'])).toBeNull()
    expect(dailyBenefitIn(['Beitrag KTG-Versicherung 0.5 %'])).toBeNull()
    expect(dailyBenefitIn([' 9. Beiträge AHV/IV/EO/ALV/NBUV   6.900', '15. Bemerkungen'])).toBeNull()
  })

  it('is part of what the parser reads', () => {
    expect(parseChSalaryCertificateText("15. Bemerkungen\nKK-Taggeld Verrechnung: 12'345 CHF").dailyBenefit).toEqual({ kind: 'sickness', amountRappen: 1234500 })
    expect(parseChSalaryCertificateText('15. Bemerkungen').dailyBenefit).toBeNull()
  })
})

it('keeps standalone insurance remarks out of a wage block without losing the AHV/NBUV total in line 9', () => {
  const certificate = [
    '1. Lohn 85 000.01 CHF',
    '8 Bruttolohn total = 85 000.01',
    'NBU 608,40',
    '9. Beiträge AHV/IV/EO/ALV/NBUV 6.900',
    'Krankentaggeldversicherung 1.234,56',
  ]
  const read = parseChSalaryCertificateText(certificate.join('\n'))
  expect(read.amounts['bruttolohn-total']).toBe(8500001)
  expect(read.amounts['ahv-beitraege']).toBe(690000)
  const wrapped = parseChSalaryCertificateText('9. Beiträge AHV/IV/EO/ALV/\nNBUV 6.900')
  expect(wrapped.amounts['ahv-beitraege']).toBe(690000)
})

// Real-data run: „Krankentaggeld 6.382,35 vom Arbeitgeber übernommen“ and „NBU 608,40 vom Arbeitgeber
// übernommen“ were not read. The employer's premiums are wage to add back (N-Gre Zeilen 18/19).
it('never takes a share or part of it as a contribution', () => {
  for (const share of ['50%', '50 %', '12,5 %']) {
    expect(employerPremiumsIn(['NBU ' + share + ' vom Arbeitgeber übernommen']).nbuvArbeitgeberRappen).toBeNull()
  }
  expect(employerPremiumsIn(['KTG 50% vom Arbeitgeber übernommen 800,00 CHF']).krankentaggeldArbeitgeberRappen).toBe(80000)
})

describe('employerPremiumsIn: premiums the employer paid for the employee, named in the remarks', () => {
  it('reads the daily sickness insurance and the NBU premium the employer took over', () => {
    expect(employerPremiumsIn(['15. Bemerkungen', 'Krankentaggeld 6.382,35 vom Arbeitgeber übernommen', 'NBU 608,40 vom Arbeitgeber übernommen'])).toEqual({ krankentaggeldArbeitgeberRappen: 638235, nbuvArbeitgeberRappen: 60840 })
    expect(employerPremiumsIn(["Prämie Nichtberufsunfallversicherung CHF 1'204.00 durch Arbeitgeber bezahlt"])).toEqual({ krankentaggeldArbeitgeberRappen: null, nbuvArbeitgeberRappen: 120400 })
  })

  it('reads nothing from a remark without the employer, or from a paid-out benefit', () => {
    expect(employerPremiumsIn(['NBU 608,40', "KK-Taggeld Verrechnung: 12'345.00 CHF"])).toEqual({ krankentaggeldArbeitgeberRappen: null, nbuvArbeitgeberRappen: null })
  })

  it('is no paid-out daily benefit either', () => {
    expect(dailyBenefitIn(['Krankentaggeld 6.382,35 vom Arbeitgeber übernommen'])).toBeNull()
  })
})

