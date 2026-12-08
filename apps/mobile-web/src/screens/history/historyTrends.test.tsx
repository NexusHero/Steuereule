// ADR-0120 — the insights across the years in words, against the wire shape of `trends`: what each shows in each state.
// An exact figure stays exact and an estimate a range (ADR-0098 §3); a value the API does not send is no line, never a zero.
import { describe, expect, it } from 'vitest'
import { createAppI18n } from '../../i18n/app-i18n'
import { HISTORY_NO_TRENDS, TRENDS, type TrendsFixture } from '../../../test/test-history-trends-fixture'
import { balanceModel, coupleChart, coupleTable, pensionModel, realFigures, refundWaitLines, statisticsLines, taxRateWhy, unusualLines } from './historyTrends'

const tr = createAppI18n('de').t
const en = createAppI18n('en').t
const plain = (s: string) => s.replace(/ /g, ' ')
const none = HISTORY_NO_TRENDS.trends
const only = (patch: Partial<TrendsFixture>): TrendsFixture => ({ ...none, ...patch })

describe('why the tax rate moved', () => {
  it('lists tariff, income, deductions and other in the fixed order, with signs, and says how it was reached', () => {
    const w = taxRateWhy(TRENDS, 2024, tr)!
    expect(plain(w.title)).toBe('Warum? Von 13,8 % (2023) auf 13,0 % (2024)')
    expect(w.rows.map((r) => [r.label, plain(r.value)])).toEqual([
      ['Tarif', '−0,4 Pp.'],
      ['Einkommen', '+0,3 Pp.'],
      ['Abzüge', '−0,6 Pp.'],
      ['Sonstiges', '−0,1 Pp.'],
      ['Änderung der Steuerquote', '−0,8 Pp.'],
    ])
    expect(w.notes[0]).toContain('erst der Tarif 2024 auf das Einkommen von 2023, dann das neue Einkommen, dann die neuen Abzüge')
    expect(plain(w.notes.at(-1)!)).toBe('Rechenweg (Steuerquote nach dem Tarif): Vorjahr 13,8 % → Tarif 13,4 % → Einkommen 13,7 % → Abzüge 13,1 %.')
  })

  it('leaves „Sonstiges“ out where the tariff explains everything', () => {
    const split = TRENDS.taxRate[1]!.split
    const w = taxRateWhy(only({ taxRate: [{ year: 2024, split: { ...split, parts: { tariff: -0.4, income: 0.3, deductions: -0.7, other: 0 } } }] }), 2024, tr)!
    expect(w.rows.map((r) => r.label)).not.toContain('Sonstiges')
  })

  it('says only for a changed filing type why there is no split, and nothing for the other reasons or an unknown year', () => {
    expect(taxRateWhy(TRENDS, 2023, tr)).toEqual({ title: '2023: Die Veranlagungsart hat gewechselt, deshalb gibt es keine Aufteilung der Steuerquote.', rows: [], notes: [] })
    expect(taxRateWhy(only({ taxRate: [{ year: 2022, split: { kind: 'none', reason: 'kein-vorjahr' } }] }), 2022, tr)).toBeNull()
    expect(taxRateWhy(TRENDS, 2021, tr)).toBeNull()
    expect(taxRateWhy(none, 2024, tr)).toBeNull()
  })

  it('shows nothing for a split the API sent without its parts', () => {
    expect(taxRateWhy(only({ taxRate: [{ year: 2024, split: { kind: 'split', fromYear: 2023, toYear: 2024 } }] }), 2024, tr)).toBeNull()
  })

  it('speaks English as well', () => {
    expect(plain(taxRateWhy(TRENDS, 2024, en)!.title)).toBe('Why? From 13,8 % (2023) to 13,0 % (2024)')
  })
})

