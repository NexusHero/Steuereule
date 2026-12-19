import { expect, it } from 'vitest'
import { employmentCoverage } from './employment-coverage'

it('separates a switch within a month from parallel employment and missing days', () => {
  const routes = [{ to: '15.11.2024', region: 'BW' }, { from: '16.11.2024', region: 'ZH' }]
  const months = employmentCoverage(2024, routes)!
  expect(months).toHaveLength(12)
  expect(months[9]).toMatchObject({ regions: ['BW'] })
  expect(months[10]).toEqual({ regions: ['BW', 'ZH'], missing: 0, parallel: 0 })
  expect(months[11]).toMatchObject({ regions: ['ZH'] })
  expect(employmentCoverage(2024, [{ to: '2024-11-17' }, routes[1]!])?.[10]?.parallel).toBe(2)
  expect(employmentCoverage(2024, [{ from: '01.03.2024' }])?.[1]?.missing).toBe(29)
  expect(employmentCoverage(2024, [{ to: '01.11.2024' }, { from: '01.12.2024' }])?.[10]?.missing).toBe(29)
})

it('leaves invalid or out-of-year routes open and keeps person B independent', () => {
  expect(employmentCoverage(2025, [{ from: '2024-11-01' }])).toBeNull()
  expect(employmentCoverage(2025, [{ from: '31.02.2025' }])).toBeNull()
  expect(employmentCoverage(2025, [{ from: '31.10.2025', to: '02.10.2025' }])).toBeNull()
  expect(employmentCoverage(2025, [])?.[0]?.missing).toBe(31)
  expect(employmentCoverage(2025, [{ region: 'ZH' }])?.every(m => m.missing === 0)).toBe(true)
})
