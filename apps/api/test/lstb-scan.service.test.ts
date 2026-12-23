import { asCents } from '@steuereule/core'
// Unit tier (ADR-0004): „Werte übernehmen“ of a scanned LStB runs as one unit of work —
// values + Beleg provenance + staged advisor actions marked applied, or nothing at all.
import { beforeEach, describe, expect, it } from 'vitest'
import type { AdvisorDocumentStaging } from '../src/advisor/staging/advisor-document-staging.js'
import { AuditService } from '../src/audit/audit.service.js'
import { ConflictError } from '../src/common/domain-error.js'
import { LstbScanService } from '../src/lstb-scan/lstb-scan.service.js'
import { LstbService } from '../src/lstb/lstb.service.js'
import { passThroughTransactionRunner, type TransactionRunner } from '../src/common/transaction-runner.js'
import { ReceiptService } from '../src/receipt/receipt.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeMarkingRepository } from './fakes/fake-marking.repository.js'
import { FakeReceiptRepository } from './fakes/fake-receipt.repository.js'
import { InMemoryStorageAdapter } from './fakes/in-memory-storage.adapter.js'
import { FakeMalwareScanner } from './fakes/fake-malware-scanner.js'

const USER_ID = 'user-scan'
const TAX_YEAR = 2025
const VALUES = { bruttoarbeitslohn: asCents(5432000), lohnsteuer: asCents(984000), sozialversicherung: asCents(1091200) }

describe('LstbScanService.confirm (#444)', () => {
  let lstbRepository: FakeLstbRepository
  let receiptRepository: FakeReceiptRepository
  let appliedCalls: { userId: string; taxYear: number; actionIds: readonly string[] }[]
  let transactionRuns: number
  let service: LstbScanService

  beforeEach(() => {
    lstbRepository = new FakeLstbRepository()
    receiptRepository = new FakeReceiptRepository()
    appliedCalls = []
    transactionRuns = 0
    const audit = new AuditService(new FakeAuditRepository())
    const advisor = {
      markLstbActionsApplied: async (userId: string, taxYear: number, actionIds: readonly string[]) => {
        appliedCalls.push({ userId, taxYear, actionIds })
      },
    } as unknown as AdvisorDocumentStaging
    const transactions: TransactionRunner = {
      rollsBack: false,
      isActive: () => false,
      run: async (work) => {
        transactionRuns += 1
        return work()
      },
    }
    service = new LstbScanService(
      new LstbService(lstbRepository, audit, new FakeMarkingRepository()),
      advisor,
      new ReceiptService(receiptRepository, audit, new InMemoryStorageAdapter(), new FakeMalwareScanner()),
      transactions,
    )
  })

  it('writes the values and marks the staged actions applied inside one transaction', async () => {
    const receipt = await receiptRepository.create(USER_ID, { fileName: 'lstb.pdf' })

    const result = await service.confirm(USER_ID, USER_ID, TAX_YEAR, {
      ...VALUES,
      receiptId: receipt.id,
      actionIds: ['act-1', 'act-2'],
    })

    expect(result.state).toEqual({ kind: 'vollstaendig', ...VALUES })
    expect(transactionRuns).toBe(1)
    expect(appliedCalls).toEqual([{ userId: USER_ID, taxYear: TAX_YEAR, actionIds: ['act-1', 'act-2'] }])
  })

  it('rejects a foreign receiptId without leaking existence and writes nothing', async () => {
    const foreign = await receiptRepository.create('other-user', { fileName: 'other.pdf' })

    await expect(service.confirm(USER_ID, USER_ID, TAX_YEAR, { ...VALUES, receiptId: foreign.id })).rejects.toThrow(
      /does not exist/,
    )
    expect(await lstbRepository.findForUserAndYear(USER_ID, TAX_YEAR)).toBeNull()
    expect(appliedCalls).toHaveLength(0)
  })

  it('does not mark proposals applied when the existing-values conflict blocks the write (ADR-0008)', async () => {
    lstbRepository.seed({ userId: USER_ID, taxYear: TAX_YEAR, bruttoarbeitslohn: '40000', lohnsteuer: null, sozialversicherung: null })

    await expect(service.confirm(USER_ID, USER_ID, TAX_YEAR, { ...VALUES, actionIds: ['act-1'] })).rejects.toBeInstanceOf(
      ConflictError,
    )
    expect(appliedCalls).toHaveLength(0)
  })
})

