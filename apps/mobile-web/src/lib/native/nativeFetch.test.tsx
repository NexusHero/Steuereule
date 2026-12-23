import { describe, expect, it, vi } from 'vitest'
import { APP_PLATFORM_HEADER, APP_UPDATE_REQUIRED_CODE, APP_VERSION_HEADER } from '@steuereule/core'
import { createNativeFetch, SESSION_TOKEN_RESPONSE_HEADER } from './nativeFetch'
import { createSessionTokenHolder } from '../session/sessionTokenHolder'
import { SESSION_TOKEN_KEY, type SessionTokenStorage } from '../session/session-token-storage'

const API = 'https://api.steuereule.test'

function memoryStorage(initial: Record<string, string> = {}): SessionTokenStorage & { readonly data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    set: async (k, v) => void data.set(k, v),
    get: async (k) => data.get(k) ?? null,
    remove: async (k) => void data.delete(k),
  }
}

function setup(options: { token?: string; response?: Response; beforeSignOut?: () => Promise<void>; afterSignOut?: () => void } = {}) {
  const storage = memoryStorage(options.token ? { [SESSION_TOKEN_KEY]: options.token } : {})
  const baseFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => options.response ?? new Response('{}', { status: 200 }))
  const onUpdateRequired = vi.fn()
  const nativeFetch = createNativeFetch({
    baseFetch: baseFetch as unknown as typeof fetch,
    apiBaseUrl: API,
    platform: 'ios',
    appVersion: '2.0.1',
    session: createSessionTokenHolder(storage),
    onUpdateRequired,
    beforeSignOut: options.beforeSignOut,
    afterSignOut: options.afterSignOut,
  })
  const sent = () => new Headers(baseFetch.mock.calls[0]![1]!.headers)
  return { storage, baseFetch, nativeFetch, onUpdateRequired, sent }
}

describe('the native fetch', () => {
  it('names the app version and platform on every API request', async () => {
    const { nativeFetch, sent } = setup()
    await nativeFetch(`${API}/v1/profile`)
    expect(sent().get(APP_VERSION_HEADER)).toBe('2.0.1')
    expect(sent().get(APP_PLATFORM_HEADER)).toBe('ios')
  })

  it('sends the stored session as a bearer header and never a cookie', async () => {
    const { nativeFetch, baseFetch, sent } = setup({ token: 'tok-123' })
    await nativeFetch(`${API}/v1/profile`, { headers: { accept: 'application/json' } })
    expect(sent().get('authorization')).toBe('Bearer tok-123')
    expect(sent().get('accept')).toBe('application/json')
    expect(baseFetch.mock.calls[0]![1]!.credentials).toBe('omit')
  })

  it('sends no authorization before a sign-in and keeps the guest cookie flowing', async () => {
    const { nativeFetch, sent, baseFetch } = setup()
    await nativeFetch(`${API}/v1/profile`)
    expect(sent().has('authorization')).toBe(false)
    expect(baseFetch.mock.calls[0]![1]!.credentials).toBe('include')
  })

  it('leaves a request to another host untouched: no token, no version', async () => {
    const { nativeFetch, baseFetch } = setup({ token: 'tok-123' })
    await nativeFetch('https://elsewhere.test/x', { method: 'POST' })
    expect(baseFetch).toHaveBeenCalledWith('https://elsewhere.test/x', { method: 'POST' })
  })

  it('does not treat a host that merely starts with the API origin as the API', async () => {
    const { nativeFetch, baseFetch } = setup({ token: 'tok-123' })
    await nativeFetch(`${API}.evil.test/v1/profile`)
    expect(baseFetch.mock.calls[0]![1]).toBeUndefined()
  })

  it('keeps the token a sign-in hands back, in the secure store only', async () => {
    const { nativeFetch, storage } = setup({
      response: new Response('{}', { status: 200, headers: { [SESSION_TOKEN_RESPONSE_HEADER]: 'fresh-token' } }),
    })
    await nativeFetch(`${API}/api/auth/sign-in/email`, { method: 'POST' })
    expect(storage.data.get(SESSION_TOKEN_KEY)).toBe('fresh-token')
  })

  it('forgets the token on sign-out, after the push device was dropped with the token still valid', async () => {
    const order: string[] = []
    const holder: { storage?: ReturnType<typeof memoryStorage> } = {}
    const { nativeFetch, storage } = setup({
      token: 'tok-123',
      beforeSignOut: async () => void order.push(`before:${holder.storage?.data.get(SESSION_TOKEN_KEY)}`),
    })
    holder.storage = storage
    await nativeFetch(`${API}/api/auth/sign-out`, { method: 'POST' })
    expect(order).toEqual(['before:tok-123'])
    expect(storage.data.has(SESSION_TOKEN_KEY)).toBe(false)
  })

  it('keeps the token when the sign-out request failed', async () => {
    const afterSignOut = vi.fn()
    const { nativeFetch, storage } = setup({ token: 'tok-123', response: new Response('{}', { status: 500 }), afterSignOut })
    await nativeFetch(`${API}/api/auth/sign-out`, { method: 'POST' })
    expect(storage.data.get(SESSION_TOKEN_KEY)).toBe('tok-123')
    expect(afterSignOut).not.toHaveBeenCalled()
  })

  it('tells the app once the server confirmed the sign-out', async () => {
    const afterSignOut = vi.fn()
    const { nativeFetch } = setup({ token: 'tok-123', afterSignOut })
    await nativeFetch(`${API}/api/auth/sign-out`, { method: 'POST' })
    expect(afterSignOut).toHaveBeenCalledTimes(1)
  })

  it('still signs out when dropping the push device failed', async () => {
    const { nativeFetch, storage } = setup({ token: 'tok-123', beforeSignOut: async () => Promise.reject(new Error('offline')) })
    await nativeFetch(`${API}/api/auth/sign-out`, { method: 'POST' })
    expect(storage.data.has(SESSION_TOKEN_KEY)).toBe(false)
  })

  it('forgets a token the server no longer knows (401 on /v1)', async () => {
    const { nativeFetch, storage } = setup({ token: 'revoked', response: new Response('{}', { status: 401 }) })
    await nativeFetch(`${API}/v1/profile`)
    expect(storage.data.has(SESSION_TOKEN_KEY)).toBe(false)
  })

  it('keeps the token on a 401 of the auth routes (a wrong password)', async () => {
    const { nativeFetch, storage } = setup({ token: 'tok-123', response: new Response('{}', { status: 401 }) })
    await nativeFetch(`${API}/api/auth/sign-in/email`, { method: 'POST' })
    expect(storage.data.get(SESSION_TOKEN_KEY)).toBe('tok-123')
  })

  it('reports the 426 update refusal and hands the response back unread', async () => {
    const { nativeFetch, onUpdateRequired } = setup({
      response: new Response(JSON.stringify({ code: APP_UPDATE_REQUIRED_CODE }), { status: 426 }),
    })
    const response = await nativeFetch(`${API}/v1/profile`)
    expect(onUpdateRequired).toHaveBeenCalledTimes(1)
    expect(await response.json()).toEqual({ code: APP_UPDATE_REQUIRED_CODE })
  })

  it('does not report a 426 without the update code', async () => {
    const { nativeFetch, onUpdateRequired } = setup({ response: new Response('{"code":"other"}', { status: 426 }) })
    await nativeFetch(`${API}/v1/profile`)
    expect(onUpdateRequired).not.toHaveBeenCalled()
  })
})
