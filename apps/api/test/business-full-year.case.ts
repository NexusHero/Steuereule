// A full business year with volume (ADR-0101), invented: the garden-supply wholesale of Person A in the
// household of `packages/core/src/engine/self-employed-household.test.ts`. A Gewerbebetrieb that keeps
// books (Bilanz, SKR04, Sollversteuerung, monthly Voranmeldung, Hebesatz 425 %).
//
// Everything is computed from the index of the document: no randomness, the same year on every run.
// `EXPECTED` holds the totals worked out from these figures on paper; the test first checks them
// against the data below and then against what the ledger derives.
import type { BookingDraft, BookingTaxKey } from '@steuereule/core'

export const YEAR = 2025
export const HEBESATZ_PERCENT = 425

const pad = (value: number, width = 2): string => String(value).padStart(width, '0')
const iso = (month: number, day: number, year = YEAR): string => `${year}-${pad(month)}-${pad(day)}`
const euros = (amount: number): number => amount * 100

// SKR04
export const ACCOUNTS = {
  bank: '1800',
  receivables: '1210',
  revenue19: '4400',
  revenue7: '4300',
  revenueIntraEu: '4125',
  revenueEuServices: '4336',
  goods19: '5400',
  goods7: '5300',
  goodsIntraEu7: '5420',
  euServices: '5923',
  rent: '6310',
  salaries: '6020',
  socialSecurity: '6110',
  advertising: '6600',
  energy: '6325',
  insurance: '6400',
  vehicleRunning: '6530',
  freight: '6740',
  tradeTax: '7610',
  privateWithdrawals: '2100',
  privateDeposits: '2180',
  vatPrepayments: '3820',
} as const

// ---------------------------------------------------------------------------------------------------
// Outgoing invoices: 480 to 120 customers, 40 a month

export interface Invoice {
  readonly number: string
  readonly date: string
  /** 0–119. */
  readonly customer: number
  readonly netCents: number
  readonly vatCents: number
  readonly taxKey: Extract<BookingTaxKey, 'ust19' | 'ust7' | 'igLieferung' | 'euLeistung'>
  readonly account: string
  /** The Dutch customer's VAT id on intra-EU supplies and services. */
  readonly vatId: string | null
  /** Paid 21 days after the invoice; null when that falls into the next year. */
  readonly paidOn: string | null
  readonly paidNextYearOn: string | null
}

const CUSTOMERS = 120

/** Customers 1–84 buy at 19 %, 85–102 plants and seeds at 7 %, 103–114 are Dutch garden centres (goods), 115–120 Dutch planners (services). */
function saleOf(customer: number): Pick<Invoice, 'taxKey' | 'account'> & { readonly rate: number } {
  if (customer < 84) return { taxKey: 'ust19', account: ACCOUNTS.revenue19, rate: 19 }
  if (customer < 102) return { taxKey: 'ust7', account: ACCOUNTS.revenue7, rate: 7 }
  if (customer < 114) return { taxKey: 'igLieferung', account: ACCOUNTS.revenueIntraEu, rate: 0 }
  return { taxKey: 'euLeistung', account: ACCOUNTS.revenueEuServices, rate: 0 }
}

function addDays(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() + days)
  return at.toISOString().slice(0, 10)
}

export const INVOICES: readonly Invoice[] = Array.from({ length: 480 }, (_, i) => {
  const customer = (i * 7) % CUSTOMERS
  const sale = saleOf(customer)
  // Whole euros net, 800 € to 2.699 €: the VAT of every invoice is exact to the cent.
  const netEur = 800 + ((i * 137) % 1_900)
  const date = iso(Math.floor(i / 40) + 1, 1 + ((i * 7) % 28))
  const due = addDays(date, 21)
  const inYear = Number(due.slice(0, 4)) === YEAR
  return {
    number: `RE-${YEAR}-${pad(i + 1, 4)}`,
    date,
    customer,
    netCents: euros(netEur),
    vatCents: netEur * sale.rate,
    taxKey: sale.taxKey,
    account: sale.account,
    vatId: sale.rate === 0 ? `NL${800_000_000 + customer}B01` : null,
    paidOn: inYear ? due : null,
    paidNextYearOn: inYear ? null : due,
  }
})

