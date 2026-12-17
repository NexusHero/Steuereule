import { centsFromEuro } from '@steuereule/core'
// A full business year with volume through the real BusinessService (ADR-0101), in memory: 480 invoices
// to 120 customers in four VAT treatments, a bank statement of 797 lines imported and booked line by
// line, five fixed assets with their depreciation. The totals the ledger derives (revenue, VAT per month
// and for the year, profit, Bilanz, Gewerbesteuer) are checked against the figures worked out on paper in
// `business-full-year.case.ts`; then the year is closed and its profit enters the estimate of the
// household it belongs to.
import { estimateMarriedCoupleCents, type Cents, type PersonProvision } from '@steuereule/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { composeBusinessService } from '../src/business/business.composition.js'
import { OWN_FIRST_BUSINESS } from '../src/business/business.repository.js'
import type { BusinessService } from '../src/business/business.service.js'
import { DEMO_ANSWERS } from '../src/business/demo-household.js'
import { HebesatzDirectory } from '../src/business/hebesatz.js'
import { ACCOUNTS, ASSET_PURCHASES, BANK_LINES, DATA_TOTALS, EXPECTED, HEBESATZ_PERCENT, INVOICES, NEXT_YEAR_LINES, YEAR, assetDraft, invoiceDraft, sparkasseCsv } from './business-full-year.case.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeBusinessRepository } from './fakes/fake-business.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'

const USER = 'u'
const A1 = OWN_FIRST_BUSINESS
const cents = centsFromEuro
const tradeTaxCounts = { baseAmountEur: cents(EXPECTED.tradeTax.baseAmountEur), tradeTaxEur: cents(EXPECTED.tradeTax.tradeTaxEur) }

