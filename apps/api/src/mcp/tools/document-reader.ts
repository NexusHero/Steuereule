import { employerPremiumReview } from '../../receipt/parse/employer-premiums.js'
import { paymentFields, taxDocumentValue } from '../../common/tax-document-value.js'
import { outputValue } from '../money.js'
import {
  asCents, asRappen, fieldUnit, looksLikeCraftsmanInvoice, parseCraftsmanInvoice, classifyDocumentKind, parseAssessmentNotice, parseCapitalCertificate, parseChHealthStatement, parseChPensionStatement,
  parseChPremiumLetter, parseChSalaryCertificateText, readLstbBundle,
  parsePensionNotice, parsePrepaymentNotice, type Cents, type Screen, type WireMoney,
} from '@steuereule/core'
import { checkedInvoice, applyCraftsmanInvoice, extractDeterministically } from '../../receipt/parse/auto-receipt-steps.js'

type Values = Record<string, string | number | undefined | null>
type DocumentScreen = 'assessment' | 'kapital' | 'rente' | 'vorauszahlung'

function documentFields(screen: DocumentScreen, fields: Values) {
  return Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, value == null ? null : taxDocumentValue(screen, field, value)]))
}

function labourDetails(invoice: ReturnType<typeof parseCraftsmanInvoice>, summary: string) {
  if (invoice.notAnInvoice) return { arbeitskosten: null, klaeren: ['Rechnung und Überweisungsbeleg'] }
  if (invoice.settlement) return { arbeitskosten: null, klaeren: [summary] }
  return {
    arbeitskosten: invoice.labourCents == null ? null : { cent: invoice.labourCents },
    klaeren: ['Eigener Haushalt', 'Zahlung und Zahlungsjahr', 'Förderung', 'Abschläge'],
  }
}

/** As in the app, PDF extraction or OCR runs on the client. Only the supplied text is read.
 * No document retrieval, model call, household inference or implicit write. */