export const customerName = (customer: number): string => `Kunde ${pad(customer + 1, 3)} Gartenbau`
export const customerIban = (customer: number): string => `DE0210010010${pad(customer + 1, 10)}`

export function invoiceDraft(invoice: Invoice): BookingDraft {
  return {
    date: invoice.date,
    documentNumber: invoice.number,
    text: `Lieferung an ${customerName(invoice.customer)}`,
    lines: [
      { account: ACCOUNTS.receivables, side: 'debit', amount: invoice.netCents + invoice.vatCents },
      { account: invoice.account, side: 'credit', amount: invoice.netCents, taxKey: invoice.taxKey, amountIs: 'net' },
    ],
    ...(invoice.vatId !== null ? { counterpartyVatId: invoice.vatId } : {}),
  }
}

// ---------------------------------------------------------------------------------------------------
// Fixed assets, bought by bank transfer and booked by hand with their depreciation facts

export interface AssetPurchase {
  readonly label: string
  readonly date: string
  readonly account: string
  readonly netCents: number
  readonly asset: NonNullable<BookingDraft['asset']>
}

export const ASSET_PURCHASES: readonly AssetPurchase[] = [
  { label: 'Regalanlage Lager', date: iso(1, 15), account: '0640', netCents: euros(8_400), asset: { label: 'Regalanlage Lager', method: 'linear', category: 'workshop_equipment' } },
  { label: 'Lieferwagen', date: iso(3, 10), account: '0540', netCents: euros(42_000), asset: { label: 'Lieferwagen', method: 'linear', category: 'truck' } },
  { label: 'Etikettendrucker', date: iso(4, 22), account: '0670', netCents: euros(420), asset: { label: 'Etikettendrucker', method: 'gwg' } },
  { label: 'Gabelstapler', date: iso(6, 2), account: '0440', netCents: euros(14_400), asset: { label: 'Gabelstapler', method: 'linear', category: 'forklift' } },
  { label: 'Notebook Disposition', date: iso(9, 4), account: '0650', netCents: euros(1_650), asset: { label: 'Notebook Disposition', method: 'linear', category: 'computer' } },
]

export function assetDraft(purchase: AssetPurchase, index: number): BookingDraft {
  const gross = purchase.netCents + (purchase.netCents * 19) / 100
  return {
    date: purchase.date,
    documentNumber: `AN-${YEAR}-${pad(index + 1)}`,
    text: purchase.label,
    lines: [
      { account: purchase.account, side: 'debit', amount: gross, taxKey: 'vst19' },
      { account: ACCOUNTS.bank, side: 'credit', amount: gross },
    ],
    asset: purchase.asset,
  }
}

// ---------------------------------------------------------------------------------------------------
// The bank account of the year: every payment in and out

export interface BankLine {
  readonly date: string
  /** Signed cents: positive is money in. */
  readonly amountCents: number
  readonly counterparty: string
  readonly iban: string
  readonly reference: string
  /** How the line is booked; null for the asset purchases, which are booked already and get ignored. */
  readonly booking: { readonly account: string; readonly taxKey: BookingTaxKey } | null
  /** Net expense in cents (0 for payments that are no expense). */
  readonly expenseCents: number
  /** Input VAT from an invoice inside the payment, in cents. */
  readonly inputVatCents: number
}

interface Supplier {
  readonly name: string
  readonly iban: string
}

const supplier = (number: number, name: string): Supplier => ({ name, iban: `DE0220020020${pad(number, 10)}` })

