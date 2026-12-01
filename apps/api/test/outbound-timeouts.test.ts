// Every outbound call made while a user's request waits has a bound of its own: a provider that accepts the
// connection and then never answers fails the call in bounded time instead of holding the request open. The hung
// upstream is a local TCP server that accepts and stays silent. The production bounds are pinned as values; the
// behaviour is proven with short bounds so the suite stays fast.
import { createServer, type Server, type Socket } from 'node:net'
import { APIError, type AuthContext } from 'better-auth'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { BREACH_CHECK_TIMEOUT_MS, createHibpFailOpenPlugin } from '../src/auth/breach-check.js'
import { createTlsTransport, SMTP_TIMEOUTS, smtpTransportOptions } from '../src/auth/smtp-email-sender.js'
import { createStripeClient, STRIPE_CONNECTION } from '../src/unlock/stripe-payment-provider.js'

let server: Server
let port: number
const sockets = new Set<Socket>()

beforeAll(async () => {
  server = createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as { port: number }).port
})

afterAll(async () => {
  for (const socket of sockets) socket.destroy()
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

/** Milliseconds `work` took to settle, and whether it rejected. */
async function timed(work: () => Promise<unknown>): Promise<{ ms: number; rejected: unknown }> {
  const start = performance.now()
  let rejected: unknown = undefined
  try {
    await work()
  } catch (error) {
    rejected = error ?? new Error('rejected')
  }
  return { ms: performance.now() - start, rejected }
}

describe('SMTP', () => {
  it('bounds DNS, connect, greeting and socket inactivity (nodemailer: 30 s, 2 min, 30 s, 10 min)', () => {
    expect(SMTP_TIMEOUTS).toEqual({ dnsTimeout: 5_000, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 })
    expect(smtpTransportOptions('smtps://mail.example.de').timeouts).toEqual(SMTP_TIMEOUTS)
  })

  it('a server that accepts and never greets fails the send within the greeting bound', async () => {
    const transport = createTlsTransport({
      host: '127.0.0.1',
      port,
      secure: false,
      requireTLS: true,
      tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
      timeouts: { dnsTimeout: 200, connectionTimeout: 200, greetingTimeout: 200, socketTimeout: 200 },
    })
    const { ms, rejected } = await timed(() =>
      transport.sendMail({ from: { address: 'noreply@steuereule.localhost', name: 'SteuerEule' }, to: 'a@example.de', subject: 's', text: 't', html: '<p>t</p>' }),
    )
    expect(rejected).toBeDefined()
    expect(ms).toBeLessThan(2_000)
  })
})

describe('Stripe', () => {
  it('bounds each attempt to 8 s with one retry (SDK default: 80 s, two retries)', () => {
    expect(STRIPE_CONNECTION).toEqual({ timeout: 8_000, maxNetworkRetries: 1 })
    const client = createStripeClient('sk_test_unit')
    expect(client.getApiField('timeout')).toBe(8_000)
    expect(client.getApiField('maxNetworkRetries')).toBe(1)
  })

  it('an API that accepts and never answers fails the call within the bound', async () => {
    const client = createStripeClient('sk_test_unit', { timeout: 200, maxNetworkRetries: 0, host: '127.0.0.1', port, protocol: 'http' })
    const { ms, rejected } = await timed(() => client.prices.retrieve('price_unit'))
    expect(rejected).toBeDefined()
    expect(ms).toBeLessThan(2_000)
  })
})

describe('Have I Been Pwned breach check', () => {
  function hashOf(checked: (password: string) => Promise<string>, timeoutMs?: number): (password: string) => Promise<string> {
    const plugin = createHibpFailOpenPlugin(timeoutMs === undefined ? {} : { timeoutMs })
    const ctx = { password: { hash: checked, verify: vi.fn(), config: { minPasswordLength: 12, maxPasswordLength: 128 } } } as unknown as AuthContext
    return (plugin.init!(ctx) as { context: { password: { hash: (p: string) => Promise<string> } } }).context.password.hash
  }

  it('waits 3 s for the range lookup (the plugin sets no bound)', () => {
    expect(BREACH_CHECK_TIMEOUT_MS).toBe(3_000)
  })

  it('a lookup that never answers fails open within the bound: the password is hashed without the check', async () => {
    const hung = vi.fn(() => new Promise<string>(() => {}))
    const start = performance.now()
    const hashed = await hashOf(hung, 100)('a-fine-password-while-hibp-hangs')
    expect(performance.now() - start).toBeLessThan(2_000)
    expect(hashed).toMatch(/^[0-9a-f]+:[0-9a-f]+$/)
    expect(hung).toHaveBeenCalledOnce()
  })

  it('a breach found within the bound is still refused', async () => {
    const breach = new APIError('BAD_REQUEST', { code: 'PASSWORD_COMPROMISED', message: 'compromised' })
    await expect(hashOf(() => Promise.reject(breach), 1_000)('password123password')).rejects.toBe(breach)
  })
})
