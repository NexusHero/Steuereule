// ADR-0101 §22 — what the self-employed's masks no longer ask because the book holds it: the car's
// costs, the Gewerbesteuer financing items, the year before's Vortrag and profit, a purchase's input VAT.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { accountFor, centsFromEuro, type AccountConceptId, type BookingDraft, type BookingTaxKey } from '@steuereule/core'
import { AuditService } from '../src/audit/audit.service.js'
import { composeBusinessService } from '../src/business/business.composition.js'
import { HebesatzDirectory } from '../src/business/hebesatz.js'
import type { UnlockService } from '../src/unlock/unlock.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeBusinessRepository } from './fakes/fake-business.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'

const A1 = { person: 'A', business: 1 } as const
const n = (concept: AccountConceptId) => accountFor('SKR03', concept).number

function draft(date: string, doc: string, expense: AccountConceptId, cents: number, taxKey?: BookingTaxKey): BookingDraft {
  return {
    date,
    documentNumber: doc,
    text: doc,
    lines: [
      { account: n(expense), side: 'debit', amount: cents, ...(taxKey ? { taxKey } : {}) },
      { account: n('bank'), side: 'credit', amount: cents },
    ],
  }
}

function setup() {
  const repository = new FakeBusinessRepository()
  const interview = new FakeInterviewAnswerRepository()
  for (const y of [2024, 2025]) interview.seed('u', y, { job: 'Selbstständig' })
  const unlock = { status: async () => 'freigeschaltet' } as unknown as UnlockService
  let tick = 0
  const clock = () => `2026-11-19T10:00:${String(tick++ % 60).padStart(2, '0')}.000Z`
  return composeBusinessService(repository, interview, new AuditService(new FakeAuditRepository()), new HebesatzDirectory(), unlock, clock)
}

