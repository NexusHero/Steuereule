import { centsFromEuro, taxWire } from '@steuereule/core'
// ADR-0066: what the draft card says about the refund, from the two estimates of a preview.
import { describe, expect, it } from 'vitest'
import { effectFromEstimates, effectRangeFromEstimates } from '../src/advisor/advisor-effect-previewer.js'
import type { TaxEstimateStatus } from '../src/tax-estimate/tax-estimate.service.js'

const range = (from: number, to: number): TaxEstimateStatus => ({ kind: 'spanne', result: { from: centsFromEuro(from), to: centsFromEuro(to) } }) as unknown as TaxEstimateStatus
const open: TaxEstimateStatus = { kind: 'offen', missing: ['bruttolohn'] }
const impossible: TaxEstimateStatus = { kind: 'nicht-moeglich', reason: 'besondere-lebenslage' }

describe('effectFromEstimates', () => {
  it('subtracts the counts before presenting the change, even at a one-cent difference', () => {
    expect(effectFromEstimates({ before: range(1234, 1234), after: range(1234.01, 1234.01) })).toMatchObject({ kind: 'computed', deltaEur: 0.01 })
  })

  it('compares the middle of the two ranges', () => {
    expect(effectFromEstimates({ before: range(1900, 2100), after: range(2000, 2192) })).toEqual({ kind: 'computed', beforeRefundEur: 2000, afterRefundEur: 2096, deltaEur: 96 })
  })

  it('reports a draft that costs refund as it is', () => {
    expect(effectFromEstimates({ before: range(2000, 2000), after: range(1800, 1800) })).toMatchObject({ kind: 'computed', deltaEur: -200 })
  })

  it('reports no change as no change', () => {
    expect(effectFromEstimates({ before: range(2000, 2000), after: range(2000, 2000) })).toMatchObject({ kind: 'computed', deltaEur: 0 })
  })

  it('has no figure while the estimate is still open', () => {
    const effect = effectFromEstimates({ before: open, after: open })
    expect(effect).toMatchObject({ kind: 'not-computable' })
    expect(effect.kind === 'not-computable' && effect.hint).toContain('erst berechenbar')
  })

  it('has no difference to name when the draft makes the estimate possible in the first place', () => {
    const effect = effectFromEstimates({ before: open, after: range(2000, 2000) })
    expect(effect.kind === 'not-computable' && effect.hint).toContain('erstmals möglich')
  })

  it('asks for the activity when a new user has not yet started the interview', () => {
    const fresh = { kind: 'nicht-moeglich', reason: 'nur-angestellte' } as const
    const effect = effectFromEstimates({ before: fresh, after: fresh })
    expect(effect.kind === 'not-computable' && effect.hint).toContain('im Interview zuerst die Angaben zu deiner Tätigkeit')
  })

  it('says so when this kind of return has no estimate at all', () => {
    const effect = effectFromEstimates({ before: impossible, after: impossible })
    expect(effect.kind === 'not-computable' && effect.hint).toContain('keine automatische Schätzung')
  })

  it('has no figure when the preview did not run', () => {
    expect(effectFromEstimates(null)).toMatchObject({ kind: 'not-computable' })
  })
})

describe('effectRangeFromEstimates', () => {
  it('retains a single cent at either end of a proposed change', () => {
    const delta = effectRangeFromEstimates({ before: range(1234.01, 1300), after: range(1234, 1300.01) })
    expect(delta).toEqual({ kind: 'computed', from: -1, to: 1 })
    const url = '/v1/steuerjahre/2025/advisor/actions/preview-batch'
    expect(taxWire.applies(url)).toBe(true)
    expect(taxWire.toResponse(url, delta, true)).toEqual({ kind: 'computed', from: { cent: -1 }, to: { cent: 1 } })
    expect(taxWire.toResponse(url, delta, false)).toEqual({ kind: 'computed', from: -0.01, to: 0.01 })
  })

  it('is the change at the lower ends and at the upper ends of the two ranges, never their middle', () => {
    expect(effectRangeFromEstimates({ before: range(1900, 2100), after: range(2000, 2192) })).toEqual({ kind: 'computed', from: 9200, to: 10000 })
  })

  it('orders the ends, whichever way the draft moves them', () => {
    expect(effectRangeFromEstimates({ before: range(1000, 1400), after: range(1300, 1500) })).toEqual({ kind: 'computed', from: 10000, to: 30000 })
  })

  it('is a single value where the estimate is one number', () => {
    expect(effectRangeFromEstimates({ before: range(2000, 2000), after: range(1800, 1800) })).toEqual({ kind: 'computed', from: -20000, to: -20000 })
  })

  it('has no range where the card has no figure', () => {
    expect(effectRangeFromEstimates({ before: open, after: range(2000, 2000) })).toMatchObject({ kind: 'not-computable' })
    expect(effectRangeFromEstimates(null)).toMatchObject({ kind: 'not-computable' })
  })
})
