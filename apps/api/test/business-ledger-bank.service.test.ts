// ADR-0101 — the paths of the book and the bank import that business.service.test.ts leaves out, against
// in-memory repositories: an empty book, Storno outside the year, the quick path's refusals, the
// Festschreibung moving only forward, the booking drafts' undo and refusals, and the bank import's
// error paths (no mapping, unreadable file, lines outside the year, unknown or finished lines, no
// suggestion, a rule remembered by the counterparty's name). All data is synthetic.
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { serializeBookingDraft, type BookingDraft } from '@steuereule/core'
import { AuditService } from '../src/audit/audit.service.js'
import { composeBusinessService } from '../src/business/business.composition.js'
import { HebesatzDirectory } from '../src/business/hebesatz.js'
import type { UnlockService } from '../src/unlock/unlock.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeBusinessRepository } from './fakes/fake-business.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'

const A1 = { person: 'A', business: 1 } as const
const YEAR = 2024
const fixture = (name: string) => readFileSync(new URL(`../../../packages/core/src/domains/ledger/__fixtures__/${name}`, import.meta.url), 'utf8')
const SPARKASSE = fixture('sparkasse-csv-camt-v2.csv')
const CAMT = fixture('camt053-synthetic.xml')

const supplies = (date = '2024-03-05'): BookingDraft => ({
  date,
  documentNumber: 'Q-17',
  text: 'Büromaterial',
  lines: [
    { account: '4930', side: 'debit', amount: 11_900, taxKey: 'vst19' },
    { account: '1200', side: 'credit', amount: 11_900 },
  ],
})

function setup() {
  const repository = new FakeBusinessRepository()
  const interview = new FakeInterviewAnswerRepository()
  for (const year of [2024, 2025, 2026]) interview.seed('u', year, { job: 'Selbstständig' })
  const unlock = { status: async () => 'freigeschaltet' } as unknown as UnlockService
  let tick = 0
  const clock = () => `2026-11-19T10:00:${String(tick++ % 60).padStart(2, '0')}.000Z`
  const auditRepo = new FakeAuditRepository()
  const service = composeBusinessService(repository, interview, new AuditService(auditRepo), new HebesatzDirectory(), unlock, clock)
  return { repository, service, auditRepo }
}

