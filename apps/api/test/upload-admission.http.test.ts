import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { buildTestApp } from './support/build-test-app.js'
import { UploadAdmission } from '../src/receipt/upload-admission.js'
import { createResettableRateLimitStorage } from '../src/auth/rate-limit-storage.js'
import { BETTER_AUTH_BUNDLE, type BetterAuthBundle } from '../src/auth/auth.tokens.js'

// ADR-0109: an upload is buffered whole, so the instance caps uploads in flight and a guest has a daily byte budget.

const boundary = '----AdmissionBoundary'
function multipart(payload: Buffer, cookie: Record<string, string> = {}) {
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n`, 'utf8'),
    payload,
    Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
  ])
  return { body, headers: { ...cookie, 'content-type': `multipart/form-data; boundary=${boundary}` } }
}
const pdf = (marker: string, pad = 0) => Buffer.concat([Buffer.from(`%PDF-1.4\n% ${marker}\n1 0 obj\n<<>>\nendobj\n`), Buffer.alloc(pad, 0x20)])

describe('UploadAdmission slots', () => {
  const bundle = { rateLimitStorage: createResettableRateLimitStorage({ redisUrl: '' }) } as never

  it('refuses an upload past the instance cap with Retry-After, and frees the slot on release', async () => {
    process.env.UPLOAD_MAX_IN_FLIGHT = '2'
    try {
      const admission = new UploadAdmission(bundle)
      const a = await admission.acquireShared('cap-u1')
      await admission.acquireShared('cap-u2')
      await expect(admission.acquireShared('cap-u3')).rejects.toMatchObject({ code: 'UPLOAD_BUSY', details: { retryAfterSeconds: 3 } })
      await a()
      await expect(admission.acquireShared('cap-u3')).resolves.toBeTypeOf('function')
    } finally {
      delete process.env.UPLOAD_MAX_IN_FLIGHT
    }
  })

  it('allows one upload at a time per account or address, and a second release does nothing', async () => {
    const admission = new UploadAdmission(bundle)
    const release = await admission.acquireShared('one-u1')
    await expect(admission.acquireShared('one-u1')).rejects.toMatchObject({ code: 'UPLOAD_BUSY' })
    await release()
    await release()
    await expect(admission.acquireShared('one-u1')).resolves.toBeTypeOf('function')
  })

  it('gives the local slot back when another instance holds the key, so the next try after its release passes', async () => {
    process.env.UPLOAD_MAX_IN_FLIGHT = '1'
    try {
      const storage = createResettableRateLimitStorage({ redisUrl: '' })
      const here = new UploadAdmission({ rateLimitStorage: storage } as never)
      const there = new UploadAdmission({ rateLimitStorage: storage } as never)
      const releaseThere = await there.acquireShared('shared-u1')
      await expect(here.acquireShared('shared-u1')).rejects.toMatchObject({ code: 'UPLOAD_BUSY', details: { retryAfterSeconds: 3 } })
      // The refused try left no slot taken on this instance: with a cap of one, another key still gets in.
      const other = await here.acquireShared('shared-u2')
      await other()
      await releaseThere()
      await expect(here.acquireShared('shared-u1')).resolves.toBeTypeOf('function')
    } finally {
      delete process.env.UPLOAD_MAX_IN_FLIGHT
    }
  })

  it('gives the local slot back when the shared storage fails', async () => {
    process.env.UPLOAD_MAX_IN_FLIGHT = '1'
    try {
      const storage = createResettableRateLimitStorage({ redisUrl: '' })
      const failing = { ...storage, hold: async () => Promise.reject(new Error('redis down')) }
      const admission = new UploadAdmission({ rateLimitStorage: failing } as never)
      await expect(admission.acquireShared('down-u1')).rejects.toThrow('redis down')
      // Had the slot leaked, a cap of one would answer UPLOAD_BUSY here instead of the storage error.
      await expect(admission.acquireShared('down-u2')).rejects.toThrow('redis down')
    } finally {
      delete process.env.UPLOAD_MAX_IN_FLIGHT
    }
  })
})

describe('the upload route holds its slot across instances (ADR-0109)', () => {
  let app: NestFastifyApplication

  beforeEach(async () => {
    app = (await buildTestApp({ sessionsByToken: { 'tok-acc': 'user-acc' } })).app
  })
  afterEach(async () => {
    await app.close()
  })

  it('refuses an upload of an account while another instance sharing the storage uploads for it, and takes it after', async () => {
    // A second instance: its own UploadAdmission over the same shared rate-limit storage as the app.
    const otherInstance = new UploadAdmission(app.get<BetterAuthBundle>(BETTER_AUTH_BUNDLE))
    const releaseOther = await otherInstance.acquireShared('user-acc')
    const upload = () => {
      const m = multipart(pdf('shared', 100), { cookie: 'better-auth.session_token=tok-acc' })
      return app.inject({ method: 'POST', url: '/v1/belege/upload', headers: m.headers, payload: m.body })
    }
    const refused = await upload()
    expect(refused.statusCode).toBe(429)
    expect(refused.json()).toMatchObject({ code: 'UPLOAD_BUSY' })
    expect(refused.headers['retry-after']).toBe('3')
    await releaseOther()
    expect((await upload()).statusCode).toBe(201)
    // The route gave its own hold back: the other instance gets the key again.
    await (await otherInstance.acquireShared('user-acc'))()
  })

  it('refuses a guest upload while another instance uploads for the same address', async () => {
    const otherInstance = new UploadAdmission(app.get<BetterAuthBundle>(BETTER_AUTH_BUNDLE))
    const releaseOther = await otherInstance.acquireShared('ip:203.0.113.77')
    const m = multipart(pdf('guest-shared', 100))
    const refused = await app.inject({ method: 'POST', url: '/v1/belege/upload', headers: m.headers, payload: m.body, remoteAddress: '203.0.113.77' })
    expect(refused.statusCode).toBe(429)
    expect(refused.json()).toMatchObject({ code: 'UPLOAD_BUSY' })
    await releaseOther()
  })
})

describe('guest upload budget over HTTP', () => {
  let app: NestFastifyApplication

  beforeEach(async () => {
    process.env.GUEST_UPLOAD_BYTES_PER_DAY = '2000'
    app = (await buildTestApp({ sessionsByToken: { 'tok-acc': 'user-acc' } })).app
  })
  afterEach(async () => {
    delete process.env.GUEST_UPLOAD_BYTES_PER_DAY
    await app.close()
  })

  it('answers 429 with Retry-After once an address has used its daily bytes, even with a fresh guest id each time', async () => {
    const first = multipart(pdf('one', 1200))
    expect((await app.inject({ method: 'POST', url: '/v1/belege/upload', headers: first.headers, payload: first.body })).statusCode).toBe(201)
    const second = multipart(pdf('two', 1200))
    const refused = await app.inject({ method: 'POST', url: '/v1/belege/upload', headers: second.headers, payload: second.body })
    expect(refused.statusCode).toBe(429)
    expect(refused.json()).toMatchObject({ code: 'GUEST_UPLOAD_LIMIT' })
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0)
  })

  it('does not apply to a signed-in account', async () => {
    for (const marker of ['a', 'b']) {
      const m = multipart(pdf(marker, 1200), { cookie: 'better-auth.session_token=tok-acc' })
      expect((await app.inject({ method: 'POST', url: '/v1/belege/upload', headers: m.headers, payload: m.body })).statusCode).toBe(201)
    }
  })
})

describe('the budget of all guests together (ADR-0109)', () => {
  let app: NestFastifyApplication

  beforeEach(async () => {
    process.env.GUEST_UPLOAD_BYTES_PER_DAY_TOTAL = '2000'
    app = (await buildTestApp({ sessionsByToken: { 'tok-acc': 'user-acc' } })).app
  })
  afterEach(async () => {
    delete process.env.GUEST_UPLOAD_BYTES_PER_DAY_TOTAL
    await app.close()
  })

  const upload = (marker: string, cookie: Record<string, string> = {}, address?: string) => {
    const m = multipart(pdf(marker, 1200), cookie)
    return app.inject({ method: 'POST', url: '/v1/belege/upload', headers: m.headers, payload: m.body, ...(address ? { remoteAddress: address } : {}) })
  }

  it('refuses a guest from another address once all guests together used the day, and says to create an account', async () => {
    expect((await upload('one', {}, '203.0.113.1')).statusCode).toBe(201)
    const refused = await upload('two', {}, '203.0.113.2')
    expect(refused.statusCode).toBe(429)
    expect(refused.json()).toMatchObject({ code: 'GUEST_UPLOAD_CAPACITY', message: expect.stringContaining('Konto') })
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0)
  })

  it('does not stop a signed-in account', async () => {
    expect((await upload('one', {}, '203.0.113.1')).statusCode).toBe(201)
    expect((await upload('acc', { cookie: 'better-auth.session_token=tok-acc' }, '203.0.113.3')).statusCode).toBe(201)
  })
})

describe('parse daily quota over HTTP (ADR-0109)', () => {
  let app: NestFastifyApplication

  beforeEach(async () => {
    process.env.PARSE_DAILY_LIMIT = '2'
    app = (await buildTestApp({ sessionsByToken: { 'tok-parse': 'user-parse' } })).app
  })
  afterEach(async () => {
    delete process.env.PARSE_DAILY_LIMIT
    await app.close()
  })

  it('answers 429 with Retry-After once the account has used its parses of the day', async () => {
    const headers = { cookie: 'better-auth.session_token=tok-parse' }
    const parse = () => app.inject({ method: 'POST', url: '/v1/belege/parse', headers, payload: { taxYear: 2025, fileName: 'b.pdf', textSource: 'pdf_text', rawText: 'Supermarkt Kassenbon Brot Milch 7,40 EUR 12.06.2025' } })
    expect((await parse()).statusCode).toBe(200)
    expect((await parse()).statusCode).toBe(200)
    const third = await parse()
    expect(third.statusCode).toBe(429)
    expect(third.json()).toMatchObject({ code: 'PARSE_DAILY_LIMIT' })
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0)
  })
})

describe('smaller bounds (ADR-0109)', () => {
  it('refuses a name over 100 characters on PUT /v1/profile', async () => {
    const { app } = await buildTestApp()
    try {
      const res = await app.inject({ method: 'PUT', url: '/v1/profile', payload: { firstName: 'a'.repeat(101), lastName: 'Beispiel' } })
      expect(res.statusCode).toBe(400)
    } finally {
      await app.close()
    }
  })

  it('gives the Brevo call a timeout', async () => {
    const { BrevoEmailSender } = await import('../src/auth/brevo-email-sender.js')
    let signal: AbortSignal | null | undefined
    const sender = new BrevoEmailSender({ apiKey: 'k', senderEmail: 'a@b.example', senderName: 'x' }, async (_url, init) => {
      signal = init.signal
      return { ok: true, status: 201 }
    })
    await sender.sendVerificationEmail({ to: 'x@y.example', subject: 's', url: 'https://u.example', token: 't' })
    expect(signal).toBeInstanceOf(AbortSignal)
  })
})
