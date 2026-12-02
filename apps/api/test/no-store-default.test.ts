// Every answer of the API is the user's own tax data or an error about it. Without a Cache-Control header a
// browser may keep such an answer in its disk cache, where it outlives the sign-out on a shared computer
// (OWASP ASVS 8.2.1). The server therefore answers `no-store` unless a handler chose a cache policy itself.
import Fastify from 'fastify'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/main.js'
import { installNoStoreDefault } from '../src/security/no-store-default.js'

describe('installNoStoreDefault', () => {
  async function server() {
    const fastify = Fastify()
    installNoStoreDefault(fastify)
    fastify.get('/data', async () => ({ steuerId: '12345678901' }))
    fastify.get('/template', async (_request, reply) => {
      void reply.header('Cache-Control', 'public, max-age=3600')
      return { form: 'ESt 1 A' }
    })
    fastify.get('/broken', async () => {
      throw new Error('boom')
    })
    await fastify.ready()
    return fastify
  }

  it('answers no-store when the handler set no cache policy', async () => {
    const fastify = await server()
    const response = await fastify.inject({ method: 'GET', url: '/data' })
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    await fastify.close()
  })

  it('keeps the cache policy a handler chose', async () => {
    const fastify = await server()
    const response = await fastify.inject({ method: 'GET', url: '/template' })
    expect(response.headers['cache-control']).toBe('public, max-age=3600')
    await fastify.close()
  })

  it('answers no-store on an error and on an unknown route too', async () => {
    const fastify = await server()
    const broken = await fastify.inject({ method: 'GET', url: '/broken' })
    expect(broken.statusCode).toBe(500)
    expect(broken.headers['cache-control']).toBe('no-store')
    const unknown = await fastify.inject({ method: 'GET', url: '/nope' })
    expect(unknown.statusCode).toBe(404)
    expect(unknown.headers['cache-control']).toBe('no-store')
    await fastify.close()
  })
})

describe('the API server', () => {
  let app: NestFastifyApplication

  beforeAll(async () => {
    app = await buildApp()
    await app.getHttpAdapter().getInstance().ready()
  })

  afterAll(async () => {
    await app.close()
  })

  it('answers no-store on a controller route', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/health/live' })
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
  })

  it('answers no-store on a refused request', async () => {
    // A state-changing request from a foreign origin: refused by the CSRF guard before any handler runs.
    const response = await app.inject({ method: 'PUT', url: '/v1/profile', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, payload: '{}' })
    expect(response.statusCode).toBe(403)
    expect(response.headers['cache-control']).toBe('no-store')
  })
})
