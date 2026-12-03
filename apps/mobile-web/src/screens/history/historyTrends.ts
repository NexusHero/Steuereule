import type { TFunction } from 'i18next'
import type { CoupleAdvantagePointDto, RealValueDto, YearTrendsDto } from '@steuereule/api-client'
import { formatEuro } from '@steuereule/core'
import { chartOfColumns, type ChartColumn, type ChartModel } from './historyChartModel'
import { germanDate, joinList, percent, rangeText, signedEuro, signedPercent, signedPoints, signedRangeText } from './historyFormat'

/**
 * The insights across the years (ADR-0120) in words, pure so every state is tested without a screen. Each
 * one is a line (`title`) with its derivation (`rows`, `notes`) that opens on a tap, as the Bescheid comparison
 * does. Nothing is made up here: a value the API does not send is no line, never a zero, and a range stays a
 * range (ADR-0098 §3).
 */
export interface InsightRow {
  readonly label: string
  readonly value: string
  readonly sum?: boolean
}

export interface Insight {
  readonly title: string
  readonly rows: readonly InsightRow[]
  readonly notes: readonly string[]
}


const round = Math.round

const STEP_KEYS = ['start', 'tariff', 'income', 'deductions'] as const

/** A tenth of a percentage point is what the split shows; a part below that is no part. */
const isZeroPart = (n: number) => round(n * 10) === 0

/** 1. „Warum?“ at the Steuerquote of a Bescheid year: tariff, income, deductions, other, in the fixed order. */
export function taxRateWhy(trends: YearTrendsDto, year: number, tr: TFunction): Insight | null {
  const split = trends.taxRate.find((x) => x.year === year)?.split
  if (split === undefined) return null
  if (split.kind === 'none') {
    // Only the change of the Veranlagungsart is worth a word: the user would otherwise wonder where the split is.
    return split.reason === 'veranlagungsart-gewechselt' ? { title: tr('verlauf.einblick.warum.gewechselt', { jahr: year }), rows: [], notes: [] } : null
  }
  const { parts, rateFrom, rateTo, change, fromYear, toYear } = split
  if (parts === undefined || rateFrom === undefined || rateTo === undefined || change === undefined || fromYear === undefined || toYear === undefined) return null
  const rows: InsightRow[] = [
    { label: tr('verlauf.einblick.warum.tarif'), value: signedPoints(parts.tariff) },
    { label: tr('verlauf.einblick.warum.einkommen'), value: signedPoints(parts.income) },
    { label: tr('verlauf.einblick.warum.abzuege'), value: signedPoints(parts.deductions) },
  ]
  const notes: string[] = [tr('verlauf.einblick.warum.reihenfolge', { jahr: toYear, vorjahr: fromYear })]
  if (!isZeroPart(parts.other)) {
    rows.push({ label: tr('verlauf.einblick.warum.sonstiges'), value: signedPoints(parts.other) })
    notes.push(tr('verlauf.einblick.warum.sonstigesHinweis'))
  }
  rows.push({ label: tr('verlauf.einblick.warum.summe'), value: signedPoints(change), sum: true })
  if (split.steps !== undefined && split.steps.length > 0) {
    const way = split.steps.filter((s) => STEP_KEYS.includes(s.step)).map((s) => `${tr(`verlauf.einblick.warum.schritt.${s.step}`)} ${percent(s.rate)}`)
    notes.push(tr('verlauf.einblick.warum.rechenweg', { weg: way.join(' → ') }))
  }
  return { title: tr('verlauf.einblick.warum.titel', { von: percent(rateFrom), vorjahr: fromYear, bis: percent(rateTo), jahr: toYear }), rows, notes }
}

/** A figure in the prices of the reference year: exact from a Bescheid, a range for an estimate, null when the API gives neither. */
export function realText(value: RealValueDto, tr: TFunction): string | null {
  if (value.tier === 'bescheid') return typeof value.value === 'number' ? formatEuro(round(value.value)) : null
  if (value.range === undefined) return null
  return tr('verlauf.einblick.real.schaetzung', { wert: rangeText(value.range.from, value.range.to) })
}

