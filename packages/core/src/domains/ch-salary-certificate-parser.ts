import { FULL_PERCENT, asRappen, exactRappenFromText, RAPPEN_PER_CHF, type Rappen } from '../common/cents'
import { SALARY_CERTIFICATE_SIGNED_FIELD, type SalaryCertificateAmountFieldId } from './cross-border'

/**
 * Reads the Swiss salary certificate (Lohnausweis, Form 11) from the text a device produced: a PDF
 * text layer or OCR of a scan. The form is the same for every employer, so a fixed rule reads it;
 * a model only fills what the rule could not find (`applyChCertificateTextFallback`).
 *
 * The rule checks itself with the form's own sums: Ziffer 8 = 1 to 7, Ziffer 11 = 8 − 9 − 10.
 * Name, address, AHV number, birth date and employer are never part of an amount and never reach the
 * model (`selectChCertificateRelevantLines`); the holder's name is read only to find out whose
 * certificate it is (`certificateHolderPerson`).
 */

export type ChCertificateFieldStatus = 'ok' | 'pruefen'
export type ChCertificateFieldReason = 'negative' | 'plausibility_conflict' | 'llm_suggested' | null

export interface ChCertificateField {
  readonly value: Rappen
  readonly status: ChCertificateFieldStatus
  readonly reason: ChCertificateFieldReason
}

export type ChCertificateCheck = 'ok' | 'conflict' | 'unknown'

/**
 * A daily benefit paid out with the wage, as a remark names it: for sickness (Krankentaggeld) or for an
 * accident (Unfalltaggeld, UVG, SUVA), which is taxed differently. The amount in CHF including rappen where readable.
 */
export interface ChDailyBenefitRemark {
  readonly kind: 'sickness' | 'accident'
  readonly amountChf: number | null
}

interface ChDailyBenefitRead {
  readonly kind: ChDailyBenefitRemark['kind']
  readonly amountRappen: Rappen | null
}

/** Every monetary field of this read is a count of Rappen, including Ziffer 15. */
export interface ChCertificateRead {
  readonly taxYear: number | null
  readonly period: { readonly from: string; readonly to: string } | null
  /** Box G: canteen or lunch cheques. */
  readonly canteen: boolean
  /** Box F: free transport between home and work. */
  readonly freeTransport: boolean
  /** The name line of box H, only to find out whose certificate it is; never stored or sent. */
  readonly holder: string | null
  /** Rappen as printed; negative where the certificate prints a negative figure. */
  readonly amounts: Partial<Record<SalaryCertificateAmountFieldId, Rappen>>
  readonly fields: Partial<Record<SalaryCertificateAmountFieldId, ChCertificateField>>
  /** Kinder-, Ausbildungs- or Familienzulagen the remarks (Ziffer 15) name, in Rappen: Anlage N-Gre Z. 8 (ADR-0088). */
  readonly familyAllowancesRappen: Rappen | null
  /** A paid-out daily benefit the remarks name („KK-Taggeld Verrechnung“); null when they name none. */
  readonly dailyBenefit: ChDailyBenefitRead | null
  /** Premiums the employer paid for the employee, named in the remarks: wage to add back (N-Gre Zeilen 18/19). */
  readonly employerPremiums: ChEmployerPremiums
  /** Ziffer 10.1 and 10.2; `berufliche-vorsorge` is their sum. */
  readonly pension: { readonly ordinary: Rappen | null; readonly buyIn: Rappen | null }
  readonly checks: { readonly gross: ChCertificateCheck; readonly net: ChCertificateCheck }
  /** The Ziffern every certificate carries that the text did not give. */
  readonly missing: readonly SalaryCertificateAmountFieldId[]
}

const DIGIT_IDS: Readonly<Record<number, SalaryCertificateAmountFieldId>> = {
  1: 'lohn',
  2: 'gehaltsnebenleistungen',
  3: 'unregelmaessige-leistungen',
  4: 'kapitalleistungen',
  5: 'beteiligungsrechte',
  6: 'sitzungsgelder',
  7: 'andere-leistungen',
  8: 'bruttolohn-total',
  9: 'ahv-beitraege',
  10: 'berufliche-vorsorge',
  11: 'nettolohn',
  12: 'quellensteuer',
  13: 'spesen',
  14: 'weitere-nebenleistungen',
}

