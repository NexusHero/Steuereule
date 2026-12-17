import { Inject, Injectable } from '@nestjs/common'
import {
  asCents, type Cents,
  disposalGainCents,
  retainedProfitTaxCents,
  type RetainedProfit,
  applyLossesCents,
  balanceSheet,
  carryBackLossCents,
  closingBalances,
  euerProfitCents,
  euerTotals,
  incomeStatement,
  lossRulesCents,
  openingEntryDraft,
  tradeTaxReturnCents,
  tradeTaxBookFacts,
  landDeductionCents,
  type FinancingComponents,
  type JournalEntry,
  type Ledger,
  type TradeTaxReturn,
} from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { ConflictError, InvalidInputError, NotFoundError } from '../common/domain-error.js'
import type { BusinessRef, BusinessProfileRecord } from './business.repository.js'
import { bookIntegrity, deductibleByKeyInCents } from './business-ledger.js'
import { HebesatzDirectory, type HebesatzLookup } from './hebesatz.js'
import { BusinessContext } from './business-context.js'
import { LedgerService } from './ledger.service.js'
import { HEBESATZ_DIRECTORY } from './business.tokens.js'
import { balanceSheetProfitOf, ledgerCall, parseJson, privateBalanceCents, profitInCents } from './business-helpers.js'
import type { AppliedMultiplier, DisposalFacts, LossFacts, RetainedFacts, TradeTaxInputs } from './views.js'

/** The financing items the book holds on their own accounts (§ 8 Nr. 1 Buchst. a, d, e GewStG). */
export const BOOK_FINANCING_KEYS = ['debtChargesEur', 'rentMovableEur', 'rentImmovableEur'] as const satisfies readonly (keyof FinancingComponents)[]
export type BookFinancingKey = (typeof BOOK_FINANCING_KEYS)[number]

/**
 * The stored Gewerbesteuer facts with every financing item the user left open taken from the book
 * (ADR-0101 §22): what the user typed wins, an untouched item is the sum of its accounts.
 */
export function tradeTaxInputsWithBook(ledger: Ledger, stored: TradeTaxInputs, year: number): { inputs: TradeTaxInputs; book: Record<BookFinancingKey, Cents>; fromBook: BookFinancingKey[] } {
  const facts = tradeTaxBookFacts(ledger, year)
  const book: Record<BookFinancingKey, Cents> = {
    debtChargesEur: asCents(facts.debtChargesCents),
    rentMovableEur: asCents(facts.rentMovableCents),
    rentImmovableEur: asCents(facts.rentImmovableCents),
  }
  const fromBook = BOOK_FINANCING_KEYS.filter((key) => stored.financing?.[key] === undefined && book[key] > 0)
  if (fromBook.length === 0) return { inputs: stored, book, fromBook }
  const financing: FinancingComponents<Cents> = { ...stored.financing, ...Object.fromEntries(fromBook.map((key) => [key, book[key]])) }
  return { inputs: { ...stored, financing }, book, fromBook }
}

/**
 * What the year's book yields for the taxes on the profit (ADR-0101 §5, §9, §10, §15, §22): the closing
 * and its carry-forward, the Gewerbesteuer with the Hebesatz, the losses and the special tariffs.
 */
@Injectable()
export class BusinessTaxService {
  constructor(
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(BusinessContext) private readonly context: BusinessContext,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(HEBESATZ_DIRECTORY) private readonly hebesaetze: HebesatzDirectory,
  ) {}

  async closing(userId: string, year: number, ref: BusinessRef) {
    await this.context.assertOpen(userId, year)
    const { book, ledger } = await this.context.loaded(userId, year, ref)
    const integrity = book ? bookIntegrity(book.ledger, book.log) : ({ ok: true, entries: 0, headHash: null } as const)
    await this.audit.append({ userId, action: 'READ', resource: 'selbststaendig' })
    if (ledger.mode === 'euer') {
      const totals = euerTotals(ledger, year)
      const profit = euerProfitCents(year, deductibleByKeyInCents(totals))
      return { mode: 'euer' as const, integrity, euer: { totals, profit }, bilanz: null }
    }
    const statement = incomeStatement(ledger, year)
    const sheet = ledgerCall(() => balanceSheet(ledger, year))
    const balances = ledgerCall(() => closingBalances(ledger, year))
    return { mode: 'bilanz' as const, integrity, euer: null, bilanz: { incomeStatement: statement, balanceSheet: sheet, closingBalances: balances, openingEntry: openingEntryDraft(ledger.chart, balances, year + 1) } }
  }

