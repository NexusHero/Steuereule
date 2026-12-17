import { reportAmounts } from '../src/mcp/money.js'
// #548: joint against separate assessment from the recorded figures of both persons, and this year beside
// the year before, in the app's own figures (McpReportService), never a typed partner income.
import { describe, expect, it, vi } from 'vitest'
import { centsFromEuro, filingTypeComparison } from '@steuereule/core'
import { passThroughTransactionRunner } from '../src/common/transaction-runner.js'
import { McpReportService } from '../src/mcp/mcp-report.service.js'
import { registerComparisonTools } from '../src/mcp/tools/comparison-tools.js'
import { connectMcpTools } from './support/mcp-client.js'

const range = (n: number) => ({ from: centsFromEuro(n), to: centsFromEuro(n) })

const estimateFor = (over: Record<string, unknown> = {}) => ({
  kind: 'spanne' as const,
  result: range(1200),
  werbungskosten: centsFromEuro(0),
  provision: range(9000),
  specialExpenses: centsFromEuro(36),
  taxableIncome: range(120000),
  incomeTax: range(30000),
  solidaritaetszuschlag: range(0),
  anrechnung: centsFromEuro(31000),
  churchTaxOpen: false,
  jointAssessment: true,
  breakdown: {
    persons: [{ incomeEur: centsFromEuro(90000), workExpensesEur: centsFromEuro(1230), creditedTaxEur: centsFromEuro(20000) }, { incomeEur: centsFromEuro(30000), workExpensesEur: centsFromEuro(1230), creditedTaxEur: centsFromEuro(11000) }],
    totalIncomeEur: centsFromEuro(120000),
    extraordinaryBurdenEur: centsFromEuro(0),
    tariffTax: range(30000),
    householdReductionEur: centsFromEuro(0),
  },
  ...over,
})

function service(options: { estimate?: (userId: string, year: number) => unknown; answers?: Record<string, string>; values?: (year: number, keys: readonly string[]) => Record<string, string | null> } = {}) {
  const estimate = { getState: vi.fn(async (u: string, y: number) => (options.estimate ?? (() => estimateFor()))(u, y)) }
  const interview = { getState: vi.fn().mockResolvedValue({ answers: options.answers ?? { lohnersatz: 'Nein' }, nextStep: { kind: 'done' }, openItems: 0 }) }
  const confirmation = { readMarkedValues: vi.fn(async (_u: string, y: number, keys: readonly string[]) => (options.values ?? (() => ({})))(y, keys)) }
  return new McpReportService(estimate as never, {} as never, confirmation as never, interview as never, {} as never, passThroughTransactionRunner)
}

