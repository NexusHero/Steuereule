import { afterEach, expect, it, vi } from 'vitest'
import { caseBlocked, onCaseConflict, httpClient, resetApiClientConfig, resetCaseRevision } from './http-client'
import { uploadReceiptFile } from './receipt-files'

afterEach(() => {
  resetApiClientConfig()
  vi.unstubAllGlobals()
})

const header = 'x-case-revision'
const url = '/v1/steuerjahre/2025/kinder'
const reply = (token: string, status = 200) => new Response('{}', { status, headers: { [header]: token } })

it('pins the first timeline read on direct entry until the filing answer is saved', async () => {
  const send = vi.fn().mockResolvedValueOnce(reply('first')).mockResolvedValueOnce(reply('later')).mockResolvedValueOnce(reply('saved'))
  vi.stubGlobal('fetch', send)
  await httpClient('/v1/verlauf')
  await httpClient('/v1/verlauf')
  await httpClient('/v1/steuerjahre/2023/abgabe-anderswo', { method: 'PUT' })
  expect(new Headers(send.mock.calls[2]![1].headers).get(header)).toBe('first')
})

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

it('keeps the reload notice active and blocks further writes after a case conflict', async () => {
  const notify = vi.fn()
  const stop = onCaseConflict(notify)
  const send = vi.fn().mockResolvedValueOnce(Response.json({ code: 'CASE_CHANGED' }, { status: 409 }))
  vi.stubGlobal('fetch', send)
  try {
    for (const path of [url, '/v1/steuerjahre/2024/lstb']) {
      await expect(httpClient(path, { method: 'PUT' })).rejects.toMatchObject({ status: 409 })
      expect(caseBlocked()).toBe(true)
    }
    expect(send).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledTimes(1)
    resetCaseRevision()
    expect(caseBlocked()).toBe(false)
  } finally {
    stop()
  }
})

it('keeps an older form pinned after a reviewed action on a newer draft', async () => {
  const tokens: (string | null)[] = []
  vi.stubGlobal('fetch', async (_: string, options: RequestInit) => {
    tokens.push(new Headers(options.headers).get(header))
    return reply(String(tokens.length))
  })
  await httpClient(url)
  await httpClient('/v1/steuerjahre/2025/advisor/actions/d1/apply', { method: 'POST', headers: { [header]: 'reviewed' } })
  await httpClient(url, { method: 'PUT' })
  expect(tokens).toEqual([null, 'reviewed', '1'])
})

it('notifies the app when an old master data request needs a client update', async () => {
  const notify = vi.fn()
  const stop = onCaseConflict(notify)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ code: 'REVISION_REQUIRED' }, { status: 428 })))
  try {
    await expect(httpClient('/v1/stammdaten', { method: 'PUT' })).rejects.toMatchObject({ status: 428 })
    expect(caseBlocked()).toBe(true)
    expect(notify).toHaveBeenCalledTimes(1)
    resetCaseRevision()
    expect(caseBlocked()).toBe(false)
  } finally {
    stop()
  }
})
