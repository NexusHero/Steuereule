import { businessMoneyColumns, readBusinessFacts, storeBusinessFacts } from '../prisma/business-money.js'
import { readAssetFacts, storeAssetFacts } from '../prisma/asset-money.js'
import { readPayroll, storePayroll } from '../prisma/payroll-money.js'
import { minorStorageEnabled } from '../prisma/tax-money.js'
import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { asCents, canonicalJson, type BookingTaxKey, type ChartOfAccounts, type BookkeepingMode, type JournalEntry, type JournalLine, type LogRecord } from '@steuereule/core'
import { ConflictError } from '../common/domain-error.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type {
  BankTransactionRecord,
  BookAppend,
  BookingRuleRecord,
  BookRecord,
  BusinessPerson,
  BusinessRef,
  BusinessProfilePatch,
  BusinessProfileRecord,
  BusinessRepository,
  FixedAssetRecord,
  LoadedBook,
  NewFixedAsset,
  PayrollRunRecord,
} from './business.repository.js'

function toPayrollRun(row: { id: string; taxYear: number; person: string; business: number; month: number; kind: string; employee: string; amounts: string; entryNumber: number | null }): PayrollRunRecord {
  return {
    id: row.id,
    taxYear: row.taxYear,
    person: row.person === 'B' ? 'B' : 'A',
    business: row.business,
    month: row.month,
    kind: row.kind === 'minijob' ? 'minijob' : 'regulaer',
    employee: row.employee,
    amounts: readPayroll(row.amounts),
    entryNumber: row.entryNumber,
  }
}

type Tx = Pick<EncryptedPrismaClient, 'ledger' | 'journalEntry' | 'journalLine' | 'ledgerLogRecord' | 'fixedAsset' | '$queryRaw'>

/** SHA-256 over the canonical plaintext: the stored hash does not depend on the field encryption. */
export function entryContentHash(entry: JournalEntry): string {
  return createHash('sha256').update(canonicalJson(entry)).digest('hex')
}

function toProfile(row: {
  id: string
  userId: string
  taxYear: number
  person: string
  business: number
  kind: string | null
  professionAnswers: string | null
  suggestion: string | null
  name: string | null
  mode: string
  chart: string
  smallBusiness: boolean
  vatMethod: string
  municipalityAgs: string | null
  multiplierOverride: string | null
  startDate: string | null
  vatPrepayments: string | null
  vatPeriodFacts: string | null
  disposalFacts: string | null
  retainedFacts: string | null
  tradeTaxInputs: string | null
  lossFacts: string | null
  partnershipShares: string | null
  procedureDoc: string | null
}): BusinessProfileRecord {
  return {
    id: row.id,
    userId: row.userId,
    taxYear: row.taxYear,
    person: row.person === 'B' ? 'B' : 'A',
    business: row.business,
    kind: row.kind === 'freiberuf' || row.kind === 'gewerbe' ? row.kind : null,
    professionAnswers: row.professionAnswers,
    suggestion: row.suggestion,
    name: row.name,
    mode: row.mode === 'bilanz' ? 'bilanz' : 'euer',
    chart: row.chart === 'SKR04' ? 'SKR04' : 'SKR03',
    smallBusiness: row.smallBusiness,
    vatMethod: row.vatMethod === 'soll' ? 'soll' : 'ist',
    municipalityAgs: row.municipalityAgs,
    multiplierOverride: row.multiplierOverride,
    startDate: row.startDate,
    vatPrepayments: row.vatPrepayments,
    vatPeriodFacts: readBusinessFacts(row.vatPeriodFacts),
    disposalFacts: readBusinessFacts(row.disposalFacts),
    retainedFacts: readBusinessFacts(row.retainedFacts),
    tradeTaxInputs: readBusinessFacts(row.tradeTaxInputs),
    lossFacts: readBusinessFacts(row.lossFacts),
    partnershipShares: readBusinessFacts(row.partnershipShares),
    procedureDoc: row.procedureDoc,
  }
}