/** 2. Gross and net in the prices of the newest year with a final index, and the cold progression between two Bescheid years. */
export function realFigures(trends: YearTrendsDto, year: number, tr: TFunction): Insight | null {
  const real = trends.real
  const ofYear = real?.years.find((y) => y.year === year)
  // The newest year is already in its own prices: saying so again would only repeat the figure.
  const shown: string[] = []
  if (real !== null && ofYear !== undefined && year !== real.referenceYear) {
    const gross = ofYear.brutto === null ? null : realText(ofYear.brutto, tr)
    const net = ofYear.netto === null ? null : realText(ofYear.netto, tr)
    if (gross !== null) shown.push(tr('verlauf.einblick.real.brutto', { wert: gross }))
    if (net !== null) shown.push(tr('verlauf.einblick.real.netto', { wert: net }))
  }
  const cold = trends.coldProgression.find((c) => c.year === year)?.result
  const coldRows =
    cold !== undefined && cold.kind === 'computed' && cold.priceChange !== undefined && cold.taxAtNewTariff !== undefined && cold.taxRaised !== undefined && cold.amount !== undefined
      ? { priceChange: cold.priceChange, taxAtNewTariff: cold.taxAtNewTariff, taxRaised: cold.taxRaised, amount: cold.amount }
      : null
  if (shown.length === 0 && coldRows === null) return null

  const rows: InsightRow[] = []
  const notes: string[] = []
  if (shown.length > 0 && real !== null) notes.push(tr('verlauf.einblick.real.quelle', { quelle: real.source, datenjahr: real.dataYear, jahr: real.referenceYear }))
  if (coldRows !== null) {
    rows.push({ label: tr('verlauf.einblick.kalt.preise', { vorjahr: year - 1 }), value: signedPercent(coldRows.priceChange) })
    rows.push({ label: tr('verlauf.einblick.kalt.steuerNeu', { jahr: year }), value: formatEuro(round(coldRows.taxAtNewTariff)) })
    rows.push({ label: tr('verlauf.einblick.kalt.steuerAlt'), value: formatEuro(round(coldRows.taxRaised)) })
    rows.push({ label: tr('verlauf.einblick.kalt.betrag'), value: signedEuro(coldRows.amount), sum: true })
    notes.push(tr('verlauf.einblick.kalt.erklaerung'))
  }
  const title =
    shown.length > 0 && real !== null
      ? tr('verlauf.einblick.real.titel', { jahr: real.referenceYear, werte: shown.join(' · ') })
      : tr('verlauf.einblick.kalt.titel', { vorjahr: year - 1, jahr: year, betrag: signedEuro(coldRows!.amount) })
  return { title, rows, notes }
}

export interface PersonInsight {
  readonly person: 'A' | 'B'
  readonly insight: Insight
}

/** 6. „Im Schnitt deiner Lohnklasse“ at the work expenses: only for a person the API sent a hint for (below the class average). */
export function statisticsLines(trends: YearTrendsDto, year: number, people: readonly ('A' | 'B')[], twoPeople: boolean, tr: TFunction): PersonInsight[] {
  const stat = trends.statistics.find((s) => s.year === year)
  if (stat === undefined) return []
  return stat.hints
    .filter((h) => people.includes(h.person))
    .map((h) => {
      const line = tr('verlauf.einblick.statistik.zeile', { betrag: formatEuro(round(h.average)), jahr: stat.dataYear })
      const klasse =
        h.class.upperBoundEur === null
          ? tr('verlauf.einblick.statistik.klasseOffen', { von: formatEuro(h.class.lowerBoundEur) })
          : tr('verlauf.einblick.statistik.klasse', { von: formatEuro(h.class.lowerBoundEur), bis: formatEuro(h.class.upperBoundEur) })
      return {
        person: h.person,
        insight: {
          title: twoPeople ? tr('verlauf.einblick.statistik.person', { person: tr(`verlauf.person.${h.person}`), zeile: line }) : line,
          rows: [
            { label: tr('verlauf.einblick.statistik.lohnklasse'), value: klasse },
            { label: tr('verlauf.einblick.statistik.deine'), value: formatEuro(round(h.workExpenses)) },
            { label: tr('verlauf.einblick.statistik.schnitt'), value: formatEuro(round(h.average)), sum: true },
          ],
          notes: [tr('verlauf.einblick.statistik.quelle', { quelle: stat.source, datenjahr: stat.dataYear }), tr('verlauf.einblick.statistik.hinweis')],
        },
      }
    })
}

