import { asCents, exactCentsFromText, type Cents } from '../common/cents'
import { matchesAssessmentStep, type AssessmentExplanation, type AssessmentPositionId } from './assessment'

/**
 * The Einkommensteuerbescheid as a document (ADR-0098 §4): told apart from the LStB it quotes, and its
 * Besteuerungsgrundlagen read deterministically, line by line. Whatever no line gives stays absent, so
 * it is `not_read` downstream — never 0. A Bescheid prints joint figures in two columns (A, B).
 */

const NOTICE_TITLE = /bescheid\s+f(?:ü|ue|u)r\s+(?:das\s+jahr\s+)?20\d\d\s+(?:über|ueber)\s+einkommensteuer|einkommensteuerbescheid/i
const NOTICE_MARKERS = [/zu\s+versteuerndes\s+einkommen/i, /festgesetzt/i, /besteuerungsgrundlagen/i, /einspruch/i]

/** A tax notice, told by its title and one of what every notice prints. */
export function looksLikeAssessmentNotice(text: string): boolean {
  if (!text) return false
  return NOTICE_TITLE.test(text) && NOTICE_MARKERS.some((re) => re.test(text))
}

export interface AssessmentNoticeRead {
  readonly taxYear: number | null
  /** The printed notice date (ISO). Service and the objection period are separate facts. */
  readonly assessmentDate: string | null
  readonly positions: Partial<Record<AssessmentPositionId, Cents>>
  /** Unexpected fractions are evidence to review, never instructions to change the printed amount. */
  readonly review?: readonly { readonly field: AssessmentPositionId; readonly amount: Cents }[]
  /** The Finanzamt's explanations as printed, one per paragraph. */
  readonly explanations: readonly string[]
}

// A number token is one run of digits, dots and commas: a single character class, so the search is
// linear (Sonar S8786). Each token is then checked whole against the two forms a Bescheid prints.
const NUMBER_TOKEN = /-?\d[\d.,]*/g
const GROUPED_AMOUNT = /^-?\d{1,3}(?:\.\d{3})+(?:,\d{2})?$/
// No basis on a Bescheid has more than nine digits; a longer run is a reference number, not an amount.
const PLAIN_AMOUNT = /^-?\d{1,9}(?:,\d{2})?$/

/** The amounts on a line in cents; dates, years and § numbers skipped. */
function amountsOf(line: string): Cents[] {
  const withoutRefs = line
    .replace(/§\s*\d+[a-z]?(?:\s+abs\.?\s*\d+)?/gi, '')
    .replace(/\d{2}\.\d{2}\.\d{4}/g, '')
    .replace(/\b(?:f(?:ü|ue|u)r|jahr|veranlagungszeitraum)\s+20\d\d\b/gi, '')
  return [...withoutRefs.matchAll(NUMBER_TOKEN)]
    .map((m) => m[0].replace(/[.,]$/, ''))
    .filter((token) => GROUPED_AMOUNT.test(token) || PLAIN_AMOUNT.test(token))
    .filter((token) => token.length <= 16)
    .map((token) => exactCentsFromText(token.replace(/\./g, '').replace(',', '.')))
}

type Rule = {
  readonly match: RegExp
  /** Two columns (A, B) or the one household amount. */
  readonly columns: readonly AssessmentPositionId[]
}

/** In form order; the first rule that matches a line reads it. */
const RULES: readonly Rule[] = [
  { match: /bruttoarbeitslohn/i, columns: ['bruttoarbeitslohnA', 'bruttoarbeitslohnB'] },
  { match: /entfernungspauschale|erste\s+t(?:ä|ae)tigkeitsst(?:ä|ae)tte/i, columns: ['fahrtwegA', 'fahrtwegB'] },
  { match: /homeoffice|h(?:ä|ae)usliche[nr]?\s+(?:wohnung|arbeitszimmer)|tagespauschale/i, columns: ['homeofficeA', 'homeofficeB'] },
  { match: /arbeitsmittel/i, columns: ['arbeitsmittelA', 'arbeitsmittelB'] },
  { match: /(?:sonstige|weitere|(?:ü|ue)brige)\s+werbungskosten/i, columns: ['sonstigeWerbungskostenA', 'sonstigeWerbungskostenB'] },
  { match: /werbungskosten|arbeitnehmer-?pauschbetrag/i, columns: ['werbungskostenA', 'werbungskostenB'] },
  { match: /vorsorgeaufwendungen/i, columns: ['vorsorgeaufwand'] },
  { match: /au(?:ß|ss)ergew(?:ö|oe)hnliche\s+belastung/i, columns: ['aussergewoehnlicheBelastungen'] },
  { match: /sonderausgaben/i, columns: ['sonderausgaben'] },
  { match: /zu\s+versteuerndes\s+einkommen/i, columns: ['zuVersteuerndesEinkommen'] },
  { match: /§\s*35a|haushaltsnahe|handwerkerleistung/i, columns: ['steuerermaessigung35a'] },

]