/** Every certificate prints these; one that is missing makes the read incomplete. */
const EXPECTED: readonly SalaryCertificateAmountFieldId[] = ['lohn', 'bruttolohn-total', 'ahv-beitraege', 'berufliche-vorsorge', 'nettolohn', 'quellensteuer']

/**
 * Deductions are printed with a "−": Ziffer 9 and 10 in their sign column, Ziffer 12 (withholding tax)
 * often right against the figure ("-896"). A minus there is no negative figure.
 */
const DEDUCTIONS: ReadonlySet<SalaryCertificateAmountFieldId> = new Set(['ahv-beitraege', 'berufliche-vorsorge', 'quellensteuer'])

const GROSS_PARTS: readonly SalaryCertificateAmountFieldId[] = [
  'lohn',
  'gehaltsnebenleistungen',
  'unregelmaessige-leistungen',
  'kapitalleistungen',
  'beteiligungsrechte',
  'sitzungsgelder',
  'andere-leistungen',
]

/** The last amount of a line: "119.580", "19'900.01", "-118", "377,55". */
const TRAILING_AMOUNT = /(?:^|\s)(-?\d{1,3}(?:[.'’ \u00a0\u202f]\d{3}){1,2}(?:[.,]\d{2})?-?|-?\d{1,8}(?:[.,]\d{2})?-?)$/

const MAX_CERTIFICATE_RAPPEN = 1_000_000_000

function parseSwissAmount(token: string): Rappen | null {
  const match = /^(-?)(\d{1,3}(?:[.'’\s]\d{3})+|\d+)(?:[.,](\d{2}))?(-?)$/.exec(token)
  if (!match || (match[1] && match[4])) return null
  const digits = match[2]!.replace(/[.'’\s]/g, '')
  if (digits.length > 8) return null
  const sign = match[1] || match[4] || ''
  const count = exactRappenFromText(sign + digits + '.' + (match[3] ?? '00'))
  return Math.abs(count) <= MAX_CERTIFICATE_RAPPEN ? count : null
}

function cleanAmountLine(rawLine: string): string {
  // A typographic minus right against the figure („−118“) is a minus; a dash alone marks an empty Ziffer.
  return rawLine.trimEnd().replace(/\sCHF$/i, '').replace(/[−–](?=\d)/g, '-')
}

function trailingAmount(rawLine: string): Rappen | null {
  const line = cleanAmountLine(rawLine)
  if (/\d{1,2}\.\d{1,2}\.\d{2,4}\s*$/.test(line)) return null // a date, not an amount
  const m = TRAILING_AMOUNT.exec(line)
  if (!m?.[1]) return null
  // With torn OCR digits, keep only the last token as before. Only the form's sums
  // may confirm a repair. In particular, "1 0 7 000" is not a grouped "7 000".
  if (/(?:^|\s)\d$/.test(line.slice(0, m.index)) && /\s/.test(m[1])) return parseSwissAmount(m[1].split(/\s/).at(-1)!)
  return parseSwissAmount(m[1])
}

/** "1. Lohn", "8 Bruttolohn", "14, Weitere", "15.Bemerkungen": a Ziffer's first line, never "10.1" or "13.1.1". */
const ZIFFER_HEADER = /^\s{0,3}(\d{1,2})\s*(?:[.,]\s*)?(?=[A-Za-zÄÖÜäöü])/

/** A scan's margin (punch holes, a barcode) leaves a few characters before the number: "oO 14. Weitere". */
const NOISY_ZIFFER_HEADER = /^\D{1,8}?\s(\d{1,2})\s*(?:[.,]\s*)?(?=[A-Za-zÄÖÜäöü])/

/** What each Ziffer's heading says, German or French, loose about OCR's umlauts. */
const ZIFFER_HEADINGS: Readonly<Record<number, RegExp>> = {
  1: /\blohn\b|salaire qui/i,
  2: /gehaltsneben|salariales accessoires/i,
  3: /unregelm|non p.riod/i,
  4: /kapitalleist|en capital/i,
  5: /beteiligung|participation/i,
  6: /verwaltungsrat|administration/i,
  7: /andere\s+leist|autres prestations/i,
  8: /bruttolohn|brut total/i,
  9: /ahv|avs/i,
  10: /berufliche|pr.voyance/i,
  11: /nettolohn|salaire net/i,
  12: /quellensteuer|la source/i,
  13: /spesen|frais/i,
  14: /weitere\s+geh|accessoires/i,
  15: /bemerkung|observations/i,
}

interface Block {
  readonly digit: number
  readonly lines: readonly string[]
}

/**
 * The text cut into the Ziffern 1–15, in order. A Ziffer starts where its number and its heading
 * stand together, so noise above the form ("5 oe a 2 …") starts none; OCR that turned "1." into
 * "41." still finds Ziffer 1 by the last digit and the heading.
 */
function zifferBlocks(lines: readonly string[]): Block[] {
  const blocks: { digit: number; lines: string[] }[] = []
  let last = 0
  for (const line of lines) {
    const m = ZIFFER_HEADER.exec(line) ?? NOISY_ZIFFER_HEADER.exec(line)
    const printed = m?.[1] ? Number(m[1]) : Number.NaN
    const digit = [printed, printed % 10].find((n) => Number.isInteger(n) && n > last && n <= 15 && ZIFFER_HEADINGS[n]!.test(line))
    if (digit !== undefined) {
      blocks.push({ digit, lines: [line] })
      last = digit
    } else if (blocks.length > 0 && !standalonePremium(line, blocks.at(-1)!)) {
      blocks.at(-1)!.lines.push(line)
    }
  }
  return blocks
}

function isoDate(german: string): string {
  const [d, m, y] = german.split('.')
  return `${y}-${m}-${d}`
}

/** Box D (year) and box E (period) share a line: a year, then two dates. OCR loses or misreads the box letters. */
const YEAR_AND_PERIOD = /(?<![\d.])(20\d{2})(?![\d.])\D{0,8}?(\d{2}\.\d{2}\.20\d{2})\D{0,8}?(\d{2}\.\d{2}\.20\d{2})/
const SALUTATION = /^(?:Herr|Frau|Monsieur|Madame|Signora?)$/i
const NOT_A_NAME = /PERS[ÖO]NLICH|VERTRAULICH|CONFIDENTIEL|PERSONNEL|Frankenbetr|montants|import[io]?\s+interi/i

/** A name: two to four words of letters. Scans put a postal barcode line here too („*38267*0004497…“). */
function looksLikeName(line: string): boolean {
  const words = line.trim().split(/\s+/)
  return words.length >= 2 && words.length <= 4 && words.every((w) => /^[\p{L}'’.-]+$/u.test(w) && /\p{L}/u.test(w)) && !NOT_A_NAME.test(line) && !SALUTATION.test(line.trim())
}

/**
 * The name line of the address window (box H). With the „H“ it is the first name below it; a scan that
 * lost the letter still has the window between the head and Ziffer 1: the name follows the salutation,
 * or stands right above the street (a line that ends in a house number).
 */
function readHolder(lines: readonly string[]): string | null {
  const hAt = lines.findIndex((l) => /^\s*H\s*$/.test(l))
  if (hAt >= 0) {
    const below = lines.slice(hAt + 1, hAt + 6).find(looksLikeName)
    if (below !== undefined) return below.trim()
  }
  const firstZiffer = lines.findIndex((l) => ZIFFER_HEADER.test(l) && ZIFFER_HEADINGS[1]!.test(l))
  const window = lines.slice(0, firstZiffer >= 0 ? firstZiffer : Math.min(lines.length, 30))
  for (let i = 0; i < window.length; i++) {
    const line = window[i]!
    if (!looksLikeName(line)) continue
    const afterSalutation = i > 0 && SALUTATION.test(window[i - 1]!.trim())
    const aboveStreet = /^\s*\p{L}[\p{L}\s.'’-]*\s\d{1,4}\s?[a-z]?\s*$/iu.test(window[i + 1] ?? '')
    if (afterSalutation || aboveStreet) return line.trim()
  }
  return null
}

function readHead(lines: readonly string[]) {
  const headAt = lines.findIndex((l) => /^\s*D\s+20\d{2}\b/.test(l) || YEAR_AND_PERIOD.test(l))
  const dLine = headAt >= 0 ? lines[headAt]! : null
  const dates = dLine ? [...dLine.matchAll(/\b(\d{2}\.\d{2}\.20\d{2})\b/g)].map((m) => m[1]!) : []
  const period = dates.length >= 2 ? { from: isoDate(dates[0]!), to: isoDate(dates[1]!) } : null
  const yearOnD = dLine ? Number((YEAR_AND_PERIOD.exec(dLine) ?? /\b(20\d{2})\b/.exec(dLine))![1]) : null
  const taxYear = yearOnD ?? (period ? Number(period.to.slice(0, 4)) : null)
  // The cross of a box stands after its letter, or (read by position) before the text beside the box.
  const canteen =
    (dLine !== null && /\b[GCc6]\s+[Xx]\b/.test(dLine.slice(dLine.lastIndexOf(dates.at(-1) ?? '')))) ||
    lines.some((l) => /^\W*[Xx]\s+(?:Kantinenverpflegung|Repas\s+\S\s+la\s+cantine|Pasti\s+alla\s+mensa)/i.test(l))
  const freeTransport = lines.some((l) => /\bF\s+X\b/.test(l) || /^\W*[Xx]\s+(?:Unentgeltl?iche\s+Bef|Transport\s+gratuit|Trasporto\s+gratuito)/i.test(l))
  return { taxYear, period, canteen, freeTransport, holder: readHolder(lines) }
}

function sumRappen(...parts: number[]): Rappen {
  return asRappen(parts.reduce((sum, part) => sum + part, 0))
}

function readAmounts(blocks: readonly Block[]) {
  const amounts: Partial<Record<SalaryCertificateAmountFieldId, Rappen>> = {}
  const digitRuns: Partial<Record<SalaryCertificateAmountFieldId, string>> = {}
  let ordinary: Rappen | null = null
  let buyIn: Rappen | null = null
  for (const block of blocks) {
    const id = DIGIT_IDS[block.digit]
    if (!id) continue
    const found = block.lines.map((line) => ({ line, amount: trailingAmount(line) })).filter((x) => x.amount !== null)
    if (found.length === 0) continue
    const abs = (n: Rappen) => (DEDUCTIONS.has(id) ? asRappen(Math.abs(n)) : n)
    if (block.digit === 10) {
      for (const { line, amount } of found) {
        if (/[14]0\.2/.test(line)) buyIn = abs(amount!)
        else ordinary = sumRappen(ordinary ?? 0, abs(amount!))
      }
      amounts[id] = sumRappen(ordinary ?? 0, buyIn ?? 0)
    } else if (block.digit === 2) {
      amounts[id] = sumRappen(...found.map(x => x.amount!))
    } else {
      amounts[id] = abs(found.at(-1)!.amount!)
      digitRuns[id] = trailingDigitRun(found.at(-1)!.line)
    }
  }
  return { amounts, digitRuns, pension: { ordinary, buyIn } }
}

const DIGIT_RUN_CHAR = /[\d\s,.'’]/

/** The digits at a line's end, spaces and separators dropped: OCR's "1 1 1 839" is 11183900 Rappen. */
function trailingDigitRun(line: string): string {
  let text = cleanAmountLine(line)
  if (text.endsWith('-')) text = text.slice(0, -1)
  let start = text.length
  while (start > 0 && DIGIT_RUN_CHAR.test(text[start - 1]!)) start -= 1
  const run = text.slice(start)
  return run.replace(/\D/g, '') + (/[.,]\d{2}$/.test(run) ? '' : '00')
}

/**
 * OCR tears a figure apart ("1 1 1 839" read as 839). When one figure breaks a sum of the form and
 * the value the sum asks for is exactly the digits printed on its line, that value is the figure.
 */
function repairBySums(
  amounts: Partial<Record<SalaryCertificateAmountFieldId, Rappen>>,
  digitRuns: Partial<Record<SalaryCertificateAmountFieldId, string>>,
): Partial<Record<SalaryCertificateAmountFieldId, Rappen>> {
  const a = { ...amounts }
  const tryRepair = (id: SalaryCertificateAmountFieldId, wanted: Rappen) => {
    if (a[id] !== wanted && wanted > 0 && digitRuns[id] === String(wanted)) a[id] = wanted
  }
  const gross = a['bruttolohn-total']
  if (gross !== undefined && checksOf(a).gross === 'conflict') {
    tryRepair('lohn', sumRappen(gross, ...GROSS_PARTS.filter(id => id !== 'lohn').map(id => -(a[id] ?? 0))))
  }
  if (checksOf(a).net === 'conflict') {
    const [b, v, p, n] = [a['bruttolohn-total']!, a['ahv-beitraege']!, a['berufliche-vorsorge']!, a.nettolohn!]
    tryRepair('nettolohn', sumRappen(b, -v, -p))
    if (checksOf(a).net === 'conflict') tryRepair('bruttolohn-total', sumRappen(n, v, p))
  }
  if (a.lohn !== undefined && a['bruttolohn-total'] !== undefined && checksOf(a).gross === 'conflict') {
    tryRepair('bruttolohn-total', sumRappen(...GROSS_PARTS.map(id => a[id] ?? 0)))
  }
  return a
}

function checksOf(amounts: Partial<Record<SalaryCertificateAmountFieldId, Rappen>>) {
  const a = amounts
  const gross: ChCertificateCheck =
    a.lohn === undefined || a['bruttolohn-total'] === undefined
      ? 'unknown'
      : Math.abs(sumRappen(-a['bruttolohn-total'], ...GROSS_PARTS.map(id => a[id] ?? 0))) <= RAPPEN_PER_CHF
        ? 'ok'
        : 'conflict'
  const net: ChCertificateCheck =
    a['bruttolohn-total'] === undefined || a['ahv-beitraege'] === undefined || a['berufliche-vorsorge'] === undefined || a.nettolohn === undefined
      ? 'unknown'
      : Math.abs(sumRappen(a['bruttolohn-total'], -a['ahv-beitraege'], -a['berufliche-vorsorge'], -a.nettolohn)) <= RAPPEN_PER_CHF
        ? 'ok'
        : 'conflict'
  return { gross, net }
}

function fieldsOf(
  amounts: Partial<Record<SalaryCertificateAmountFieldId, Rappen>>,
  checks: { gross: ChCertificateCheck; net: ChCertificateCheck },
  suggested: ReadonlySet<SalaryCertificateAmountFieldId> = new Set(),
): Partial<Record<SalaryCertificateAmountFieldId, ChCertificateField>> {
  const inConflict = new Set<SalaryCertificateAmountFieldId>([
    ...(checks.gross === 'conflict' ? [...GROSS_PARTS, 'bruttolohn-total' as const] : []),
    ...(checks.net === 'conflict' ? (['bruttolohn-total', 'ahv-beitraege', 'berufliche-vorsorge', 'nettolohn'] as const) : []),
  ])
  // Swapping boxes 9 and 11 still balances 8 = 9 + 10 + 11. Never swap back on
  // a guess. Ask for the two printed values, even if a different box is missing.
  if (amounts.nettolohn !== undefined && amounts['ahv-beitraege'] !== undefined && amounts.nettolohn < amounts['ahv-beitraege']) {
    inConflict.add('ahv-beitraege')
    inConflict.add('nettolohn')
  }
  const fields: Partial<Record<SalaryCertificateAmountFieldId, ChCertificateField>> = {}
  for (const [id, value] of Object.entries(amounts) as [SalaryCertificateAmountFieldId, Rappen][]) {
    const reason: ChCertificateFieldReason = suggested.has(id) ? 'llm_suggested' : value < 0 ? 'negative' : inConflict.has(id) ? 'plausibility_conflict' : null
    fields[id] = { value, status: reason === null ? 'ok' : 'pruefen', reason }
  }
  return fields
}

export function parseChSalaryCertificateText(rawText: string): ChCertificateRead {
  const lines = (rawText ?? '').split(/\r?\n/)
  const head = readHead(lines)
  const read = readAmounts(zifferBlocks(lines))
  const amounts = repairBySums(read.amounts, read.digitRuns)
  const pension = read.pension
  const checks = checksOf(amounts)
  return {
    ...head,
    amounts,
    fields: fieldsOf(amounts, checks),
    pension,
    checks,
    familyAllowancesRappen: familyAllowancesIn(lines),
    dailyBenefit: dailyBenefitIn(lines),
    employerPremiums: employerPremiumsIn(lines),
    missing: EXPECTED.filter((id) => amounts[id] === undefined),
  }
}

/**
 * The family allowances a certificate states in its remarks: „Kinderzulagen CHF 2'580“, „Familienzulagen:
 * 3'870.00“. Several such amounts add up; a „davon …“ part is not counted again. A remark that only says they are
 * included, without an amount, gives null: the user enters it.
 */
export function familyAllowancesIn(lines: readonly string[]): Rappen | null {
  let sum = asRappen(0)
  let found = false
  for (const line of lines) {
    // „davon …“ is a part of an amount already counted.
    if (/\bdavon\b/i.test(line)) continue
    const m = /(?:kinder|ausbildungs|familien)zulagen?\b[^\d]{0,30}(\d{1,3}(?:['’.\s]\d{3})+|\d+)([.,]\d{2})?(?![\d.,]\d)/i.exec(line)
    if (!m) continue
    const rappen = parseSwissAmount(m[1]! + (m[2] ?? ''))
    if (rappen !== null && rappen > 0) {
      sum = sumRappen(sum, rappen)
      found = true
    }
  }
  return found ? sum : null
}

/** The premiums the employer took over for the employee (Kollektivkrankentaggeld, NBUV), including rappen; null = not named. */
export interface ChEmployerPremiums {
  readonly krankentaggeldArbeitgeberRappen: Rappen | null
  readonly nbuvArbeitgeberRappen: Rappen | null
  readonly krankentaggeldArbeitgeberProzent?: number
  readonly nbuvArbeitgeberProzent?: number
}

const BY_EMPLOYER = /(?:arbeitgeber|\bag\b)[^.]*?(?:übernommen|uebernommen|bezahlt|getragen)|(?:übernommen|uebernommen|bezahlt|getragen)[^.]*?(?:arbeitgeber|\bag\b)|vom arbeitgeber/i
const NBU = /\bnbuv?\b|nichtberufsunfall/i
// If the heading for remarks is missing, a separate premium can otherwise replace the
// preceding wage. The combined AHV/IV/EO/ALV/NBUV deduction on line 9 remains intact.
function standalonePremium(line: string, previous: Block): boolean {
  const text = line.trimStart()
  if (/^(?:nichtberufsunfall|ktg\b|krankentaggeldversicherung)/i.test(text)) return true
  if (!/^nbuv?\b/i.test(text)) return false
  return previous.digit !== 9 || !previous.lines.at(-1)?.trimEnd().endsWith('/')
}

const SICKNESS_PREMIUM = /kranken(?:tagg?eld)?|\bktg\b|tagg?eld/i
/** An amount in CHF: Swiss or plain digits, never a percentage. Starts only where a run of digits starts (CodeQL #106): a failed try is not repeated at every digit of the run. */
export const CHF_AMOUNT = /(?<!\d)(\d{1,3}(?:['’.\s]\d{3})+|\d+)(?:[.,](\d{2}))?(?!\s*%)/

function rappenIn(line: string): Rappen | null {
  const m = CHF_AMOUNT.exec(line)
  if (!m) return null
  const rappen = parseSwissAmount(m[0])
  return rappen !== null && rappen > 0 ? rappen : null
}

/**
 * The premiums an employer paid for the employee, as a remark names them: „Krankentaggeld 6.382,35 vom
 * Arbeitgeber übernommen“, „NBU 608,40 vom Arbeitgeber übernommen“. Only a line that says the employer
 * paid counts; a bare „NBU 608,40“ may be the employee's own premium.
 */
export function employerPremiumsIn(lines: readonly string[]): ChEmployerPremiums {
  const shares: { krankentaggeldArbeitgeberProzent?: number; nbuvArbeitgeberProzent?: number } = {}
  let sickness: Rappen | null = null
  let nbu: Rappen | null = null
  for (const line of lines) {
    if (!BY_EMPLOYER.test(line)) continue
    // The amount after the premium's name: „15. Bemerkungen   Krankentaggeld 6.382,35 …“ is not 15 CHF.
    const nbuAt = NBU.exec(line)
    const sicknessAt = nbuAt ? null : SICKNESS_PREMIUM.exec(line)
    const at = nbuAt ?? sicknessAt
    if (!at) continue
    const sharePattern = /(?<![\d.,])(\d{1,3}(?:[.,]\d{1,2})?)\s*%/g
    const sharesOnLine = [...line.matchAll(sharePattern)]
    if (sharesOnLine.length > 1 || /nicht (?:vom|übernommen)|anteilig|teilweise|hälftig/i.test(line)) continue
    const share = sharesOnLine[0] ? Number(sharesOnLine[0][1]!.replace(',', '.')) : undefined
    const rest = line.slice(at.index + at[0].length).replace(sharePattern, '')
    if ((share !== undefined && (share <= 0 || share > FULL_PERCENT)) || rest.includes('%')) continue
    const amount = rappenIn(rest)
    if (amount === null || (nbuAt ? nbu : sickness) !== null) continue
    if (nbuAt) nbu = amount
    else sickness = amount
    if (share !== undefined) shares[nbuAt ? 'nbuvArbeitgeberProzent' : 'krankentaggeldArbeitgeberProzent'] = share
  }
  return { krankentaggeldArbeitgeberRappen: sickness, nbuvArbeitgeberRappen: nbu, ...shares }
}

const DAILY_BENEFIT = /tagg?eld(?:er|es)?/i
const ACCIDENT = /unfall|\buvg\b|\bsuva\b|\bnbuv?\b/i
/** A premium or an insurance for a daily benefit is not a benefit paid out. */
const NOT_PAID_OUT = /versicherung|pr(?:ä|ae)mie|beitr(?:a|ä|ae)g|(?:arbeitgeber|\bag\b)[^.]*(?:übernommen|uebernommen|bezahlt|getragen)|(?:übernommen|uebernommen)/i

/**
 * A paid-out daily benefit the certificate names in a remark: „KK-Taggeld Verrechnung: 12'345 CHF“,
 * „Krankentaggeld“, „Unfalltaggeld SUVA 2'250.00“. The certificate does not say whether it is part of
 * the gross wage (Ziffer 8), so this only tells the app to ask, with the amount where one is printed
 * (ADR-0093). The first such remark counts; a premium or an insurance for daily benefits is none.
 */
/**
 * The amount of a daily-benefit remark. Swiss grouping („12'345.00“) and German grouping („3.853,10“): a dot
 * before exactly three digits groups. Like `CHF_AMOUNT` it starts only where a run of digits starts (CodeQL #107).
 */
export const DAILY_BENEFIT_AMOUNT = /(?<!\d)(\d{1,3}(?:(?:['’\s]|\.(?=\d{3}(?!\d)))\d{3})+|\d+)(?:[.,](\d{2}))?(?!\s*%)/

export function dailyBenefitIn(lines: readonly string[]): ChDailyBenefitRead | null {
  for (const line of lines) {
    const word = DAILY_BENEFIT.exec(line)
    if (!word || NOT_PAID_OUT.test(line)) continue
    const amount = DAILY_BENEFIT_AMOUNT.exec(line.slice(word.index + word[0].length))
    const rappen = amount ? parseSwissAmount(amount[0]) : null
    return { kind: ACCIDENT.test(line) ? 'accident' : 'sickness', amountRappen: rappen !== null && rappen > 0 ? rappen : null }
  }
  return null
}

/**
 * What a model may see of the certificate: the lines of the Ziffern 1–12, which hold only the form's
 * labels and the amounts. The head (name, address, AHV number, birth date), the remarks (Ziffer 15)
 * and the employer's signature block never leave the server.
 */
export function selectChCertificateRelevantLines(rawText: string): string {
  const lines = (rawText ?? '').split(/\r?\n/)
  const kept: string[] = []
  const year = readHead(lines).taxYear
  if (year !== null) kept.push(`Lohnausweis ${year}`)
  for (const block of zifferBlocks(lines)) {
    if (block.digit > 12) break
    for (const line of block.lines.slice(0, 6)) {
      const t = line.replace(/\s{2,}/g, ' ').trim()
      if (t) kept.push(t)
    }
  }
  return kept.join('\n')
}

function amountsPrintedIn(text: string): ReadonlySet<Rappen> {
  const printed = new Set<Rappen>()
  for (const m of text.replace(/[−–](?=\d)/g, '-').matchAll(/-?\d{1,3}(?:[.'’ \u00a0\u202f]\d{3}){1,2}(?:[.,]\d{2})?-?|-?\d+(?:[.,]\d{2})?-?/g)) {
    const v = parseSwissAmount(m[0])
    if (v !== null) printed.add(v)
  }
  return printed
}

/**
 * Merges a model's suggestion into the rule's read: only Ziffern the rule left empty, only amounts
 * literally printed in the text the model saw, and never as done (`llm_suggested`).
 */
export function applyChCertificateTextFallback(
  read: ChCertificateRead,
  suggestion: Partial<Record<SalaryCertificateAmountFieldId, number | null>>,
  groundingText: string,
): ChCertificateRead {
  const printed = amountsPrintedIn(groundingText)
  const blocks = zifferBlocks(groundingText.split(/\r?\n/))
  // A signed correction must come from line 7 itself, never a deduction elsewhere on the form.
  const signedBlock = blocks.find(block => DIGIT_IDS[block.digit] === SALARY_CERTIFICATE_SIGNED_FIELD)
  const signed = blocks.length ? amountsPrintedIn(signedBlock?.lines.join('\n') ?? '') : printed
  const amounts = { ...read.amounts }
  const suggested = new Set<SalaryCertificateAmountFieldId>()
  for (const [id, value] of Object.entries(suggestion) as [SalaryCertificateAmountFieldId, number | null][]) {
    if (value === null || !Number.isFinite(value) || amounts[id] !== undefined) continue
    // The model reads printed CHF. Reject sub-Rappen instead of rounding a guess.
    if (value < 0 && id !== SALARY_CERTIFICATE_SIGNED_FIELD) continue
    if (!/^-?\d+(?:\.\d{1,2})?$/.test(String(value)) || Math.abs(value) > MAX_CERTIFICATE_RAPPEN / RAPPEN_PER_CHF) continue
    const rappen = exactRappenFromText(String(value))
    // Only the deduction boxes use an implicit minus. Line 7 must keep its printed sign.
    const candidates = id === SALARY_CERTIFICATE_SIGNED_FIELD ? signed : printed
    if (!candidates.has(rappen) && !(DEDUCTIONS.has(id) && printed.has(asRappen(-rappen)))) continue
    amounts[id] = rappen
    suggested.add(id)
  }
  const checks = checksOf(amounts)
  return { ...read, amounts, fields: fieldsOf(amounts, checks, suggested), checks, missing: EXPECTED.filter((id) => amounts[id] === undefined) }
}

/** Lower case without umlauts, also when written as "ue": "Jürgen" and "Juergen" are one name. */
export function foldName(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/ä|ae/g, 'a')
    .replace(/ö|oe/g, 'o')
    .replace(/ü|ue/g, 'u')
    .replace(/ß/g, 'ss')
    .split(/[^a-z]+/)
    .filter(Boolean)
}

export interface CertificatePersonName {
  readonly firstName: string | null
  readonly lastName: string | null
}

/**
 * Whose certificate it is: the person whose first and last name both appear on it. Null when the
 * name fits nobody or more than one person; the app then asks instead of guessing.
 */
export function certificateHolderPerson(
  holder: string | null,
  people: { readonly A: CertificatePersonName; readonly B?: CertificatePersonName | null | undefined },
): 'A' | 'B' | null {
  if (!holder) return null
  const onCertificate = new Set(foldName(holder))
  const fits = (person: CertificatePersonName | null | undefined): boolean => {
    if (!person?.firstName || !person.lastName) return false
    const names = [...foldName(person.firstName), ...foldName(person.lastName)]
    return names.length > 0 && names.every((n) => onCertificate.has(n))
  }
  const matches = (['A', 'B'] as const).filter((p) => fits(p === 'A' ? people.A : people.B))
  return matches.length === 1 ? matches[0]! : null
}
