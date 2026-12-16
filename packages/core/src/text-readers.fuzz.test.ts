// Fuzz tests (fast-check) for every reader of foreign input: OCR text of a Lohnsteuerbescheinigung, a Swiss salary
// certificate, a tax assessment notice, Swiss insurance letters, invoices and receipts, E-Rechnung XML, CAMT.053
// and bank CSV. The inputs are random, and also random documents assembled from the words, amounts and dates the
// readers look for, so the generator reaches the parsing paths and not only the "nothing recognised" one.
// The rules: a text reader never throws; a bank file reader throws only its own BankImportError; no reader
// returns NaN or an infinite amount; a bank transaction always has a real calendar date and an amount in whole
// cents that JavaScript holds exactly (a safe integer).
// Runtime on long input is covered by text-readers-linear-time.test.ts.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import * as core from './index'
import { hasNonEuroCurrency, invoiceMoney, looksLikeEInvoice, readBusinessReceipt, readEInvoice } from './interview/invoices'

const SETTINGS = { seed: 20261201, numRuns: 400 } as const

/** Words, labels, amounts and dates the readers search for, so random documents hit their branches. */
const TOKENS = [
  'Lohnsteuerbescheinigung', 'Ausdruck der elektronischen Lohnsteuerbescheinigung für', '2023', '2024', '2025', '2026',
  'Bruttoarbeitslohn', 'Einbehaltene Lohnsteuer', 'Solidaritätszuschlag', 'Kirchensteuer', 'Arbeitnehmeranteil',
  'Rentenversicherung', 'Krankenversicherung', 'Pflegeversicherung', 'Arbeitslosenversicherung', 'Arbeitgeber', 'GmbH',
  '3.', '4.', '5.', '22a', '23a', '25', '26', '27', '28', 'Lohnausweis', 'Bruttolohn total', 'Nettolohn', 'Quellensteuer',
  'Familienzulagen', 'AHV/IV/EO/ALV/NBUV', 'Berufliche Vorsorge', 'Steuerbescheid', 'Bescheid für', 'festgesetzt',
  'Erstattung', 'Nachzahlung', 'zu versteuerndes Einkommen', 'Einkommensteuer', 'Prämie', 'Krankenkasse', 'Franchise',
  'Selbstbehalt', 'Pensionskasse', 'Vorsorgeausweis', 'Rechnung', 'Arzt', 'Behandlung', 'Handwerker', 'Arbeitslohn',
  'Lohnanteil', 'Material', 'MwSt', 'Zuwendungsbestätigung', 'Spende', 'Kita', 'Betreuungsbeitrag', 'Januar', 'Dezember',
  '1.234,56', '12.345,00', '0,00', '-50,00', '1’234.50', "12'345.60", 'CHF', 'EUR', '€', '01.01.2025', '31.12.2025',
  '2025-06-30', '12/2025', '%', ':', '|', '(', ')', '\n', '\n\n', '\t', '  ', '', '.', ',', '-', '00000000',
  'DE89370400440532013000', 'CH9300762011623852957', 'Max Mustermann', 'Musterstraße 1', '12345 Musterstadt',
  'Bescheid für 2024 über Einkommensteuer', 'Einkommensteuerbescheid', 'Besteuerungsgrundlagen', 'Einspruch',
  'Summe der Einkünfte', 'Gesamtbetrag der Einkünfte', 'Erläuterungen', 'Finanzamt',
]
const document = fc.array(fc.constantFrom(...TOKENS), { maxLength: 80 }).map((parts) => parts.join(' '))
const anyText = fc.oneof(fc.string({ maxLength: 400 }), fc.string({ unit: 'binary', maxLength: 400 }), document)

/** Every number anywhere in a result, with its path. */
function numbers(value: unknown, path = 'result', seen = new Set<unknown>()): [string, number][] {
  if (typeof value === 'number') return [[path, value]]
  if (value === null || typeof value !== 'object' || seen.has(value)) return []
  seen.add(value)
  return Object.entries(value).flatMap(([key, v]) => numbers(v, `${path}.${key}`, seen))
}
const notFinite = (value: unknown) => numbers(value).filter(([, n]) => !Number.isFinite(n))