  /** Carries the closing balances into the next year's book as its Eröffnungsbilanz entry. */
  async carryForward(userId: string, year: number, ref: BusinessRef): Promise<JournalEntry> {
    const closing = await this.closing(userId, year, ref)
    if (closing.bilanz === null) throw new InvalidInputError('CARRY_FORWARD_BILANZ_ONLY', 'Eine Eröffnungsbilanz gibt es nur bei der Bilanz.')
    if (!closing.integrity.ok) throw new ConflictError('BOOK_INTEGRITY_BROKEN', closing.integrity.reason)
    const next = year + 1
    // The next year's own profile decides its frame; without one it continues this year's.
    const [nextFrame, thisFrame] = await Promise.all([this.context.frame(userId, next, ref), this.context.frame(userId, year, ref)])
    const profile = nextFrame.profile
    const frame = profile ? { chart: nextFrame.chart, mode: nextFrame.mode } : { chart: thisFrame.chart, mode: 'bilanz' as const }
    const [entry] = await this.ledger.postDrafts(userId, next, ref, frame, profile, (book) => {
      if ([...book.sources.values()].includes('eb')) throw new ConflictError('OPENING_ENTRY_EXISTS', `Die Eröffnungsbilanz ${next} ist schon gebucht.`)
      return [{ draft: closing.bilanz!.openingEntry, source: 'eb' }]
    })
    await this.audit.append({ userId, action: 'WRITE', resource: 'selbststaendig' })
    return entry!
  }

  lookupHebesatz(year: number, name: string, land?: string): HebesatzLookup {
    return this.hebesaetze.lookup(year, name, land)
  }

  /** The multiplier: the user's correction first, then the table by AGS; null when neither is there. */
  private multiplierOf(profile: BusinessProfileRecord | null, year: number): AppliedMultiplier | null {
    if (profile?.multiplierOverride) return { percent: Number(profile.multiplierOverride), source: 'korrektur', tableYear: null, note: null }
    if (!profile?.municipalityAgs) return null
    const found = this.hebesaetze.byAgs(year, profile.municipalityAgs)
    return found ? { percent: found.municipality.multiplierPercent, source: 'tabelle', tableYear: found.tableYear, note: found.note } : null
  }

  tradeTaxOf(ledger: Ledger, profile: BusinessProfileRecord | null, year: number): { status: 'berechnet'; result: TradeTaxReturn<Cents>; multiplier: AppliedMultiplier; profitEur: Cents; inputs: TradeTaxInputs; bookFinancing: Record<BookFinancingKey, Cents>; fromBook: BookFinancingKey[] } | { status: 'offen'; missing: string[] } | { status: 'entfaellt'; reason: string } {
    if (profile?.kind !== 'gewerbe') return { status: 'entfaellt', reason: 'Freiberufler zahlen keine Gewerbesteuer.' }
    const multiplier = this.multiplierOf(profile, year)
    if (multiplier === null) return { status: 'offen', missing: ['hebesatz'] }
    const { inputs, book, fromBook } = tradeTaxInputsWithBook(ledger, parseJson<TradeTaxInputs>(profile.tradeTaxInputs, {}), year)
    const result = tradeTaxReturnCents({
      year,
      profitEur: profitInCents(ledger, year),
      financing: inputs.financing,
      otherAdditionsEur: inputs.otherAdditionsEur,
      landDeductionEur: landDeductionCents(year, { einheitswertEur: inputs.einheitswertEur }),
      otherDeductionsEur: inputs.otherDeductionsEur,
      lossCarriedForwardEur: inputs.lossCarriedForwardEur,
      multiplierPercent: multiplier.percent,
    })
    return { status: 'berechnet', result, multiplier, profitEur: profitInCents(ledger, year), inputs, bookFinancing: book, fromBook }
  }

  /** The year before as the app booked it, or null when it has no book there (nothing to suggest from). */
  private async priorYear(userId: string, year: number, ref: BusinessRef): Promise<{ ledger: Ledger; profile: BusinessProfileRecord | null } | null> {
    try {
      const { book, ledger, profile } = await this.context.loaded(userId, year - 1, ref)
      return book === null ? null : { ledger, profile }
    } catch (error) {
      // A second business the year before did not have yet.
      if (error instanceof NotFoundError) return null
      throw error
    }
  }

  async tradeTax(userId: string, year: number, ref: BusinessRef) {
    await this.context.assertOpen(userId, year)
    const [{ ledger, profile }, prior] = await Promise.all([this.context.loaded(userId, year, ref), this.priorYear(userId, year, ref)])
    await this.audit.append({ userId, action: 'READ', resource: 'selbststaendig' })
    const trade = this.tradeTaxOf(ledger, profile, year)
    // § 10a Satz 6 GewStG: the Fehlbetrag the year before left, as the app computed it; the Bescheid decides.
    const before = prior === null ? null : this.tradeTaxOf(prior.ledger, prior.profile, year - 1)
    return { ...trade, priorYearLossRemainingEur: before?.status === 'berechnet' ? before.result.lossRemainingEur : null }
  }