describe('values the book already holds (ADR-0101 §22)', () => {
  const previous = process.env.SELBSTSTAENDIGE_ENABLED
  beforeEach(() => {
    process.env.SELBSTSTAENDIGE_ENABLED = 'true'
  })
  afterEach(() => {
    if (previous === undefined) delete process.env.SELBSTSTAENDIGE_ENABLED
    else process.env.SELBSTSTAENDIGE_ENABLED = previous
  })

  it('the Fahrtenbuch fields come from the Kfz accounts and the car’s AfA, without the car page’s own entries', async () => {
    const service = setup()
    await service.createAsset('u', 2025, A1, { label: 'Pkw', account: n('vehicles'), acquisitionDate: '2025-01-02', acquisitionCostCents: 3_600_000, method: 'linear', usefulLifeYears: 6 })
    await service.post('u', 2025, A1, draft('2025-02-01', 'K-1', 'vehicle_insurance', 90_000))
    await service.post('u', 2025, A1, draft('2025-03-01', 'K-2', 'vehicle_running', 119_000, 'vst19'))
    await service.post('u', 2025, A1, draft('2025-04-01', 'K-3', 'vehicle_leasing', 59_500, 'vst19'))

    expect(await service.companyCarBookFacts('u', 2025, A1)).toEqual({
      kind: 'buch',
      // 900 insurance + 1.000 fuel + 500 leasing, net, + 6.000 AfA (36.000 € over six years).
      totalCostsEur: centsFromEuro(8_400),
      depreciationEur: centsFromEuro(6_000),
      leasingEur: centsFromEuro(500),
      costsWithInputVatEur: centsFromEuro(1_500),
      acquired: '2025-01-02',
    })
  })

  it('says so instead of mixing two Personenwagen', async () => {
    const service = setup()
    for (const label of ['Pkw 1', 'Pkw 2']) await service.createAsset('u', 2025, A1, { label, account: n('vehicles'), acquisitionDate: '2025-01-02', acquisitionCostCents: 3_600_000, method: 'linear', usefulLifeYears: 6 })
    expect(await service.companyCarBookFacts('u', 2025, A1)).toMatchObject({ kind: 'mehrereFahrzeuge', totalCostsEur: null })
  })

  it('the Gewerbesteuer takes interest and rents from the book where the user typed none; a typed value wins', async () => {
    const service = setup()
    await service.saveProfile('u', 2025, A1, { confirmedKind: 'gewerbe', multiplierOverride: 400 })
    await service.quickEntry('u', 2025, A1, [{ key: 'einnahmen_umsatzsteuerpflichtig', amountCents: 100_000_000 }])
    await service.post('u', 2025, A1, draft('2025-06-01', 'Z-1', 'interest_long', 15_000_000))
    await service.post('u', 2025, A1, draft('2025-06-02', 'M-1', 'rent', 23_800_000, 'vst19'))

    const derived = await service.tradeTax('u', 2025, A1)
    expect(derived).toMatchObject({ status: 'berechnet', fromBook: ['debtChargesEur', 'rentImmovableEur'], bookFinancing: { debtChargesEur: centsFromEuro(150_000), rentMovableEur: centsFromEuro(0), rentImmovableEur: centsFromEuro(200_000) } })
    // 150.000 + ½ × 200.000 = 250.000; less 200.000 = 50.000; a quarter = 12.500 € (§ 8 Nr. 1 GewStG).
    expect(derived.status === 'berechnet' ? derived.result.additionsEur : null).toBe(centsFromEuro(12_500))

    await service.saveProfile('u', 2025, A1, { tradeTaxInputs: { financing: { debtChargesEur: centsFromEuro(100_000) } } })
    const typed = await service.tradeTax('u', 2025, A1)
    expect(typed).toMatchObject({ fromBook: ['rentImmovableEur'] })
    expect(typed.status === 'berechnet' ? typed.result.additionsEur : null).toBe(centsFromEuro(0))

    const gewst = await service.elsterHelp('u', 2025, A1, 'gewst-1-a')
    expect(gewst.lines.find((l) => l.id === 'gewst.hinzurechnung-entgelte-schulden')?.value).toBe(10_000_000)
  })

  it('suggests the year before’s Gewerbeverlust and Verlustvortrag as the app computed them', async () => {
    const service = setup()
    await service.saveProfile('u', 2024, A1, { confirmedKind: 'gewerbe', multiplierOverride: 400, lossFacts: { waiveCarryBack: true } })
    await service.post('u', 2024, A1, draft('2024-05-01', 'A-1', 'rent', 1_000_000))
    await service.saveProfile('u', 2025, A1, { confirmedKind: 'gewerbe', multiplierOverride: 400 })

    // The rent stays under the 200.000 € allowance of § 8 Nr. 1 GewStG: the Fehlbetrag is the loss itself.
    expect(await service.tradeTax('u', 2025, A1)).toMatchObject({ priorYearLossRemainingEur: centsFromEuro(10_000) })
    expect(await service.losses('u', 2025, A1)).toMatchObject({ priorYearCarriedForwardEur: centsFromEuro(10_000) })
  })

  it('suggests nothing without a book the year before', async () => {
    const service = setup()
    await service.saveProfile('u', 2025, A1, { confirmedKind: 'gewerbe', multiplierOverride: 400 })
    expect(await service.tradeTax('u', 2025, A1)).toMatchObject({ priorYearLossRemainingEur: null })
    expect(await service.losses('u', 2025, A1)).toMatchObject({ priorYearCarriedForwardEur: null })
    expect(await service.assets('u', 2025, A1)).toMatchObject({ priorYearProfitEur: null })
  })

  it('the Vortrag at the end of a loss year leaves out what goes back', async () => {
    const service = setup()
    await service.saveProfile('u', 2025, A1, { lossFacts: { roomEur: [centsFromEuro(4_000), centsFromEuro(0)] } })
    await service.post('u', 2025, A1, draft('2025-05-01', 'A-1', 'rent', 1_000_000))
    const losses = await service.losses('u', 2025, A1)
    expect(losses.carryBack).toMatchObject({ intoYearBeforeEur: centsFromEuro(4_000), remainingEur: centsFromEuro(6_000) })
    expect(losses.year.remainingCarryForwardEur).toBe(centsFromEuro(6_000))
  })

  it('the asset list carries the purchase’s input VAT and the profit of the year before', async () => {
    const service = setup()
    await service.quickEntry('u', 2024, A1, [{ key: 'einnahmen_umsatzsteuerpflichtig', amountCents: 3_000_000 }])
    await service.post('u', 2025, A1, { date: '2025-03-15', documentNumber: 'ER-Pkw', text: 'Pkw', lines: [{ account: n('vehicles'), side: 'debit', amount: 4_760_000, taxKey: 'vst19' }, { account: n('bank'), side: 'credit', amount: 4_760_000 }] })
    await service.createAsset('u', 2025, A1, { label: 'Pkw', account: n('vehicles'), acquisitionDate: '2025-03-15', acquisitionCostCents: 4_000_000, method: 'linear', usefulLifeYears: 6 })

    const assets = await service.assets('u', 2025, A1)
    expect(assets.priorYearProfitEur).toBe(3_000_000)
    expect(assets.records[0]).toMatchObject({ acquisitionInputVatCents: 760_000 })
  })
})