// The remaining columns of this row can be withheld Soli, church tax or the total.
const WITHHELD_LINE = /steuerabzug\s+vom\s+lohn|(?:anzurechnen|einbehalten|abzüglich|abzgl).{0,40}lohnsteuer|lohnsteuer.{0,40}(?:anzurechnen|einbehalten)/i
/** „festgesetzt werden“ lists income tax, solidarity surcharge and any church tax. */
const ASSESSED_LINE = /festgesetzt\s+werden|^\s*festgesetzte?\s/i
const REFUND_LINE = /(?:zu\s+)?erstatten|erstattung|guthaben/i
const BACK_PAYMENT_LINE = /nachzahlung|nachzuzahlen|bitte\s+zahlen|zu\s+zahlen|abschlusszahlung/i
const EXPLANATIONS_HEAD = /^\s*erl(?:ä|ae)uterungen\b/i
const TAX_YEAR = /(?:bescheid\s+f(?:ü|ue|u)r\s+(?:das\s+jahr\s+)?|einkommensteuer(?:bescheid)?\s+)(20\d\d)/i
const DATE = /(\d{2})\.(\d{2})\.(20\d\d)/

// An OCR row labelled only "Vorauszahlungen" is part of the current balance.
// A schedule for subsequent years has its own heading and often a due date.
const INSTALMENT_HEADING = /^(?:festsetzung\s+(?:der|von)\s+(?:einkommensteuer[- ]?)?vorauszahlung(?:en)?\b|(?:einkommensteuer[- ]?)?vorauszahlung(?:en)?\s+(?:ab\b|f(?:ü|ue|u)r\s+(?:das\s+jahr\s+)?20\d\d\b))/i
const SETTLEMENT_SECTION = /^(?:abrechnung|(?:berechnung der )?besteuerungsgrundlagen|ermittlung des einkommens|rechtsbehelfsbelehrung|erstattung|guthaben|nachzahlung|abschlusszahlung|verbleibend\w*|festgesetzte?\s+steuer|festgesetzt werden)\b/i

function* settlementRows(lines: string[]) {
  let instalments = false
  for (let i = 0; i < lines.length; i++) {
    const row = lines[i]!.trim()
    if (INSTALMENT_HEADING.test(row)) instalments = true
    // The advance-payment basis can repeat every income and deduction label.
    // Only an explicit assessment or settlement heading starts a new section.
    if (!/vorauszahlung/i.test(row) && (SETTLEMENT_SECTION.test(row) || ASSESSED_LINE.test(row))) instalments = false
    if (instalments || /vorauszahlung(?:en)?|zahlungsfrist|einspruchsfrist|fällig am|faellig am/i.test(row)) continue
    const next = lines[i + 1]?.trim()
    // Only attach a standalone numeric row to an unambiguous label.
    if (next && /^(?:erstattung|guthaben|nachzahlung|abschlusszahlung|festgesetzt werden|festgesetzte steuer|(?:ab )?steuerabzug vom lohn)\s*:?$/i.test(row) &&
        /^[-+\d.,\s€]+$/.test(next) && !DATE.test(next)) {
      yield row + ' ' + next
      i++
    } else yield row
  }
}