describe('veranlagung_vergleichen: joint against separate from the case data', () => {
  it('splits the zvE of the estimate by the persons’ income and runs the core comparison', async () => {
    const result = await service().compareFilingTypes('u', 2025)
    const core = filingTypeComparison({ zveA: 90000, zveB: 30000, year: 2025, progressionClause: { kind: 'keine' } })
    expect(result).toMatchObject({
      ok: true,
      taxYear: 2025,
      zuVersteuerndesEinkommen: { personACent: 9000000, personBCent: 3000000 },
      einzelveranlagungCent: centsFromEuro(core.single),
      zusammenveranlagungCent: centsFromEuro(core.joint),
      differenzCent: centsFromEuro(core.delta),
      aussage: 'eindeutig',
      empfehlung: 'zusammen',
    })
    expect(String(result.lesehilfe)).toContain('Näherung')
  })

  it.each(['A', 'B'])('keeps the rental loss of %s out of the other separate assessment', async (owner) => {
    const lossFirst = owner === 'A'
    const incomes = lossFirst ? [0, 70770] : [70770, 0]
    const result = await service({ estimate: () => estimateFor({
      taxableIncome: range(28936), rentalShareACents: centsFromEuro(lossFirst ? -30000 : 0),
      breakdown: { ...estimateFor().breakdown, totalIncomeEur: centsFromEuro(40770), rentalSurplusEur: centsFromEuro(-30000),
        persons: incomes.map(income => ({ incomeEur: centsFromEuro(income) })) },
    }) }).compareFilingTypes('u', 2025)
    expect(result).toMatchObject({
      zuVersteuerndesEinkommen: { personACent: lossFirst ? 0 : 5893600, personBCent: lossFirst ? 5893600 : 0 },
      einzelveranlagungCent: 1400200, zusammenveranlagungCent: 76800, differenzCent: -1323400,
      lesehilfe: expect.stringMatching(/Verlust.*§ 10d/),
    })
  })

  it('recovers the higher earner’s separate base even if the combined loss reduced the joint base to zero', async () => {
    const persons = [-100000, 70770].map(income => ({ incomeEur: centsFromEuro(income), separateProvisionEur: centsFromEuro(8882) }))
    const result = await service({ estimate: () => estimateFor({
      taxableIncome: range(0), provision: range(11762), specialExpenses: centsFromEuro(72),
      breakdown: { ...estimateFor().breakdown, persons, totalIncomeEur: centsFromEuro(-29230) },
    }) }).compareFilingTypes('u', 2025)
    expect(result).toMatchObject({
      zuVersteuerndesEinkommen: { personACent: 0, personBCent: 6185200, zusammenCent: 0 },
      zusammenveranlagungCent: 0, differenzCent: -1514300,
    })
  })

  it.each([true, false])('keeps a zero-income spouse’s own insurance and lump sum separate (earner A: %s)', async (earnerA) => {
    const earner = { incomeEur: centsFromEuro(70770), separateProvisionEur: centsFromEuro(8882) }
    const zero = { incomeEur: centsFromEuro(0), separateProvisionEur: centsFromEuro(2880) }
    const result = await service({ estimate: () => estimateFor({
      taxableIncome: range(58936), provision: range(11762), specialExpenses: centsFromEuro(72),
      breakdown: { ...estimateFor().breakdown, persons: earnerA ? [earner, zero] : [zero, earner], totalIncomeEur: centsFromEuro(70770) },
    }) }).compareFilingTypes('u', 2025)
    expect(result).toMatchObject({
      zuVersteuerndesEinkommen: { personACent: earnerA ? 6185200 : 0, personBCent: earnerA ? 0 : 6185200, zusammenCent: 5893600 },
      einzelveranlagungCent: 1514300, zusammenveranlagungCent: 830400, differenzCent: -683900,
    })
    expect(result.lesehilfe).not.toContain('Verlust')
  })

  it('keeps the previous proportional allocation for positive incomes', async () => {
    for (const a of [1, 1500, 30005, 99999]) {
      const persons = [a, 100000 - a].map(income => ({ incomeEur: centsFromEuro(income) }))
      const result = await service({ estimate: () => estimateFor({
        taxableIncome: range(87932), breakdown: { ...estimateFor().breakdown, persons, totalIncomeEur: centsFromEuro(100000) },
      }) }).compareFilingTypes('u', 2025)
      const expected = Math.round(87932 * a / 100000)
      expect(result.zuVersteuerndesEinkommen).toEqual({ personACent: centsFromEuro(expected), personBCent: centsFromEuro(87932 - expected), zusammenCent: centsFromEuro(87932) })
    }
  })

  it('says why it cannot compare: no Person B, no estimate, an unknown progression clause', async () => {
    const single = await service({ estimate: () => estimateFor({ jointAssessment: false, breakdown: { ...estimateFor().breakdown, persons: [{ incomeEur: 50000, workExpensesEur: 1230, creditedTaxEur: 9000 }] } }) }).compareFilingTypes('u', 2025)
    expect(single).toMatchObject({ ok: false })
    expect(String(single.grund)).toContain('Person B')

    const open = await service({ estimate: () => ({ kind: 'offen', missing: ['lstb'] }) }).compareFilingTypes('u', 2025)
    expect(open).toMatchObject({ ok: false, fehlt: ['lstb'] })

    const unknown = await service({ answers: {} }).compareFilingTypes('u', 2025)
    expect(unknown).toMatchObject({ ok: true, aussage: 'unbestimmt' })
  })
})

describe('vorjahr_vergleichen: this year beside the year before', () => {
  it('lays both breakdowns side by side and names the fields that had a value last year and are empty now', async () => {
    const values = (year: number, keys: readonly string[]) =>
      Object.fromEntries(keys.map((key) => [key, year === 2024 && (key === 'lstb.bruttoarbeitslohn' || key === 'commute.oneWayKm' || key === 'kapital.kapitalertraege') ? '123' : year === 2025 && key === 'lstb.bruttoarbeitslohn' ? '456' : null]))
    const result = await service({ estimate: (_u, y) => estimateFor({ result: range(y === 2024 ? 800 : 1200) }), values }).compareYears('u', 2025)
    expect(result).toMatchObject({ ok: true, taxYear: 2025, vorjahr: 2024 })
    expect((result.diesesJahr as Record<string, unknown>).ergebnisCent).toBe(120000)
    expect((result.vorjahrZahlen as Record<string, unknown>).ergebnisCent).toBe(80000)
    expect(result.veraenderung).toMatchObject({ ergebnisCent: 40000 })
    expect(result.imVorjahrGefuelltJetztLeer).toEqual([
      { screen: 'commute', felder: ['oneWayKm'] },
      { screen: 'kapital', felder: ['kapitalertraege'] },
    ])
    // Names only: no value of last year leaves the service beside the breakdown.
    expect(JSON.stringify(result.imVorjahrGefuelltJetztLeer)).not.toContain('123')
  })

  it('says so when the year before holds nothing in this account', async () => {
    const result = await service({ estimate: (_u, y) => (y === 2024 ? { kind: 'offen', missing: ['lstb'] } : estimateFor()) }).compareYears('u', 2025)
    expect(result).toMatchObject({ ok: false })
    expect(String(result.grund)).toContain('2024')
  })
})

