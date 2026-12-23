import { centsFromEuro } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { buildPrintoutSummary, type SummaryInput } from '../src/printout/printout-summary.js'
import { renderSummary, summaryText } from '../src/printout/summary-renderer.js'

const NBSP = ' '

const JOINT: SummaryInput = {
  taxYear: 2025,
  createdOn: '2026-11-27',
  persons: ['Anna Beispiel', 'Ben Beispiel'],
  estimate: {
    kind: 'spanne',
    werbungskosten: centsFromEuro(2460),
    provision: { from: centsFromEuro(9100), to: centsFromEuro(9300) },
    specialExpenses: centsFromEuro(400),
    taxableIncome: { from: centsFromEuro(71000), to: centsFromEuro(71200) },
    incomeTax: { from: centsFromEuro(13450), to: centsFromEuro(13520) },
    solidaritaetszuschlag: { from: centsFromEuro(0), to: centsFromEuro(0) },
    anrechnung: centsFromEuro(14400),
    result: { from: centsFromEuro(880), to: centsFromEuro(950) },
    churchTaxOpen: false,
    jointAssessment: true,
    breakdown: {
      persons: [
        { incomeEur: centsFromEuro(56070), workExpensesEur: centsFromEuro(1230), creditedTaxEur: centsFromEuro(9400) },
        { incomeEur: centsFromEuro(39970), workExpensesEur: centsFromEuro(1230), creditedTaxEur: centsFromEuro(5000) },
      ],
      totalIncomeEur: centsFromEuro(96040),
      extraordinaryBurdenEur: centsFromEuro(0),
      tariffTax: { from: centsFromEuro(13650), to: centsFromEuro(13720) },
      householdReductionEur: centsFromEuro(200),
      childAllowance: { allowanceEur: centsFromEuro(9600), childBenefitEur: centsFromEuro(3060), used: false },
    },
  },
  forms: [
    { formular: 'est-1-a', instances: [{ person: null, entityId: null, values: { 'est1a.steuernummer': '2010304050', 'est1a.einkommensteuererklaerung': true } }] },
    { formular: 'anlage-kind', instances: [{ person: null, entityId: 'k1', values: {} }, { person: null, entityId: 'k2', values: {} }] },
  ],
  names: { k1: 'Mia', k2: null },
}

const labels = (input: SummaryInput) => buildPrintoutSummary(input).steps.map((s) => s.label)

