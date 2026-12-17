import { describe, expect, it } from 'vitest'
import {
  maskTaxId,
  maskIban,
  maskStreet,
  maskHouseNumber,
  maskName,
  maskEmployer,
  maskPhone,
  scrubUserMessagePii,
  replaceNamesWith,
  scrubDocumentTextPii,
} from './pii-masking'

describe('PII Masking (ADR-0052 §8 — Personenbezogene Daten: schreiben ja, lesen maskiert)', () => {
  describe('maskTaxId', () => {
    it('returns null for null or undefined', () => {
      expect(maskTaxId(null)).toBeNull()
      expect(maskTaxId(undefined)).toBeNull()
    })

    it('masks 11-digit Steuer-ID keeping first 2 and last 2 characters', () => {
      expect(maskTaxId('12345678901')).toBe('12*******01')
      expect(maskTaxId('12 345 678 901')).toBe('12*******01')
    })

    it('masks short or irregular tax IDs', () => {
      expect(maskTaxId('12345')).toBe('1***5')
      expect(maskTaxId('12')).toBe('**')
    })
  })

  describe('maskIban', () => {
    it('returns null for null or undefined', () => {
      expect(maskIban(null)).toBeNull()
      expect(maskIban(undefined)).toBeNull()
    })

    it('masks IBAN preserving country code and last 2 digits', () => {
      expect(maskIban('DE89370400440532013000')).toBe('DE** **** **** **** **** 00')
      expect(maskIban('DE89 3704 0044 0532 0130 00')).toBe('DE** **** **** **** **** 00')
      expect(maskIban('CH9300762011623852957')).toBe('CH** **** **** **** ***5 7')
    })
  })

  describe('maskStreet', () => {
    it('returns null for null or undefined', () => {
      expect(maskStreet(null)).toBeNull()
      expect(maskStreet(undefined)).toBeNull()
    })

    it('masks street name keeping first letter and common suffix if present', () => {
      expect(maskStreet('Hauptstrasse')).toBe('H***')
      expect(maskStreet('Grenzacherstrasse')).toBe('G***')
    })
  })

  describe('maskHouseNumber', () => {
    it('masks house number', () => {
      expect(maskHouseNumber('100')).toBe('***')
      expect(maskHouseNumber('42a')).toBe('***')
      expect(maskHouseNumber(null)).toBeNull()
    })
  })

  describe('maskName', () => {
    it('returns null for null or undefined', () => {
      expect(maskName(null)).toBeNull()
      expect(maskName(undefined)).toBeNull()
    })

    it('masks first and last names into initial + asterisks', () => {
      expect(maskName('Markus Brenner')).toBe('M*** B***')
      expect(maskName('Lena Hoffmann')).toBe('L*** H***')
      expect(maskName('Sabine')).toBe('S***')
    })
  })

  describe('maskEmployer', () => {
    it('returns null for null or undefined', () => {
      expect(maskEmployer(null)).toBeNull()
      expect(maskEmployer(undefined)).toBeNull()
    })

    it('masks employer company name', () => {
      expect(maskEmployer('Rheinpharma AG')).toBe('R*** AG')
      expect(maskEmployer('Novartis Pharma GmbH')).toBe('N*** GmbH')
      expect(maskEmployer('Google Germany GmbH')).toBe('G*** GmbH')
      expect(maskEmployer('Acme Corp')).toBe('A*** Corp')
    })
  })

  describe('maskPhone', () => {
    it('masks telephone number', () => {
      expect(maskPhone('07621 123456')).toBe('07621 ***')
      expect(maskPhone('+49 170 1234567')).toBe('+49 ***')
      expect(maskPhone(null)).toBeNull()
    })
  })

  describe('scrubUserMessagePii', () => {
    it.each(['1.12.2025 250 €', '24.01.2024 1234,01 CHF', '3.4.2025 300 EUR'])('keeps the dated payment %s separate from contacts', payment => {
      const prefix = 'Spende am ' + payment
      expect(scrubUserMessagePii(prefix + ', Telefon 07621 123456')).toBe(prefix + ', Telefon [KONTAKT-GESCHÜTZT]')
      expect(scrubUserMessagePii('Telefon 025 250 €')).toBe('Telefon [KONTAKT-GESCHÜTZT] €')
      expect(scrubUserMessagePii('Geboren am ' + payment)).not.toContain(payment.split(' ')[0])
    })

    it.each(['Ab dem 1.3.2025 120 Tage Homeoffice', 'Seit 1.1.2025 120 km zur Arbeit', 'Bestellnummer 2025 250 €'])('does not start a phone match inside the year of %s', input => {
      expect(scrubUserMessagePii(input)).toBe(input)
    })

    it.each([
      '(07621) 123456', '07621 / 12 34 56', '(0761) 12 34 56', '(030) 1234567',
      '07621 / 123456', '0151 / 123 456 78', '+49 (0) 7621 / 123456', '(030) 123-45-67',
      '+41 (0)61 123 45 67', '0041 61 123 45 67', '(07621) 123 45 67 89', '(030) 12345',
      '+49 170 123 456 78', '+49 (0)7621 123456', '07621 12 34 56', '0 7621 123456', '+43 1 2345678',
      '0049 7621 123456', '+41 61 123 45 67', '07621 123456', '0151-12345678', '0171/1234567',
    ])('masks all groups in %s even without a label', phone => {
      expect(scrubUserMessagePii(phone + ', Kurs 1.200 €')).toBe('[KONTAKT-GESCHÜTZT], Kurs 1.200 €')
    })

    it.each([
      ['Steuernummer', '93815/08152'], ['Steuernummer', '29 815 08158'],
      ['Steuernummer', '2181508150'], ['StNr', '2893081508152'],
      ['St.-Nr.', '2181508150'], ['Steuer-Nr.:', '01234567890'],
      ['StNr.', '123 456 12345'], ['Steuernummer', '12 / 345 / 67890'],
    ])('masks the entire labelled tax number %s %s', (label, value) => {
      expect(scrubUserMessagePii(label + ' ' + value + ', Kurs 1.200 €')).toBe(label + ' [STEUERNR-GESCHÜTZT], Kurs 1.200 €')
    })

    it.each(['22/815/0815/4', '93815/08152', '29 815 08158', '2893081508152'])('masks the whole unlabelled tax number %s', value => {
      expect(scrubUserMessagePii(value)).toBe('[STEUERNR-GESCHÜTZT]')
    })

    it.each([
      'Zeitraum 01/2025 bis 06/2025', 'Grenzgänger von 01/2025 bis 09/2025', 'Ab 03/2025 arbeite ich im Homeoffice',
      'Lohn 09/2025: 4.200 €', 'Bescheid vom 05/2024', 'Lohnabrechnung 01/2025', 'Zeitraum 01-2025 bis 06-2025',
      'Zeitraum 01/2025 06/2025', 'Monate 01/2025 02/2025 03/2025', 'Zeitraum 01/2025 11/2025',
      'Seit 03/2025 0 Tage Homeoffice', 'Lohn 01/2025 0 €', '03/2025 5 Tage', '11/2024 12/2024 01/2025 0 CHF',
      'Rente ab 01 / 2025', 'Zeitraum 01/2025-06/2025',
    ])('preserves a month/year in %s', message => {
      expect(scrubUserMessagePii(message)).toBe(message)
    })

    it.each([['Ruf', '+49 (7621) 123456'], ['Tel', '7621 123456'], ['Tel.', '01/2025123'], ['Fax', '01/2025'], ['Telefon', '01/2025 123']])('protects the full %s number %s', (label, phone) => {
      expect(scrubUserMessagePii(label + ' ' + phone)).toBe(label + ' [KONTAKT-GESCHÜTZT]')
    })

    it.each(['Handy 2025 120 € beruflich genutzt', 'Telefon 2025 600 €', 'Telefon 2025 600 CHF', 'Handy 2025 600,15 EUR', 'Handy 2025 20 %'])('retains the year and expense in %s', value => {
      expect(scrubUserMessagePii(value)).toBe(value)
    })

    it.each(['0151 12345678', '07621 123456', '0151 123 45 678'])('protects the entire unlabelled phone after the payslip month %s', phone => {
      expect(scrubUserMessagePii('ab 01/2025 ' + phone)).toBe('ab 01/2025 [KONTAKT-GESCHÜTZT]')
    })

    it('never exposes contact digits next to a sequence of months', () => {
      expect(scrubUserMessagePii('01/2025 02/2025 0151 12345678')).toBe('01/2025 02/2025 [KONTAKT-GESCHÜTZT]')
      for (const phone of ['01/2025 1234', '01/20251234', '01/2025-1234', '01/2025 0 1234']) {
        expect(scrubUserMessagePii(phone)).toBe('[KONTAKT-GESCHÜTZT]')
      }
    })

    it.each(['Arbeitszeit 08 - 17 Uhr', 'Kurs 0,50 € pro Seite', 'PLZ 01067', 'Lohnsteuer 06.900 €', 'Betrag 1234567890 EUR'])('keeps ordinary input %s', message => {
      expect(scrubUserMessagePii(message)).toBe(message)
    })

    it('does not skip an ID followed by an amount', () => {
      expect(scrubUserMessagePii('Steuer-ID 12 345 678 901 250 €')).toBe('Steuer-ID [STEUER-ID-GESCHÜTZT] 250 €')
    })

    it.each(['12 034 567 891', '123 045 678 91', '12 345 067 890', '024 762.913 58', '02476291358'])('does not mask only the tail of a grouped tax ID %s', id => {
      expect(scrubUserMessagePii('Steuer-ID ' + id + ', 250 €')).toBe('Steuer-ID [STEUER-ID-GESCHÜTZT], 250 €')
    })

    it('keeps four labelled German and Swiss wages and care expenses while removing every identifier', () => {
      const withheld = 'Telefon 07621 123456, Steuer-ID 12 345 678 901, Steuernummer 09/123/45678, IBAN DE89 3704 0044 0532 0130 00.'
      const wages = [
        'Person A Bruttoarbeitslohn 52.000,01 EUR, Lohnsteuer 9.810,39 EUR',
        'Person A Lohnausweis Bruttolohn 85’000.01 CHF, Quellensteuer 3’500.01 CHF',
        'Person B Lohnsteuerbescheinigung Bruttolohn 28.258,37 EUR, Lohnsteuer 1.601,03 EUR',
        'Person B Lohnausweis Brutto 104 800.15 CHF, AHV 5 400.84 CHF, Netto 92 000.09 CHF',
        'Kinderbetreuung 2.337,29 EUR',
      ]
      const [masked, ...remaining] = scrubUserMessagePii([withheld, ...wages].join('\n')).split('\n')
      expect(remaining).toEqual(wages)
      expect(masked).toBe('Telefon [KONTAKT-GESCHÜTZT], Steuer-ID [STEUER-ID-GESCHÜTZT], Steuernummer [STEUERNR-GESCHÜTZT], IBAN [IBAN-GESCHÜTZT].')
    })

    it.each(['Fax', 'Ruf', 'Tel.', 'Mobil', 'Handy'])('treats a number labelled %s as contact data', label => {
      expect(scrubUserMessagePii(label + ': 07621 123456')).toBe(label + ': [KONTAKT-GESCHÜTZT]')
    })

    it('replaces known profile names, tax IDs, IBANs, tax numbers, emails, and phones while preserving euro amounts', () => {
      const input =
        'Hallo, ich bin Markus Brenner (Steuer-ID 12 345 678 901, Steuernr 09/123/45678, IBAN DE89 3704 0044 0532 0130 00, Mail markus@example.com, Tel +49 170 1234567) und habe 1.250 € Fortbildung bezahlt.'
      const output = scrubUserMessagePii(input, ['Markus', 'Brenner', 'Lena'])
      expect(output).not.toContain('Markus')
      expect(output).not.toContain('Brenner')
      expect(output).not.toContain('12 345 678 901')
      expect(output).not.toContain('09/123/45678')
      expect(output).not.toContain('DE89 3704')
      expect(output).not.toContain('markus@example.com')
      expect(output).not.toContain('1234567')
      expect(output).toContain('[MANDANT]')
      expect(output).toContain('[STEUER-ID-GESCHÜTZT]')
      expect(output).toContain('[STEUERNR-GESCHÜTZT]')
      expect(output).toContain('[IBAN-GESCHÜTZT]')
      expect(output).toContain('[KONTAKT-GESCHÜTZT]')
      expect(output).toContain('1.250 € Fortbildung')
    })

    // Regression for the live pentest of 2026-11-23 (ADR-0107 H2): the chat path used to send street
    // addresses, birthdates, employer names and honorific-prefixed third-party names to the LLM
    // provider in cleartext, while the document path masked them.
    it('masks addresses, birthdates, inline employers and honorific third-party names in free-text chat', () => {
      const input =
        'Ich wohne Lindenstraße 42, geboren am 12.03.1980, mein Vermieter ist Herr Konrad Bauer, Arbeitgeber Siemens AG.'
      const output = scrubUserMessagePii(input, ['Alice', 'Victim'])
      expect(output).not.toContain('Lindenstraße 42')
      expect(output).not.toContain('12.03.1980')
      expect(output).not.toContain('Konrad Bauer')
      expect(output).not.toContain('Siemens AG')
      expect(output).toContain('[ADRESSE-GESCHÜTZT]')
      expect(output).toContain('[ALTER: ca. ')
      expect(output).toContain('[NAME-GESCHÜTZT]')
      expect(output).toContain('[ARBEITGEBER-GESCHÜTZT]')
    })

    it('masks a birthdate written before the keyword too ("… 12.03.1980 geboren", ADR-0107 H2 review)', () => {
      const output = scrubUserMessagePii('Ich bin am 12.03.1980 geboren.', [])
      expect(output).not.toContain('12.03.1980')
      expect(output).toContain('[ALTER: ca. ')
    })

    it('leaves ordinary tax chat and euro amounts untouched (no over-masking)', () => {
      const benign = 'Kann ich meine Fahrtkosten absetzen? Ich zahle 1200 Euro Miete und arbeite montags im Büro.'
      expect(scrubUserMessagePii(benign, [])).toBe(benign)
    })

    // Second-round H2 review (ADR-0107): the regex narrowed but still leaked bare employers, honorific-less
    // third-party names and non-dotted birthdates, while over-masking commute distances and legal-form
    // questions. These close those residuals.
    it('masks an employer named by context word without a legal form', () => {
      expect(scrubUserMessagePii('Ich arbeite bei Siemens, 60000 brutto.', [])).not.toContain('Siemens')
      expect(scrubUserMessagePii('Mein Arbeitgeber ist die Deutsche Bahn.', [])).not.toContain('Deutsche Bahn')
      expect(scrubUserMessagePii('Ich arbeite bei Siemens.', [])).toContain('[ARBEITGEBER-GESCHÜTZT]')
    })

    it('masks a honorific-less third-party name named by relationship', () => {
      const output = scrubUserMessagePii('Mein Vermieter Konrad Bauer erhöht die Miete.', ['Alice'])
      expect(output).not.toContain('Konrad Bauer')
      expect(output).toContain('Vermieter [NAME-GESCHÜTZT]')
    })

    it('masks birthdates written with a month name or slashes', () => {
      expect(scrubUserMessagePii('Ich bin am 12. März 1980 geboren.', [])).not.toContain('12. März 1980')
      expect(scrubUserMessagePii('Geboren 12/03/1980, wie viel Steuer?', [])).not.toContain('12/03/1980')
    })

    it('does NOT over-mask commute distances, legal-form questions or "bei <noun>" phrases', () => {
      for (const kept of [
        'Ich fahre den Radweg 5 km zur Arbeit.',
        'Ich habe 20 km Arbeitsweg.',
        'Ich will eine KG gründen, lohnt sich das?',
        'Eine GmbH gründen — lohnt sich das?',
        'Ich zahle bei Bedarf extra.',
      ]) {
        expect(scrubUserMessagePii(kept, [])).toBe(kept)
      }
    })

    // Review of ADR-0107 H2: German capitalises every noun, so the first version of these patterns took
    // tax vocabulary for names, employers and addresses and the model never saw the question. Each sentence
    // here was masked before the fix; none carries personal data.
    it.each([
      'Kann meine Frau Kinderbetreuungskosten absetzen?',
      'Meine Frau Steuerklasse 5, ich Steuerklasse 3 - lohnt sich das?',
      'Meine Partnerin ist Beamtin, ich bin angestellt.',
      'Mein Partner ist Rentner und ich bin Grenzgänger.',
      'Mein Partner Elterngeld bezieht, was heißt das für uns?',
      'Mein Chef Homeoffice erlaubt, kann ich die Pauschale ansetzen?',
      'Kann ich die Arzt Rechnung absetzen?',
      'Mein Vermieter Nebenkosten abrechnet, was davon ist absetzbar?',
      'Vom Arbeitgeber Fahrtkostenzuschuss erhalten, steuerfrei?',
      'Arbeitgeber Zuschuss Kita absetzbar?',
      'Die Firma Dienstwagen stellt, gilt die 1 Prozent Regelung?',
      'Ich zahle für den Stellplatz 50 Euro im Monat.',
      'Mein Heimarbeitsplatz 5 Tage die Woche.',
      'Mein Arbeitsweg 23 Kilometer einfach.',
      'Ich bin Kommanditist einer GmbH & Co. KG.',
      'Lohnt sich eine Holding GmbH?',
      'Ich verdiene 12000 Euro im Jahr 2024.',
    ])('leaves the tax question untouched: %s', (question) => {
      expect(scrubUserMessagePii(question, [])).toBe(question)
    })

    it('keeps the honorific and masks only the name, so the model still knows whose income it is', () => {
      expect(scrubUserMessagePii('Meine Frau Anna verdient 3000 Euro.', [])).toBe('Meine Frau [NAME-GESCHÜTZT] verdient 3000 Euro.')
      expect(scrubUserMessagePii('Mein Arzt Dr. Schmidt hat 200 Euro berechnet.', [])).toBe(
        'Mein Arzt Dr. [NAME-GESCHÜTZT] hat 200 Euro berechnet.',
      )
    })

    it('masks an employer when the verb opens the sentence, and a hyphenated legal form', () => {
      expect(scrubUserMessagePii('Arbeite bei Siemens seit 2020.', [])).toBe('Arbeite bei [ARBEITGEBER-GESCHÜTZT] seit 2020.')
      expect(scrubUserMessagePii('Ich arbeite bei der Siemens-AG.', [])).not.toContain('Siemens')
      expect(scrubUserMessagePii('Ich arbeite bei der Müller GmbH & Co. KG.', [])).not.toContain('Müller')
    })

    it('masks an address whose street has no street ending, by its postcode and town', () => {
      expect(scrubUserMessagePii('Ich wohne Am Hang 7, 10115 Berlin.', [])).toBe('Ich wohne [ADRESSE-GESCHÜTZT].')
    })

    // The day of birth identifies a person; the age is what the answer needs (a child under 14, the start of
    // a pension). So a birthdate leaves as a rough age, counted from the year alone.
    it('replaces a birth year or birthdate with the rough age in years', () => {
      expect(scrubUserMessagePii('Geboren 1980 in Hamburg.', [], 2026)).toBe('Geboren [ALTER: ca. 46 Jahre] in Hamburg.')
      expect(scrubUserMessagePii('Ich bin 1980 geboren.', [], 2026)).toBe('Ich bin [ALTER: ca. 46 Jahre] geboren.')
      expect(scrubUserMessagePii('Jahrgang 1975, wann gehe ich in Rente?', [], 2026)).toBe('Jahrgang [ALTER: ca. 51 Jahre], wann gehe ich in Rente?')
      expect(scrubUserMessagePii('Mein Sohn, geboren am 03.05.2015, geht in den Hort.', [], 2026)).toBe('Mein Sohn, [ALTER: ca. 11 Jahre], geht in den Hort.')
      expect(scrubUserMessagePii('Ich bin am 12. März 1980 geboren.', [], 2026)).toBe('Ich bin am [ALTER: ca. 46 Jahre] geboren.')
    })

    it('reads a two-digit year as the most recent one that is not in the future', () => {
      expect(scrubUserMessagePii('geb. 12.03.80', [], 2026)).toBe('[ALTER: ca. 46 Jahre]')
      expect(scrubUserMessagePii('geb. 12.03.15', [], 2026)).toBe('[ALTER: ca. 11 Jahre]')
    })

    it('keeps the plain placeholder when the year gives no plausible age', () => {
      expect(scrubUserMessagePii('Geboren 2090 laut Formular.', [], 2026)).toBe('Geboren [GEBURTSDATUM-GESCHÜTZT] laut Formular.')
      expect(scrubUserMessagePii('geboren am 12.03.198', [], 2026)).toBe('[GEBURTSDATUM-GESCHÜTZT]')
    })
  })

  describe('scrubDocumentTextPii', () => {
    it('returns empty string for empty input', () => {
      expect(scrubDocumentTextPii('')).toBe('')
    })

    it('removes eTIN, Transferticket, employer company names, addresses, birthdates, Steuerklasse, SV-Nr, and Steuer-ID while preserving LStB numeric tax lines', () => {
      const doc = [
        'Ausdruck der elektronischen Lohnsteuerbescheinigung für 2025',
        'Rheinpharma AG',
        'Arbeitgeber: Musterfirma GmbH',
        'Musterstraße 12a',
        '12345 Musterstadt',
        'Name, Vorname: Brenner, Markus',
        'Geburtsdatum: 14.03.1988',
        'eTIN: BRENNM19880314',
        'Identifikationsnummer: 12 345 678 901',
        'Transferticket: et2025011598765432',
        'Steuerklasse: I / 1,0',
        'Sozialversicherungsnummer: 12 140388 B 019',
        '3. Bruttoarbeitslohn einschl. Sachbezüge ohne 9. und 10.    54.320,00',
        '4. Einbehaltene Lohnsteuer von 3.                           9.810,00',
        '23a Arbeitnehmeranteil zur gesetzlichen Rentenversicherung   5.051,76',
        '25. Arbeitnehmerbeiträge zur gesetzlichen Krankenversicherung 4.182,64',
        '26. Arbeitnehmerbeiträge zur sozialen Pflegeversicherung       977,76',
        '27. Arbeitnehmerbeiträge zur Arbeitslosenversicherung          706,16',
      ].join('\n')

      const scrubbed = scrubDocumentTextPii(doc, ['Markus Brenner'])
      expect(scrubbed).not.toContain('Rheinpharma AG')
      expect(scrubbed).not.toContain('Musterfirma GmbH')
      expect(scrubbed).not.toContain('Musterstraße 12a')
      expect(scrubbed).not.toContain('12345 Musterstadt')
      expect(scrubbed).not.toContain('Brenner')
      expect(scrubbed).not.toContain('Markus')
      expect(scrubbed).not.toContain('14.03.1988')
      expect(scrubbed).not.toContain('BRENNM19880314')
      expect(scrubbed).not.toContain('12 345 678 901')
      expect(scrubbed).not.toContain('et2025011598765432')
      expect(scrubbed).not.toContain('Steuerklasse: I')
      expect(scrubbed).not.toContain('12 140388 B 019')

      // Preserves LStB year and numeric lines!
      expect(scrubbed).toContain('Lohnsteuerbescheinigung für 2025')
      expect(scrubbed).toContain('3. Bruttoarbeitslohn')
      expect(scrubbed).toContain('54.320,00')
      expect(scrubbed).toContain('4. Einbehaltene Lohnsteuer')
      expect(scrubbed).toContain('9.810,00')
      expect(scrubbed).toContain('23a Arbeitnehmeranteil')
      expect(scrubbed).toContain('5.051,76')
      expect(scrubbed).toContain('27. Arbeitnehmerbeiträge')
      expect(scrubbed).toContain('706,16')
    })

    it('preserves 5-digit euro amounts like 50000 Bruttoarbeitslohn (does not mistake for PLZ)', () => {
      const doc = '3. Bruttoarbeitslohn\n50000 Bruttoarbeitslohn EUR'
      const scrubbed = scrubDocumentTextPii(doc)
      expect(scrubbed).toContain('50000 Bruttoarbeitslohn')
    })

    // A doctor's invoice or an insurer's letter of a user whose name the profile does not hold yet (a guest, a
    // first upload): the lines that name the person by their label go, whatever the name is.
    it('strips the lines an invoice or insurance letter names the person on, without a known name', () => {
      const doc = [
        'Patientin: Erika Mustermann, geb. 12.08.1964',
        'Patient Max Mustermann',
        'Kontoinhaber Erika Mustermann',
        'Kontoinhaberin: Erika Mustermann',
        'Versichertennummer A123456789',
        'Versicherten-Nr. A123456789',
        'Versicherte Person: Erika Mustermann',
        'Versicherungsnehmer: Erika Mustermann',
        'Diagnose: Zerrung',
        'Betrag 180,00 EUR',
      ].join('\n')
      const scrubbed = scrubDocumentTextPii(doc)
      expect(scrubbed).not.toMatch(/Mustermann|A123456789/)
      expect(scrubbed).toContain('Diagnose: Zerrung')
      expect(scrubbed).toContain('Betrag 180,00 EUR')
    })

    it('keeps the amount lines of an insurance statement that only start like such a label', () => {
      const doc = 'Versicherte Leistungen 1.200,00 EUR\nPatientenverfügung liegt vor\nVersicherungsbeitrag 2.400,00 EUR'
      expect(scrubDocumentTextPii(doc)).toBe(doc)
    })
  })
})