describe('a full business year with volume', () => {
  const previous = process.env.SELBSTSTAENDIGE_ENABLED
  const repository = new FakeBusinessRepository()
  let business: BusinessService
  let firstImport: { added: number; duplicates: number; outsideYear: number }
  let secondImport: { added: number; duplicates: number; outsideYear: number }
  let repeatedImport: { added: number; duplicates: number; outsideYear: number }
  /** How often the whole statement was read while its lines were booked. */
  let statementReads = 0
  let statementReadsWhileBooking = -1

  /** Net credit balance of an account over the year's entries, in cents. */
  async function creditBalance(account: string, year = YEAR): Promise<number> {
    const book = await business.getBook(USER, year, A1)
    return book.entries.flatMap((e) => e.lines).filter((l) => l.account === account).reduce((sum, l) => sum + (l.side === 'credit' ? l.amount : -l.amount), 0)
  }

  beforeAll(async () => {
    process.env.SELBSTSTAENDIGE_ENABLED = 'true'
    const interview = new FakeInterviewAnswerRepository()
    for (const year of [YEAR, YEAR + 1]) interview.seed(USER, year, { ...DEMO_ANSWERS })
    // A clock that ticks one second per log record: the book is the same on every run.
    let tick = 0
    const now = (): string => new Date(Date.UTC(YEAR + 1, 0, 15, 8, 0, tick++)).toISOString()
    business = composeBusinessService(repository, interview, new AuditService(new FakeAuditRepository()), new HebesatzDirectory(), undefined, now)

    await business.saveProfile(USER, YEAR, A1, {
      name: 'Gartenbedarf Großhandel (Beispiel)',
      professionAnswers: { priorAssessment: null, ownExpertWork: false, employsQualifiedStaff: true, leadsPersonally: true, tradesGoods: true },
      confirmedKind: 'gewerbe',
      mode: 'bilanz',
      chart: 'SKR04',
      smallBusiness: false,
      vatMethod: 'soll',
      multiplierOverride: HEBESATZ_PERCENT,
      startDate: '2019-04-01',
      vatPeriodFacts: { period: 'monat' },
      // § 8 Nr. 1 Buchst. e GewStG: half of the warehouse rent of 34.800 €, far below the allowance of 200.000 €.
      tradeTaxInputs: { financing: { rentImmovableEur: cents(34_800) } },
    })

    for (const invoice of INVOICES) await business.post(USER, YEAR, A1, invoiceDraft(invoice))
    for (const [index, purchase] of ASSET_PURCHASES.entries()) await business.post(USER, YEAR, A1, assetDraft(purchase, index))

    // The statement arrives as two exports that overlap in June; the second runs into January.
    const firstHalf = BANK_LINES.filter((l) => Number(l.date.slice(5, 7)) <= 6)
    const secondHalf = [...BANK_LINES.filter((l) => Number(l.date.slice(5, 7)) >= 6), ...NEXT_YEAR_LINES]
    firstImport = await business.importBank(USER, YEAR, A1, { format: 'csv', preset: 'sparkasse', content: sparkasseCsv(firstHalf) })
    secondImport = await business.importBank(USER, YEAR, A1, { format: 'csv', preset: 'sparkasse', content: sparkasseCsv(secondHalf) })
    repeatedImport = await business.importBank(USER, YEAR, A1, { format: 'csv', preset: 'sparkasse', content: sparkasseCsv(secondHalf) })

    const idByReference = new Map((await business.listBank(USER, YEAR, A1)).map((item) => [item.transaction.reference, item.id]))
    const listStatement = repository.listBankTransactions.bind(repository)
    repository.listBankTransactions = async (...args) => {
      statementReads++
      return listStatement(...args)
    }
    const known = new Set<string>()
    for (const [index, line] of BANK_LINES.entries()) {
      const id = idByReference.get(line.reference)
      if (id === undefined) throw new Error(`bank line ${line.reference} was not imported`)
      if (line.booking === null) {
        // The asset purchases are booked from their invoices; the statement line has nothing left to book.
        await business.ignoreBank(USER, YEAR, A1, id)
        continue
      }
      const documentNumber = `KA-${String(index + 1).padStart(4, '0')}`
      // The first payment of a counterparty in a direction is assigned by hand and remembered as a rule;
      // every later one is booked from the suggestion that rule gives.
      const counterparty = `${line.iban}|${line.amountCents > 0 ? 'in' : 'out'}`
      if (known.has(counterparty)) await business.acceptBank(USER, YEAR, A1, id, { documentNumber })
      else {
        await business.acceptBank(USER, YEAR, A1, id, { ...line.booking, documentNumber, remember: true })
        known.add(counterparty)
      }
    }
    statementReadsWhileBooking = statementReads
    await business.bookDepreciation(USER, YEAR, A1)
  })

  afterAll(() => {
    if (previous === undefined) delete process.env.SELBSTSTAENDIGE_ENABLED
    else process.env.SELBSTSTAENDIGE_ENABLED = previous
  })

  it('has the volume it claims and the paper totals match the generated data', () => {
    expect(INVOICES).toHaveLength(EXPECTED.invoices)
    expect(DATA_TOTALS.customers).toBe(EXPECTED.customers)
    expect(BANK_LINES).toHaveLength(EXPECTED.bankLines)
    expect(NEXT_YEAR_LINES).toHaveLength(EXPECTED.bankLinesNextYear)
    expect(DATA_TOTALS).toMatchObject({
      revenue19: cents(EXPECTED.revenue.standard),
      revenue7: cents(EXPECTED.revenue.reduced),
      revenueIntraEu: cents(EXPECTED.revenue.intraEu),
      revenueEuServices: cents(EXPECTED.revenue.euServices),
      expenses: cents(EXPECTED.expensesEur),
      tradeTaxPrepayments: cents(18_000),
      inputVat: cents(EXPECTED.vat.inputFromInvoicesEur),
      assetCost: cents(66_870),
      bankBalance: cents(EXPECTED.balance.bankEur),
      openReceivables: cents(EXPECTED.balance.receivablesEur),
    })
    expect(DATA_TOTALS.vatDueByMonth).toEqual(EXPECTED.vat.dueByMonthEur.map(cents))
  })

  it('imports the statement once: overlap and repeats are duplicates, January stays outside the year', () => {
    const firstHalf = BANK_LINES.filter((l) => Number(l.date.slice(5, 7)) <= 6).length
    expect(firstImport).toEqual({ added: firstHalf, duplicates: 0, outsideYear: 0 })
    expect(secondImport).toEqual({ added: EXPECTED.bankLines - firstHalf, duplicates: 68, outsideYear: EXPECTED.bankLinesNextYear })
    expect(repeatedImport).toEqual({ added: 0, duplicates: EXPECTED.bankLines - firstHalf + 68, outsideYear: EXPECTED.bankLinesNextYear })
  })

  it('leaves no bank line open: 792 booked, the five asset payments ignored', async () => {
    const lines = await business.listBank(USER, YEAR, A1)
    expect(lines).toHaveLength(EXPECTED.bankLines)
    expect(lines.filter((l) => l.status === 'gebucht')).toHaveLength(792)
    expect(lines.filter((l) => l.status === 'ignoriert')).toHaveLength(5)
    expect(lines.filter((l) => l.status === 'offen')).toHaveLength(0)
  })

  it('takes a bank line without reading the rest of the statement', () => {
    expect(statementReadsWhileBooking).toBe(0)
  })

  it('keeps one gapless journal with an intact hash chain', async () => {
    const book = await business.getBook(USER, YEAR, A1)
    expect(book.integrity).toMatchObject({ ok: true, entries: EXPECTED.journalEntries })
    expect(book.entries.map((e) => e.number)).toEqual(Array.from({ length: EXPECTED.journalEntries }, (_, i) => i + 1))
  })

  it('books the revenue of each VAT treatment on its account', async () => {
    expect(await creditBalance(ACCOUNTS.revenue19)).toBe(cents(EXPECTED.revenue.standard))
    expect(await creditBalance(ACCOUNTS.revenue7)).toBe(cents(EXPECTED.revenue.reduced))
    expect(await creditBalance(ACCOUNTS.revenueIntraEu)).toBe(cents(EXPECTED.revenue.intraEu))
    expect(await creditBalance(ACCOUNTS.revenueEuServices)).toBe(cents(EXPECTED.revenue.euServices))
    const statement = (await business.closing(USER, YEAR, A1)).bilanz?.incomeStatement
    expect(statement?.positions['GuV.1']).toBe(cents(EXPECTED.revenue.total))
  })

  it('computes each monthly Voranmeldung and the Kennzahlen of March', async () => {
    const overview = await business.vatPrepayments(USER, YEAR, A1)
    expect(overview).toMatchObject({ period: 'monat', periodSource: 'angabe', extension: false, specialPrepaymentEur: null })
    expect(overview.periods.map((p) => p.vatDueEur)).toEqual(EXPECTED.vat.dueByMonthEur.map(cents))
    expect(overview.periods[2]?.kennzahlen).toEqual(Object.fromEntries(Object.entries(EXPECTED.vat.march).map(([key, amount]) => [key, cents(amount)])))
    expect(overview.totalEur).toBe(cents(EXPECTED.vat.yearEur))
    // Zusammenfassende Meldung (§ 18a UStG): the Dutch customers' supplies and services, quarterly below 50.000 € of goods.
    expect(overview.ecSalesList.period).toBe('quartal')
    const rows = overview.ecSalesList.reports.flatMap((r) => r.rows)
    expect(rows.reduce((sum, r) => sum + r.goodsEur, 0)).toBe(cents(EXPECTED.revenue.intraEu))
    expect(rows.reduce((sum, r) => sum + r.servicesEur, 0)).toBe(cents(EXPECTED.revenue.euServices))
    expect(new Set(rows.map((r) => r.vatId)).size).toBe(18)
  })

  it('computes the annual VAT return', async () => {
    const vat = await business.vatReturn(USER, YEAR, A1)
    expect(vat.figures).toMatchObject({
      taxableNetEur: { standard: cents(EXPECTED.revenue.standard), reduced: cents(EXPECTED.revenue.reduced), zero: 0 },
      taxFreeWithDeductionEur: cents(EXPECTED.revenue.intraEu),
      euServicesNetEur: cents(EXPECTED.revenue.euServices),
      reverseChargeNetEur: { standard: cents(2_880), reduced: cents(57_000) },
      inputVatEur: cents(EXPECTED.vat.inputFromInvoicesEur),
    })
    expect(vat.result).toEqual({
      outputVat: { standard: cents(EXPECTED.vat.outputStandardEur), reduced: cents(EXPECTED.vat.outputReducedEur), zero: 0 },
      reverseChargeVatEur: cents(EXPECTED.vat.reverseChargeEur),
      // 86.828,08 € from invoices + 4.537,20 € owed as recipient.
      inputVatDeductibleEur: cents(91_365.28),
      inputVatCorrectionEur: 0,
      vatOfYearEur: cents(EXPECTED.vat.yearEur),
      // No sum entered by hand: the Vorauszahlungssoll is the twelve Voranmeldungen.
      prepaymentsEur: cents(EXPECTED.vat.yearEur),
      balanceEur: 0,
    })
  })

  it('depreciates the five assets by the official table', async () => {
    const { register } = await business.assets(USER, YEAR, A1)
    const byLabel = Object.fromEntries(register.rows.map((r) => [r.label, r.depreciation]))
    expect(byLabel).toEqual({ 'Regalanlage Lager': 60_000, Lieferwagen: 388_889, Etikettendrucker: 42_000, Gabelstapler: 105_000, 'Notebook Disposition': 165_000 })
    expect(register.totals).toMatchObject({ additions: cents(66_870), depreciation: cents(EXPECTED.depreciationEur), closingBookValue: cents(EXPECTED.balance.fixedAssetsEur) })
  })

  it('closes the year: the GuV profit and a Bilanz that balances', async () => {
    const closing = await business.closing(USER, YEAR, A1)
    expect(closing.integrity.ok).toBe(true)
    expect(closing.bilanz?.incomeStatement.profit).toBe(cents(EXPECTED.bookProfitEur))
    const sheet = closing.bilanz!.balanceSheet
    expect(sheet.aktiva).toMatchObject({ 'A.II': cents(EXPECTED.balance.fixedAssetsEur), 'B.II': cents(EXPECTED.balance.receivablesEur), 'B.IV': cents(EXPECTED.balance.bankEur) })
    expect(sheet.passiva).toMatchObject({ 'P.A': cents(EXPECTED.balance.equityEur), 'P.C': cents(EXPECTED.balance.vatLiabilityEur) })
    expect(sheet.equity).toEqual({ opening: 0, deposits: cents(60_000), withdrawals: cents(72_000), profit: cents(EXPECTED.bookProfitEur), closing: cents(EXPECTED.balance.equityEur) })
    expect(sheet.totalAktiva).toBe(cents(EXPECTED.balance.totalEur))
    expect(sheet.totalPassiva).toBe(cents(EXPECTED.balance.totalEur))
  })

  it('takes the profit of the tax for the Gewerbesteuer: the Vorauszahlungen booked as expense are added back (§ 4 Abs. 5b EStG)', async () => {
    const trade = await business.tradeTax(USER, YEAR, A1)
    expect(trade).toMatchObject({
      status: 'berechnet',
      profitEur: cents(EXPECTED.taxProfitEur),
      multiplier: { percent: HEBESATZ_PERCENT, source: 'korrektur' },
      result: { additionsEur: 0, roundedTradeIncomeEur: cents(152_100), allowanceEur: cents(24_500), ...tradeTaxCounts },
    })
  })

  it('carries the book profit into the household estimate: book → profit → household tax', async () => {
    const fromBook = await business.estimateInput(USER, YEAR, 'A')
    expect(fromBook).toEqual({
      business: { selfEmployedEur: 0, tradeEur: cents(EXPECTED.taxProfitEur), tradeTax: [tradeTaxCounts] },
      losses: { carriedForwardEur: 0 },
    })

    // The household of `packages/core/src/engine/self-employed-household.test.ts` (2025), where every figure
    // below is derived by hand; here the trade of Person A comes from the book instead of a literal.
    const provisionA: PersonProvision<Cents> = { pensionOwnEur: cents(12_000), pensionEmployerEur: cents(0), healthBasicEur: cents(9_840), healthWithSickPayEur: cents(0), careEur: cents(2_160), employerSubsidyEur: cents(0), otherEur: cents(600), reducedOtherCap: false }
    const provisionB: PersonProvision<Cents> = { pensionOwnEur: cents(1_674), pensionEmployerEur: cents(1_674), healthBasicEur: cents(1_539), healthWithSickPayEur: cents(1_539), careEur: cents(324), employerSubsidyEur: cents(0), otherEur: cents(234), reducedOtherCap: true }
    const estimate = estimateMarriedCoupleCents({
      year: YEAR,
      a: { kind: 'selfEmployed', provision: provisionA },
      b: { kind: 'employee', grossWage: cents(18_000), wageTax: cents(1_104), soliWithheldEur: cents(0), socialSecurity: cents(3_771), commuteAllowance: cents(1_512), selfPaidHealthCare: cents(0), provision: provisionB },
      business: { a: fromBook!.business, b: { selfEmployedEur: cents(58_400) } },
      losses: fromBook!.losses,
      children: 3,
      childAllowanceEur: cents(25_600),
      childBenefit: cents(8_160),
      childAllowances: [{ allowanceEur: cents(9_600), childBenefitEur: cents(3_060) }, { allowanceEur: cents(9_600), childBenefitEur: cents(3_060) }, { allowanceEur: cents(6_400), childBenefitEur: cents(2_040) }],
      childrenProvision: { healthBasicEur: cents(1_440), careEur: cents(180), otherEur: cents(0) },
      rentalSurplus: cents(-4_300),
      donations: cents(1_200),
      capitalIncomeEur: cents(7_600),
      capitalIncomeOfBEur: cents(7_600),
      capitalTaxWithheldEur: cents(0),
      churchTax: { state: 'BY', postalCode: '93047', a: { membership: { kind: 'member', church: 'RK' }, withheld: null }, b: { membership: { kind: 'none' }, withheld: null } },
      prepayments: { incomeTaxEur: cents(40_000), soliEur: cents(1_200) },
    })
    if (estimate.kind !== 'spanne') throw new Error('expected an estimate')
    expect(estimate.taxableIncome.to).toBe(16_684_111)
    expect(estimate).toMatchObject({
      childAllowanceUsed: true,
      business: { tradeEur: cents(EXPECTED.taxProfitEur), tradeTaxCredit: { from: cents(17_864), to: cents(17_864) } },
      incomeTax: { from: cents(40_444), to: cents(40_444) },
      solidaritaetszuschlag: { from: cents(104.5), to: cents(104.5) },
      churchTax: { kind: 'spanne', due: { from: cents(2_754), to: cents(2_754) } },
      result: { from: cents(-998.5), to: cents(-998.5) },
    })
  })

  it('locks the year and opens the next one with the same Bilanz', async () => {
    const locked = await business.lock(USER, YEAR, A1, `${YEAR}-12-31`)
    expect(locked).toMatchObject({ lockedThrough: `${YEAR}-12-31`, integrity: { ok: true } })
    await expect(business.post(USER, YEAR, A1, invoiceDraft({ ...INVOICES[0]!, number: 'RE-NACHTRAG' }))).rejects.toMatchObject({ code: 'BOOKING_PERIOD_LOCKED' })

    const opening = await business.carryForward(USER, YEAR, A1)
    expect(opening).toMatchObject({ number: 1, date: `${YEAR + 1}-01-01` })
    await expect(business.carryForward(USER, YEAR, A1)).rejects.toMatchObject({ code: 'OPENING_ENTRY_EXISTS' })

    const next = await business.closing(USER, YEAR + 1, A1)
    expect(next.integrity.ok).toBe(true)
    expect(next.bilanz?.balanceSheet).toMatchObject({
      totalAktiva: cents(EXPECTED.balance.totalEur),
      totalPassiva: cents(EXPECTED.balance.totalEur),
      equity: { opening: cents(EXPECTED.balance.equityEur), profit: 0, closing: cents(EXPECTED.balance.equityEur) },
    })
    expect(next.bilanz?.balanceSheet.aktiva).toMatchObject({ 'A.II': cents(EXPECTED.balance.fixedAssetsEur), 'B.II': cents(EXPECTED.balance.receivablesEur), 'B.IV': cents(EXPECTED.balance.bankEur) })
  })

  it('notices one changed entry among the 1.282', async () => {
    repository.tamper(USER, YEAR, A1, 641, (entry) => ({ ...entry, text: 'nachträglich geändert' }))
    const book = await business.getBook(USER, YEAR, A1)
    expect(book.integrity).toMatchObject({ ok: false, entries: [641] })
    // And no posting builds on it: the 1.282 postings before were checked against their verified copies, this one fails that comparison.
    await expect(business.post(USER, YEAR, A1, invoiceDraft({ ...INVOICES[1]!, number: 'RE-NACH-MANIPULATION' }))).rejects.toMatchObject({ code: 'BOOK_INTEGRITY_BROKEN' })
  })
})