export function readDocument(rawText: string, taxYear: number) {
  const art = classifyDocumentKind(rawText)
  function result(screen: Screen | null, year: number | null, values: Record<string, Values[string] | WireMoney>) {
    const felder = Object.entries(values).flatMap(([feld, value]) => value == null ? [] : [{ feld, wert: typeof value === 'object' ? value : outputValue(screen, feld, value) }])
    const jahreskonflikt = year !== null && year !== taxYear
    const message = jahreskonflikt
      ? 'Das Belegjahr weicht ab. Kläre vor dem Eintragen das Steuerjahr.'
      : felder.length === 0
        ? 'Keine eindeutigen Feldwerte erkannt. Bitte den Nutzer, den Beleg in der App zu prüfen.'
        : 'Nur Vorschläge. Beträge, Person und Jahr am Original prüfen. Nichts wurde gespeichert.'
    const hinweis = year === null ? `Belegjahr nicht erkannt. Bitte das Jahr am Original prüfen. ${message}` : message
    return { art, screen, belegjahr: year, jahreskonflikt, felder, hinweis }
  }
  function withReview(notice: ReturnType<typeof result>, review?: readonly { field: string; amount: Cents }[]) {
    if (!review?.length) return notice
    const pruefen = review.map(({ field, amount }) => ({
      feld: field, wert: { cent: amount }, grund: 'Centangabe in einer Zeile für volle Euro. Am Original prüfen.',
    }))
    return { ...notice, pruefen, hinweis: notice.hinweis + ' Die Zeilen unter „pruefen“ nicht automatisch übernehmen.' }
  }
  switch (art) {
    case 'lstb': {
      const { extraction: read, splitRequired } = readLstbBundle(rawText)
      if (splitRequired) return { ...result('lstb', null, {}), hinweis: 'Bitte die Bescheinigungen einzeln prüfen. Person, Jahr, Zeitraum, Steuerklasse und Beträge abgleichen.' }
      const entries = Object.entries({ ...read.fields, ...read.lines })
      const pruefen = entries.flatMap(([feld, item]) => item.status !== 'ok' && item.value !== null ? [{ feld, wert: { cent: item.value }, grund: item.reason }] : [])
      const safe = result('lstb', read.taxYear, Object.fromEntries(entries.filter(([, item]) => item.status === 'ok').map(([field, item]) => [field, item.value === null ? null : { cent: item.value }])))
      return { ...safe, pruefen, hinweis: pruefen.length ? safe.hinweis + ' Unklare Zeilen unter „pruefen“ am Original abgleichen.' : safe.hinweis }
    }
    case 'kapitalbescheinigung': {
      const read = parseCapitalCertificate(rawText)
      return result('kapital', read.taxYear, documentFields('kapital', read.fields))
    }
    case 'rentenbezug': {
      const read = parsePensionNotice(rawText)
      return result('rente', read.taxYear, documentFields('rente', { ...read.fields, rentenart: read.kind }))
    }
    case 'vorauszahlungsbescheid': {
      const read = parsePrepaymentNotice(rawText)
      const fields = paymentFields(read.amountsCent)
      const values = { noticeDate: read.noticeDate, ...Object.fromEntries(fields.map(({ field, value }) => [field, value])) }
      return result('vorauszahlung', read.taxYear, documentFields('vorauszahlung', values))
    }
    case 'steuerbescheid': {
      const read = parseAssessmentNotice(rawText)
      const values = { ...read.positions, assessmentDate: read.assessmentDate }
      return withReview(result('assessment', read.taxYear, documentFields('assessment', values)), read.review)
    }
    case 'chLohnausweis': {
      const read = parseChSalaryCertificateText(rawText)
      const entries = Object.entries(read.fields)
      const signed = entries.flatMap(([feld, item]) =>
        item.status === 'pruefen' ? [{ feld, wert: { rappen: item.value }, grund: item.reason }] : [],
      )
      const premiums = employerPremiumReview(read.employerPremiums).map(({ field, value }) => ({
        feld: field, wert: value, grund: 'Arbeitgeberanteil und Beitrag anhand der Bemerkung prüfen.',
      }))
      const pruefen = [...signed, ...premiums]
      const safe = result('chLohnausweis', read.taxYear, {
        ...Object.fromEntries(entries.filter(([, item]) => item.status === 'ok').map(([field, item]) => [field, { rappen: item.value }])),
        familienzulagenChf: read.familyAllowancesRappen === null ? null : { rappen: read.familyAllowancesRappen },
      })
      return {
        ...safe, pruefen, fehlend: read.missing,
        hinweis: pruefen.length ? safe.hinweis + ' Die gesonderten Werte unter „pruefen“ erst am Original klären. Vorzeichen beibehalten.' : safe.hinweis,
      }
    }
    case 'chPensionskasse': {
      const read = parseChPensionStatement(rawText)
      return result('chLohnausweis', read.taxYear, {
        pkArbeitnehmerChf: read.employee.mandatory,
        pkArbeitgeberChf: read.employer.mandatory,
        pkArbeitgeberGesamtChf: read.employer.total,
      })
    }
    case 'chPraemien': {
      const read = parseChPremiumLetter(rawText)
      return result('chLohnausweis', read.taxYear, {
        krankentaggeldArbeitgeberChf: read.sicknessPayChf,
        nbuvArbeitgeberChf: read.accidentChf,
      })
    }
    case 'chKrankenkasse': {
      // Splitting premiums requires household matching and currency conversion in the app.
      const read = parseChHealthStatement(rawText)
      return {
        ...result(null, read.taxYear, {}),
        versicherte: read.insured.map(({ premiumCents, selfBorneCents }) => ({ praemieRappen: premiumCents, selbstGetragenRappen: selfBorneCents })),
      }
    }
    case 'auto': {
      const initial = extractDeterministically({ rawText, taxYear, fileName: '' })
      const invoice = looksLikeCraftsmanInvoice(rawText) ? parseCraftsmanInvoice(rawText) : null
      const checked = checkedInvoice(invoice ? applyCraftsmanInvoice(initial, invoice) : initial, rawText, !!invoice)
      const read = checked.parsed
      if (checked.review) return { ...result(null, read.taxYear, {}), originalAmount: read.originalAmount, hinweis: read.summary }
      const unit = read.suggestedScreen && read.suggestedField && fieldUnit(read.suggestedScreen, read.suggestedField)
      const value = read.suggestedValue
      if (typeof value === 'number' && !unit) throw new RangeError('Receipt amount without a monetary destination')
      const suggested = typeof value !== 'number' ? value : unit === 'rappen' ? { rappen: asRappen(value) } : { cent: asCents(value) }
      return {
        ...result(read.suggestedScreen, read.receiptDate ? read.taxYear : null, read.suggestedField ? { [read.suggestedField]: suggested } : {}),
        ...(invoice ? labourDetails(invoice, read.summary) : {}),
        kategorie: read.vendorCategory, originalAmount: read.originalAmount, belegdatum: read.receiptDate,
      }
    }
  }
}
