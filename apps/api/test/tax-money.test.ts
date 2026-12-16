import { knownReport, readReport } from '../src/prisma/prefill-money.js'
import { asCents } from '@steuereule/core'
import { decodeFilingPositions } from '../src/common/filing-snapshot.js'
import { encodeFilingPositions } from '../src/assessment/filing-version.repository.prisma.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readMeta, writeMeta } from '../src/common/draft-money.js'
import { loadCents, storeCents, encodeStored, decodeStored, storageUnit } from '../src/prisma/tax-money.js'

afterEach(() => { vi.unstubAllEnvs() })

it('keeps rollback readers compatible during the first release, even for immutable submissions', async () => {
  vi.stubEnv('TAX_MONEY_STORAGE', undefined)
  const args = { data: { lohnsteuer: '1500.01' } }
  const count = loadCents('ct1:150001')
  expect(count).toBe(150001)
  expect(storeCents(count)).toBe(args.data.lohnsteuer)
  const estimate = { from: asCents(-5000), to: asCents(2500) }
  const legacy = encodeFilingPositions({}, estimate)
  expect(JSON.parse(legacy)).toEqual({ positions: {}, estimateAtSubmission: { from: -50, to: 25 } })
  vi.stubEnv('TAX_MONEY_STORAGE', 'minor-v1')
  expect(storeCents(count)).toBe('ct1:150001')
  const tagged = encodeFilingPositions({}, estimate)
  expect(JSON.parse(tagged)).toMatchObject({ unit: 'cent', estimateAtSubmission: { from: -5000, to: 2500 } })
  vi.stubEnv('TAX_MONEY_STORAGE', undefined)
  expect(decodeFilingPositions(tagged)).toEqual(decodeFilingPositions(legacy))
})

it('retains individual cents from historical and tagged filing snapshots in the assessment comparison', () => {
  const historical = JSON.stringify({ positions: { bruttoarbeitslohnA: 48200.01, anrechnung: 9123.99, erstattung: -50.01 }, estimateAtSubmission: { from: -50.01, to: 25.99 } })
  const canonical = { positions: { bruttoarbeitslohnA: 4820001, anrechnung: 912399, erstattung: -5001 }, estimateAtSubmission: { from: -5001, to: 2599 } }
  expect(decodeFilingPositions(historical)).toEqual(canonical)
  expect(decodeFilingPositions(JSON.stringify({ unit: 'cent', ...canonical }))).toEqual(canonical)
  expect(() => decodeFilingPositions(JSON.stringify({ unit: 'rappen', ...canonical }))).toThrow()
})

it('drops corrupt positions separately and never salvages half of an invalid range', () => {
  for (const [unit, invalid] of [['cent', 1.1], [undefined, 1.001]]) {
    const raw = { unit, positions: { fahrtwegA: -1, homeofficeA: invalid, erstattung: -1 }, estimateAtSubmission: { from: -1, to: invalid } }
    expect(decodeFilingPositions(JSON.stringify(raw))).toEqual({ positions: { erstattung: unit ? -1 : -100 }, estimateAtSubmission: null })
  }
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

  it('keeps payroll currency and text separate, including on exports and repeated backfills', () => {
    const unit = storageUnit('PayrollRun', 'amounts', {})
    expect(unit).toBe('payroll')
    const row = { kind: 'regulaer', church: 'rk', grossEur: 1234.01, wageTaxEur: 0.01, soliEur: 0, churchTaxEur: 0, employeeSocialEur: 0, employerSocialEur: 0, netEur: 1234 }
    const raw = JSON.stringify(row)
    const tagged = encodeStored(unit, raw)
    expect(tagged).toMatch(/^pay1:/)
    expect(JSON.parse(tagged.slice(5))).toEqual({ ...row, grossEur: 123401, wageTaxEur: 1, netEur: 123400 })
    expect(encodeStored(unit, tagged)).toBe(tagged)
    expect(JSON.parse(String(decodeStored(unit, tagged)))).toEqual(row)
    for (const [grossEur, expected] of [[2500.005, 250001], [0.1 + 0.2, 30], [1.005, 100]]) {
      const converted = encodeStored(unit, JSON.stringify({ ...row, grossEur }))
      expect(JSON.parse(converted.slice(5)).grossEur).toBe(expected)
      expect(encodeStored(unit, converted)).toBe(converted)
      expect(() => encodeStored(unit, 'pay1:' + JSON.stringify({ ...row, wageTaxEur: 0, grossEur }))).toThrow()
    }
    for (const invalid of [{ grossEur: -1 }, { extraEur: 50 }, { grossEur: { rappen: 123401 } }]) {
      expect(() => encodeStored(unit, JSON.stringify({ ...row, ...invalid }))).toThrow()
    }
    expect(() => encodeStored(unit, 'pay1:' + raw)).toThrow()
  })

  it('preserves the date of each encrypted repair', () => {
    const input = '[{"betrag":10,"datum":"2024-01-02"}]'
    const encoded = encodeStored('repairs', input)
    expect(JSON.parse(encoded)).toEqual([{ betragCent: 1000, datum: '2024-01-02' }])
    expect(decodeStored('repairs', encoded)).toBe(input)
    expect(decodeStored('repairs', input)).toBe(input)
  })
})