export interface PositionInsight {
  readonly position: string
  readonly insight: Insight
}

/** 5. A position of the open year that the tax office often asks about: the note, and value, median and years on a tap. */
export function unusualLines(trends: YearTrendsDto, year: number, label: (position: string) => string, tr: TFunction): PositionInsight[] {
  const found = trends.unusualPositions.find((u) => u.year === year)
  if (found === undefined) return []
  return found.positions.map((p) => ({
    position: p.position,
    insight: {
      title: tr('verlauf.einblick.auffaellig.zeile', { position: label(p.position) }),
      rows: [
        { label: tr('verlauf.einblick.auffaellig.wert', { jahr: year }), value: formatEuro(round(p.value)) },
        { label: tr('verlauf.einblick.auffaellig.median', { jahre: joinList(p.basedOnYears.map(String), tr) }), value: formatEuro(round(p.median)) },
      ],
      notes: [tr('verlauf.einblick.auffaellig.hinweis')],
    },
  }))
}

export interface RefundWaitLine {
  readonly year: number
  readonly insight: Insight
  /** The line on the Freibetrag (§ 39a EStG), when work expenses made up most of the refund. */
  readonly allowance: string | null
}

/** 4. How long the refund of a year lay with the tax office, newest year first; the hint on the Freibetrag where the API suggests it. */
export function refundWaitLines(trends: YearTrendsDto, tr: TFunction): RefundWaitLine[] {
  return [...trends.refundWaits]
    .sort((a, b) => b.year - a.year)
    .map(({ year, wait, allowanceHint }) => ({
      year,
      insight: {
        title: wait.months < 1 ? tr('verlauf.einblick.wartezeit.unterMonat', { jahr: year }) : tr('verlauf.einblick.wartezeit.zeile', { jahr: year, count: wait.months }),
        rows: [
          { label: tr('verlauf.einblick.wartezeit.von'), value: germanDate(wait.from) },
          { label: tr('verlauf.einblick.wartezeit.bis'), value: germanDate(wait.to) },
        ],
        notes: [tr('verlauf.einblick.wartezeit.herleitung')],
      },
      allowance: allowanceHint?.suggestAllowance === true ? tr('verlauf.einblick.wartezeit.freibetrag', { excess: formatEuro(round(allowanceHint.excess)), saved: formatEuro(round(allowanceHint.taxSaved)) }) : null,
    }))
}

/** The owl's effect as the range it was estimated in; a range whose ends are equal is one amount, never a midpoint. */
function owlAmount(sum: { readonly from: number; readonly to: number }, tr: TFunction): string {
  const lo = Math.min(sum.from, sum.to)
  const hi = Math.max(sum.from, sum.to)
  return round(lo) === round(hi) ? signedEuro(lo) : tr('verlauf.einblick.bilanz.etwaSpanne', { von: signedEuro(lo), bis: signedEuro(hi) })
}

export interface BalanceModel {
  readonly lines: readonly InsightRow[]
  /** The owl's effect „seit <Tag>“, labelled as the estimate of the confirmation; null before the first confirmed draft. */
  readonly owl: string | null
  readonly derivation: Insight
}

