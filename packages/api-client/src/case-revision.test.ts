import { afterEach, expect, it, vi } from 'vitest'
import { httpClient, resetApiClientConfig, resetCaseRevision } from './http-client'
import { uploadReceiptFile } from './receipt-files'

afterEach(() => {
  resetApiClientConfig()
  vi.unstubAllGlobals()
})

const header = 'x-case-revision'
const url = '/v1/steuerjahre/2025/kinder'
const reply = (token: string, status = 200) => new Response('{}', { status, headers: { [header]: token } })

it('pins the editing revision across background reads and chains queued saves including multipart', async () => {
  const tokens: (string | null)[] = []
  vi.stubGlobal('fetch', async (_: string, options: RequestInit) => {
    tokens.push(new Headers(options.headers).get(header))
    return reply(String(tokens.length), options.body instanceof FormData ? 201 : 200)
  })
  await httpClient(url)
  await httpClient(url)
  await Promise.all([httpClient(url, { method: 'POST' }), uploadReceiptFile({ file: new Blob(['x']) })])
  expect(tokens).toEqual([null, null, '1', '3'])
})

it('does not silently retry or upgrade a stale write, and drops queued requests on sign-out', async () => {
  const send = vi.fn().mockResolvedValueOnce(reply('a')).mockResolvedValueOnce(reply('b', 409))
  vi.stubGlobal('fetch', send)
  await httpClient(url)
  await expect(httpClient(url, { method: 'POST' })).rejects.toMatchObject({ status: 409 })
  const pending = httpClient(url, { method: 'POST' })
  resetCaseRevision()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(send).toHaveBeenCalledTimes(2)
})
