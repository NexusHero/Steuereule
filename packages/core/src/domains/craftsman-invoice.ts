import { asCents, BASIS_POINTS_PER_UNIT, exactCentsFromText, FULL_PERCENT, scaleCents, type Cents } from '../common/cents'

/**
 * Reads a craftsman's invoice for § 35a Abs. 3 EStG: only labour, machine and travel costs count,
 * including VAT; material never does (ADR-0078). Real invoices say it in one of two ways:
 * - the invoice states it („…sind 207,06 € inkl. 19 % MwSt. Lohnkosten enthalten“);
 * - it lists positions in hours, assembly, travel or machine work, with the invoice's VAT on top.
 * The read is a suggestion for the user to check (the share is a judgement the tax office may ask
 * about), never a figure taken as read.
 */

export interface LabourPosition {
  /** The position line as printed, for the user to check. */
  readonly text: string
  readonly netCents: Cents
}

interface GrossCosts {
  readonly labour: Cents
  readonly travel: Cents
  readonly material: Cents | null
}

export interface CraftsmanInvoiceRead {
  /** Printed gross amounts only. Never infer materials from an unexplained difference. */
  readonly grossCosts: GrossCosts | null
  /** A settlement or advance must be reconciled with previous payments before adding it. */
  readonly settlement: boolean
  /** Labour share including VAT, cents; null when the invoice shows none. */
  readonly labourCents: Cents | null
  /** The invoice total including VAT, cents. */
  readonly invoiceTotalCents: Cents | null
  readonly source: 'stated' | 'positions' | null
  readonly vatRate: number | null
  readonly labourPositions: readonly LabourPosition[]
  readonly taxYear: number | null
  /** The invoice mentions a public subsidy (BAFA, KfW …): § 35a then does not apply (Abs. 3 Satz 2). */
  readonly subsidyHint: boolean
  /** An order confirmation or a quote: § 35a needs the invoice and a bank transfer. */
  readonly notAnInvoice: boolean
}