describe('the comparison tools over MCP', () => {
  const connect = async (scopes: string[], deps: Record<string, unknown>) =>
    (await connectMcpTools(registerComparisonTools, { userId: 'u', assistant: { clientId: 'c', clientName: 'Claude', scopes }, deps: deps as never })).client
  const text = (res: unknown) => (res as { content: { text: string }[] }).content[0]!.text

  it('veranlagung_vergleichen and vorjahr_vergleichen read with the read scope, audit, and count records of both years', async () => {
    const audited: string[] = []
    const report = { compareFilingTypes: vi.fn().mockResolvedValue({ ok: true, differenzCent: -90001 }), compareYears: vi.fn().mockResolvedValue({ ok: true, vorjahr: 2024 }) }
    const rentals = { listForUserAndYear: vi.fn(async (_u: string, y: number) => (y === 2024 ? [{ id: 'r1' }, { id: 'r2' }] : [{ id: 'r3' }])) }
    const children = { list: vi.fn(async () => ({ kinder: [{ id: 'k1', firstName: 'Lio' }] })) }
    const client = await connect(['steuerdaten:read'], { report, rentals, children, audit: { append: async (e: { resource: string }) => void audited.push(e.resource) } })

    expect(JSON.parse(text(await client.callTool({ name: 'veranlagung_vergleichen', arguments: { taxYear: 2025 } })))).toEqual({ ok: true, differenzCent: -90001 })
    const years = JSON.parse(text(await client.callTool({ name: 'vorjahr_vergleichen', arguments: { taxYear: 2025 } })))
    expect(years).toMatchObject({ ok: true, vorjahr: 2024, datensaetze: { vermietungsobjekte: { vorjahr: 2, diesesJahr: 1 }, kinder: { vorjahr: 1, diesesJahr: 1 } } })
    expect(JSON.stringify(years)).not.toContain('Lio')
    expect(audited).toEqual(['veranlagung_vergleichen', 'vorjahr_vergleichen'])

    const blind = await connect([], { report, audit: { append: async () => {} } })
    expect(text(await blind.callTool({ name: 'vorjahr_vergleichen', arguments: { taxYear: 2025 } }))).toContain('steuerdaten:read')
  })
})

