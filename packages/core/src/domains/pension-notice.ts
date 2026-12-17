import type { Cents } from '../common/cents'
import type { PensionFieldId, PensionType } from './pension'
import { documentLines, documentYear, printedAmountsCents, printedDates } from './document-amounts'

/**
 * The pension payer's statement for the tax return (Mitteilung über die an die Finanzverwaltung
 * gemeldeten Rentenbezüge, § 22a EStG): the yearly amount and the start of the pension, read
 * deterministically into the pension mask. What the reader does not find stays absent, never 0.
 */
const TITLE = /rentenbezug|leistungsmitteilung|(?:mitteilung|information|bescheinigung)\s+(?:ü|ue)ber\s+(?:die\s+)?(?:an\s+die\s+finanzverwaltung\s+)?(?:gemeldeten?\s+)?(?:renten|leistungen)|meldung\s+an\s+die\s+finanzverwaltung|vorlage\s+beim\s+finanzamt/i
const MARKERS = [/\brente\b|\brenten(?:betrag|beginn|art)?\b|altersrente|betriebsrente|versorgungsbez/i, /beginn/i, /(?:jahres|renten)betrag|leistungsbetrag|bruttorente|\bbetrag\b/i, /§\s*22a|finanzverwaltung|finanzamt/i]

/** @pure-helper — a pension statement for the tax return, told by its title and three of what it prints. */
export function looksLikePensionNotice(text: string): boolean {
  if (!text || !TITLE.test(text)) return false
  return MARKERS.filter((re) => re.test(text)).length >= 3
}

export interface PensionNoticeRead {
  readonly taxYear: number | null
  readonly kind: PensionType | null
  /** Original cents for money fields. The year and age are counts. */
  readonly fields: { [K in PensionFieldId]?: K extends 'jahresbetrag' | 'rentenfreibetrag' ? Cents : number }
}

/** The amount lines: the year's gross pension with its adjustment amount, as § 22a EStG reports it. */
const AMOUNT_LINE = /(?:jahres|renten)betrag|leistungsbetrag|bruttorente|summe\s+der\s+renten|rentenbez(?:ü|ue)ge\s+(?:im|für|des)/i
const START_LINE = /(?:renten|leistungs)?beginn|beginn\s+der\s+(?:rente|leistung)|laufend\s+seit|rente\s+seit/i

function kindOf(text: string): PensionType | null {
  if (/witwen|witwer|waisen|hinterbliebene/i.test(text)) return 'WitwenWaisenrente'
  if (/deutsche\s+rentenversicherung|gesetzliche[nr]?\s+rente|altersrente|erwerbsminderungsrente|regelaltersrente/i.test(text)) return 'GesetzlicheRente'
  if (/betriebsrente|pensionskasse|pensionsfonds|direktversicherung|versorgungswerk/i.test(text)) return 'Betriebsrente'
  return null
}

/** § 22a EStG: the reported yearly amount and the start year, the two figures the pension mask asks. */
export function parsePensionNotice(text: string): PensionNoticeRead {
  const fields: PensionNoticeRead['fields'] = {}
  for (const line of documentLines(text)) {
    // The adjustment amount and the contributions are their own lines; they are not the yearly amount.
    if (fields.jahresbetrag === undefined && AMOUNT_LINE.test(line) && !/anpassungsbetrag|beitr(?:ä|ae)ge|kranken|pflege|nachzahlung/i.test(line)) {
      const amounts = printedAmountsCents(line).filter((a) => a > 0)
      if (amounts.length > 0) fields.jahresbetrag = amounts[amounts.length - 1]!
    }
    if (fields.rentenbeginnJahr === undefined && START_LINE.test(line)) {
      const date = printedDates(line)[0]
      if (date !== undefined) fields.rentenbeginnJahr = Number(date.slice(0, 4))
    }
  }
  return { taxYear: documentYear(text), kind: kindOf(text), fields }
}
