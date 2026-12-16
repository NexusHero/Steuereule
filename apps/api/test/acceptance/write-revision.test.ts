import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { Logger } from '@nestjs/common'
import { describe, it, expect, vi } from 'vitest'
import { baseUrl, prisma, signUp, useAcceptanceServer } from '../support/acceptance-server.js'

const year = '/steuerjahre/2025/'
const amount = { kind: 'erfasst', value: 500 }
const cases = [
  ['/stammdaten', 'PUT', '', { strasse: 'Weg' }],
  [year + 'interview', 'POST', '/antworten', { questionId: 'job', value: 'Angestellt' }],
  [year + 'kinder', 'POST', '', { firstName: 'Lina', lastName: 'Muster', geburtsdatum: '2018-05-12' }],
  [year + 'kapital', 'PUT', '/kapitalertraege', amount],
  [year + 'vermietung', 'POST', '/objekte', {}],
  [year + 'lstb', 'PUT', '/bruttoarbeitslohn', amount],
  ['/belege', 'POST', '', { fileName: 'beleg.pdf' }],
] as const

describe('Conditional writes on the real HTTP and database adapters', () => {
  useAcceptanceServer({
    env: { CORS_ALLOWED_ORIGINS: 'https://allowed.example.com' },
    cleanup: async () => {
      vi.unstubAllEnvs()
      await prisma.oauthAccessToken.deleteMany()
      await prisma.oauthConsent.deleteMany()
      await prisma.oauthClient.deleteMany()
      await prisma.session.deleteMany()
      await prisma.account.deleteMany()
      await prisma.user.deleteMany({ where: { name: 'Revision Test' } })
    },
  })

  it.each(cases)('%s commits one writer per revision', async (path, method, suffix, payload) => {
    const { cookie } = await signUp(crypto.randomUUID() + '@example.com', { name: 'Revision Test' })
    const url = baseUrl + '/v1' + path
    const read = await fetch(url, { headers: { cookie } })
    expect(read.status).toBe(200)
    const token = read.headers.get('x-case-revision')
    expect(token).toBeTruthy()
    const write = () => fetch(url + suffix, {
      method, headers: { cookie, 'content-type': 'application/json', 'x-case-revision': token! }, body: JSON.stringify(payload),
    })
    const responses = await Promise.all([write(), write()])
    expect(responses.map(r => r.ok ? 200 : r.status).sort()).toEqual([200, 409])
    expect(responses.find(r => r.ok)?.headers.get('x-case-revision')).not.toBe(token)
  })

  it('uses the timeline revision for the first answer and rejects a concurrent answer', async () => {
    const { cookie } = await signUp(crypto.randomUUID() + '@example.com', { name: 'Revision Test' })
    const timeline = await fetch(baseUrl + '/v1/verlauf', { headers: { cookie } })
    const token = timeline.headers.get('x-case-revision')
    expect(token).toBeTruthy()
    const lastYear = new Date().getUTCFullYear() - 1
    const answer = (value: string) => fetch(baseUrl + '/v1/steuerjahre/' + lastYear + '/abgabe-anderswo', {
      method: 'PUT', headers: { cookie, 'content-type': 'application/json', 'x-case-revision': token! },
      body: JSON.stringify({ answer: value }),
    })
    expect((await answer('ja')).status).toBe(200)
    expect((await answer('nein')).status).toBe(409)
  })

  it('requires a revision only when explicitly enabled', async () => {
    const { cookie } = await signUp(crypto.randomUUID() + '@example.com', { name: 'Revision Test' })
    const put = () => fetch(baseUrl + '/v1/stammdaten', {
      method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: '{}',
    })
    const warnings = vi.spyOn(Logger.prototype, 'warn')
    try {
      expect((await put()).status).toBe(200)
      vi.stubEnv('REQUIRE_WRITE_REVISION', 'true')
      expect((await put()).status).toBe(428)
      const events = warnings.mock.calls.filter(([event]) => event === 'legacy_master_put')
      expect(events).toEqual([['legacy_master_put'], ['legacy_master_put']])
    } finally {
      warnings.mockRestore()
    }
  })

  it('rejects legacy writes by default in production and explains how to recover', async () => {
    const { cookie } = await signUp(crypto.randomUUID() + '@example.com', { name: 'Revision Test' })
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('REQUIRE_WRITE_REVISION', undefined)
    const put = (path: string) => fetch(baseUrl + '/v1/' + path, {
      method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: '{}',
    })
    for (const route of ['stammdaten', 'profile']) {
      const response = await put(route)
      expect(response.status).toBe(428)
      expect(await response.json()).toMatchObject({ code: 'REVISION_REQUIRED', message: expect.stringContaining('aktualisieren') })
    }
    vi.stubEnv('REQUIRE_WRITE_REVISION', 'false')
    expect((await put('stammdaten')).status).toBe(200)
  })

  it('accepts a new upload after another edit without upgrading the old form', async () => {
    const { cookie } = await signUp(crypto.randomUUID() + '@example.com', { name: 'Revision Test' })
    const url = baseUrl + '/v1/steuerjahre/2025/lstb'
    const initial = await fetch(url, { headers: { cookie } })
    const headers = { cookie, 'x-case-revision': initial.headers.get('x-case-revision')! }
    const save = () => fetch(url + '/bruttoarbeitslohn', {
      method: 'PUT', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(amount),
    })
    expect((await save()).ok).toBe(true)
    const body = new FormData()
    body.append('file', new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' }), 'receipt.pdf')
    const upload = await fetch(baseUrl + '/v1/belege/upload', { method: 'POST', headers, body })
    expect(upload.status).toBe(201)
    expect(upload.headers.has('x-case-revision')).toBe(false)
    expect((await save()).status).toBe(409)
  })

  it('does not hold a ten-second database transaction while receiving a file', async () => {
    const { cookie } = await signUp(crypto.randomUUID() + '@example.com', { name: 'Revision Test' })
    const form = new FormData()
    form.append('file', new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' }), 'receipt.pdf')
    const multipart = new Response(form)
    const bytes = new Uint8Array(await multipart.arrayBuffer())
    const body = new ReadableStream({
      async start(controller) {
        controller.enqueue(bytes.slice(0, -20))
        await delay(11000)
        controller.enqueue(bytes.slice(-20))
        controller.close()
      },
    })
    const options = { method: 'POST', headers: { cookie, 'content-type': multipart.headers.get('content-type')! }, body, duplex: 'half' as const }
    const response = await fetch(baseUrl + '/v1/belege/upload', options)
    expect(response.status).toBe(201)
    expect(response.headers.get('x-case-revision')).toBeTruthy()
  })

  it('a change through an assistant invalidates an open app form', async () => {
    const { cookie, userId } = await signUp(crypto.randomUUID() + '@example.com', { name: 'Revision Test' })
    const url = baseUrl + '/v1/steuerjahre/2025/lstb'
    const initial = await fetch(url, { headers: { cookie } })
    const clientId = crypto.randomUUID()
    const token = crypto.randomUUID()
    const scopes = ['openid', 'steuerdaten:read', 'steuerdaten:write']
    await prisma.oauthClient.create({ data: { userId, clientId, scopes, name: 'Test', redirectUris: ['http://localhost:8081/callback'] } })
    await prisma.oauthConsent.create({ data: { userId, clientId, scopes, resources: [], requestedUserInfoClaims: [] } })
    await prisma.oauthAccessToken.create({ data: {
      userId, clientId, scopes, token: createHash('sha256').update(token).digest('base64url'), expiresAt: new Date(Date.now() + 60000),
    } })
    const client = new Client({ name: 'integration', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(baseUrl + '/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    }))
    try {
      const result = await client.callTool({ name: 'maske_eintragen', arguments: {
        taxYear: 2025, screen: 'lstb', field: 'bruttoarbeitslohn', value: { cent: 7500000 },
      } })
      expect(result.isError).not.toBe(true)
      const save = await fetch(url + '/bruttoarbeitslohn', {
        method: 'PUT', headers: { cookie, 'content-type': 'application/json', 'x-case-revision': initial.headers.get('x-case-revision')! },
        body: JSON.stringify({ kind: 'erfasst', value: 50000 }),
      })
      expect(save.status).toBe(409)
    } finally {
      await client.close()
    }
  })
})