export function parseAssessmentNotice(text: string, observe?: (id: AssessmentPositionId, amount: Cents, line: string) => void): AssessmentNoticeRead {
  const lines = (text ?? '').normalize('NFC').split(/\r?\n/)
  const head = lines.findIndex((l) => EXPLANATIONS_HEAD.test(l))
  const body = head === -1 ? lines : lines.slice(0, head)
  const positions: Partial<Record<AssessmentPositionId, Cents>> = {}
  const review = new Map<AssessmentPositionId, Cents>()
  let sourceLine = ''
  const take = (id: AssessmentPositionId, value: Cents | undefined) => {
    if (value === undefined) return
    if (matchesAssessmentStep(id, value)) observe?.(id, value, sourceLine)
    if (positions[id] !== undefined || review.has(id)) return
    if (matchesAssessmentStep(id, value)) positions[id] = value
    else review.set(id, value)
  }

  let thirdColumnIsTotal = false
  for (const line of settlementRows(body)) {
    sourceLine = line
    // The total may replace church tax. Ignore intervening currency and unit rows.
    if (/solidarit/i.test(line)) {
      thirdColumnIsTotal = /\b(?:insgesamt|gesamt|summe)\b/i.test(line) && !/kirchen/i.test(line)
    }
    const amounts = amountsOf(line)
    if (amounts.length === 0) continue
    if (ASSESSED_LINE.test(line)) {
      take('festgesetzteSteuer', amounts[0])
      take('solidaritaetszuschlag', amounts[1])
      if (!thirdColumnIsTotal) take('kirchensteuer', amounts[2])
      continue
    }
    if (WITHHELD_LINE.test(line)) {
      take('anrechnung', asCents(Math.abs(amounts[0]!)))
      continue
    }
    if (BACK_PAYMENT_LINE.test(line)) {
      take('erstattung', asCents(-Math.abs(amounts[amounts.length - 1]!)))
      continue
    }
    if (REFUND_LINE.test(line) && !/lohnsteuer/i.test(line)) {
      take('erstattung', asCents(Math.abs(amounts[amounts.length - 1]!)))
      continue
    }
    const rule = RULES.find((r) => r.match.test(line))
    if (rule === undefined) continue
    if (rule.columns.length === 2) {
      take(rule.columns[0]!, amounts[0])
      take(rule.columns[1]!, amounts[1])
    } else {
      take(rule.columns[0]!, amounts[amounts.length - 1])
    }
  }

  const titles = lines.join('\n')
  const explicit = [...titles.matchAll(/(?:^|[^\p{L}])(?:einkommensteuer)?bescheid\s+f(?:ü|ue|u)r\s+(?:das\s+jahr\s+)?(20\d\d)/giu)]
  const years = new Set(explicit.map(m => Number(m[1])))
  const year = years.size > 1 ? null : (explicit[0]?.[1] ?? TAX_YEAR.exec(body.join('\n'))?.[1])
  const header = lines.slice(0, 15).filter(l => !/vorauszahlung|abrechnung|frist|fällig|faellig|zahlungstermin|bis zum|zu zahlen|stand vom/i.test(l))
  const date = header.map(l => DATE.exec(l)).find(m => m !== null)
  return {
    taxYear: year == null ? null : Number(year),
    assessmentDate: date ? `${date[3]}-${date[2]}-${date[1]}` : null,
    positions,
    ...(review.size ? { review: Array.from(review, ([field, amount]) => ({ field, amount })) } : {}),
    explanations: head === -1 ? [] : paragraphs(lines.slice(head + 1)),
  }
}

/** Paragraphs of the Erläuterungen: separated by a blank line or a new bullet. */
function paragraphs(lines: readonly string[]): string[] {
  const out: string[] = []
  let current: string[] = []
  const flush = () => {
    const joined = current.join(' ').replace(/\s+/g, ' ').trim()
    if (joined) out.push(joined)
    current = []
  }
  for (const line of lines) {
    if (line.trim() === '' || /^\s*(?:[-•*]|\d+\.)\s+/.test(line)) flush()
    if (line.trim() !== '') current.push(line.replace(/^\s*(?:[-•*]|\d+\.)\s+/, ''))
  }
  flush()
  return out
}

const EXPLANATION_POSITIONS: ReadonlyArray<{ readonly match: RegExp; readonly position: AssessmentPositionId }> = [
  { match: /homeoffice|h(?:ä|ae)usliche[nr]?\s+wohnung|tagespauschale/i, position: 'homeofficeA' },
  { match: /arbeitsmittel|mobiltelefon|telefon|computer|laptop/i, position: 'arbeitsmittelA' },
  { match: /entfernungspauschale|fahrten|arbeitsweg|kilometer/i, position: 'fahrtwegA' },
  { match: /vorsorgeaufwendungen|versicherung/i, position: 'vorsorgeaufwand' },
  { match: /spende|zuwendung|sonderausgaben/i, position: 'sonderausgaben' },
  { match: /au(?:ß|ss)ergew(?:ö|oe)hnliche|krankheitskosten/i, position: 'aussergewoehnlicheBelastungen' },
  { match: /§\s*35a|haushaltsnah|handwerker/i, position: 'steuerermaessigung35a' },
]

/**
 * The stored Erläuterungen tied to the position they explain, by what they talk about. Person B is
 * named where the text says so; otherwise a Werbungskosten explanation is A's.
 */
export function assessmentExplanations(text: string | null): AssessmentExplanation[] {
  if (!text) return []
  return text
    .split(/\n+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      const found = EXPLANATION_POSITIONS.find((e) => e.match.test(t))?.position ?? null
      const forB = found !== null && found.endsWith('A') && /ehefrau|person\s*b|ehegatt/i.test(t)
      return { position: forB ? (found.replace(/A$/, 'B') as AssessmentPositionId) : found, text: t }
    })
}
