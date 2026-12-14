import { fork } from 'node:child_process'
import { once } from 'node:events'
import { describe, expect, it } from 'vitest'
import { baseUrl, prisma, signUp, useAcceptanceServer } from './support/acceptance-server.js'
import { DEVICE_CODE_THROTTLE } from '../src/rate-limit/rate-limit.js'

// Like the stream test, this runs in the dedicated Redis step. Use two listeners,
// Nest containers, Prisma pools and Redis connections. Never share a test repository.
describe.skipIf(!process.env.REDIS_URL)('two API replicas', () => {
  useAcceptanceServer({
    env: { CORS_ALLOWED_ORIGINS: 'https://allowed.example.com' },
    cleanup: async () => {
      await prisma.deviceCode.deleteMany()
      await prisma.session.deleteMany()
      await prisma.account.deleteMany()
      await prisma.user.deleteMany({ where: { name: 'Replica Test' } })
    },
  })

  it('shares session, committed case, write lock, pending device and request budget', async () => {
    const second = fork(new URL('./support/replica-process.ts', import.meta.url), {
      execArgv: ['--import', 'tsx'],
      env: { ...process.env, VITEST: 'true' },
    })
    try {
      const peer = await new Promise<string>((resolve, reject) => {
        second.once('message', resolve)
        second.once('error', reject)
        second.once('exit', code => reject(new Error('Replica exited before listening with code ' + code)))
      })
      const { cookie } = await signUp(crypto.randomUUID() + '@example.com', { name: 'Replica Test' })
      const route = '/v1/steuerjahre/2025/lstb'
      const read = await fetch(baseUrl + route, { headers: { cookie } })
      const token = read.headers.get('x-case-revision')
      expect(token).toBeTruthy()
      const save = (server: string) => fetch(server + route + '/bruttoarbeitslohn', {
        method: 'PUT',
        headers: { cookie, 'content-type': 'application/json', 'x-case-revision': token! },
        body: JSON.stringify({ kind: 'erfasst', value: 52000 }),
      })
      const writes = await Promise.all([save(baseUrl), save(peer)])
      expect(writes.map(r => r.status).sort()).toEqual([200, 409])
      const other = writes[0]!.ok ? peer : baseUrl
      const visible = await fetch(other + route, { headers: { cookie } })
      expect(visible.headers.get('x-case-revision')).toBe(writes.find(r => r.ok)?.headers.get('x-case-revision'))
      expect(await visible.text()).toContain('52000')

      const mint = (server: string) => fetch(server + '/v1/device/code', { method: 'POST' })
      const first = await mint(baseUrl)
      expect(first.status).toBe(201)
      const { userCode } = await first.json() as { userCode: string }
      const pending = await fetch(peer + '/v1/device/pending?userCode=' + encodeURIComponent(userCode))
      expect(await pending.json()).toMatchObject({ status: 'pending' })
      for (let n = 1; n < DEVICE_CODE_THROTTLE.limit; n++) expect((await mint(baseUrl)).status).toBe(201)
      expect((await mint(peer)).status).toBe(429)
    } finally {
      if (second.connected) {
        const exit = once(second, 'exit')
        second.disconnect()
        expect((await exit)[0]).toBe(0)
      }
    }
  })
})
