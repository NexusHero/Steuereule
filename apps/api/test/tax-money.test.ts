import { decodeFilingPositions, encodeFilingPositions } from '../src/assessment/filing-version.repository.prisma.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { moneyInterceptor } from '../src/prisma/tax-money-storage.js'
import { encodeStored, decodeStored, storageUnit } from '../src/prisma/tax-money.js'

afterEach(() => { vi.unstubAllEnvs() })

it('keeps rollback readers compatible during the first release, even for immutable submissions', async () => {
  vi.stubEnv('TAX_MONEY_STORAGE', undefined)
  const intercept = moneyInterceptor()
  const args = { data: { lohnsteuer: '1500.01' } }
  const output = await intercept({ args, model: 'Lstb', operation: 'create', query: async data => {
    expect(data).toEqual({ data: { lohnsteuer: '1500.01' } })
    return { lohnsteuer: 'ct1:150001' }
  } })
  expect(output).toEqual(args.data)
  const estimate = { from: -50, to: 25 }
  const legacy = encodeFilingPositions({}, estimate)
  expect(JSON.parse(legacy)).toEqual({ positions: {}, estimateAtSubmission: estimate })
  vi.stubEnv('TAX_MONEY_STORAGE', 'minor-v1')
  const tagged = encodeFilingPositions({}, estimate)
  expect(JSON.parse(tagged)).toMatchObject({ unit: 'cent', estimateAtSubmission: { from: -5000, to: 2500 } })
  vi.stubEnv('TAX_MONEY_STORAGE', undefined)
  expect(decodeFilingPositions(tagged)).toEqual(decodeFilingPositions(legacy))
})

describe('encrypted tax money', () => {
  it.each([
    ['Lstb', 'lohnsteuer', '100', 'ct1:10000'],
    ['ChSalaryCertificate', 'krankenkasseChf', '100.01', 'rp1:10001'],
    ['ChSalaryCertificate', 'otherBenefits', '-12', 'rp1:-1200'],
    ['Assessment', 'erstattung', '-2', 'ct1:-200'],
    ['InterviewAnswer', 'value', '12', 'ct1:1200'],
    ['Marking', 'proposalValue', '0.01', 'rp1:1'],
  ] as const)('dual reads %s.%s and writes only tagged integers', (model, field, plain, stored) => {
    const unit = storageUnit(model, field, { questionId: 'spenden-betrag', itemKey: 'chLohnausweis.krankenkasseChf' })
    expect(encodeStored(unit, plain)).toBe(stored)
    const count = Number(stored.slice(4))
    expect(decodeStored(unit, plain)).toBe(count)
    expect(decodeStored(unit, stored)).toBe(count)
    expect(encodeStored(unit, decodeStored(unit, stored))).toBe(stored)
    expect(decodeStored(unit, 'unklar')).toBe('unklar')
    expect(encodeStored(unit, 'unklar')).toBe('unklar')
    expect(() => encodeStored(unit, stored)).toThrow()
  })

  it('does not convert percentages, dates, free text, previously stored cents or unknown fields', () => {
    for (const [model, field] of [['Lstb', 'wageColumns'], ['ChSalaryCertificate', 'nbuvArbeitgeberProzent'], ['InterviewAnswer', 'value'], ['Marking', 'proposalValue'], ['Pension', 'rentenbeginnJahr'], ['RentalProperty', 'baujahr']] as const) {
      expect(storageUnit(model, field, { questionId: 'weg', itemKey: 'kind.firstName' })).toBeUndefined()
      expect(decodeStored(undefined, 'ct1:123')).toBe('ct1:123')
    }
    expect(() => decodeStored('cent', 'rp1:100')).toThrow()
    expect(() => decodeStored('cent', 'ct1:12.3')).toThrow()
    expect(() => decodeStored('rappen', 'rp1:9007199254740992')).toThrow()
  })

  it('changes only the structured money in encrypted advisor proposals', () => {
    const unit = storageUnit('AdvisorChatMessage', 'metaJson', {})
    const meta = { actions: [
      { screen: 'lstb', field: 'lohnsteuer', newValue: '52.01', previousValue: null },
      { screen: 'chLohnausweis', field: 'krankenkasseChf', newValue: '2' },
      { screen: 'interview', field: 'tage', newValue: '132' },
    ] }
    const original = JSON.stringify(meta)
    const stored = encodeStored(unit, original)
    expect(stored).toMatch(/^ad1:/)
    expect(JSON.parse(stored.slice(4)).actions.map((action: { newValue: unknown }) => action.newValue))
      .toEqual([{ cent: 5201 }, { rappen: 200 }, '132'])
    expect(decodeStored(unit, stored)).toBe(original)
    expect(decodeStored(unit, original)).toBe(original)
    expect(encodeStored(unit, '{"text":"500 CHF"}')).toBe('{"text":"500 CHF"}')
  })

  it('preserves the date of each encrypted repair', () => {
    const input = '[{"betrag":10,"datum":"2024-01-02"}]'
    const encoded = encodeStored('repairs', input)
    expect(JSON.parse(encoded)).toEqual([{ betragCent: 1000, datum: '2024-01-02' }])
    expect(decodeStored('repairs', encoded)).toBe(input)
    expect(decodeStored('repairs', input)).toBe(input)
  })
})

it('encodes on upsert without modifying the caller and dual-reads selected rows', async () => {
  vi.stubEnv('TAX_MONEY_STORAGE', 'minor-v1')
  const change = { value: { set: '23' } }
  const args = { where: { userId_taxYear_questionId: { questionId: 'spenden-betrag' } }, update: change, create: { questionId: 'spenden-betrag', value: 'spaeter' } }
  const intercept = moneyInterceptor()
  const output = await intercept({ args, model: 'InterviewAnswer', operation: 'upsert', query: async data => {
    expect(data.update).toEqual({ value: { set: 'ct1:2300' } })
    expect(data.create).toEqual(args.create)
    expect(data.where).toEqual(args.where)
    return [{ questionId: 'spenden-betrag', value: 'ct1:2300' }, { questionId: 'tage', value: '23' }]
  } })
  expect(change.value.set).toBe('23')
  expect(output).toEqual([{ questionId: 'spenden-betrag', value: '23' }, { questionId: 'tage', value: '23' }])
})