describe('the printout summary: the result, step by step', () => {
  it('walks from each person’s income to the refund, in the order of an assessment', () => {
    expect(labels(JOINT)).toEqual([
      'Einkünfte Anna Beispiel',
      'Einkünfte Ben Beispiel',
      'Summe der Einkünfte',
      'Vorsorgeaufwendungen',
      'Sonderausgaben',
      'Zu versteuerndes Einkommen',
      'Tarifliche Einkommensteuer',
      'Steuerermäßigung nach § 35a EStG',
      'Festzusetzende Einkommensteuer',
      'Solidaritätszuschlag',
      'Bereits gezahlt (einbehaltene Steuer)',
      'Voraussichtliche Erstattung',
    ])
  })

  it('takes every figure from the estimate: it never calculates a second time', () => {
    const summary = buildPrintoutSummary(JOINT)
    const amount = (label: string) => summary.steps.find((s) => s.label === label)!.amount
    expect(amount('Einkünfte Anna Beispiel')).toBe(`56.070${NBSP}€`)
    expect(amount('Vorsorgeaufwendungen')).toBe(`9.100–9.300${NBSP}€`)
    expect(amount('Zu versteuerndes Einkommen')).toBe(`71.000–71.200${NBSP}€`)
    expect(amount('Voraussichtliche Erstattung')).toBe(`880–950${NBSP}€`)
    expect(summary.steps.find((s) => s.label === 'Einkünfte Anna Beispiel')!.detail).toBe(`nach Werbungskosten von 1.230${NBSP}€`)
  })

  it('says whether the progression clause raised or, for repaid benefits, lowered the rate (§ 32b EStG)', () => {
    const detail = (progressionIncomeEur: number) =>
      buildPrintoutSummary({ ...JOINT, estimate: { ...JOINT.estimate!, breakdown: { ...JOINT.estimate!.breakdown!, progressionIncomeEur: centsFromEuro(progressionIncomeEur) } } }).steps.find((s) => s.label === 'Tarifliche Einkommensteuer')!.detail
    expect(detail(4000)).toBe(`Steuersatz erhöht durch 4.000${NBSP}€ steuerfreie Einkünfte (Progressionsvorbehalt)`)
    expect(detail(-3000)).toBe(`Steuersatz gesenkt durch 3.000${NBSP}€ zurückgezahlte Lohnersatzleistungen (negativer Progressionsvorbehalt)`)
  })

  it('marks what is deducted, what is a subtotal and what is the result', () => {
    const kinds = Object.fromEntries(buildPrintoutSummary(JOINT).steps.map((s) => [s.label, s.kind]))
    expect(kinds['Vorsorgeaufwendungen']).toBe('minus')
    expect(kinds['Summe der Einkünfte']).toBe('subtotal')
    expect(kinds['Voraussichtliche Erstattung']).toBe('result')
  })

  it.each([
    [-833.1, -727.8, 'Nachzahlung', `727–834${NBSP}€`],
    [2037.8, 2186.2, 'Erstattung', `2.037–2.187${NBSP}€`],
    [-60417.82, -60417.82, 'Nachzahlung', `60.417,82${NBSP}€`],
    [-0.01, 0, 'Nachzahlung', `0–1${NBSP}€`],
    [-0.01, 0.01, 'Ergebnis', `1${NBSP}€ Nachzahlung bis 1${NBSP}€ Erstattung`],
    [0, 0, 'Ergebnis', `0${NBSP}€`],
  ] as const)('shows the same bounds as the cockpit for %s to %s euros', (from, to, side, amount) => {
    const result = { from: centsFromEuro(from), to: centsFromEuro(to) }
    const summary = buildPrintoutSummary({ ...JOINT, estimate: { ...JOINT.estimate!, result } })
    const label = (side === 'Ergebnis' ? 'Voraussichtliches ' : 'Voraussichtliche ') + side
    expect(summary.headline).toBe(`${label}: ${amount}`)
    expect(summary.steps.at(-1)).toMatchObject({ label, amount })
  })

  it('names a back payment as one, with its amount unsigned', () => {
    const summary = buildPrintoutSummary({ ...JOINT, estimate: { ...JOINT.estimate!, result: { from: centsFromEuro(-4100), to: centsFromEuro(-3900) } } })
    const last = summary.steps.at(-1)!
    expect(last.label).toBe('Voraussichtliche Nachzahlung')
    expect(last.amount).toBe(`3.900–4.100${NBSP}€`)
    expect(summary.headline).toBe(`Voraussichtliche Nachzahlung: 3.900–4.100${NBSP}€`)
  })

  it('leaves out steps the return does not have, and adds those it has', () => {
    const base = JOINT.estimate!
    const with35a = labels(JOINT)
    expect(with35a).not.toContain('Außergewöhnliche Belastungen')
    expect(with35a).not.toContain('Kinderfreibetrag')
    const fuller = labels({
      ...JOINT,
      estimate: {
        ...base,
        prepayments: centsFromEuro(1200),
        churchTax: { kind: 'spanne', due: { from: centsFromEuro(300), to: centsFromEuro(320) }, withheld: centsFromEuro(280), capOnApplication: false },
        breakdown: { ...base.breakdown!, rentalSurplusEur: centsFromEuro(2400), extraordinaryBurdenEur: centsFromEuro(150), capitalFlatTaxEur: centsFromEuro(90), childAllowance: { allowanceEur: centsFromEuro(9600), childBenefitEur: centsFromEuro(3060), used: true } },
      },
    })
    expect(fuller).toEqual(expect.arrayContaining(['Vermietung und Verpachtung', 'Außergewöhnliche Belastungen', 'Kinderfreibetrag', 'Abgeltungsteuer auf Kapitalerträge', 'Kirchensteuer', 'Vorauszahlungen']))
  })

  it('itemises withholding and advance payments once even with business income', () => {
    const estimate = {
      ...JOINT.estimate!,
      business: { selfEmployedEur: centsFromEuro(58_400), tradeEur: centsFromEuro(0) },
      anrechnung: centsFromEuro(1104), prepayments: centsFromEuro(41_200),
    } as NonNullable<typeof JOINT.estimate>
    const { steps } = buildPrintoutSummary({ ...JOINT, estimate })
    expect(steps.filter(s => /einbehaltene Steuer|Vorauszahlungen/.test(s.label)).map(s => s.amount))
      .toEqual([`1.104${NBSP}€`, `41.200${NBSP}€`])
  })

  it('says so when the result cannot be calculated yet, and still lists what was entered', () => {
    const summary = buildPrintoutSummary({ ...JOINT, estimate: { kind: 'offen' } })
    expect(summary.steps).toEqual([])
    expect(summary.headline).toBe('Das Ergebnis lässt sich noch nicht berechnen.')
    expect(summary.sections.length).toBeGreaterThan(0)
  })

  it('always says it is an estimate, and names open church tax and open amounts', () => {
    const summary = buildPrintoutSummary({ ...JOINT, estimate: { ...JOINT.estimate!, churchTaxOpen: true, laterAmounts: 2 } })
    expect(summary.notes[0]).toBe('Das Ergebnis ist eine Schätzung aus deinen Angaben. Maßgeblich ist der Steuerbescheid des Finanzamts.')
    expect(summary.notes).toContain('Die Kirchensteuer ist im Ergebnis noch nicht enthalten.')
    expect(summary.notes).toContain('2 Beträge sind noch offen und nicht eingerechnet.')
  })

  it('says so when the withheld Soli was derived because the certificate’s Zeile 5 is missing', () => {
    const SOLI_NOTE = 'Der einbehaltene Solidaritätszuschlag (Lohnsteuerbescheinigung Zeile 5) fehlt. Die Schätzung rechnet ihn aus der Lohnsteuer.'
    const breakdown = JOINT.estimate!.breakdown!
    const withSoli = (source: 'certificate' | 'derived-from-wage-tax') => ({
      ...JOINT,
      estimate: { ...JOINT.estimate!, breakdown: { ...breakdown, persons: [breakdown.persons![0]!, { ...breakdown.persons![1]!, soliWithheld: { eur: centsFromEuro(0), source } }] } },
    })
    expect(buildPrintoutSummary(withSoli('derived-from-wage-tax')).notes).toContain(SOLI_NOTE)
    expect(buildPrintoutSummary(withSoli('certificate')).notes).not.toContain(SOLI_NOTE)
    expect(buildPrintoutSummary(JOINT).notes).not.toContain(SOLI_NOTE)
  })
})

