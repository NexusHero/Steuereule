import { describe, expect, it } from 'vitest'
import type { GoogleAccessTokens } from '../src/common/google-service-account.js'
import { FcmPushTransport } from '../src/reminders/fcm-push-transport.js'
import { PushTransportError } from '../src/reminders/push-transport.js'

const account = { clientEmail: 'a@b', privateKey: 'unused', tokenUri: 'https://t' }
const tokens = { token: async () => 'access-1' } as unknown as GoogleAccessTokens
const message = { title: 'SteuerEule', body: 'Es gibt etwas Neues.' }

function transportAnswering(answer: { status: number; body?: unknown } | Error) {
  const calls: Array<{ url: string; headers: Headers; body: unknown }> = []
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) })
    if (answer instanceof Error) throw answer
    return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status })
  }) as typeof fetch
  return { transport: new FcmPushTransport('my-project', account, fetchImpl, tokens), calls }
}

describe('FcmPushTransport', () => {
  it('posts a notification-only message to the project with the access token', async () => {
    const { transport, calls } = transportAnswering({ status: 200 })
    await expect(transport.send('device-token', message)).resolves.toBe('sent')

    expect(calls[0]!.url).toBe('https://fcm.googleapis.com/v1/projects/my-project/messages:send')
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer access-1')
    expect(calls[0]!.body).toEqual({ message: { token: 'device-token', notification: { title: 'SteuerEule', body: 'Es gibt etwas Neues.' }, android: { priority: 'HIGH' } } })
  })

  it('reports an unregistered, unknown or malformed token as invalid', async () => {
    await expect(transportAnswering({ status: 404, body: { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } } }).transport.send('t', message)).resolves.toBe('invalid-token')
    await expect(transportAnswering({ status: 404 }).transport.send('t', message)).resolves.toBe('invalid-token')
    await expect(transportAnswering({ status: 400, body: { error: { status: 'INVALID_ARGUMENT' } } }).transport.send('t', message)).resolves.toBe('invalid-token')
  })

  it('throws for other refusals and when FCM cannot be reached', async () => {
    await expect(transportAnswering({ status: 503 }).transport.send('t', message)).rejects.toThrow('FCM answered 503')
    await expect(transportAnswering({ status: 400, body: { error: { status: 'FAILED_PRECONDITION' } } }).transport.send('t', message)).rejects.toThrow('FCM answered 400')
    await expect(transportAnswering(new Error('offline')).transport.send('t', message)).rejects.toBeInstanceOf(PushTransportError)
  })
})
