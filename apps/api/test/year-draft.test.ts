import { describe, expect, it } from 'vitest'
import { YearDraftService, type YearDraftRepository } from '../src/year-preview/year-draft.service.js'
import { passThroughTransactionRunner } from '../src/common/transaction-runner.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { AuditService } from '../src/audit/audit.service.js'

const empty = { revision: 0, payload: null }
function setup() {
  const values = new Map<string, typeof empty | { revision: number; payload: string | null }>()
  const repo: YearDraftRepository = {
    read: async key => values.get(JSON.stringify(key)) ?? empty,
    replace: async (key, value) => { values.set(JSON.stringify(key), value) },
  }
  const audit = new FakeAuditRepository()
  return { audit, service: new YearDraftService(repo, new AuditService(audit), passThroughTransactionRunner) }
}
const key = { userId: 'one', taxYear: 2025, area: 'calendar' as const }
const days = [{ date: '2025-03-12', job: 1, country: 'CH', kind: 'office', returned: true, night: false, origin: 'manual', separate: false }]
const payload = JSON.stringify({ days, applied: null })
describe('private yearly drafts', () => {
  it('accepts one money unit per source and whole, non-negative payments for the selected year only', async () => {
    const { service } = setup()
    const plan = { ...key, area: 'plan' as const }
    const row = { from: '2025-03-01', to: '2025-03-31', job: '1', kind: 'wage', source: 'actual', percent: 100 }
    const save = (pay: object, saved = 1200, due = row.from) => service.save(plan, { revision: 0,
      payload: JSON.stringify({ income: [{ ...row, pay }], rates: [{ due, set: 100, paid: 23 }], saved }) })
    for (const pay of [{ cent: 1.5 }, { euro: 5 }, { cent: 1, rappen: 4 }, { rappen: 40, rate: 1 }]) {
      await expect(save(pay)).rejects.toMatchObject({ code: 'DRAFT_INVALID' })
    }
    await expect(save({ cent: 1 }, -1)).rejects.toThrow()
    await expect(save({ cent: 1 }, 0, '2024-01-01')).rejects.toThrow()
    expect((await save({ rappen: 34569, rate: 1.04, rateSource: 'model' })).revision).toBe(1)
  })
  it('isolates person, year and purpose, logs access, rejects stale changes and can be cleared', async () => {
    const { service, audit } = setup()
    const first = await service.save(key, { revision: 0, payload })
    expect(first.revision).toBe(1)
    expect(await service.read(key)).toEqual(first)
    expect(await service.read({ ...key, userId: 'two' })).toEqual(empty)
    expect(await service.read({ ...key, taxYear: 2024 })).toEqual(empty)
    expect(await service.read({ ...key, area: 'plan' })).toEqual(empty)
    await expect(service.save(key, { revision: 0, payload: null })).rejects.toMatchObject({ code: 'DRAFT_CHANGED' })
    expect(await service.save(key, { revision: 1, payload: null })).toEqual({ revision: 2, payload: null })
    expect(audit.all().filter(entry => entry.action === 'WRITE')).toHaveLength(2)
  })
  it('rejects private event text, wrong year, duplicate days and arbitrary documents', async () => {
    const { service } = setup()
    for (const invalid of ['{', '{}', payload.replace('2025','2024'), JSON.stringify({ days: [...days, ...days], applied: null }),
      JSON.stringify({ days: [{ ...days[0], title: 'private' }], applied: null })]) {
      await expect(service.save(key, { revision: 0, payload: invalid })).rejects.toMatchObject({ code: 'DRAFT_INVALID' })
    }
    await expect(service.save({ ...key, area: 'plan' }, { revision: 0, payload })).rejects.toThrow()
    expect(await service.read(key)).toEqual(empty)
  })
})