describe('LstbScanService.confirm — the further lines of the scan', () => {
  let lstbRepository: FakeLstbRepository
  let lstbService: LstbService
  let service: LstbScanService

  beforeEach(() => {
    lstbRepository = new FakeLstbRepository()
    const audit = new AuditService(new FakeAuditRepository())
    lstbService = new LstbService(lstbRepository, audit, new FakeMarkingRepository())
    const advisor = { markLstbActionsApplied: async () => {} } as unknown as AdvisorDocumentStaging
    service = new LstbScanService(lstbService, advisor, new ReceiptService(new FakeReceiptRepository(), audit, new InMemoryStorageAdapter(), new FakeMalwareScanner()), passThroughTransactionRunner)
  })

  const LINES = {
    solidaritaetszuschlag: asCents(1234),
    kirchensteuer: asCents(57600),
    kirchensteuerEhegatte: asCents(12100),
    rvArbeitgeber: asCents(447400),
    rvArbeitnehmer: asCents(446400),
    zuschuesseKvPv: asCents(0),
    kvArbeitnehmer: asCents(365100),
    pvArbeitnehmer: asCents(81600),
    avArbeitnehmer: asCents(62400),
  }

  it('writes every confirmed line and the employer in the same step as the three values', async () => {
    await service.confirm(USER_ID, USER_ID, TAX_YEAR, { bruttoarbeitslohn: asCents(4800000), lohnsteuer: asCents(720000), sozialversicherung: asCents(955500), lines: LINES, arbeitgeber: 'Beispielwerke GmbH' })

    const lines = await lstbService.getLines(USER_ID, TAX_YEAR)
    expect(lines).toMatchObject({ rvArbeitgeber: asCents(447400), rvArbeitnehmer: asCents(446400), kvArbeitnehmer: asCents(365100), pvArbeitnehmer: asCents(81600), avArbeitnehmer: asCents(62400), solidaritaetszuschlag: asCents(1234), zuschuesseKvPv: asCents(0), sozialversicherung: asCents(955500) })
    expect(await lstbService.getChurchTax(USER_ID, TAX_YEAR)).toEqual({ kirchensteuer: asCents(57600), kirchensteuerEhegatte: asCents(12100) })
    expect(await lstbService.getEmployer(USER_ID, TAX_YEAR)).toEqual({ arbeitgeber: 'Beispielwerke GmbH' })
    expect((await lstbService.getState(USER_ID, TAX_YEAR)).state).toEqual({ kind: 'vollstaendig', bruttoarbeitslohn: asCents(4800000), lohnsteuer: asCents(720000), sozialversicherung: asCents(955500) })
  })

  it('adds the lines of a further certificate to those recorded and keeps the employer named first', async () => {
    await service.confirm(USER_ID, USER_ID, TAX_YEAR, { bruttoarbeitslohn: asCents(4800000), lohnsteuer: asCents(720000), sozialversicherung: asCents(955500), lines: LINES, arbeitgeber: 'Beispielwerke GmbH' })
    await service.confirm(USER_ID, USER_ID, TAX_YEAR, {
      bruttoarbeitslohn: asCents(200000),
      lohnsteuer: asCents(10000),
      sozialversicherung: asCents(40000),
      lines: { kirchensteuer: asCents(900), rvArbeitnehmer: asCents(18600), kvArbeitnehmer: asCents(16000), pvArbeitnehmer: asCents(3400), avArbeitnehmer: asCents(2000) },
      arbeitgeber: 'Zweitfirma AG',
      addToExisting: true,
    })
    const lines = await lstbService.getLines(USER_ID, TAX_YEAR)
    expect(lines).toMatchObject({ rvArbeitnehmer: asCents(465000), kvArbeitnehmer: asCents(381100), pvArbeitnehmer: asCents(85000), avArbeitnehmer: asCents(64400), rvArbeitgeber: asCents(447400), sozialversicherung: asCents(995500) })
    expect(await lstbService.getChurchTax(USER_ID, TAX_YEAR)).toEqual({ kirchensteuer: asCents(58500), kirchensteuerEhegatte: asCents(12100) })
    expect(await lstbService.getEmployer(USER_ID, TAX_YEAR)).toEqual({ arbeitgeber: 'Beispielwerke GmbH' })
  })

  it('leaves the lines alone when the scan confirmed none', async () => {
    lstbRepository.seed({ userId: USER_ID, taxYear: TAX_YEAR, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null, kirchensteuer: '300' })
    await service.confirm(USER_ID, USER_ID, TAX_YEAR, { bruttoarbeitslohn: asCents(4800000), lohnsteuer: asCents(720000), overwriteExisting: true })
    expect(await lstbService.getChurchTax(USER_ID, TAX_YEAR)).toEqual({ kirchensteuer: asCents(30000), kirchensteuerEhegatte: null })
  })
})