const TEXT_READERS: Record<string, (text: string) => unknown> = {
  parseLstbTextDeterministically: core.parseLstbTextDeterministically,
  extractLstbTaxYear: core.extractLstbTaxYear,
  extractLstbEmployer: core.extractLstbEmployer,
  parseGermanOcrAmount: core.parseGermanOcrAmount,
  parseChSalaryCertificateText: core.parseChSalaryCertificateText,
  selectChCertificateRelevantLines: core.selectChCertificateRelevantLines,
  looksLikeAssessmentNotice: core.looksLikeAssessmentNotice,
  parseAssessmentNotice: core.parseAssessmentNotice,
  assessmentExplanations: core.assessmentExplanations,
  looksLikeChHealthStatement: core.looksLikeChHealthStatement,
  parseChHealthStatement: core.parseChHealthStatement,
  classifyChInsuranceLetter: core.classifyChInsuranceLetter,
  parseChPensionStatement: core.parseChPensionStatement,
  parseChPremiumLetter: core.parseChPremiumLetter,
  selectChInsuranceLetterAmountLines: core.selectChInsuranceLetterAmountLines,
  looksLikeMedicalInvoice: core.looksLikeMedicalInvoice,
  parseMedicalInvoice: core.parseMedicalInvoice,
  looksLikeCraftsmanInvoice: core.looksLikeCraftsmanInvoice,
  parseCraftsmanInvoice: core.parseCraftsmanInvoice,
  looksLikeDonationReceipt: core.looksLikeDonationReceipt,
  parseDonationReceipt: core.parseDonationReceipt,
  looksLikeChildcareNotice: core.looksLikeChildcareNotice,
  childcarePeriod: (text) => core.childcarePeriod(text, 2025),
  childcarePaidInYear: (text) => core.childcarePaidInYear(text, 2025),
  looksLikeEInvoice,
  invoiceMoney,
  hasNonEuroCurrency,
  readBusinessReceipt,
}

describe('text readers — random and document-like input', () => {
  for (const [name, read] of Object.entries(TEXT_READERS)) {
    it(`${name} never throws and returns no NaN or infinite number`, () => {
      fc.assert(
        fc.property(anyText, (text) => {
          expect(notFinite(read(text))).toEqual([])
        }),
        SETTINGS,
      )
    })
  }
})

// ── XML: E-Rechnung (UBL / CII) and CAMT.053 ────────────────────────────────────────────────────────────────────
const XML_NAMES = [
  'Invoice', 'CreditNote', 'rsm:CrossIndustryInvoice', 'cbc:ID', 'cbc:IssueDate', 'cbc:CustomizationID', 'cac:AccountingSupplierParty',
  'cac:Party', 'cac:PartyName', 'cbc:Name', 'cac:PartyTaxScheme', 'cbc:CompanyID', 'cac:LegalMonetaryTotal', 'cbc:TaxExclusiveAmount',
  'cbc:PayableAmount', 'cac:TaxTotal', 'cbc:TaxAmount', 'ram:SellerTradeParty', 'ram:Name', 'ram:GrandTotalAmount', 'ram:TaxBasisTotalAmount',
  'ram:TaxTotalAmount', 'udt:DateTimeString', 'Document', 'BkToCstmrStmt', 'Stmt', 'Acct', 'Id', 'IBAN', 'Ntry', 'Amt', 'CdtDbtInd',
  'BookgDt', 'ValDt', 'Dt', 'NtryDtls', 'TxDtls', 'RltdPties', 'Dbtr', 'Cdtr', 'Nm', 'RmtInf', 'Ustrd', 'Refs', 'EndToEndId', 'AcctSvcrRef',
]
const XML_TEXT = ['2025-03-01', '1234.56', '-12.00', 'abc', 'CRDT', 'DBIT', 'DE89370400440532013000', 'EUR', 'urn:cen.eu:en16931:2017', '', '&amp;', '&#x41;', '<![CDATA[x]]>']

