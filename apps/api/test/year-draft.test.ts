import { createHash } from 'node:crypto'
import { readRequest, replySources, replyVersionInput, type OfficeLetter } from '@steuereule/core'
import { LetterRelease } from '../src/year-preview/letter-release.js'
import { describe, expect, it } from 'vitest'
import { YearDraftService, type YearDraftRepository } from '../src/year-preview/year-draft.service.js'
import { passThroughTransactionRunner } from '../src/common/transaction-runner.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { AuditService } from '../src/audit/audit.service.js'

const empty = { revision: 0, payload: null }
function setup(release?: LetterRelease) {
  const values = new Map<string, typeof empty | { revision: number; payload: string | null }>()
  const repo: YearDraftRepository = {
    read: async key => values.get(JSON.stringify(key)) ?? empty,
    replace: async (key, value) => { values.set(JSON.stringify(key), value) },
  }
  const audit = new FakeAuditRepository()
  return { audit, service: new YearDraftService(repo, new AuditService(audit), passThroughTransactionRunner, release) }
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

it('binds a manual handoff to the reviewed draft, partner access and the exact attached bytes', async () => {
  const sha = (data: string) => createHash('sha256').update(data).digest('hex')
  const doc = { id:'one', fileName:'one.pdf', kind:'Sonstiges', hasFile:true, mimeType:'application/pdf',
    byteLength:3, assignment:{kind:'zugeordnet' as const,taxYear:2025}, holders:['A','B'], holderTaxYear:2025,
    belegdatum:null, zahlungsdatum:null, duplicateOf:null, filledFields:[],
    processing:{state:'neu' as const,reason:null,pending:0,applied:0,dismissed:0,draftsTaxYear:null,open:true} }
  let owns = true
  let body = 'abc'
  let reads = 0
  const release = new LetterRelease({
    list: async () => [doc],
    getFile: async () => { reads++; return {buffer:Buffer.from(body),fileName:doc.fileName,mimeType:'application/pdf'} },
  },{dataUser: async () => { if (!owns) throw new Error('revoked'); return 'shadow' }})
  const {service} = setup(release)
  const scope = {...key,area:'letter' as const}
  const letter = readRequest(['Finanzamt Stadt\nAnforderung Einkommensteuer 2025\nAz. ABC\nFrist 10.02.2026\n1. Fahrt\n2. Fahrzeug'],2025)
  letter.confirmed = true
  letter.items = letter.items.map(i => ({...i,text:'Antwort',files:[{id:doc.id,hash:sha('abc')}],checked:true}))
  const sent = {version:sha(replyVersionInput(letter,replySources([doc],2025,true))),day:'2025-12-01',proof:''}
  const save = (revision:number, value:OfficeLetter) => service.save(scope,{revision,payload:JSON.stringify(value)})
  await expect(save(0,{...letter,year:2024})).rejects.toMatchObject({code:'DRAFT_INVALID'})
  await expect(save(0,{...letter,sent})).rejects.toMatchObject({code:'LETTER_CHANGED'})
  await save(0,letter)
  await expect(save(1,{...letter,ref:'changed',sent})).rejects.toMatchObject({code:'LETTER_CHANGED'})
  await expect(save(1,{...letter,sent:{...sent,version:sha('other')}})).rejects.toMatchObject({code:'LETTER_CHANGED'})
  owns = false
  await expect(save(1,{...letter,sent})).rejects.toThrow('revoked')
  expect(reads).toBe(0)
  owns = true
  body = 'xyz'
  await expect(save(1,{...letter,sent})).rejects.toMatchObject({code:'LETTER_CHANGED'})
  body = 'abc'
  expect((await save(1,{...letter,sent})).revision).toBe(2)
  expect(reads).toBe(2)
  await expect(save(2,letter)).rejects.toMatchObject({code:'LETTER_CHANGED'})
})