const SUPPLIERS = {
  goods: [supplier(1, 'Erdenwerk Nord GmbH'), supplier(2, 'Tonwaren Albrecht KG'), supplier(3, 'Gartengeräte Hellwig GmbH'), supplier(4, 'Düngemittel Kranz GmbH')],
  seeds: [supplier(5, 'Saatgut Lindhorst eG'), supplier(6, 'Staudenhof Brook')],
  plantsNl: { name: 'Kwekerij Van Daalen B.V.', iban: 'NL02ABNA0000000007' },
  shopSoftwareNl: { name: 'Winkelwagen Cloud B.V.', iban: 'NL02ABNA0000000008' },
  landlord: supplier(9, 'Hallenvermietung Steinbrück GbR'),
  wages: supplier(10, 'Lohnkonto Belegschaft'),
  socialSecurity: supplier(11, 'Einzugsstelle Sozialversicherung'),
  advertising: supplier(12, 'Anzeigenblatt Donautal'),
  energy: supplier(13, 'Stadtwerke Beispielstadt'),
  insurance: supplier(14, 'Betriebsversicherung Auenland VVaG'),
  fuel: supplier(15, 'Tankstelle am Hafen'),
  freight: supplier(16, 'Spedition Rottmann GmbH'),
  municipality: supplier(17, 'Stadtkasse Beispielstadt'),
  taxOffice: supplier(18, 'Finanzamt Beispielstadt'),
  owner: supplier(19, 'Privatkonto Inhaberin'),
  dealers: supplier(20, 'Händler Anlagegüter'),
} as const

/** A cost paid by transfer: the net in whole euros, the input VAT at `rate` exact to the cent. */
function costLine(date: string, netEur: number, rate: 0 | 7 | 19, to: Supplier, reference: string, account: string): BankLine {
  const vat = netEur * rate
  const taxKey: BookingTaxKey = rate === 19 ? 'vst19' : rate === 7 ? 'vst7' : 'none'
  return { date, amountCents: -(euros(netEur) + vat), counterparty: to.name, iban: to.iban, reference, booking: { account, taxKey }, expenseCents: euros(netEur), inputVatCents: vat }
}

/** Reverse-charge purchases: the net is paid, the ledger adds input and output VAT at once. */
function reverseChargeLine(date: string, netEur: number, to: Supplier, reference: string, account: string, taxKey: 'rcEu19' | 'igErwerb7'): BankLine {
  return { date, amountCents: -euros(netEur), counterparty: to.name, iban: to.iban, reference, booking: { account, taxKey }, expenseCents: euros(netEur), inputVatCents: 0 }
}

function transferLine(date: string, amountCents: number, to: Supplier, reference: string, account: string): BankLine {
  return { date, amountCents, counterparty: to.name, iban: to.iban, reference, booking: { account, taxKey: 'none' }, expenseCents: 0, inputVatCents: 0 }
}

const months = Array.from({ length: 12 }, (_, i) => i + 1)

