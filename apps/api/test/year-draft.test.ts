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