/** 7. The balance over all years: exact by Bescheid, estimates apart as a range, refunds, back payments. A sum without a year is no line. */
export function balanceModel(trends: YearTrendsDto, tr: TFunction): BalanceModel | null {
  const b = trends.balance
  const lines: InsightRow[] = []
  const notes: string[] = []
  const years = (was: string, ys: readonly number[]) => notes.push(tr('verlauf.einblick.bilanz.jahre', { was, jahre: joinList(ys.map(String), tr) }))
  if (b.incomeTaxAssessed.years.length > 0) {
    lines.push({ label: tr('verlauf.einblick.bilanz.festgesetzt'), value: formatEuro(round(b.incomeTaxAssessed.sum)) })
    years(tr('verlauf.einblick.bilanz.festgesetzt'), b.incomeTaxAssessed.years)
  }
  if (b.incomeTaxEstimated !== null) {
    lines.push({ label: tr('verlauf.einblick.bilanz.geschaetzt'), value: tr('verlauf.einblick.bilanz.spanne', { wert: rangeText(b.incomeTaxEstimated.range.from, b.incomeTaxEstimated.range.to) }) })
    years(tr('verlauf.einblick.bilanz.geschaetzt'), b.incomeTaxEstimated.years)
  }
  if (b.refundsReceived.years.length > 0) {
    lines.push({ label: tr('verlauf.einblick.bilanz.erstattungen'), value: formatEuro(round(b.refundsReceived.sum)) })
    years(tr('verlauf.einblick.bilanz.erstattungen'), b.refundsReceived.years)
  }
  if (b.backPayments.years.length > 0) {
    lines.push({ label: tr('verlauf.einblick.bilanz.nachzahlungen'), value: formatEuro(round(b.backPayments.sum)) })
    years(tr('verlauf.einblick.bilanz.nachzahlungen'), b.backPayments.years)
  }
  if (b.yearsWithoutFigures.length > 0) notes.push(tr('verlauf.einblick.bilanz.ohneZahlen', { jahre: joinList(b.yearsWithoutFigures.map(String), tr) }))
  notes.push(tr('verlauf.einblick.bilanz.regel'))
  const owl = b.owl === null ? null : tr('verlauf.einblick.bilanz.eule', { datum: germanDate(b.owl.since), betrag: owlAmount(b.owl.sum, tr), count: b.owl.count })
  if (b.owl !== null) notes.push(tr('verlauf.einblick.bilanz.euleHinweis'))
  if (lines.length === 0 && owl === null) return null
  return { lines, owl, derivation: { title: tr('verlauf.einblick.bilanz.wieGerechnet'), rows: [], notes } }
}

export interface PensionModel {
  readonly year: number
  readonly person: 'A' | 'B' | null
  readonly main: Insight
  /** What 1.000 € more would bring as a range; only for a year that is still open. */
  readonly whatIf: Insight | null
}

export interface PensionYear {
  /** One entry per return of the year: the joint one, or one per person for two single returns. */
  readonly rooms: readonly PensionModel[]
  /** A person whose contributions are unknown: one honest line instead of a room (it would be overstated), never a zero. */
  readonly unavailable: readonly { readonly person: 'A' | 'B' | null; readonly text: string }[]
}

