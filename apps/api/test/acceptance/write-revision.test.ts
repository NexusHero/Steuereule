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
})