describe('verlauf_auswerten over MCP (ADR-0126 §8)', () => {
  const text = (res: unknown) => (res as { content: { text: string }[] }).content[0]!.text

  it('uses the same money fields as HTTP without treating percentage intervals as euros', () => {
    const percentRange = { from: -3.125, to: 4.5 }
    const reading = {
      list: [{ assessedRefund: 1, declaredRefund: -1000 }],
      years: [{ netto: { A: { netto: { delta: { percentRange, absoluteRange: { from: -1200, to: 200 } } } } } }],
      couples: [{ jointTax: 100, singleTax: 200, jointSaving: 100 }],
      trends: { balance: { refundsReceived: { sum: 300 } } },
      diffs: [{ diff: { groups: [{ rows: [{ declared: 100, assessed: 200, difference: 100 }] }] } }],
      recurring: { items: [{ lastAmount: 1234, currentAmount: 0 }] },
    }
    expect(reportAmounts(reading, 'verlauf')).toEqual({
      list: [{ assessedRefundCent: 1, declaredRefundCent: -1000 }],
      years: [{ netto: { A: { netto: { delta: { percentRange, absoluteRange: { fromCent: -1200, toCent: 200 } } } } } }],
      couples: [{ jointTaxCent: 100, singleTaxCent: 200, jointSavingCent: 100 }],
      trends: { balance: { refundsReceived: { sumCent: 300 } } },
      diffs: [{ diff: { groups: [{ rows: [{ declaredCent: 100, assessedCent: 200, differenceCent: 100 }] }] } }],
      recurring: { items: [{ lastAmountCent: 1234, currentAmountCent: 0 }] },
    })
    expect(reportAmounts({ period: { from: 2024, to: 2025 } })).toEqual({ period: { from: 2024, to: 2025 } })
  })

  it('returns the Verlauf’s analyses with the read scope, and audits the call', async () => {
    const audited: string[] = []
    const reading = { years: [{ year: 2024, extraThousand: [], reductions: null, reductionsMissing: 'zweiErklaerungen', realNet: null, exchangeRate: [], splitting: { better: 'zusammen', advantageEur: 150000 }, perHour: null }] }
    const historyAnalysis = { read: vi.fn(async () => reading) }
    const deps = { historyAnalysis, audit: { append: async (e: { resource: string }) => void audited.push(e.resource) } }
    const { client } = await connectMcpTools(registerComparisonTools, { userId: 'u', assistant: { clientId: 'c', clientName: 'Claude', scopes: ['steuerdaten:read'] }, deps: deps as never })
    expect(JSON.parse(text(await client.callTool({ name: 'verlauf_auswerten', arguments: {} })))).toEqual({ years: [{ ...reading.years[0], splitting: { better: 'zusammen', advantageCent: 150000 } }] })
    expect(historyAnalysis.read).toHaveBeenCalledWith('u')
    expect(audited).toEqual(['verlauf_auswerten'])

    const blind = (await connectMcpTools(registerComparisonTools, { userId: 'u', assistant: { clientId: 'c', clientName: 'Claude', scopes: [] }, deps: deps as never })).client
    expect(text(await blind.callTool({ name: 'verlauf_auswerten', arguments: {} }))).toContain('steuerdaten:read')
  })
})

describe('vorschau_lesen over MCP (ADR-0129)', () => {
  const text = (res: unknown) => (res as { content: { text: string }[] }).content[0]!.text
  const reading = {
    taxYear: 2026,
    asOf: '2026-12-09',
    deadline: '2026-12-31',
    basedOnYear: 2025,
    standIns: ['wageTaxCertificate'],
    estimate: { kind: 'spanne' as const, result: { from: centsFromEuro(310), to: centsFromEuro(540) }, incomeTax: { from: centsFromEuro(9100), to: centsFromEuro(9330) }, taxableIncome: { from: centsFromEuro(47200), to: centsFromEuro(47900) }, jointAssessment: false },
    levers: [{ id: 'spende' as const, exampleEur: centsFromEuro(100), saving: { from: centsFromEuro(28), to: centsFromEuro(34) } }],
  }

  it('returns the preview in cents with the read scope, and audits the call', async () => {
    const audited: string[] = []
    const yearPreview = { read: vi.fn(async () => reading) }
    const deps = { yearPreview, audit: { append: async (e: { resource: string }) => void audited.push(e.resource) } }
    const { client } = await connectMcpTools(registerComparisonTools, { userId: 'u', assistant: { clientId: 'c', clientName: 'Claude', scopes: ['steuerdaten:read'] }, deps: deps as never })
    expect(JSON.parse(text(await client.callTool({ name: 'vorschau_lesen', arguments: {} })))).toEqual({
      ...reading,
      estimate: { ...reading.estimate, result: { fromCent: 31000, toCent: 54000 }, incomeTax: { fromCent: 910000, toCent: 933000 }, taxableIncome: { fromCent: 4720000, toCent: 4790000 } },
      levers: [{ id: 'spende', exampleCent: 10000, saving: { fromCent: 2800, toCent: 3400 } }],
    })
    expect(yearPreview.read).toHaveBeenCalledWith('u')
    expect(audited).toEqual(['vorschau_lesen'])

    const blind = (await connectMcpTools(registerComparisonTools, { userId: 'u', assistant: { clientId: 'c', clientName: 'Claude', scopes: [] }, deps: deps as never })).client
    expect(text(await blind.callTool({ name: 'vorschau_lesen', arguments: {} }))).toContain('steuerdaten:read')
    expect(yearPreview.read).toHaveBeenCalledTimes(1)
  })

  it('is not offered without the reader', async () => {
    const { client } = await connectMcpTools(registerComparisonTools, { userId: 'u', assistant: { clientId: 'c', clientName: 'Claude', scopes: ['steuerdaten:read'] }, deps: { historyAnalysis: { read: async () => ({ years: [] }) }, audit: { append: async () => {} } } as never })
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(['verlauf_auswerten'])
  })
})