describe('the printout summary: what was entered, form by form', () => {
  it('lists each printed form with the line of its Vordruck, in form order', () => {
    const [first] = buildPrintoutSummary(JOINT).sections
    expect(first!.title).toBe('Hauptvordruck ESt 1 A')
    expect(first!.rows).toEqual([
      { zeile: '1', label: 'Einkommensteuererklärung', value: 'X' },
      { zeile: '4', label: 'Steuernummer', value: '2010304050' },
    ])
  })

  it('tells two copies of a form apart by the record’s name, else by a number', () => {
    const titles = buildPrintoutSummary(JOINT).sections.map((s) => s.title)
    expect(titles).toEqual(['Hauptvordruck ESt 1 A', 'Anlage Kind · Mia', 'Anlage Kind · 2'])
  })
})

describe('the printout summary as pages', () => {
  it('renders A4 pages that name the document, the result and every section', async () => {
    const summary = buildPrintoutSummary(JOINT)
    const bytes = await renderSummary(summary)
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount()).toBeGreaterThan(0)
    const { width, height } = pdf.getPage(0).getSize()
    expect([Math.round(width), Math.round(height)]).toEqual([595, 842])
    const text = summaryText(summary)
    expect(text).toContain('Zusammenfassung zur Einkommensteuererklärung 2025')
    expect(text).toContain('Nicht mit einreichen')
    expect(text).toContain('Voraussichtliche Erstattung')
    expect(text).toContain('Anlage Kind · Mia')
  })

  it('draws text a standard PDF font cannot encode without failing (minus sign, narrow space)', async () => {
    const odd = buildPrintoutSummary({ ...JOINT, persons: ['Zoë − Ünal Jr.', 'Ben 😀'] })
    await expect(renderSummary(odd)).resolves.toBeInstanceOf(Uint8Array)
  })

  it('breaks onto further pages when the forms have many lines', async () => {
    const values = Object.fromEntries(Array.from({ length: 140 }, (_, i) => [`unbekannt.feld${i}`, String(i)]))
    const long = buildPrintoutSummary({ ...JOINT, forms: [{ formular: 'anlage-n', instances: [{ person: 'A', entityId: null, values }] }] })
    const pdf = await PDFDocument.load(await renderSummary(long))
    expect(pdf.getPageCount()).toBeGreaterThan(2)
  })
})