function toBook(row: { id: string; chart: string; mode: string; lockedThrough: string | null }): BookRecord {
  return { id: row.id, chart: row.chart === 'SKR04' ? 'SKR04' : 'SKR03', mode: row.mode === 'bilanz' ? 'bilanz' : 'euer', lockedThrough: row.lockedThrough }
}

function toAsset(row: {
  id: string
  taxYear: number
  person: string
  business: number
  label: string
  account: string
  acquisitionDate: string
  acquisitionCost: string
  method: string
  category: string | null
  usefulLifeYears: number | null
  specialDepreciation: string | null
  disposal: string | null
  buildingFacts: string | null
  vatCorrection: string | null
}): FixedAssetRecord {
  return {
    id: row.id,
    taxYear: row.taxYear,
    person: row.person === 'B' ? 'B' : 'A',
    business: row.business,
    label: row.label,
    account: row.account,
    acquisitionDate: row.acquisitionDate,
    acquisitionCost: asCents(Number(row.acquisitionCost)),
    method: row.method,
    category: row.category,
    usefulLifeYears: row.usefulLifeYears,
    specialDepreciation: readAssetFacts(row.specialDepreciation),
    disposal: row.disposal,
    buildingFacts: row.buildingFacts,
    vatCorrection: row.vatCorrection,
  }
}

/** Rebuilds the core entry from its rows, the same shape `postEntry` produced and the log holds. */
function toEntry(row: {
  number: number
  date: string
  documentNumber: string
  receiptRef: string | null
  text: string
  regularPayment: string | null
  reversalOf: number | null
  counterpartyVatId?: string | null
  lines: { account: string; side: string; amount: string; taxKey: string; taxPart: string | null }[]
}): JournalEntry {
  return {
    number: row.number,
    date: row.date,
    documentNumber: row.documentNumber,
    receiptRef: row.receiptRef,
    text: row.text,
    lines: row.lines.map(
      (l): JournalLine => ({
        account: l.account,
        side: l.side === 'credit' ? 'credit' : 'debit',
        amount: asCents(Number(l.amount)),
        taxKey: l.taxKey as BookingTaxKey,
        taxPart: l.taxPart === 'base' || l.taxPart === 'tax' ? l.taxPart : null,
      }),
    ),
    regularPayment: row.regularPayment === null ? null : (JSON.parse(row.regularPayment) as JournalEntry['regularPayment']),
    reversalOf: row.reversalOf,
    // Only when there is one: an absent id keeps the canonical JSON, and with it the hash, of older entries.
    ...(row.counterpartyVatId ? { counterpartyVatId: row.counterpartyVatId } : {}),
  }
}

/** Bank transactions one book keeps (ADR-0109). */
export const MAX_BANK_TRANSACTIONS_PER_BOOK = 20_000