describe('real figures and the cold progression', () => {
  it('shows gross and net in the prices of the reference year with the source, and the cold progression in euros in the derivation', () => {
    const r = realFigures(TRENDS, 2024, tr)!
    expect(plain(r.title)).toBe('In Preisen von 2025: Brutto 98.600 € · Netto 74.100 €')
    expect(r.notes[0]).toContain('Quelle: Statistisches Bundesamt, Tabelle 61111-0001 (Verbraucherpreisindex), Jahresdurchschnitt 2025')
    expect(r.rows.map((x) => [x.label, plain(x.value)])).toEqual([
      ['Preise gegenüber 2023', '+2,2 %'],
      ['Steuer auf das alte Einkommen, um die Preise erhöht, im Tarif 2024', '12.480 €'],
      ['Alte Steuer, um die Preise erhöht', '12.290 €'],
      ['Kalte Progression', '+190 €'],
    ])
  })

  it('keeps an estimate a range, labelled, and leaves out a figure without a value', () => {
    const estimate = only({ real: { ...TRENDS.real!, years: [{ year: 2024, brutto: { tier: 'schaetzung', range: { from: 99000, to: 101000 }, referenceYear: 2025 }, netto: null, nettoA: null, nettoB: null }] } })
    const r = realFigures(estimate, 2024, tr)
    expect(plain(r!.title)).toContain('Brutto 99.000–101.000 € (Schätzung)')
    expect(plain(r!.title)).toContain('(Schätzung)')
    expect(r!.title).not.toContain('Netto')
    expect(r!.rows).toEqual([])
  })

  it('shows nothing for the reference year itself, a year without an index, or one without a cold progression', () => {
    expect(realFigures(only({ real: { ...TRENDS.real!, referenceYear: 2024 } }), 2024, tr)).toBeNull()
    expect(realFigures(TRENDS, 2026, tr)).toBeNull()
    expect(realFigures(TRENDS, 2023, tr)).toBeNull()
    expect(realFigures(none, 2024, tr)).toBeNull()
  })

  it('shows the cold progression alone, where there is no real figure', () => {
    const r = realFigures(only({ coldProgression: TRENDS.coldProgression }), 2024, tr)!
    expect(plain(r.title)).toBe('Kalte Progression 2023 → 2024: +190 €')
    expect(r.notes).toHaveLength(1)
  })
})

describe('statistics of the wage class', () => {
  it('names the average, its year and the source, only for a person with a hint', () => {
    const lines = statisticsLines(TRENDS, 2025, ['A', 'B'], false, tr)
    expect(lines).toHaveLength(1)
    expect(plain(lines[0]!.insight.title)).toBe('Im Schnitt deiner Lohnklasse: 1.480 € (Destatis, 2022)')
    expect(lines[0]!.insight.rows.map((r) => [r.label, plain(r.value)])).toEqual([
      ['Deine Lohnklasse (Brutto)', '50.000 € bis 60.000 €'],
      ['Deine Werbungskosten', '1.230 €'],
      ['Durchschnitt der Lohnklasse', '1.480 €'],
    ])
    expect(lines[0]!.insight.notes[0]).toContain('Destatis 73111-08')
    expect(lines[0]!.insight.notes[1]).toContain('keine Daten anderer Nutzer')
  })

  it('names the person in a household, and says „ab“ for the open top class', () => {
    const open = only({ statistics: [{ ...TRENDS.statistics[0]!, hints: [{ ...TRENDS.statistics[0]!.hints[0]!, class: { lowerBoundEur: 100000, upperBoundEur: null } }] }] })
    const line = statisticsLines(open, 2025, ['A'], true, tr)[0]!.insight
    expect(line.title.startsWith('Person A: Im Schnitt deiner Lohnklasse')).toBe(true)
    expect(plain(line.rows[0]!.value)).toBe('ab 100.000 €')
  })

  it('shows nothing for the other person, another year or without a hint', () => {
    expect(statisticsLines(TRENDS, 2025, ['B'], true, tr)).toEqual([])
    expect(statisticsLines(TRENDS, 2024, ['A'], false, tr)).toEqual([])
    expect(statisticsLines(none, 2025, ['A'], false, tr)).toEqual([])
  })
})

describe('unusual positions', () => {
  it('says the tax office often asks, and gives value, median and years on a tap, without judging', () => {
    const lines = unusualLines(TRENDS, 2026, (p) => (p === 'arbeitsmittelA' ? 'Arbeitsmittel' : p), tr)
    expect(lines).toHaveLength(1)
    expect(lines[0]!.insight.title).toBe('Arbeitsmittel: Das Finanzamt fragt hier oft nach – Belege bereithalten')
    expect(lines[0]!.insight.rows.map((r) => [r.label, plain(r.value)])).toEqual([
      ['Dein Wert 2026', '2.600 €'],
      ['Median deiner Jahre 2025, 2024 und 2023', '1.000 €'],
    ])
    expect(lines[0]!.insight.notes[0]).toContain('Wir bewerten den Betrag nicht')
  })

  it('shows nothing for a year without one', () => {
    expect(unusualLines(TRENDS, 2025, (p) => p, tr)).toEqual([])
    expect(unusualLines(none, 2026, (p) => p, tr)).toEqual([])
  })
})