const xmlTree: fc.Arbitrary<string> = fc.letrec((tie) => ({
  node: fc.oneof(
    { depthSize: 'small' },
    fc.constantFrom(...XML_TEXT),
    fc.tuple(fc.constantFrom(...XML_NAMES), fc.array(tie('node'), { maxLength: 4 }), fc.option(fc.constantFrom(' Ccy="EUR"', ' currencyID="EUR"', ' xmlns="urn:x"'), { nil: '' })).map(
      ([name, children, attr]) => `<${name}${attr}>${children.join('')}</${name}>`,
    ),
  ),
})).node

/** A generated document, sometimes cut short or with a byte dropped, as a damaged upload would be. */
const xmlDocument = fc.tuple(xmlTree, fc.boolean(), fc.nat()).map(([xml, damage, at]) => {
  const doc = `<?xml version="1.0" encoding="UTF-8"?>${xml}`
  if (!damage) return doc
  const cut = at % Math.max(1, doc.length)
  return at % 2 === 0 ? doc.slice(0, cut) : doc.slice(0, cut) + doc.slice(cut + 1)
})
const anyXml = fc.oneof(xmlDocument, anyText)

describe('E-Rechnung reader', () => {
  it('readEInvoice never throws; it answers ok:false with a reason or ok:true with finite amounts', () => {
    fc.assert(
      fc.property(anyXml, (xml) => {
        const result = readEInvoice(xml)
        if (result.ok) expect(notFinite(result)).toEqual([])
        else expect(typeof result.reason).toBe('string')
      }),
      SETTINGS,
    )
  })
})

/** Runs a bank reader: either transactions, or a BankImportError — anything else fails the property. */
function bankRead(read: () => readonly core.BankTransaction[]): readonly core.BankTransaction[] {
  try {
    return read()
  } catch (error) {
    if (error instanceof core.BankImportError) return []
    throw error
  }
}

function expectWellFormed(transactions: readonly core.BankTransaction[]) {
  for (const t of transactions) {
    // Amounts are cents (parseAmountToCents).
    expect(Number.isSafeInteger(t.amount), `amount in cents ${t.amount}`).toBe(true)
    for (const date of [t.bookingDate, t.valueDate]) {
      if (date === null) continue
      expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(date)
    }
  }
}

/** A CAMT.053 statement with the structure parseCamt053 walks, filled with good and bad values. */
const camtAmount = fc.constantFrom('12.34', '0.5', '1000', '-1', 'abc', '1e3', '', '99999999999999.99', '90071992547409.92', '1.234')
const camtDate = fc.constantFrom('2025-03-01', '2024-02-29', '2025-02-29', '2025-03-01T10:00:00', 'x', '')
const camtText = fc.oneof(fc.constantFrom(...TOKENS), fc.string({ maxLength: 12 })).map((t) => t.replaceAll('<', '&lt;').replaceAll('&', '&amp;'))
const txDetails = fc.tuple(camtAmount, camtText, camtText).map(
  ([amt, name, ref]) => `<TxDtls><Amt Ccy="EUR">${amt}</Amt><RltdPties><Dbtr><Nm>${name}</Nm></Dbtr><Cdtr><Nm>${name}</Nm></Cdtr></RltdPties><RmtInf><Ustrd>${ref}</Ustrd></RmtInf></TxDtls>`,
)
const camtEntry = fc
  .tuple(camtAmount, fc.constantFrom('CRDT', 'DBIT', 'X'), fc.constantFrom('BOOK', 'PDNG', ''), camtDate, camtDate, fc.array(txDetails, { maxLength: 3 }))
  .map(
    ([amt, ind, sts, booked, value, details]) =>
      `<Ntry><Amt Ccy="EUR">${amt}</Amt><CdtDbtInd>${ind}</CdtDbtInd>${sts ? `<Sts><Cd>${sts}</Cd></Sts>` : ''}<BookgDt><Dt>${booked}</Dt></BookgDt><ValDt><Dt>${value}</Dt></ValDt><NtryDtls>${details.join('')}</NtryDtls></Ntry>`,
  )