const AMOUNT = /(?<![\d.,'’])(?:\d{1,3}(?:\.\d{3}){1,3}|\d{1,12}),\d{2}(?!\d)/g

function cents(token: string): Cents {
  return exactCentsFromText(token.replace(/\./g, '').replace(',', '.'))
}

function lastAmount(line: string): Cents | null {
  const all = [...line.matchAll(AMOUNT)]
  return all.length > 0 ? cents(all.at(-1)![0]) : null
}

// The prefixes of compound words ("Kernbohrung", "Wiederherstellung") are bounded: an unbounded `\S*` is
// tried from every word boundary to the end of a whitespace-free run, which is quadratic in its length and
// froze the API for 13.7 s on 31 KB of "1.1.1.…" (pentest 2026-11-23, ADR-0106 D1).
const LABOUR = /\b(?:std|stunden?|stundenlohn|stundensatz|arbeitszeit|arbeitslohn|lohn|montage|\S{0,40}-montage|demontage|wiedermontage|teilmontage|abfahrt|anfahrt|fahrtkosten|bagger\w*|maschine\w*|arbeiten|installation|inbetriebnahme|baustelleneinrichtung|einbau|ausbau|monteur\w*|facharbeiter|hilfsarbeiter|\S{0,40}bohrung|\S{0,40}herstell\w*|verleg\w*|abdicht\w*|reparatur\w*|wartung|reinigung|\S{0,40}arbeiten)\b/i
const MATERIAL = /material|lieferung|\bware\b|modul|speicher|wechselrichter|kleineisen|befestigung/i
const SUMMARY = /summe|gesamt|netto|brutto|\bust\b|ust\.|mwst|mehrwert|betrag|abschlag|zahlung|rabatt|skonto/i

const POSITION_START = /^\s*(?:\d{1,3}(?:\.\d{3})?)\s+\S/
const STOP = /übertrag|uebertrag|seite\s*:|^\s*[A-Z](?:\s[A-Z]){4,}/i

/**
 * Positions as blocks: a position starts with its number and runs until the next one; its text may
 * span several lines and its amount stands on the last („028 14,50 h Stundensatz …“ … „928,00“).
 * Whether it is labour is decided by its first line, so a list of work done does not turn material
 * into labour. Without numbered positions every line is its own position.
 */
function labourBlocks(lines: readonly string[]): LabourPosition[] {
  const blocks: string[][] = []
  for (const line of lines) {
    if (POSITION_START.test(line) && !SUMMARY.test(line)) blocks.push([line])
    else if (SUMMARY.test(line) || STOP.test(line)) blocks.push([])
    else blocks.at(-1)?.push(line)
  }
  const numbered = blocks.filter((b) => b.length > 0)
  const units = numbered.length > 0 ? numbered : lines.map((l) => [l])
  const positions: LabourPosition[] = []
  for (const block of units) {
    const heading = block[0]!
    if (!LABOUR.test(heading) || MATERIAL.test(heading) || SUMMARY.test(heading)) continue
    const amount = block.map(lastAmount).filter((a): a is Cents => a !== null).at(-1)
    if (amount !== undefined && amount > 0) positions.push({ text: heading.replace(/\s{2,}/g, ' ').trim(), netCents: amount })
  }
  return positions
}

const TOTAL_WITH_VAT = /(?:gesamt-?betrag|rechnungsbetrag|endsumme|gesamtsumme)\b.*\binkl/i
const TOTAL = /gesamt-?betrag|rechnungsbetrag|endsumme|gesamtsumme/i
const NET = /netto-?summe|nettosumme|gesamt\s*netto|summe\s*netto|\(netto\)/i

// Only combine two distinct gross lines. An inclusive summary could already include travel.
// A PDF table may put the amount on the next nonempty line.
function separateGrossCosts(text: string): GrossCosts | null {
  if (/rabatt|nachlass|davon\s+(?:anfahrt|fahrtkosten)|lohnanteil/i.test(text)) return null
  const lines = text.split('\n').map((line) => line.trim().replace(/\s+/g, ' ')).filter(Boolean)
  const costs = new Map<string, Cents>()
  for (const [index, line] of lines.entries()) {
    const label = /^(Arbeitslohn|Anfahrt|Fahrtkosten|Material) (?:inkl\.? MwSt\.?|brutto):?(?: |$)/i.exec(line)
    if (!label) continue
    const type = label[1]!.toLowerCase()
    const kind = type === 'arbeitslohn' ? 'labour' : type === 'material' ? 'material' : 'travel'
    if (costs.has(kind)) return null
    const value = line.slice(label[0].length) || lines[index + 1] || ''
    const amount = /^(\d{1,9}|\d{1,3}(?:\.\d{3}){1,2}),(\d{2})(?: ?(?:EUR|€))?$/i.exec(value)
    if (!amount) return null
    costs.set(kind, cents(amount[1] + ',' + amount[2]))
  }
  const labour = costs.get('labour')
  const travel = costs.get('travel')
  return labour !== undefined && travel !== undefined ? { labour, travel, material: costs.get('material') ?? null } : null
}

function statedLabour(text: string): Cents | null {
  const flat = text.replace(/\s+/g, ' ')
  // OCR may drop the decimal comma („1.234 56 €“).
  const amount = String.raw`(?<![\d.,'’])((?:\d{1,3}(?:\.\d{3}){1,3}|\d{1,12})[,\s]\d{2})(?!\d)`
  const before = new RegExp(`${amount}\\s*€?\\s*(?:inkl\\.?[^€]{0,30}?)?\\s*(?:lohnkosten|lohnanteil|arbeitskosten|arbeitslohn)`, 'i').exec(flat)
  const after = new RegExp(`(?:lohnkosten|lohnanteil|arbeitskosten|arbeitslohn)[^\\d]{0,40}${amount}`, 'i').exec(flat)
  const hit = before ?? after
  return hit?.[1] ? cents(hit[1].replace(/\s(\d{2})$/, ',$1')) : null
}

// Terms offering instalments or a discount are not evidence of a payment.
function hasSettlement(line: string): boolean {
  if (/\b(?:abschlags|anzahlungs|teilzahlungs|vorauszahlungs|schluss|end)[ -]?rechnung\b/i.test(line)) return true
  const payments = /\b(?:abschl(?:ag(?:s?zahlung(?:en)?)?|äge)|akonto(?:zahlung(?:en)?)?|(?:an|teil|voraus)zahlung(?:en)?)\b/gi
  let hasAmount: boolean | undefined
  for (const payment of line.matchAll(payments)) {
    // Limit negation to this payment. „kein Skonto“ or „ohne Abzug“ in
    // another clause says nothing about an advance already credited.
    const before = line.slice(Math.max(0, payment.index - 50), payment.index)
    // Normalize spacing once so an omitted currency cannot leave two
    // adjacent whitespace repetitions competing for the same characters.
    const start = payment.index + payment[0].length
    const after = line.slice(start, start + 85).trimStart().replace(/\s+/g, ' ')
    if (/\b(?:ohne|kein(?:e|en|er)?|nicht|optionale[nr]?)(?:\s+eine[nr]?)?\s*$/i.test(before)) continue
    if (/^(?:(?:wurden?|ist|sind|war|bisher|noch) ){0,3}(?:nicht|keine?) (?:geleistet|erhalten|verrechnet|bezahlt|gezahlt|erforderlich|vereinbart)\b/i.test(after)) continue
    if (/^(?:von )?(?:[\d.,]+ ?(?:(?:EUR|€) ?)?)?(?:ist )?(?:nach Absprache )?(?:möglich|optional)\b/i.test(after)) continue
    hasAmount ??= lastAmount(line) !== null
    if (hasAmount || /\b(?:abzüglich|abzgl|geleistete[nr]?)\b/i.test(before) || /\b(?:geleistet|erhalten|verrechnet|bezahlt|gezahlt)\b/i.test(after)) return true
  }
  return false
}

export function parseCraftsmanInvoice(text: string): CraftsmanInvoiceRead {
  const lines = (text ?? '').split(/\r?\n/)
  // A sentence about the labour share („Rechnungsbetrag von … sind … Lohnkosten“) is no total line.
  const { total, vatRate } = invoiceTotals(lines)

  const labourPositions = labourBlocks(lines)

  const grossCosts = separateGrossCosts(text ?? '')
  const stated = grossCosts ? asCents(grossCosts.labour + grossCosts.travel) : statedLabour(text ?? '')
  // A discount on the whole invoice („abzgl. 2,00 % Rabatt“) lowers the labour as well.
  const discount = /(\d{1,2}(?:[,.]\d{1,2})?)\s*%\s*(?:rabatt|nachlass)/i.exec(text ?? '')?.[1] ?? /(?:rabatt|nachlass)[^%\n]{0,20}?(\d{1,2}(?:[,.]\d{1,2})?)\s*%/i.exec(text ?? '')?.[1]
  const [whole, fraction = ''] = (discount ?? '0').split(/[.,]/)
  const discountPoints = Number(whole) * FULL_PERCENT + Number(fraction.padEnd(2, '0'))
  const net = asCents(labourPositions.reduce((sum, p) => sum + p.netCents, 0))
  const vatPercent = Math.round((vatRate ?? 0.19) * FULL_PERCENT)
  // Apply both factors before rounding once to the cent. A printed gross amount takes priority.
  const fromPositions = labourPositions.length === 0 ? null
    : scaleCents(net, (BASIS_POINTS_PER_UNIT - discountPoints) * (FULL_PERCENT + vatPercent), BASIS_POINTS_PER_UNIT * FULL_PERCENT)
  const labourCents = stated ?? fromPositions
  const dateYear = /(?:vom|datum)\s*(?::\s*)?\d{1,2}\.\d{1,2}\.(20\d{2})/i.exec(text ?? '')?.[1] ?? /\b\d{2}\.\d{2}\.(20\d{2})\b/.exec(text ?? '')?.[1]
  return {
    labourCents,
    grossCosts,
    settlement: lines.some(hasSettlement),
    invoiceTotalCents: total,
    source: stated !== null ? 'stated' : fromPositions !== null ? 'positions' : null,
    vatRate,
    labourPositions,
    taxYear: dateYear ? Number(dateYear) : null,
    subsidyHint: /\bBAFA\b|\bKfW\b|förder|gefördert|zuschuss/i.test(text ?? ''),
    notAnInvoice: /auftragsbest|\bangebot\b|kostenvoranschlag/i.test(text ?? '') && !/\brechnung\b/i.test(text ?? ''),
  }
}

/** A craftsman's invoice: labour stated, or a labour position with an amount and an invoice total. */
export function looksLikeCraftsmanInvoice(text: string): boolean {
  if (!text || !/\d/.test(text)) return false
  const read = parseCraftsmanInvoice(text)
  return read.labourCents !== null && read.invoiceTotalCents !== null
}

function invoiceTotals(lines: string[]) {
  const totals = lines.filter((l) => !/lohn|arbeitskosten/i.test(l))
  const totalLine = totals.filter((l) => TOTAL_WITH_VAT.test(l)).at(-1) ?? totals.filter((l) => TOTAL.test(l) && !NET.test(l)).at(-1)
  const total = totalLine ? lastAmount(totalLine) : null
  const netLine = lines.filter((l) => NET.test(l)).at(-1) ?? (lines.some((l) => TOTAL_WITH_VAT.test(l)) ? lines.find((l) => TOTAL.test(l) && !TOTAL_WITH_VAT.test(l)) : undefined)
  const net = netLine ? lastAmount(netLine) : null
  const printedRate = /(\d{1,2})[,.]00\s*%/.exec(lines.filter((l) => /ust|mwst|mehrwert/i.test(l) && !/\b0[,.]00\s*%/.test(l)).join(' '))
  const vatRate =
    total !== null && net !== null && net > 0
      ? scaleCents(asCents(Math.max(0, total - net)), FULL_PERCENT, net) / FULL_PERCENT
      : printedRate?.[1]
        ? Number(printedRate[1]) / FULL_PERCENT
        : null
  return { total, vatRate }
}