const COST_LINES: readonly BankLine[] = [
  // Goods at 19 %: 8 a month from four suppliers, 2.000 € to 4.990 € net.
  ...Array.from({ length: 96 }, (_, k) => costLine(iso(Math.floor(k / 8) + 1, 2 + (k % 8) * 3), 2_000 + ((k * 310) % 3_000), 19, SUPPLIERS.goods[k % 4]!, `Wareneinkauf ER-${pad(k + 1, 3)}`, ACCOUNTS.goods19)),
  // Seeds and plants at 7 %: 4 a month from two suppliers, 900 € to 2.390 € net.
  ...Array.from({ length: 48 }, (_, k) => costLine(iso(Math.floor(k / 4) + 1, 4 + (k % 4) * 6), 900 + ((k * 170) % 1_500), 7, SUPPLIERS.seeds[k % 2]!, `Saatgut ER-${pad(k + 1, 3)}`, ACCOUNTS.goods7)),
  // Plants from a Dutch nursery (innergemeinschaftlicher Erwerb, 7 %): 2 a month.
  ...Array.from({ length: 24 }, (_, k) => reverseChargeLine(iso(Math.floor(k / 2) + 1, k % 2 === 0 ? 6 : 20), 1_800 + ((k * 250) % 1_200), SUPPLIERS.plantsNl, `Factuur VD-${pad(k + 1, 3)}`, ACCOUNTS.goodsIntraEu7, 'igErwerb7')),
  // Shop software of a Dutch provider (§ 13b Abs. 1 UStG), rent of the warehouse, payroll, advertising, energy.
  ...months.flatMap((m) => [
    costLine(iso(m, 1), 2_900, 0, SUPPLIERS.landlord, `Hallenmiete ${pad(m)}/${YEAR}`, ACCOUNTS.rent),
    reverseChargeLine(iso(m, 5), 240, SUPPLIERS.shopSoftwareNl, `Abonnement ${pad(m)}/${YEAR}`, ACCOUNTS.euServices, 'rcEu19'),
    costLine(iso(m, 12), 850, 19, SUPPLIERS.advertising, `Anzeige ${pad(m)}/${YEAR}`, ACCOUNTS.advertising),
    costLine(iso(m, 15), 410, 19, SUPPLIERS.energy, `Abschlag Strom ${pad(m)}/${YEAR}`, ACCOUNTS.energy),
    costLine(iso(m, 27), 9_400, 0, SUPPLIERS.wages, `Gehälter ${pad(m)}/${YEAR}`, ACCOUNTS.salaries),
    costLine(iso(m, 27), 1_950, 0, SUPPLIERS.socialSecurity, `Beiträge ${pad(m)}/${YEAR}`, ACCOUNTS.socialSecurity),
    transferLine(iso(m, 28), -euros(6_000), SUPPLIERS.owner, `Privatentnahme ${pad(m)}/${YEAR}`, ACCOUNTS.privateWithdrawals),
  ]),
  ...[1, 4, 7, 10].map((m) => costLine(iso(m, 3), 1_260, 0, SUPPLIERS.insurance, `Betriebshaftpflicht Q${(m + 2) / 3}/${YEAR}`, ACCOUNTS.insurance)),
  // Fuel twice a month, outgoing freight three times a month.
  ...Array.from({ length: 24 }, (_, k) => costLine(iso(Math.floor(k / 2) + 1, k % 2 === 0 ? 9 : 23), 150 + ((k * 17) % 120), 19, SUPPLIERS.fuel, `Tankrechnung ${pad(k + 1, 3)}`, ACCOUNTS.vehicleRunning)),
  ...Array.from({ length: 36 }, (_, k) => costLine(iso(Math.floor(k / 3) + 1, 7 + (k % 3) * 7), 95 + ((k * 13) % 80), 19, SUPPLIERS.freight, `Fracht ${pad(k + 1, 3)}`, ACCOUNTS.freight)),
  // Gewerbesteuer-Vorauszahlungen (§ 19 GewStG): 15.2., 15.5., 15.8., 15.11.; an expense of the book, none for the tax (§ 4 Abs. 5b EStG).
  ...[2, 5, 8, 11].map((m) => ({ ...costLine(iso(m, 15), 4_500, 0, SUPPLIERS.municipality, `Gewerbesteuer-Vorauszahlung ${pad(m)}/${YEAR}`, ACCOUNTS.tradeTax) })),
]

const ASSET_LINES: readonly BankLine[] = ASSET_PURCHASES.map((p, i) => ({
  date: p.date,
  amountCents: -(p.netCents + (p.netCents * 19) / 100),
  counterparty: SUPPLIERS.dealers.name,
  iban: SUPPLIERS.dealers.iban,
  reference: `Rechnung Anlagegut ${pad(i + 1)}`,
  booking: null,
  expenseCents: 0,
  inputVatCents: (p.netCents * 19) / 100,
}))

const monthOf = (date: string): number => Number(date.slice(5, 7))

/**
 * The Voranmeldung of a month on paper (§ 18 UStG): 19 % and 7 % on the net turnover of the invoices
 * dated in it (Sollversteuerung) less the input VAT of the invoices paid in it. The intra-EU acquisitions
 * and the § 13b service are owed and deducted in the same month, so they cancel.
 */
export function vatDueCents(month: number): number {
  const output = INVOICES.filter((i) => monthOf(i.date) === month).reduce((sum, i) => sum + i.vatCents, 0)
  const input = [...COST_LINES, ...ASSET_LINES].filter((l) => monthOf(l.date) === month).reduce((sum, l) => sum + l.inputVatCents, 0)
  return output - input
}