const camtStatement = fc
  .array(camtEntry, { maxLength: 5 })
  .map((entries) => `<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>DE89370400440532013000</IBAN></Id></Acct>${entries.join('')}</Stmt></BkToCstmrStmt></Document>`)

describe('bank file readers', () => {
  it('parseCamt053 throws only BankImportError and returns real dates and whole cents', () => {
    fc.assert(
      fc.property(fc.oneof(camtStatement, anyXml), (xml) => {
        expectWellFormed(bankRead(() => core.parseCamt053(xml)))
      }),
      SETTINGS,
    )
  })

  const csvCell = fc.oneof(fc.constantFrom(...TOKENS), fc.string({ maxLength: 20 }), fc.constantFrom('"a;b"', '"x""y"', '"', '01.02.25', '29.02.2025', '2025-13-01'))
  const csvText = (delimiter: string) =>
    fc
      .array(fc.array(csvCell, { minLength: 1, maxLength: 8 }), { maxLength: 12 })
      .chain((rows) => fc.boolean().map((crlf) => rows.map((r) => r.join(delimiter)).join(crlf ? '\r\n' : '\n')))

  for (const [preset, mapping] of Object.entries(core.BANK_CSV_PRESETS)) {
    it(`parseBankCsv (${preset}) throws only BankImportError and returns real dates and whole cents`, () => {
      // Half the inputs start with the preset's own header row, so the parser gets past the header search.
      const header = fc.constant(Object.values(mapping).flatMap((v) => (typeof v === 'string' ? [v] : [])).join(mapping.delimiter))
      const withHeader = fc.tuple(fc.oneof(header, fc.constant('')), csvText(mapping.delimiter)).map(([h, body]) => (h ? `${h}\n${body}` : body))
      fc.assert(
        fc.property(fc.oneof(withHeader, anyText), (text) => {
          expectWellFormed(bankRead(() => core.parseBankCsv(text, mapping)))
        }),
        SETTINGS,
      )
    })
  }

  it('parseCsvRows never throws, whatever the quotes', () => {
    fc.assert(
      fc.property(anyText, fc.constantFrom(';', ',', '\t'), (text, delimiter) => {
        expect(Array.isArray(core.parseCsvRows(text, delimiter))).toBe(true)
      }),
      SETTINGS,
    )
  })

  it('parseAmountToCents returns whole cents or throws BankImportError', () => {
    fc.assert(
      fc.property(fc.oneof(anyText, fc.constantFrom('1.234,56', '-0,5', '1e5', '١٢٣', '1,234.56', '  12 ', '99999999999999.99', '99.999.999.999.999,99')), fc.constantFrom(',' as const, '.' as const), (raw, decimal) => {
        try {
          expect(Number.isSafeInteger(core.parseAmountToCents(raw, decimal))).toBe(true)
        } catch (error) {
          expect(error).toBeInstanceOf(core.BankImportError)
        }
      }),
      SETTINGS,
    )
  })

  it('parseBankDate returns a real calendar date or throws BankImportError', () => {
    fc.assert(
      fc.property(
        fc.oneof(anyText, fc.constantFrom('29.02.2024', '29.02.2025', '31.04.2025', '00.01.2025', '1.1.25', '2025-02-30')),
        fc.constantFrom('DD.MM.YYYY' as const, 'DD.MM.YY' as const, 'YYYY-MM-DD' as const),
        (raw, format) => {
          try {
            const date = core.parseBankDate(raw, format)
            expect(new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(date)
          } catch (error) {
            expect(error).toBeInstanceOf(core.BankImportError)
          }
        },
      ),
      SETTINGS,
    )
  })
})
