import { createVerify, generateKeyPairSync } from 'node:crypto'
import { connect, createServer, type Http2Server, type IncomingHttpHeaders } from 'node:http2'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { ApnsPushTransport, apnsHttp2RequestVia, type ApnsRequest } from '../src/reminders/apns-push-transport.js'
import { PushTransportError } from '../src/reminders/push-transport.js'

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const config = { keyId: 'KEY1234567', teamId: 'TEAM123456', bundleId: 'de.steuereule.app', sandbox: false, privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'
const message = { title: 'SteuerEule', body: 'Es gibt etwas Neues.' }

function recorder(answer: { status: number; body: string } | Error) {
  const calls: Array<{ host: string; path: string; headers: Record<string, string>; body: string }> = []
  const request: ApnsRequest = async (host, path, headers, body) => {
    calls.push({ host, path, headers, body })
    if (answer instanceof Error) throw answer
    return answer
  }
  return { request, calls }
}

describe('ApnsPushTransport', () => {
  it('posts the neutral alert to the device with the topic and a signed ES256 token', async () => {
    const { request, calls } = recorder({ status: 200, body: '' })
    await expect(new ApnsPushTransport(config, request, () => Date.parse('2026-12-04T10:00:00Z')).send(TOKEN, message)).resolves.toBe('sent')

    const call = calls[0]!
    expect(call.host).toBe('api.push.apple.com')
    expect(call.path).toBe(`/3/device/${TOKEN}`)
    expect(call.headers).toMatchObject({ 'apns-topic': 'de.steuereule.app', 'apns-push-type': 'alert', 'apns-priority': '10' })
    expect(JSON.parse(call.body)).toEqual({ aps: { alert: { title: 'SteuerEule', body: 'Es gibt etwas Neues.' }, sound: 'default' } })

    const [header, payload, signature] = call.headers.authorization!.replace('bearer ', '').split('.') as [string, string, string]
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'KEY1234567' })
    expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toEqual({ iss: 'TEAM123456', iat: Date.parse('2026-12-04T10:00:00Z') / 1000 })
    expect(createVerify('SHA256').update(`${header}.${payload}`).verify({ key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true)
  })

  it('uses the sandbox host for development builds', async () => {
    const { request, calls } = recorder({ status: 200, body: '' })
    await new ApnsPushTransport({ ...config, sandbox: true }, request).send(TOKEN, message)
    expect(calls[0]!.host).toBe('api.sandbox.push.apple.com')
  })

  it('keeps the provider token for 40 minutes and signs a new one after that', async () => {
    const { request, calls } = recorder({ status: 200, body: '' })
    let now = Date.parse('2026-12-04T10:00:00Z')
    const transport = new ApnsPushTransport(config, request, () => now)
    await transport.send(TOKEN, message)
    now += 39 * 60_000
    await transport.send(TOKEN, message)
    now += 2 * 60_000
    await transport.send(TOKEN, message)
    const [first, second, third] = calls.map((call) => call.headers.authorization)
    expect(second).toBe(first)
    expect(third).not.toBe(first)
  })

  it('never puts anything but a hex token into the request path: such a token is invalid and APNs is not asked', async () => {
    const { request, calls } = recorder({ status: 200, body: '' })
    const transport = new ApnsPushTransport(config, request)
    for (const token of [`${TOKEN}/../../3/device/other`, `${TOKEN}?x=1`, `${TOKEN}#`, 'abc123', `${TOKEN.slice(0, 63)}g`]) {
      await expect(transport.send(token, message), token).resolves.toBe('invalid-token')
    }
    expect(calls).toEqual([])
  })

  it.each([
    [410, '{"reason":"Unregistered"}'],
    [400, '{"reason":"BadDeviceToken"}'],
    [400, '{"reason":"DeviceTokenNotForTopic"}'],
    [410, 'not json'],
  ])('reports a token Apple will never accept as invalid (%i %s)', async (status, body) => {
    await expect(new ApnsPushTransport(config, recorder({ status, body }).request).send(TOKEN, message)).resolves.toBe('invalid-token')
  })

  it('throws for a refusal that may pass, naming the reason, and when Apple cannot be reached', async () => {
    await expect(new ApnsPushTransport(config, recorder({ status: 429, body: '{"reason":"TooManyRequests"}' }).request).send(TOKEN, message)).rejects.toThrow('APNs answered 429 TooManyRequests')
    await expect(new ApnsPushTransport(config, recorder({ status: 500, body: '' }).request).send(TOKEN, message)).rejects.toThrow('APNs answered 500')
    await expect(new ApnsPushTransport(config, recorder(new Error('socket hang up')).request).send(TOKEN, message)).rejects.toBeInstanceOf(PushTransportError)
  })
})

describe('the HTTP/2 request to APNs', () => {
  let server: Http2Server | undefined
  afterEach(async () => {
    await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)))
    server = undefined
  })

  async function localApns(respond: (headers: IncomingHttpHeaders, body: string) => { status: number; body: string }) {
    const seen: Array<{ headers: IncomingHttpHeaders; body: string }> = []
    server = createServer()
    server.on('stream', (stream, headers) => {
      let text = ''
      stream.setEncoding('utf8')
      stream.on('data', (chunk: string) => (text += chunk))
      stream.on('end', () => {
        seen.push({ headers, body: text })
        const answer = respond(headers, text)
        stream.respond({ ':status': answer.status })
        stream.end(answer.body)
      })
    })
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as AddressInfo).port
    // The transport asks for https://<host>; the test server speaks cleartext HTTP/2 on its own port.
    return { seen, request: apnsHttp2RequestVia(() => connect(`http://127.0.0.1:${port}`)) }
  }

  it('sends the method, path, headers and body, and reads status and body back', async () => {
    const { seen, request } = await localApns(() => ({ status: 410, body: '{"reason":"Unregistered"}' }))
    const answer = await request('api.push.apple.com', '/3/device/abc', { 'apns-topic': 'de.steuereule.app' }, '{"aps":{}}')

    expect(answer).toEqual({ status: 410, body: '{"reason":"Unregistered"}' })
    expect(seen[0]!.headers).toMatchObject({ ':method': 'POST', ':path': '/3/device/abc', 'apns-topic': 'de.steuereule.app' })
    expect(seen[0]!.body).toBe('{"aps":{}}')
  })

  it('works end to end through the transport: a 200 is sent, a BadDeviceToken is invalid', async () => {
    let status = 200
    const { request } = await localApns(() => ({ status, body: status === 200 ? '' : '{"reason":"BadDeviceToken"}' }))
    const transport = new ApnsPushTransport(config, request)
    await expect(transport.send(TOKEN, message)).resolves.toBe('sent')
    status = 400
    await expect(transport.send(TOKEN, message)).resolves.toBe('invalid-token')
  })

  it('rejects when the connection fails', async () => {
    const request = apnsHttp2RequestVia(() => connect('http://127.0.0.1:1'))
    await expect(request('api.push.apple.com', '/3/device/abc', {}, '{}')).rejects.toBeInstanceOf(Error)
  })
})