  /**
   * One year of § 10d for the business (ADR-0101 §22). The Vortrag at its end leaves out the part of the
   * year's own loss that goes back (§ 10d Abs. 4 Satz 2 EStG: only what was not carried back is declared).
   */
  private lossesOf(ledger: Ledger, profile: BusinessProfileRecord | null, year: number) {
    const facts = parseJson<LossFacts>(profile?.lossFacts ?? null, {})
    const profitEur = profitInCents(ledger, year)
    const input = { year, joint: false, gdeEur: profitEur, carriedForwardEur: facts.carriedForwardEur ?? asCents(0), carriedBackEur: facts.carriedBackEur }
    const newLossEur = applyLossesCents(input).newLossEur
    const carryBack = newLossEur > 0 ? carryBackLossCents({ lossYear: year, lossEur: newLossEur, joint: false, roomEur: [facts.roomEur?.[0] ?? asCents(0), facts.roomEur?.[1] ?? asCents(0)], waive: facts.waiveCarryBack === true }) : null
    const year_ = applyLossesCents({ ...input, carriedBackOfThisLossEur: asCents(carryBack === null ? 0 : newLossEur - carryBack.remainingEur) })
    return { facts, rules: lossRulesCents(year, false), businessProfitEur: profitEur, year: year_, carryBack }
  }

  async losses(userId: string, year: number, ref: BusinessRef) {
    await this.context.assertOpen(userId, year)
    const [{ ledger, profile }, prior] = await Promise.all([this.context.loaded(userId, year, ref), this.priorYear(userId, year, ref)])
    await this.audit.append({ userId, action: 'READ', resource: 'selbststaendig' })
    // The Vortrag the year before ended with, as the app computed it: a suggestion, the Feststellungsbescheid decides.
    const priorYearCarriedForwardEur = prior === null ? null : this.lossesOf(prior.ledger, prior.profile, year - 1).year.remainingCarryForwardEur
    return { ...this.lossesOf(ledger, profile, year), priorYearCarriedForwardEur }
  }

  /** § 16 / § 34 and § 34a of one business as the profile and the book say (ADR-0101 §22). */
  async specialTariffs(userId: string, year: number, ref: BusinessRef) {
    await this.context.assertOpen(userId, year)
    const { ledger, profile } = await this.context.loaded(userId, year, ref)
    const trade = this.tradeTaxOf(ledger, profile, year)
    const result = this.specialOf(ledger, profile, year, trade.status === 'berechnet' ? trade.result.tradeTaxEur : asCents(0))
    await this.audit.append({ userId, action: 'READ', resource: 'selbststaendig' })
    return result
  }

  specialOf(ledger: Ledger, profile: BusinessProfileRecord | null, year: number, tradeTaxEur: Cents) {
    const disposalFacts = parseJson<DisposalFacts | null>(profile?.disposalFacts ?? null, null)
    const disposal = disposalFacts !== null && Number(disposalFacts.date.slice(0, 4)) === year ? { ...disposalGainCents(disposalFacts), method: disposalFacts.method } : null
    const retainedFacts = parseJson<RetainedFacts | null>(profile?.retainedFacts ?? null, null)
    let retained: RetainedProfit<Cents> | 'nur_bilanz' | null = null
    if (retainedFacts !== null) {
      if (ledger.mode !== 'bilanz') retained = 'nur_bilanz'
      else {
        // § 34a Abs. 2: the balance of withdrawals and deposits, read off the private accounts of the book.
        const balance = privateBalanceCents(ledger, year)
        retained = retainedProfitTaxCents({
          year,
          // § 34a Abs. 2: the profit of the Bilanz, before what is added back outside it.
          profitEur: balanceSheetProfitOf(ledger, year),
          withdrawalsEur: asCents(Math.max(0, balance)),
          depositsEur: asCents(Math.max(0, -balance)),
          tradeTaxEur,
          requestedEur: retainedFacts.requestedEur,
          carriedForwardEur: retainedFacts.carriedForwardEur ?? asCents(0),
          withdrawalsForRetainedTaxEur: retainedFacts.withdrawalsForRetainedTaxEur,
          disposal: disposal !== null,
        })
        // § 34a Abs. 1 Satz 1 excludes only the disposal gain that uses § 16 Abs. 4 or § 34 Abs. 3 ("soweit"); it is
        // taxed apart from the book's profit, so the running profit may still be retained. The sale recaptures the
        // carried amount (Abs. 6 Nr. 1).
      }
    }
    return { disposal, retained }
  }
}
