import { expect, it } from 'vitest'
import { receiptReview } from './receipt-review'

const gift = { screen: 'interview', field: 'spenden-betrag', taxYear: 2025, person: 'A', instance: null, actionId: 'original' }
const first = { id: 'one', assignment: { kind: 'zugeordnet', taxYear: 2025 }, holders: ['A'], holderTaxYear: 2025, filledFields: [gift], processing: { state: 'uebernommen' } }
it('asks three questions, keeping a second object, year, person and copies separate', () => {
  const other = { ...gift, person: 'B', actionId: 'c', field: 'mieteinnahmen', instance: 'second', screen: 'vermietung' }
  const sources = [
    first, { ...first, id: 'dup', duplicateOf: { id: 'one' } },
    { ...first, id: 'prev', assignment: { kind: 'zugeordnet', taxYear: 2024 } },
    { ...first, id: 'two', filledFields: [], pendingFields: [{ ...gift, actionId: 'a', choice: 'add' }, { ...gift, actionId: 'b', choice: 'replace' }] },
    { ...first, id: 'three', filledFields: [], holders: [], assignment: { kind: 'konflikt', taxYear: 2025 } },
    { ...first, id: 'four', filledFields: [], holders: ['B'], pendingFields: [other, { ...other, actionId: 'd', field: 'anschaffung' }] },
  ]
  const plan = receiptReview(2025, sources)
  expect(plan.decisions.map(item => item.kind)).toEqual(['year', 'choice', 'confirm'])
  expect(plan.decisions[1]?.receipts).toEqual(['one', 'two'])
  expect(plan.decisions[2]?.actions).toEqual(['c', 'd'])
  expect(plan.totals.B).toMatchObject({ files: 1, fields: 2, questions: 1 })
  expect(plan.totals.A).toMatchObject({ files: 2, fields: 1, copies: 1, conflicts: 1 })
  expect(receiptReview(2025, [first]).decisions).toEqual([])
})

it('preserves independent instances and the difference between a missing target and a hand correction', () => {
  const row = { ...first, filledFields: [], pendingFields: [1, 2].map(n => ({ ...gift, instance: String(n), actionId: String(n), choice: 'manual' })) }
  const state = receiptReview(2025, [row, { ...first, id: 'bank', processing: { state: 'nichts_verwertbar', reason: 'bankliste' } }])
  expect(state.decisions.map(d => d.kind).sort()).toEqual(['manual', 'manual', 'target'])
  expect(receiptReview(2025, [{ ...row, pendingFields: [], processing: { state: 'nicht_lesbar' } }]).decisions[0]?.kind).toBe('read')
})

it('distinguishes periods and does not ask to read a confirmed source again', () => {
  const docs = ['01','02'].map(month=>({...first,id:month,filledFields:[],pendingFields:[{...gift,period:'2025-'+month,choice:'replace',actionId:month}]}))
  expect(receiptReview(2025,docs).decisions).toHaveLength(2)
  expect(receiptReview(2025,[{...first,processing:{state:'neu'}}]).decisions).toHaveLength(0)
})

it('uses the same live receipt references for MCP and the app, keeping pending confirmation distinct from unread files', () => {
  const doc = {...first,holders:[],filledFields:[],processing:{state:'neu'}}
  const linked = {...gift, receiptId:doc.id, confirmed:false,person:'B'}
  expect(receiptReview(2025,[doc],[linked]).decisions).toMatchObject([{kind:'confirm',owner:'B',actions:[]}])
  const ready = receiptReview(2025,[doc],[{...linked,confirmed:true}])
  expect(ready.decisions).toEqual([])
  expect(ready.totals.B.fields).toBe(1)
  expect(receiptReview(2025,[doc],[{...linked,receiptId:'other'}]).decisions[0]?.kind).toBe('read')
})

it('counts one shared proposal once and shows both originals without merging an independent gift', () => {
  const sources = ['one','two','three'].map(id => ({
    ...first, id, filledFields: [], pendingFields: [{ ...gift, actionId: id==='three' ? 'independent' : 'sum' }],
  }))
  const plan = receiptReview(2025, sources)
  expect(plan.totals.A).toMatchObject({ files:3, fields:1, questions:2, confirmations:2 })
  expect(plan.decisions[0]).toEqual({ owner:'A',kind:'confirm',actions:['sum'],receipts:['one','two'] })
})