@Injectable()
export class PrismaBusinessRepository implements BusinessRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async findProfile(userId: string, taxYear: number, ref: BusinessRef): Promise<BusinessProfileRecord | null> {
    const row = await this.prisma.businessProfile.findUnique({ where: { userId_taxYear_person_business: { userId, taxYear, ...ref } } })
    return row ? toProfile(row) : null
  }

  async listProfiles(userId: string, taxYear: number, person: BusinessPerson): Promise<BusinessProfileRecord[]> {
    const rows = await this.prisma.businessProfile.findMany({ where: { userId, taxYear, person }, orderBy: { business: 'asc' } })
    return rows.map(toProfile)
  }

  async saveProfile(userId: string, taxYear: number, ref: BusinessRef, patch: BusinessProfilePatch): Promise<BusinessProfileRecord> {
    const data = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined).map(([key, value]) => [
      key, businessMoneyColumns.has(key) && typeof value === 'string' ? storeBusinessFacts(value, minorStorageEnabled()) : value,
    ]))
    const row = await this.prisma.businessProfile.upsert({
      where: { userId_taxYear_person_business: { userId, taxYear, ...ref } },
      create: { userId, taxYear, ...ref, ...data },
      update: data,
    })
    return toProfile(row)
  }

  /**
   * Profile and book of a further business go together or not at all (H2-8). The book's guard lets an empty
   * book (no entries, log records or bank transactions) be deleted without an erasure grant; the `none` filters
   * keep to exactly that, so a book with a record is never touched here.
   */
  async deleteProfile(userId: string, taxYear: number, ref: BusinessRef): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.businessProfile.deleteMany({ where: { userId, taxYear, ...ref } })
      await tx.ledger.deleteMany({ where: { userId, taxYear, ...ref, entries: { none: {} }, logRecords: { none: {} }, bankTransactions: { none: {} } } })
    })
  }

  private async load(tx: Tx, book: BookRecord): Promise<LoadedBook> {
    const [entries, log] = await Promise.all([
      tx.journalEntry.findMany({ where: { ledgerId: book.id }, orderBy: { number: 'asc' }, include: { lines: { orderBy: { position: 'asc' } } } }),
      tx.ledgerLogRecord.findMany({ where: { ledgerId: book.id }, orderBy: { seq: 'asc' } }),
    ])
    return {
      book,
      ledger: { chart: book.chart, mode: book.mode, entries: entries.map(toEntry), lockedThrough: book.lockedThrough },
      log: log.map((r) => ({ seq: r.seq, at: r.at, kind: r.kind as LogRecord['kind'], payload: JSON.parse(r.payload) as unknown, prevHash: r.prevHash, hash: r.hash })),
      sources: new Map(entries.map((e) => [e.number, e.source])),
      drafts: new Map(entries.filter((e) => e.draft !== null).map((e) => [e.number, e.draft!])),
    }
  }

  async loadBook(userId: string, taxYear: number, ref: BusinessRef): Promise<LoadedBook | null> {
    const row = await this.prisma.ledger.findUnique({ where: { userId_taxYear_person_business: { userId, taxYear, ...ref } } })
    return row ? this.load(this.prisma, toBook(row)) : null
  }

  async changeBook<T>(
    userId: string,
    taxYear: number,
    ref: BusinessRef,
    frame: { readonly chart: ChartOfAccounts; readonly mode: BookkeepingMode },
    work: (book: LoadedBook) => { readonly result: T; readonly append: BookAppend } | Promise<{ readonly result: T; readonly append: BookAppend }>,
  ): Promise<T> {
    return this.prisma.$transaction(async (raw) => {
      const tx = raw as unknown as Tx
      const existing = await tx.ledger.findUnique({ where: { userId_taxYear_person_business: { userId, taxYear, ...ref } } })
      const created = existing ?? (await tx.ledger.create({ data: { userId, taxYear, ...ref, chart: frame.chart, mode: frame.mode } }))
      // The row lock serialises every change of one book: gapless numbers, one chain.
      await tx.$queryRaw`SELECT "id" FROM "Buch" WHERE "id" = ${created.id} FOR UPDATE`
      const loaded = await this.load(tx, toBook(created))
      const { result, append } = await work(loaded)
      await this.write(tx, created.id, userId, taxYear, append)
      return result
    })
  }

  private async write(tx: Tx, ledgerId: string, userId: string, taxYear: number, append: BookAppend): Promise<void> {
    for (const { entry, source, draft } of append.entries ?? []) {
      const row = await tx.journalEntry.create({
        data: {
          ledgerId,
          userId,
          taxYear,
          number: entry.number,
          date: entry.date,
          documentNumber: entry.documentNumber,
          receiptRef: entry.receiptRef,
          text: entry.text,
          regularPayment: entry.regularPayment === null ? null : JSON.stringify(entry.regularPayment),
          reversalOf: entry.reversalOf,
          counterpartyVatId: entry.counterpartyVatId ?? null,
          source,
          draft: draft ?? null,
          contentHash: entryContentHash(entry),
        },
      })
      await tx.journalLine.createMany({
        data: entry.lines.map((line, position) => ({
          entryId: row.id,
          userId,
          taxYear,
          position: position + 1,
          account: line.account,
          side: line.side,
          amount: String(asCents(line.amount)),
          taxKey: line.taxKey,
          taxPart: line.taxPart,
        })),
      })
    }
    if (append.log?.length) {
      await tx.ledgerLogRecord.createMany({
        data: append.log.map((record) => ({
          ledgerId,
          userId,
          taxYear,
          seq: record.seq,
          at: record.at,
          kind: record.kind,
          payload: canonicalJson(record.payload),
          prevHash: record.prevHash,
          hash: record.hash,
        })),
      })
    }
    if (append.assets?.length) {
      await tx.fixedAsset.createMany({ data: append.assets.map((asset) => ({ userId, ...asset, specialDepreciation: storeAssetFacts(asset.specialDepreciation, minorStorageEnabled()), acquisitionCost: String(asCents(asset.acquisitionCost)) })) })
    }
    if (append.lockedThrough !== undefined) {
      await tx.ledger.update({ where: { id: ledgerId }, data: { lockedThrough: append.lockedThrough } })
    }
  }

  async listAssets(userId: string, ref: BusinessRef, throughYear: number): Promise<FixedAssetRecord[]> {
    const rows = await this.prisma.fixedAsset.findMany({ where: { userId, ...ref, taxYear: { lte: throughYear } }, orderBy: { createdAt: 'asc' } })
    return rows.map(toAsset)
  }

  async createAsset(userId: string, asset: NewFixedAsset): Promise<FixedAssetRecord> {
    const row = await this.prisma.fixedAsset.create({ data: { userId, ...asset, specialDepreciation: storeAssetFacts(asset.specialDepreciation, minorStorageEnabled()), acquisitionCost: String(asCents(asset.acquisitionCost)) } })
    return toAsset(row)
  }

  async setAssetFacts(userId: string, assetId: string, facts: { readonly specialDepreciation?: string | null; readonly vatCorrection?: string | null }): Promise<FixedAssetRecord | null> {
    const data = facts.specialDepreciation === undefined ? facts : { ...facts, specialDepreciation: storeAssetFacts(facts.specialDepreciation, minorStorageEnabled()) }
    const { count } = await this.prisma.fixedAsset.updateMany({ where: { id: assetId, userId }, data })
    if (count === 0) return null
    const row = await this.prisma.fixedAsset.findFirst({ where: { id: assetId, userId } })
    return row ? toAsset(row) : null
  }

  async setAssetDisposal(userId: string, assetId: string, disposal: string): Promise<FixedAssetRecord | null> {
    const { count } = await this.prisma.fixedAsset.updateMany({ where: { id: assetId, userId }, data: { disposal } })
    if (count === 0) return null
    const row = await this.prisma.fixedAsset.findFirst({ where: { id: assetId, userId } })
    return row ? toAsset(row) : null
  }

  async listBankTransactions(userId: string, taxYear: number, ref: BusinessRef): Promise<BankTransactionRecord[]> {
    const book = await this.prisma.ledger.findUnique({ where: { userId_taxYear_person_business: { userId, taxYear, ...ref } } })
    if (!book) return []
    const rows = await this.prisma.bankTransaction.findMany({ where: { ledgerId: book.id, userId }, orderBy: { createdAt: 'asc' }, take: MAX_BANK_TRANSACTIONS_PER_BOOK })
    return rows.map(toBankTransaction)
  }

  async findBankTransaction(userId: string, taxYear: number, ref: BusinessRef, id: string): Promise<BankTransactionRecord | null> {
    const book = await this.prisma.ledger.findUnique({ where: { userId_taxYear_person_business: { userId, taxYear, ...ref } } })
    if (!book) return null
    const row = await this.prisma.bankTransaction.findFirst({ where: { id, ledgerId: book.id, userId } })
    return row ? toBankTransaction(row) : null
  }

  async addBankTransactions(
    userId: string,
    taxYear: number,
    ref: BusinessRef,
    frame: { readonly chart: ChartOfAccounts; readonly mode: BookkeepingMode },
    transactions: readonly { readonly fingerprint: string; readonly amount: number; readonly details: string }[],
  ): Promise<number> {
    const book = await this.prisma.ledger.upsert({
      where: { userId_taxYear_person_business: { userId, taxYear, ...ref } },
      create: { userId, taxYear, ...ref, chart: frame.chart, mode: frame.mode },
      update: {},
    })
    const known = new Set((await this.prisma.bankTransaction.findMany({ where: { ledgerId: book.id }, select: { fingerprint: true } })).map((r) => r.fingerprint))
    const fresh: typeof transactions[number][] = []
    for (const tx of transactions) {
      if (known.has(tx.fingerprint)) continue
      known.add(tx.fingerprint)
      fresh.push(tx)
    }
    if (fresh.length === 0) return 0
    // One book holds this many transactions at most (a year of a busy account is a few thousand), so the list
    // and the import stay bounded however often a file is uploaded (ADR-0109).
    // `known` already holds the fresh fingerprints: it is the book after the import.
    if (known.size > MAX_BANK_TRANSACTIONS_PER_BOOK) {
      throw new ConflictError('BANK_TRANSACTIONS_LIMIT', 'In diesem Buch sind schon sehr viele Kontoumsätze. Weitere kann die SteuerEule nicht aufnehmen.')
    }
    const { count } = await this.prisma.bankTransaction.createMany({
      data: fresh.map((tx) => ({ ledgerId: book.id, userId, taxYear, fingerprint: tx.fingerprint, amount: String(bankUnits(tx.amount)), details: tx.details })),
      skipDuplicates: true,
    })
    return count
  }

  async setBankTransactionStatus(userId: string, id: string, status: BankTransactionRecord['status'], entryNumber: number | null, details?: string): Promise<void> {
    await this.prisma.bankTransaction.updateMany({ where: { id, userId }, data: { status, entryNumber, ...(details !== undefined && { details }) } })
  }

  async listPayrollRuns(userId: string, taxYear: number, ref: BusinessRef): Promise<PayrollRunRecord[]> {
    const rows = await this.prisma.payrollRun.findMany({ where: { userId, taxYear, ...ref }, orderBy: [{ month: 'asc' }, { createdAt: 'asc' }] })
    return rows.map(toPayrollRun)
  }

  async addPayrollRun(userId: string, run: Omit<PayrollRunRecord, 'id'>): Promise<PayrollRunRecord> {
    return toPayrollRun(await this.prisma.payrollRun.create({ data: { userId, ...run, amounts: storePayroll(run.amounts, minorStorageEnabled()) } }))
  }

  async listRules(userId: string, person: BusinessPerson): Promise<BookingRuleRecord[]> {
    const rows = await this.prisma.bookingRule.findMany({ where: { userId, person }, orderBy: { createdAt: 'asc' } })
    return rows.map((r) => ({ id: r.id, person: r.person === 'B' ? 'B' : 'A', criteria: r.criteria, account: r.account, taxKey: r.taxKey, text: r.text }))
  }

  async createRule(userId: string, rule: Omit<BookingRuleRecord, 'id'>): Promise<BookingRuleRecord> {
    const row = await this.prisma.bookingRule.create({ data: { userId, ...rule } })
    return { id: row.id, person: row.person === 'B' ? 'B' : 'A', criteria: row.criteria, account: row.account, taxKey: row.taxKey, text: row.text }
  }
}

function bankUnits(value: string | bigint | number): number {
  const count = Number(value)
  // Statements imported before zero filtering may still contain non-postable lines.
  // They must stay readable and individually dismissible.
  if (!Number.isSafeInteger(count)) throw new RangeError('Expected whole bank units')
  return count
}

function toBankTransaction(r: { id: string; fingerprint: string; amount: string | bigint | number; details: string; status: string; entryNumber: number | null }): BankTransactionRecord {
  return {
    id: r.id,
    fingerprint: r.fingerprint,
    amount: bankUnits(r.amount),
    details: r.details,
    status: r.status === 'gebucht' || r.status === 'ignoriert' ? r.status : 'offen',
    entryNumber: r.entryNumber,
  }
}