it('rejects mismatched tags in chat drafts including companion values and undo', () => {
  const action = { screen: 'lstb', field: 'lohnsteuer', newValue: { cent: 2301 } }
  const meta = readMeta({ action }, true)
  expect(meta.action?.newValue).toBe(2301)
  expect(writeMeta(meta, true)).toEqual({ action })
  expect(writeMeta(meta, false)).toEqual({ action: { ...action, newValue: '23.01' } })
  expect(() => readMeta({ action: { ...action, newValue: { rappen: 2301 } } }, true)).toThrow()
  expect(() => readMeta({ action: { ...action, companionFields: { bruttoarbeitslohn: { rappen: 90000 } } } }, true)).toThrow()
  expect(() => readMeta({ action: { ...action, undoSnapshot: [{ key: 'lstb.lohnsteuer', appliedValue: { rappen: 1 } }] } }, true)).toThrow()
})

it('retains the mixed depreciation basis on undo even for older tagged chat records', () => {
  const prior = { basis: ['140000', '1995', '2024-03-01', 'false'], previousValue: '2800', previousMarking: null }
  const action = { screen: 'vermietung', field: 'baujahr', newValue: '2000', undoSnapshot: [
    { key: 'vermietung:x.baujahr', previousValue: '1995', appliedValue: '2000', clearedStatement: prior },
  ] }
  // Old ad1 records predate tagging these two nested fields.
  for (const tagged of [true, false]) {
    const meta = readMeta({ action }, tagged)
    expect(meta.action?.undoSnapshot?.[0]?.clearedStatement).toEqual({ ...prior, previousValue: 280000, basis: [14000000, '1995', '2024-03-01', 'false'] })
    const saved = writeMeta(meta, true)
    expect(saved).toMatchObject({ action: { undoSnapshot: [{ clearedStatement: {
      previousValue: { cent: 280000 }, basis: [{ cent: 14000000 }, '1995', '2024-03-01', 'false'],
    } }] } })
    expect(readMeta(saved, true)).toEqual(meta)
    expect(writeMeta(meta, false)).toEqual({ action })
  }
})

describe('encrypted tax office reports', () => {
  it.each([
    [{ kind: 'lohnsteuerbescheinigung', amounts: { lohnsteuer: 6200.01 } }, { amounts: { lohnsteuer: 620001 } }],
    [{ kind: 'rentenbezugsmitteilung', annualAmount: 1234.01, startYear: 2019 }, { annualAmount: 123401, startYear: 2019 }],
    [{ kind: 'kranken-pflegeversicherung', basicHealth: 25.55, care: 0.01 }, { basicHealth: 2555, care: 1 }],
    [{ kind: 'altersvorsorgevertrag', contribution: 100 }, { contribution: 10000 }],
    [{ kind: 'basisrente', contribution: 0.01 }, { contribution: 1 }],
  ])('converts only the monetary fields once (%o)', (fields, cents) => {
    const raw = JSON.stringify({ ...fields, version: 2, taxYear: 2025 })
    const tagged = encodeStored('prefill', raw)
    expect(tagged.startsWith('pf1:')).toBe(true)
    expect(readReport(tagged)).toMatchObject({ ...cents, taxYear: 2025, version: 2 })
    expect(readReport(raw)).toEqual(readReport(tagged))
    expect(decodeStored('prefill', tagged)).toBe(raw)
    expect(encodeStored('prefill', decodeStored('prefill', tagged))).toBe(tagged)
  })

  it('ignores future kinds on read and rejects unsafe backfill rather than guessing', () => {
    const unknown = '{"kind":"future"}'
    expect(knownReport(unknown)).toBeNull()
    expect(() => encodeStored('prefill', unknown)).toThrow()
    expect(() => readReport('pf1:{"kind":"basisrente","contribution":10.2}')).toThrow()
    expect(() => readReport('{"kind":"basisrente","contribution":1.234}')).toThrow()
    expect(() => readReport('{"kind":"basisrente","contribution":"100"}')).toThrow()
  })
})