/** January to November are paid (or refunded) on the 10th of the next month; December falls into the next year. */
const VAT_PAYMENT_LINES: readonly BankLine[] = months.slice(0, 11).map((m) => transferLine(iso(m + 1, 10), -vatDueCents(m), SUPPLIERS.taxOffice, `Umsatzsteuer-Voranmeldung ${pad(m)}/${YEAR}`, ACCOUNTS.vatPrepayments))

const CUSTOMER_PAYMENT_LINES: readonly BankLine[] = INVOICES.filter((i) => i.paidOn !== null).map((i) => ({
  date: i.paidOn!,
  amountCents: i.netCents + i.vatCents,
  counterparty: customerName(i.customer),
  iban: customerIban(i.customer),
  reference: i.number,
  booking: { account: ACCOUNTS.receivables, taxKey: 'none' as const },
  expenseCents: 0,
  inputVatCents: 0,
}))

/** The owner's deposit that opens the account. */
const DEPOSIT_LINE: BankLine = transferLine(iso(1, 2), euros(60_000), SUPPLIERS.owner, 'Einlage Betriebskonto', ACCOUNTS.privateDeposits)

/** All lines of the year in the order of the statement. */
export const BANK_LINES: readonly BankLine[] = [DEPOSIT_LINE, ...COST_LINES, ...ASSET_LINES, ...VAT_PAYMENT_LINES, ...CUSTOMER_PAYMENT_LINES]
  .map((line, index) => ({ line, index }))
  .sort((a, b) => a.line.date.localeCompare(b.line.date) || a.index - b.index)
  .map(({ line }) => line)

/** The payments of the December invoices arrive in January of the next year: on the statement, outside the book. */
export const NEXT_YEAR_LINES: readonly BankLine[] = INVOICES.filter((i) => i.paidNextYearOn !== null).map((i) => ({
  date: i.paidNextYearOn!,
  amountCents: i.netCents + i.vatCents,
  counterparty: customerName(i.customer),
  iban: customerIban(i.customer),
  reference: i.number,
  booking: null,
  expenseCents: 0,
  inputVatCents: 0,
}))

export const OWN_IBAN = 'DE02300300300000004711'

