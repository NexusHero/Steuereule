// ADR-0101 — asset and company-car paths that business.service.test.ts leaves out, against in-memory
// repositories: an acquisition after the year, the Sonder-AfA set and cleared, unknown assets, the car's
// private use that cannot be computed, and a Kleinunternehmer's private use booked without VAT. All synthetic.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { accountFor, centsFromEuro } from '@steuereule/core'
import { AuditService } from '../src/audit/audit.service.js'
import { composeBusinessService } from '../src/business/business.composition.js'
import { HebesatzDirectory } from '../src/business/hebesatz.js'
import type { UnlockService } from '../src/unlock/unlock.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeBusinessRepository } from './fakes/fake-business.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'

const A1 = { person: 'A', business: 1 } as const
const YEAR = 2025

function setup() {
  const repository = new FakeBusinessRepository()
  const interview = new FakeInterviewAnswerRepository()
  for (const year of [2024, 2025, 2026]) interview.seed('u', year, { job: 'Selbstständig' })
  const unlock = { status: async () => 'freigeschaltet' } as unknown as UnlockService
  let tick = 0
  const clock = () => `2026-11-19T10:00:${String(tick++ % 60).padStart(2, '0')}.000Z`
  const service = composeBusinessService(repository, interview, new AuditService(new FakeAuditRepository()), new HebesatzDirectory(), unlock, clock)
  return { repository, service }
}

const machine = { label: 'Fräse', account: '0440', acquisitionDate: '2025-01-10', acquisitionCostCents: 1_200_000, method: 'linear', usefulLifeYears: 5 } as const
const petrolCar = { drive: 'verbrenner', acquired: '2023-03-01', listPriceGrossEur: centsFromEuro(40_000), businessShareOver50: true, monthsInBusiness: 12, method: 'pauschal', totalCostsEur: centsFromEuro(10_000) } as const

describe('AssetService (ADR-0101 §16, §22)', () => {
  const previous = process.env.SELBSTSTAENDIGE_ENABLED
  beforeEach(() => {
    process.env.SELBSTSTAENDIGE_ENABLED = 'true'
  })
  afterEach(() => {
    if (previous === undefined) delete process.env.SELBSTSTAENDIGE_ENABLED
    else process.env.SELBSTSTAENDIGE_ENABLED = previous
  })

  it('refuses an asset acquired after the year and stores nothing', async () => {
    const { service, repository } = setup()
    await expect(service.createAsset('u', YEAR, A1, { ...machine, acquisitionDate: '2026-01-02' })).rejects.toMatchObject({ code: 'ASSET_FUTURE' })
    expect(repository.assets).toEqual([])
  })

  // Scenario 09b in CI, 02.12.2026: a laptop on 0410, which SKR03 does not have, was stored; booking the year's
  // depreciation then answered "Konto 0410 ist kein Anlagekonto", for this asset and every other one.
  it('refuses an account that is no asset account of the chart and stores nothing', async () => {
    const { service, repository } = setup()
    await expect(service.createAsset('u', YEAR, A1, { ...machine, account: '0410' })).rejects.toMatchObject({ code: 'BUSINESS_RULE', message: expect.stringContaining('Konto 0410 ist kein Anlagekonto') })
    // 4400 exists in SKR03, as revenue: an account of the chart is not enough.
    await expect(service.createAsset('u', YEAR, A1, { ...machine, account: '4400' })).rejects.toMatchObject({ code: 'BUSINESS_RULE' })
    expect(repository.assets).toEqual([])
  })

  it('keeps an asset of an earlier year under its own acquisition year', async () => {
    const { service } = setup()
    const asset = await service.createAsset('u', YEAR, A1, { ...machine, acquisitionDate: '2024-11-15' })
    expect(asset).toMatchObject({ taxYear: 2024, acquisitionDate: '2024-11-15', acquisitionCost: 1_200_000, usefulLifeYears: 5 })
  })

  it('sets the facts of an asset and clears one with null; an unknown asset is refused', async () => {
    const { service } = setup()
    const asset = await service.createAsset('u', YEAR, A1, machine)
    await expect(service.setAssetFacts('u', YEAR, A1, 'gibt-es-nicht', { specialDepreciation: null })).rejects.toMatchObject({ code: 'ASSET_NOT_FOUND' })
    const cleared = await service.setAssetFacts('u', YEAR, A1, asset.id, { specialDepreciation: null })
    expect(cleared.specialDepreciation).toBeNull()
    // A patch that names nothing leaves the asset as it was.
    expect(await service.setAssetFacts('u', YEAR, A1, asset.id, {})).toMatchObject({ id: asset.id, specialDepreciation: null, vatCorrection: null })
  })

  it('cannot compute the 1 % rule at 50 % business use or less, nor a logbook without costs', async () => {
    const { service } = setup()
    expect(await service.companyCar('u', YEAR, A1, { ...petrolCar, businessShareOver50: false })).toEqual({ kind: 'nicht_zulaessig', reason: 'betriebliche_nutzung_bis_50' })
    await expect(service.bookCompanyCar('u', YEAR, A1, { ...petrolCar, businessShareOver50: false })).rejects.toMatchObject({ code: 'CAR_NOT_COMPUTABLE', message: expect.stringContaining('50 %') })
    const logbook = { ...petrolCar, method: 'fahrtenbuch', totalCostsEur: undefined } as const
    expect(await service.companyCar('u', YEAR, A1, logbook)).toMatchObject({ kind: 'offen' })
    await expect(service.bookCompanyCar('u', YEAR, A1, logbook)).rejects.toMatchObject({ code: 'CAR_NOT_COMPUTABLE', message: expect.stringContaining('Fahrtenbuch') })
    expect((await service.getBook('u', YEAR, A1)).entries).toEqual([])
  })

  it('books a Kleinunternehmer’s private car use as an Entnahme without VAT', async () => {
    const { service } = setup()
    await service.saveProfile('u', YEAR, A1, { smallBusiness: true })
    // § 6 Abs. 1 Nr. 4 S. 2 EStG: 1 % of the list price of 40.000 € a month = 400 €; 12 months = 4.800 €.
    // Below the car's total costs of 10.000 € (Kostendeckelung, BMF 18.11.2009 Rn. 18): not capped.
    // § 19 Abs. 1 UStG: the Kleinunternehmer owes no VAT on the Wertabgabe (§ 3 Abs. 9a Nr. 1 UStG).
    const computed = await service.companyCar('u', YEAR, A1, petrolCar)
    expect(computed).toMatchObject({ kind: 'berechnet', method: 'pauschal', privateUseEur: centsFromEuro(4_800), capped: false, vat: null })
    const [entry, ...rest] = await service.bookCompanyCar('u', YEAR, A1, petrolCar)
    expect(rest).toEqual([])
    expect(entry).toMatchObject({ date: '2025-12-31', documentNumber: 'Kfz-Privat-2025' })
    expect(entry!.lines.map((l) => [l.account, l.side, l.amount, l.taxPart])).toEqual([
      [accountFor('SKR03', 'private_withdrawals').number, 'debit', 480_000, null],
      [accountFor('SKR03', 'private_car_use_free').number, 'credit', 480_000, null],
    ])
  })
})