describe('the refund waiting at the tax office', () => {
  const lines = refundWaitLines(TRENDS, tr)

  it('counts the months, newest year first, with the dates it was counted between', () => {
    expect(lines.map((l) => l.insight.title)).toEqual(['2024: 11 Monate', '2023: 14 Monate', '2022: weniger als ein Monat'])
    expect(lines[0]!.insight.rows.map((r) => [r.label, r.value])).toEqual([
      ['Gerechnet ab', '01.07.2024'],
      ['Bis zum Bescheid am', '02.06.2025'],
    ])
    expect(lines[0]!.insight.notes[0]).toContain('Mitte des Steuerjahres')
  })

  it('points to the Freibetrag only where the API suggests it', () => {
    expect(plain(lines[0]!.allowance!)).toContain('2.400 €')
    expect(plain(lines[0]!.allowance!)).toContain('(§ 39a EStG)')
    expect(lines[1]!.allowance).toBeNull()
    expect(lines[2]!.allowance).toBeNull()
  })

  it('has no line without a wait', () => {
    expect(refundWaitLines(none, tr)).toEqual([])
  })

  it('uses the singular for one month', () => {
    const one = refundWaitLines(only({ refundWaits: [{ year: 2022, wait: { year: 2022, months: 1, from: '2022-07-01', to: '2022-08-10' }, allowanceHint: null }] }), tr)
    expect(one[0]!.insight.title).toBe('2022: 1 Monat')
  })
})

describe('the balance', () => {
  it('keeps the exact sum by Bescheid and the estimate apart, and labels the owl’s effect as the estimate of the confirmation', () => {
    const b = balanceModel(TRENDS, tr)!
    expect(b.lines.map((l) => [l.label, plain(l.value)])).toEqual([
      ['Einkommensteuer laut Bescheid', '36.069 €'],
      ['Einkommensteuer, geschätzt (Jahre ohne Bescheid)', '12.870–13.000 € (Schätzung)'],
      ['Erstattungen erhalten', '1.412 €'],
    ])
    expect(plain(b.owl!)).toBe('Seit 05.10.2026: etwa +250 € bis +390 € durch 2 bestätigte Vorschläge der Eule, geschätzt zum Zeitpunkt der Bestätigung.')
    expect(b.derivation.notes.join(' ')).toContain('Jahre 2022, 2023 und 2024')
    expect(b.derivation.notes.join(' ')).toContain('Ohne Zahlen: 2026.')
    expect(b.derivation.notes.join(' ')).toContain('nie dazugerechnet')
  })

  it('has no owl line before the first confirmed draft, and no line for a sum without a year', () => {
    const b = balanceModel(only({ balance: { ...TRENDS.balance, owl: null } }), tr)!
    expect(b.owl).toBeNull()
    expect(b.lines.map((l) => l.label)).not.toContain('Nachzahlungen')
    expect(b.derivation.notes.join(' ')).not.toContain('Wirkung der Eule')
  })

  it('says „einen bestätigten Vorschlag“ for one draft', () => {
    expect(plain(balanceModel(only({ balance: { ...TRENDS.balance, owl: { since: '2026-10-05', sum: { from: 90, to: 140 }, count: 1 } } }), tr)!.owl!)).toContain('durch einen bestätigten Vorschlag der Eule')
  })

  it('reads a range whose ends are equal as one amount, never a midpoint, and keeps a negative range signed', () => {
    const owl = (from: number, to: number) => plain(balanceModel(only({ balance: { ...TRENDS.balance, owl: { since: '2026-10-05', sum: { from, to }, count: 2 } } }), tr)!.owl!)
    expect(owl(320, 320)).toBe('Seit 05.10.2026: +320 € durch 2 bestätigte Vorschläge der Eule, geschätzt zum Zeitpunkt der Bestätigung.')
    expect(owl(-40, 120)).toContain('etwa −40 € bis +120 €')
    expect(owl(250, 390)).not.toContain('320')
  })

  it('is no card where there is nothing to sum', () => {
    expect(balanceModel(none, tr)).toBeNull()
  })

  it('shows the owl alone when it is all there is', () => {
    const b = balanceModel(only({ balance: { ...none.balance, owl: TRENDS.balance.owl } }), tr)!
    expect(b.lines).toEqual([])
    expect(b.owl).not.toBeNull()
  })
})