describe('replaceNamesWith', () => {
  it('puts the handle in place of the spouse’s name, also with umlauts at the start', () => {
    expect(replaceNamesWith('Gülay fährt 24 km, Ümit nicht. Gülays Lohn', ['Gülay', 'Ümit Kaya'], 'Person B')).toBe('Person B fährt 24 km, Person B nicht. Person B Lohn')
  })
})

describe('names in the genitive (real-case test)', () => {
  it('replaces „Gülays Konto“ like „Gülay“, and leaves longer words alone', () => {
    expect(replaceNamesWith('Gülays Konto und Gülay’s Arbeitgeber', ['Gülay'], 'Person B')).toBe('Person B Konto und Person B Arbeitgeber')
    expect(replaceNamesWith('Gulaysse', ['Gulay'], 'X')).toBe('Gulaysse')
  })
})

// Sonar S8786: the labelled-line and postcode patterns were rewritten without overlapping quantifiers. These
// lines pin what they masked before, edge cases included, and the patterns stay linear on long blank runs.
describe('scrubDocumentTextPii keeps its lines after the backtracking fix', () => {
  it.each([
      ["Name: Max Muster", "[PII-ZEILE-GESCHÜTZT]"],
      ["Name Max", "[PII-ZEILE-GESCHÜTZT]"],
      ["Name:Max", "Name:Max"],
      ["Name :Max", "[PII-ZEILE-GESCHÜTZT]"],
      ["Name - Max", "[PII-ZEILE-GESCHÜTZT]"],
      ["Name-Max", "Name-Max"],
      ["Name, Vorname: A B", "[PII-ZEILE-GESCHÜTZT]"],
      ["Name,Vorname B", "[PII-ZEILE-GESCHÜTZT]"],
      ["Arbeitgeber (Name, Anschrift): X GmbH", "[PII-ZEILE-GESCHÜTZT]"],
      ["Arbeitgeber  ACME", "[PII-ZEILE-GESCHÜTZT]"],
      ["Arbeitgeber(x)y", "Arbeitgeber(x)y"],
      ["Steuerklasse / Faktor: 4", "[PII-ZEILE-GESCHÜTZT]"],
      ["Steuerklasse/Faktor 4", "[PII-ZEILE-GESCHÜTZT]"],
      ["Steuerklasse  Faktor 1,0", "[PII-ZEILE-GESCHÜTZT]"],
      ["Steuerklasse: 3", "[PII-ZEILE-GESCHÜTZT]"],
      ["geb. am 01.02.1990", "[PII-ZEILE-GESCHÜTZT]"],
      ["geb am: 1.2.90", "[PII-ZEILE-GESCHÜTZT]"],
      ["Zahl der Kinderfreibeträge 1,0", "[PII-ZEILE-GESCHÜTZT]"],
      ["   Vorname   Erika", "[PII-ZEILE-GESCHÜTZT]"],
      ["Vornamex Erika", "Vornamex Erika"],
      ["Bruttoarbeitslohn 78.565", "Bruttoarbeitslohn 78.565"],
      ["PLZ / Ort", "[ORT-GESCHÜTZT]"],
      ["PLZ/Ort", "[ORT-GESCHÜTZT]"],
      ["PLZOrt", "[ORT-GESCHÜTZT]"],
      ["D-78176", "[ORT-GESCHÜTZT]"],
      ["DE-78176", "[ORT-GESCHÜTZT]"],
      ["78176 Blumberg", "[ORT-GESCHÜTZT]"],
      ["78176 Bad Dürrheim", "[ORT-GESCHÜTZT]"],
      ["78176 Bad Dürrheim Ost", "78176 Bad Dürrheim Ost"],
      ["78176 Blumberg   ", "[ORT-GESCHÜTZT]"],
      ["78176  Blumberg", "[ORT-GESCHÜTZT]"],
      ["78176 blumberg", "78176 blumberg"],
      ["  78176 Villingen Schwenningen  ", "[ORT-GESCHÜTZT]"],
      ["Zeile 1\n78176 Blumberg\nZeile 3", "Zeile 1\n[ORT-GESCHÜTZT]\nZeile 3"],
      ["Name:\nMax", "[PII-ZEILE-GESCHÜTZT]"],
      ["Finanzamt Rottweil Außenstelle", "[PII-ZEILE-GESCHÜTZT]"],
      ["AGS 08326", "[PII-ZEILE-GESCHÜTZT]"],
      ["Steuer-ID: 12 345 678 901", "[PII-ZEILE-GESCHÜTZT]"],
      ["Identifikationsnummer  40781643293", "[PII-ZEILE-GESCHÜTZT]"],
  ])('%j → %j', (text, expected) => {
    expect(scrubDocumentTextPii(text)).toBe(expected)
  })

  it('keeps blank lines before a masked line (the indent no longer runs across lines), masks the same content', () => {
    expect(scrubDocumentTextPii('x\n\n\nName: Max\nZeile\n\n78176 Blumberg\nEnde')).toBe('x\n\n\n[PII-ZEILE-GESCHÜTZT]\nZeile\n\n[ORT-GESCHÜTZT]')
  })

  it('stays linear on many blank lines (the old pattern took seconds on 20,000)', () => {
    const started = performance.now()
    scrubDocumentTextPii(`${'\n'.repeat(20_000)}y`)
    expect(performance.now() - started).toBeLessThan(200)
  })

  // The analyser reports both labelled-line patterns as possibly super-linear (S8786). These are the inputs that
  // would show it: blanks, blank lines and unclosed parts behind every label the patterns know. Eight times the
  // input may take about eight times as long; a quadratic pattern would take sixty-four times.
  it.each<[string, (size: number) => string]>([
    ['blank lines behind a postcode line', (n) => `12345 Abc${'\n'.repeat(n)}x`],
    ['postcode lines, each followed by blank lines', (n) => '12345 Abc \n\n\n\n'.repeat(n / 16)],
    ['blanks behind a postcode line', (n) => `12345 Abc${' '.repeat(n)}x`],
    ['a second word and blanks, no line end', (n) => `12345 Abc${' '.repeat(40)}Def${' '.repeat(40)}x\n`.repeat(n / 100)],
    ['blanks and line ends in turn', (n) => `12345 Abc${' \n'.repeat(n / 2)}x`],
    ['PLZ, blanks, slash', (n) => `PLZ${' '.repeat(n)}/${' '.repeat(10)}x`],
    ['an unclosed parenthesis behind every Arbeitgeber', (n) => 'Arbeitgeber ('.repeat(n / 13)],
    ['blanks behind every label', (n) => `Arbeitgeber${' '.repeat(50)}\n`.repeat(n / 62)],
    ['a label with a comma and blank lines', (n) => `Name, ${'\n'.repeat(20)}`.repeat(n / 26)],
    ['Steuerklasse, blanks, slash, blanks', (n) => `Steuerklasse${' '.repeat(30)}/${' '.repeat(30)}x\n`.repeat(n / 75)],
    ['Zahl and line ends', (n) => `Zahl${'\n'.repeat(n)}x`],
    ['a label alone on every line', (n) => 'Name:\n'.repeat(n / 6)],
  ])('grows linearly: %s', (_name, make) => {
    const fastest = (text: string) =>
      Math.min(
        ...[1, 2, 3].map(() => {
          const started = performance.now()
          scrubDocumentTextPii(text)
          return performance.now() - started
        }),
      )
    const small = fastest(make(40_000))
    const large = fastest(make(320_000))
    // A floor for the small run keeps a sub-millisecond measurement from deciding the ratio.
    expect(large / Math.max(small, 1)).toBeLessThan(24)
  })

  it('handles long runs of blanks quickly', () => {
    const blanks = ' '.repeat(50_000)
    const started = performance.now()
    scrubDocumentTextPii(`Name${blanks}x\n78176 Blumberg${blanks}y\nPLZ${blanks}/`)
    expect(performance.now() - started).toBeLessThan(500)
  })
})
