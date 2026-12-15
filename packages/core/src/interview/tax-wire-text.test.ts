import { expect, it, vi } from 'vitest'
import { taxWire } from './tax-wire'

vi.mock('./tax-units.generated', () => ({
  taxUnits: { kinder: { text_cent: 'paid', text_rappen: 'fee' } },
}))

it('keeps CHF and EUR strings distinct through transport and rejects swapped currencies', () => {
  const url = '/v1/steuerjahre/2025/kinder'
  const value = { paid: '10.01', fee: '10.01' }
  const wire = { paid: { cent: 1001 }, fee: { rappen: 1001 } }
  expect(taxWire.encode(url, value)).toEqual(wire)
  expect(taxWire.decode(url, wire)).toEqual(value)
  expect(() => taxWire.decode(url, { fee: { cent: 1001 } })).toThrow()
  expect(() => taxWire.decode(url, { paid: { rappen: 1001 } })).toThrow()
})