describe('room for retirement provisions', () => {
  const room = (patch: Partial<TrendsFixture['pensionRoom'][number]>): TrendsFixture['pensionRoom'][number] => ({ year: 2025, person: null, open: false, cap: 29344, entered: 29344, room: 0, whatIf: null, ...patch })

  it('shows the room under the cap of a closed year and no what-if', () => {
    const p = pensionModel(TRENDS, 2025, tr)!
    expect(p.rooms).toHaveLength(1)
    const r = p.rooms[0]!
    expect(plain(r.main.title)).toBe('4.200 € von höchstens 29.344 € Basisvorsorge eingetragen, 25.144 € sind noch frei')
    expect(r.main.rows.map((x) => plain(x.value))).toEqual(['29.344 €', '4.200 €', '25.144 €'])
    expect(r.whatIf).toBeNull()
    expect(p.unavailable).toEqual([])
  })

  it('shows what 1.000 € more would bring as a range for the open year, and does not claim 0 € entered', () => {
    const r = pensionModel(TRENDS, 2026, tr)!.rooms[0]!
    expect(plain(r.main.title)).toBe('Noch keine Basisvorsorge eingetragen: bis zu 30.826 € sind absetzbar')
    expect(plain(r.whatIf!.title)).toBe('1.000 € mehr würden etwa 280–330 € Steuer sparen')
  })

  it('says so when the cap is used up, and shows nothing for a year without a figure', () => {
    const full = pensionModel(only({ pensionRoom: [room({})] }), 2025, tr)!.rooms[0]!
    expect(plain(full.main.title)).toBe('Der Höchstbetrag von 29.344 € für die Basisvorsorge ist ausgeschöpft')
    expect(pensionModel(TRENDS, 2024, tr)).toBeNull()
    expect(pensionModel(none, 2025, tr)).toBeNull()
  })

  it('gives each person of two single returns their own room, labelled', () => {
    const p = pensionModel(only({ pensionRoom: [room({ person: 'A', entered: 2000, room: 14672, cap: 16672 }), room({ person: 'B', entered: 0, room: 16672, cap: 16672 })] }), 2025, tr)!
    expect(p.rooms.map((r) => [r.person, plain(r.main.title)])).toEqual([
      ['A', 'Person A: 2.000 € von höchstens 16.672 € Basisvorsorge eingetragen, 14.672 € sind noch frei'],
      ['B', 'Person B: Noch keine Basisvorsorge eingetragen: bis zu 16.672 € sind absetzbar'],
    ])
  })

  it('shows one honest line instead of a figure where a partner’s contributions are unknown, never a zero', () => {
    const p = pensionModel(only({ pensionRoomUnavailable: [{ year: 2025, person: 'B', reason: 'partner-unbekannt' }] }), 2025, tr)!
    expect(p.rooms).toEqual([])
    expect(p.unavailable).toEqual([{ person: 'B', text: 'Für den Spielraum fehlen die Vorsorgebeiträge von Person B (Lohnsteuerbescheinigung).' }])
    expect(JSON.stringify(p)).not.toContain('0 €')
    expect(pensionModel(only({ pensionRoomUnavailable: [{ year: 2025, person: 'B', reason: 'partner-unbekannt' }] }), 2024, tr)).toBeNull()
  })

  it('can show a person’s room and the other person’s missing line side by side', () => {
    const p = pensionModel(only({ pensionRoom: [room({ person: 'A', entered: 2000, room: 14672 })], pensionRoomUnavailable: [{ year: 2025, person: 'B', reason: 'partner-unbekannt' }] }), 2025, tr)!
    expect(p.rooms).toHaveLength(1)
    expect(p.unavailable).toHaveLength(1)
  })
})

describe('the couple’s advantage as a series', () => {
  it('draws an exact year as a bar, a range as a band, a missing answer as a gap, and marks what the app split with „etwa“', () => {
    const model = coupleChart(TRENDS, tr)!
    expect(model.columns.map((c) => [c.year, c.kind])).toEqual([
      [2021, 'gap'],
      [2022, 'refund'],
      [2023, 'range'],
      [2024, 'refund'],
    ])
    const labels = model.columns.map((c) => ('label' in c ? plain(c.label) : null))
    expect(labels).toEqual([null, '+640 €', 'etwa +940–1.180 €', 'etwa −120 €'])
    const range = model.columns[2]!
    expect(range.kind === 'range' && [range.from, range.to]).toEqual([940, 1180])
  })

  it('has no tariff-less year, and no chart without a point', () => {
    expect(coupleChart(TRENDS, tr)!.columns.map((c) => c.year)).not.toContain(2020)
    expect(coupleChart(none, tr)).toBeNull()
  })

  it('has a table with the same numbers', () => {
    const t = coupleTable(TRENDS, tr)
    expect(t.heads).toEqual(['Jahr', 'Veranlagt', 'Vorteil gemeinsam', 'Günstiger'])
    expect(t.rows.map((r) => r.map(plain))).toEqual([
      ['2022', 'einzeln', '+640 €', 'zusammen'],
      ['2023', 'zusammen', 'etwa +940–1.180 €', 'zusammen'],
      ['2024', 'zusammen', 'etwa −120 €', 'einzeln'],
    ])
  })
})