/** 8. The room under the cap of § 10 Abs. 3 EStG for the basic provisions of a year, and for an open year what 1.000 € more would bring. */
export function pensionModel(trends: YearTrendsDto, year: number, tr: TFunction): PensionYear | null {
  const rooms = trends.pensionRoom.filter((p) => p.year === year).map((room): PensionModel => {
    const cap = formatEuro(round(room.cap))
    // An entry of 0 € may be nothing entered: say so instead of „0 € von …“.
    const line =
      room.room <= 0
        ? tr('verlauf.einblick.rente.voll', { hoechst: cap })
        : room.entered <= 0
          ? tr('verlauf.einblick.rente.nochNichts', { hoechst: cap })
          : tr('verlauf.einblick.rente.zeile', { eingetragen: formatEuro(round(room.entered)), hoechst: cap, frei: formatEuro(round(room.room)) })
    const main: Insight = {
      title: room.person === null ? line : tr('verlauf.einblick.rente.person', { person: tr(`verlauf.person.${room.person}`), zeile: line }),
      rows: [
        { label: tr('verlauf.einblick.rente.hoechst', { jahr: year }), value: cap },
        { label: tr('verlauf.einblick.rente.eingetragen'), value: formatEuro(round(room.entered)) },
        { label: tr('verlauf.einblick.rente.frei'), value: formatEuro(round(Math.max(0, room.room))), sum: true },
      ],
      notes: [tr('verlauf.einblick.rente.herleitung')],
    }
    const w = room.open ? room.whatIf : null
    const whatIf: Insight | null =
      w === null
        ? null
        : {
            title: tr('verlauf.einblick.rente.mehr', { betrag: formatEuro(round(w.extraEur)), spanne: rangeText(w.saving.from, w.saving.to) }),
            rows: [],
            notes: [tr('verlauf.einblick.rente.mehrHerleitung')],
          }
    return { year, person: room.person, main, whatIf }
  })
  const unavailable = trends.pensionRoomUnavailable
    .filter((u) => u.year === year)
    .map((u) => ({ person: u.person, text: u.person === null ? tr('verlauf.einblick.rente.fehltOhneName') : tr('verlauf.einblick.rente.fehlt', { person: tr(`verlauf.person.${u.person}`) }) }))
  return rooms.length === 0 && unavailable.length === 0 ? null : { rooms, unavailable }
}

/** The advantage of a point as text: signed euros, a range as a range, and „etwa“ where the Bescheid was split by the app. */
export function coupleAdvantageText(p: CoupleAdvantagePointDto, tr: TFunction): string | null {
  const a = p.advantage
  let text: string
  if (a.kind === 'exact' && typeof a.value === 'number') text = signedEuro(a.value)
  else if (a.kind === 'range' && a.range !== undefined) text = signedRangeText(a.range.from, a.range.to)
  else return null
  return p.approximate ? tr('verlauf.einblick.paare.etwa', { wert: text }) : text
}

/** 3. The couple's advantage per year as columns of a chart: exact as a bar, a range as a band, a year without a computation as a gap. */
export function coupleChart(trends: YearTrendsDto, tr: TFunction): ChartModel | null {
  const { points, unavailable } = trends.couples
  const columns: ChartColumn[] = [
    ...points.flatMap((p): ChartColumn[] => {
      const label = coupleAdvantageText(p, tr)
      if (label === null) return [{ year: p.year, kind: 'gap', reason: 'offen' }]
      const a = p.advantage
      if (a.kind === 'range' && a.range !== undefined) return [{ year: p.year, kind: 'range', from: Math.min(a.range.from, a.range.to), to: Math.max(a.range.from, a.range.to), label }]
      return [{ year: p.year, kind: 'refund', value: a.value ?? 0, declared: null, label, cutLabel: null }]
    }),
    // A missing tariff says nothing to the user (the year page keeps quiet, too); missing answers are a gap.
    ...unavailable.filter((u) => u.reason === 'unvollstaendig').map((u): ChartColumn => ({ year: u.year, kind: 'gap', reason: 'offen' })),
  ].sort((a, b) => a.year - b.year)
  return columns.length === 0 ? null : chartOfColumns(columns)
}

/** The numbers behind the couple chart: year, how it was filed, the advantage, which way is cheaper. */
export function coupleTable(trends: YearTrendsDto, tr: TFunction): { readonly heads: readonly string[]; readonly rows: readonly (readonly string[])[] } {
  const rows = [...trends.couples.points]
    .sort((a, b) => a.year - b.year)
    .map((p) => [String(p.year), tr(`verlauf.einblick.paare.veranlagt.${p.filedAs}`), coupleAdvantageText(p, tr) ?? tr('verlauf.nochOffenKurz'), tr(`verlauf.einblick.paare.besser.${p.better}`)])
  return { heads: [tr('verlauf.tabelle.jahr'), tr('verlauf.einblick.paare.veranlagtKopf'), tr('verlauf.einblick.paare.vorteilKopf'), tr('verlauf.einblick.paare.besserKopf')], rows }
}