/** A statement in the „CSV-CAMT V2“ layout of the Sparkassen. */
export function sparkasseCsv(lines: readonly BankLine[]): string {
  const header = ['Auftragskonto', 'Buchungstag', 'Valutadatum', 'Buchungstext', 'Verwendungszweck', 'Beguenstigter/Zahlungspflichtiger', 'Kontonummer/IBAN', 'Betrag', 'Waehrung', 'Kundenreferenz (End-to-End)']
  const day = (date: string): string => `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(2, 4)}`
  const amount = (cents: number): string => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)},${pad(Math.abs(cents) % 100)}`
  const rows = lines.map((l) => [OWN_IBAN, day(l.date), day(l.date), l.amountCents < 0 ? 'UEBERWEISUNG' : 'GUTSCHRIFT', l.reference, l.counterparty, l.iban, amount(l.amountCents), 'EUR', ''])
  return [header, ...rows].map((row) => row.map((field) => `"${field}"`).join(';')).join('\n')
}

// ---------------------------------------------------------------------------------------------------
// The totals on paper

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)
const netOf = (taxKey: Invoice['taxKey']): number => sum(INVOICES.filter((i) => i.taxKey === taxKey).map((i) => i.netCents))

/** What the data above adds up to, in cents: the bridge from the generator to the pinned figures. */
export const DATA_TOTALS = {
  customers: new Set(INVOICES.map((i) => i.customer)).size,
  revenue19: netOf('ust19'),
  revenue7: netOf('ust7'),
  revenueIntraEu: netOf('igLieferung'),
  revenueEuServices: netOf('euLeistung'),
  expenses: sum(COST_LINES.map((l) => l.expenseCents)),
  tradeTaxPrepayments: sum(COST_LINES.filter((l) => l.booking?.account === ACCOUNTS.tradeTax).map((l) => l.expenseCents)),
  inputVat: sum([...COST_LINES, ...ASSET_LINES].map((l) => l.inputVatCents)),
  assetCost: sum(ASSET_PURCHASES.map((p) => p.netCents)),
  bankBalance: sum(BANK_LINES.map((l) => l.amountCents)),
  openReceivables: sum(INVOICES.filter((i) => i.paidOn === null).map((i) => i.netCents + i.vatCents)),
  vatDueByMonth: months.map(vatDueCents),
} as const

/**
 * The year on paper, in euros.
 *
 * Revenue (net): 19 % 587.124 € + 7 % 125.840 € + intra-EU supplies 80.780 € + EU services 40.976 € = 834.720 €.
 * Expenses (net): goods 19 % 336.600 + goods 7 % 77.460 + Dutch plants 57.000 + shop software 2.880 + rent 34.800
 *   + salaries 112.800 + social security 23.400 + advertising 10.200 + energy 4.920 + insurance 5.040 + fuel 5.052
 *   + freight 4.810 + Gewerbesteuer-Vorauszahlungen 18.000 = 692.962 €.
 * AfA (§ 7 Abs. 1 EStG, by months, AfA-Tabelle AV): shelving 8.400 / 14 years = 600 €; van 42.000 / 9 years × 10/12
 *   = 3.888,89 €; forklift 14.400 / 8 years × 7/12 = 1.050 €; notebook 1.650 € in full (BMF 22.02.2022);
 *   label printer 420 € as GWG (§ 6 Abs. 2 EStG) = 7.608,89 €.
 * Jahresüberschuss: 834.720 − 692.962 − 7.608,89 = 134.149,11 €.
 * Steuerlicher Gewinn: + 18.000 € Gewerbesteuer (§ 4 Abs. 5b EStG) = 152.149,11 €.
 */
export const EXPECTED = {
  invoices: 480,
  customers: 120,
  bankLines: 797,
  bankLinesNextYear: 20,
  journalEntries: 480 + 5 + 792 + 5,
  revenue: { standard: 587_124, reduced: 125_840, intraEu: 80_780, euServices: 40_976, total: 834_720 },
  expensesEur: 692_962,
  depreciationEur: 7_608.89,
  bookProfitEur: 134_149.11,
  taxProfitEur: 152_149.11,
  vat: {
    // 19 % of 587.124 € and 7 % of 125.840 €.
    outputStandardEur: 111_553.56,
    outputReducedEur: 8_808.8,
    // 7 % of 57.000 € (ig. Erwerb) + 19 % of 2.880 € (§ 13b): owed and deducted.
    reverseChargeEur: 4_537.2,
    // From invoices: 19 % of (336.600 + 10.200 + 4.920 + 5.052 + 4.810 + 66.870 of assets) + 7 % of 77.460.
    inputFromInvoicesEur: 86_828.08,
    // 111.553,56 + 8.808,80 − 86.828,08.
    yearEur: 33_534.28,
    dueByMonthEur: [3_222.2, 3_868.37, -4_300.6, 2_897.95, 4_932.72, 497.55, 4_434.3, 4_173.07, 2_479.4, 4_261.65, 3_199.62, 3_868.05],
    /** March: the van's input VAT of 7.980 € turns the month into a refund. */
    march: { '81': 46_260, '86': 15_267, '41': 5_914, '21': 2_519, '93': 4_650, '46': 240, '47': 45.6, '66': 14_158.69, '61': 325.5, '67': 45.6, '83': -4_300.6 },
  },
  balance: {
    // Cost 66.870 € less AfA 7.608,89 €.
    fixedAssetsEur: 59_261.11,
    // The 20 invoices of December that are paid in January.
    receivablesEur: 39_942.85,
    bankEur: 26_813.2,
    // The Voranmeldung of December, due on 10 January.
    vatLiabilityEur: 3_868.05,
    // Deposit 60.000 − withdrawals 72.000 + Jahresüberschuss 134.149,11.
    equityEur: 122_149.11,
    totalEur: 126_017.16,
  },
  tradeTax: {
    // § 11 GewStG: 152.149,11 → 152.100 − 24.500 = 127.600 € × 3,5 % = 4.466 €; × 425 % = 18.980,50 €.
    baseAmountEur: 4_466,
    tradeTaxEur: 18_980.5,
  },
} as const
