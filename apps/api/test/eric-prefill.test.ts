import { expect, it, vi } from 'vitest'
import { EricPrefillSource, configuredPrefill } from '../src/prefill/eric-prefill.js'

const report = { id: 'm1', version: 1, reportedOn: '2026-03-01', taxYear: 2025, sender: 'Muster AG',
  kind: 'lohnsteuerbescheinigung', amounts: { bruttoarbeitslohn: 7100123 } }
const envelope = { protocol: 'belegabruf-test-v1', unit: 'cent', reports: [report] }

it('accepts a single latest version for requested years in explicit cents', async () => {
  const call = vi.fn().mockResolvedValueOnce({ requested: true }).mockResolvedValueOnce({ activated: true })
    .mockResolvedValueOnce(envelope).mockResolvedValueOnce({ revoked: false })
  const source = new EricPrefillSource(call)
  await source.request('test')
  expect(await source.activate('test', 'code')).toBe(true)
  expect(await source.retrieve('test', 'code', [2025])).toEqual([report])
  expect(await source.revoke('test', 'code')).toBe('nicht-unterstuetzt')
  expect(call.mock.calls.map(args => args[0].action)).toEqual(['request', 'activate', 'retrieve', 'revoke'])
})

it.each([{ ...envelope, unit: 'CHF' }, { ...envelope, reports: [report, report] },
  { ...envelope, reports: [{ ...report, taxYear: 2024 }] }, { ...envelope, reports: [{ ...report, amounts: { lohnsteuer: 1.01 } }] },
  { ...envelope, reports: [{ ...report, amounts: { unknown: 10 } }] }, { ...envelope, reports: [{ ...report, reportedOn: '2026-02-31' }] },
])('fails closed on an invalid reply', async response => {
  await expect(new EricPrefillSource(async () => response).retrieve('test', 'code', [2025])).rejects.toMatchObject({ code: 'PREFILL_UNAVAILABLE' })
})

it('never enables a synthetic source in production or leaks sidecar messages', async () => {
  expect(configuredPrefill({ NODE_ENV: 'production', BELEGABRUF_FAKE: '1', ERIC_TEST_SIDECAR: '/tmp/test' }).available).toBe(false)
  expect(configuredPrefill({ NODE_ENV: 'development' }).available).toBe(false)
  const source = new EricPrefillSource(async () => { throw Error('private data') })
  await expect(source.activate('test', 'code')).rejects.not.toThrow('private data')
})