describe('LedgerService and BankImportService (ADR-0101 §11, §14)', () => {
  const previous = process.env.SELBSTSTAENDIGE_ENABLED
  beforeEach(() => {
    process.env.SELBSTSTAENDIGE_ENABLED = 'true'
  })
  afterEach(() => {
    if (previous === undefined) delete process.env.SELBSTSTAENDIGE_ENABLED
    else process.env.SELBSTSTAENDIGE_ENABLED = previous
  })

  describe('the book', () => {
    it('reads a business without any entry as an empty, intact book and records the read', async () => {
      const { service, repository, auditRepo } = setup()
      const book = await service.getBook('u', YEAR, A1)
      expect(book).toEqual({ chart: 'SKR03', mode: 'euer', lockedThrough: null, integrity: { ok: true, entries: 0, headHash: null }, entries: [] })
      expect(repository.books.size).toBe(0)
      expect((await auditRepo.findOwnRows('u')).map((r) => r.action)).toEqual(['READ'])
    })

    it('refuses a Storno dated outside the book’s year and leaves the book as it was', async () => {
      const { service } = setup()
      await service.post('u', YEAR, A1, supplies())
      await expect(service.reverse('u', YEAR, A1, 1, { date: '2025-01-02', documentNumber: 'ST-1' })).rejects.toMatchObject({ code: 'BOOKING_WRONG_YEAR' })
      await expect(service.reverse('u', YEAR, A1, 7, { date: '2024-04-01', documentNumber: 'ST-7' })).rejects.toMatchObject({ code: 'LEDGER_ENTRY_NOT_FOUND' })
      expect((await service.getBook('u', YEAR, A1)).entries).toHaveLength(1)
    })

    it('a Storno takes its own text when given one', async () => {
      const { service } = setup()
      await service.post('u', YEAR, A1, supplies())
      const storno = await service.reverse('u', YEAR, A1, 1, { date: '2024-03-06', documentNumber: 'ST-1', text: 'Fehlbuchung' })
      expect(storno).toMatchObject({ reversalOf: 1, text: 'Fehlbuchung', documentNumber: 'ST-1' })
    })

    it('the quick path refuses a Bilanz book and an unknown EÜR line, and posts nothing', async () => {
      const { service } = setup()
      await expect(service.quickEntry('u', YEAR, A1, [{ key: 'keine_euer_zeile', amountCents: 100 }])).rejects.toMatchObject({ code: 'QUICK_ENTRY_UNKNOWN_KEY' })
      expect((await service.getBook('u', YEAR, A1)).entries).toEqual([])
      await service.saveProfile('u', YEAR, A1, { mode: 'bilanz' })
      await expect(service.quickEntry('u', YEAR, A1, [{ key: 'einnahmen_umsatzsteuerpflichtig', amountCents: 100 }])).rejects.toMatchObject({ code: 'QUICK_ENTRY_EUER_ONLY' })
    })

    it('the quick path books a total on 31.12. unless a date is given', async () => {
      const { service } = setup()
      const [income, expense] = await service.quickEntry('u', YEAR, A1, [
        { key: 'einnahmen_umsatzsteuerpflichtig', amountCents: 250_000 },
        { key: 'ausgaben_telekommunikation', amountCents: 12_000, date: '2024-06-30' },
      ])
      expect([income!.date, expense!.date]).toEqual(['2024-12-31', '2024-06-30'])
      // Income: bank debit against the revenue; expense: the cost account debit against the bank.
      expect(income!.lines.find((l) => l.account === '1200')!.side).toBe('debit')
      expect(expense!.lines.find((l) => l.account === '1200')!.side).toBe('credit')
    })

    it('the Festschreibung moves only forward and blocks postings on or before its day (GoBD Rz. 107 ff.)', async () => {
      const { service } = setup()
      await service.post('u', YEAR, A1, supplies())
      const locked = await service.lock('u', YEAR, A1, '2024-06-30')
      expect(locked.lockedThrough).toBe('2024-06-30')
      expect(locked.integrity).toMatchObject({ ok: true })
      await expect(service.lock('u', YEAR, A1, '2024-03-31')).rejects.toMatchObject({ code: 'LEDGER_PERIOD_LOCKED' })
      await expect(service.post('u', YEAR, A1, supplies('2024-06-30'))).rejects.toMatchObject({ code: 'BOOKING_PERIOD_LOCKED' })
      expect((await service.post('u', YEAR, A1, supplies('2024-07-01'))).number).toBe(2)
      // A Storno of the locked entry goes into the open period.
      expect((await service.reverse('u', YEAR, A1, 1, { date: '2024-07-02', documentNumber: 'ST-1' })).reversalOf).toBe(1)
    })
  })

  describe('booking drafts', () => {
    it('knows no accepted draft before the book exists or for another reference', async () => {
      const { service } = setup()
      expect(await service.acceptedDraft('u', YEAR, A1, 'entwurf-1')).toBeNull()
      await service.applyDraft('u', YEAR, A1, 'entwurf-1', serializeBookingDraft(supplies()))
      expect(await service.acceptedDraft('u', YEAR, A1, 'entwurf-2')).toBeNull()
      expect(await service.acceptedDraft('u', YEAR, A1, 'entwurf-1')).toBe(serializeBookingDraft(supplies()))
    })

    it('refuses to undo a draft that was never posted, and a value that is no draft', async () => {
      const { service } = setup()
      await expect(service.applyDraft('u', YEAR, A1, 'entwurf-9', null)).rejects.toMatchObject({ code: 'BOOKING_DRAFT_NOT_POSTED' })
      await expect(service.applyDraft('u', YEAR, A1, 'entwurf-9', '{"kein":"entwurf"}')).rejects.toMatchObject({ code: 'BOOKING_DRAFT_INVALID' })
      expect((await service.getBook('u', YEAR, A1)).entries).toEqual([])
    })

    it('undoes a draft of a past year on 31.12. of that year, of the current year on today', async () => {
      const { service } = setup()
      await service.applyDraft('u', YEAR, A1, 'alt', serializeBookingDraft(supplies()))
      await service.applyDraft('u', YEAR, A1, 'alt', null)
      await service.applyDraft('u', 2026, A1, 'neu', serializeBookingDraft(supplies('2026-03-05')))
      await service.applyDraft('u', 2026, A1, 'neu', null)
      const old = (await service.getBook('u', YEAR, A1)).entries[1]!
      const current = (await service.getBook('u', 2026, A1)).entries[1]!
      expect([old.date, old.documentNumber, old.reversalOf]).toEqual(['2024-12-31', 'Storno-1', 1])
      // The clock of setup() stands on 19.11.2026.
      expect([current.date, current.reversalOf]).toEqual(['2026-11-19', 1])
      expect(await service.acceptedDraft('u', YEAR, A1, 'alt')).toBeNull()
    })
  })

  describe('bank import', () => {
    it('a CSV without bank preset or column mapping is refused', async () => {
      const { service, repository } = setup()
      await expect(service.importBank('u', 2025, A1, { format: 'csv', content: SPARKASSE })).rejects.toMatchObject({ code: 'BANK_MAPPING_MISSING' })
      expect(repository.books.size).toBe(0)
    })

    it('a file that cannot be read is refused as unreadable', async () => {
      const { service } = setup()
      await expect(service.importBank('u', 2025, A1, { format: 'camt053', content: '<kein-camt/>' })).rejects.toMatchObject({ code: 'BANK_FILE_UNREADABLE' })
      await expect(service.importBank('u', 2025, A1, { format: 'csv', preset: 'sparkasse', content: 'nur;eine;zeile' })).rejects.toMatchObject({ code: 'BANK_FILE_UNREADABLE' })
    })

    it('counts lines of another year as outside and stores none of them', async () => {
      const { service } = setup()
      // Every line of the fixture is from March 2025 (four lines, the header excluded).
      expect(await service.importBank('u', YEAR, A1, { format: 'csv', preset: 'sparkasse', content: SPARKASSE })).toEqual({ added: 0, duplicates: 0, outsideYear: 4 })
      expect(await service.listBank('u', YEAR, A1)).toEqual([])
    })

    it('books rappen only at an explicit rate and retains the original statement', async () => {
      const { service, repository } = setup()
      const content = '<Document><BkToCstmrStmt><Stmt><Ntry><Amt Ccy="CHF">100.01</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2025-03-03</Dt></BookgDt></Ntry></Stmt></BkToCstmrStmt></Document>'
      await service.importBank('u', 2025, A1, { format: 'camt053', content })
      const [row] = await service.listBank('u', 2025, A1)
      expect(row!.transaction).toMatchObject({ amount: 10001, currency: 'CHF' })
      const book = (eurPerChf?: string) => service.acceptBank('u', 2025, A1, row!.id, { account: '8400', text: 'Beispiel', eurPerChf })
      for (const rate of [undefined, '0', 'NaN', '-1', '1,2.3', '1e2']) {
        await expect(book(rate)).rejects.toMatchObject({ code: 'BANK_EXCHANGE_RATE_INVALID' })
      }
      const entry = await book('1.065')
      expect(entry.lines.map(l => l.amount)).toEqual([10651, 10651])
      const saved = await repository.findBankTransaction('u', 2025, A1, row!.id)
      expect(saved?.amount).toBe(10001)
      expect(JSON.parse(saved!.details)).toMatchObject({ currency: 'CHF', eurPerChf: '1.065' })
    })

    it('imports camt.053; the same file again adds nothing', async () => {
      const { service } = setup()
      const first = await service.importBank('u', 2025, A1, { format: 'camt053', content: CAMT })
      expect(first.added).toBeGreaterThan(0)
      expect(first.duplicates).toBe(0)
      const again = await service.importBank('u', 2025, A1, { format: 'camt053', content: CAMT })
      expect(again).toEqual({ added: 0, duplicates: first.added, outsideYear: first.outsideYear })
      expect(await service.listBank('u', 2025, A1)).toHaveLength(first.added)
    })

    it('refuses unknown lines, a finished line and a line without suggestion or account', async () => {
      const { service } = setup()
      await service.importBank('u', 2025, A1, { format: 'csv', preset: 'sparkasse', content: SPARKASSE })
      await expect(service.acceptBank('u', 2025, A1, 'gibt-es-nicht', { account: '4900' })).rejects.toMatchObject({ code: 'BANK_TRANSACTION_NOT_FOUND' })
      await expect(service.ignoreBank('u', 2025, A1, 'gibt-es-nicht')).rejects.toMatchObject({ code: 'BANK_TRANSACTION_NOT_FOUND' })
      const cafe = (await service.listBank('u', 2025, A1)).find((t) => t.transaction.counterpartyName === 'Cafe Bohne')!
      expect(cafe.suggestion).toBeNull()
      await expect(service.acceptBank('u', 2025, A1, cafe.id, {})).rejects.toMatchObject({ code: 'BANK_ACCOUNT_MISSING' })
      await service.ignoreBank('u', 2025, A1, cafe.id)
      expect((await service.listBank('u', 2025, A1)).find((t) => t.id === cafe.id)).toMatchObject({ status: 'ignoriert', suggestion: null })
      await expect(service.acceptBank('u', 2025, A1, cafe.id, { account: '4900' })).rejects.toMatchObject({ code: 'BANK_TRANSACTION_DONE' })
    })

    it('remembers a rule by the counterparty’s name when the line has no IBAN, and suggests it for the twin line', async () => {
      const { service, repository } = setup()
      await service.importBank('u', 2025, A1, { format: 'csv', preset: 'sparkasse', content: SPARKASSE })
      const [first, second] = (await service.listBank('u', 2025, A1)).filter((t) => t.transaction.counterpartyName === 'Cafe Bohne')
      const entry = await service.acceptBank('u', 2025, A1, first!.id, { account: '4650', text: 'Bewirtung', remember: true })
      // A card payment of 3,20 €: the cost account debit, the bank credit.
      expect(entry.lines.map((l) => [l.account, l.side, l.amount])).toEqual([
        ['4650', 'debit', 320],
        ['1200', 'credit', 320],
      ])
      expect(entry.documentNumber).toBe(`Bank-2025-03-05-${first!.id.slice(0, 6)}`)
      expect(repository.rules.map((r) => [JSON.parse(r.criteria), r.account, r.taxKey, r.text])).toEqual([[{ counterpartyNameContains: 'Cafe Bohne', direction: 'out' }, '4650', 'none', 'Bewirtung']])
      const twin = (await service.listBank('u', 2025, A1)).find((t) => t.id === second!.id)!
      expect(twin.suggestion).toMatchObject({ account: '4650', text: 'Bewirtung' })
      expect((await service.listBank('u', 2025, A1)).find((t) => t.id === first!.id)).toMatchObject({ status: 'gebucht', entryNumber: 1 })
    })
  })
})
