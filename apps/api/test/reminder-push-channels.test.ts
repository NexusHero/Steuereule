// ADR-0122 rule 11 / ADR-0118 amendment 2026-12-04 — the contract of every new channel (#657): no consent, nothing;
// no message with an amount or an identifier; two racing runs send once; an invalid token or a gone subscription is
// deleted; the provider being down gives the claim back.
import { createECDH, randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { PushReminderChannel } from '../src/reminders/push-reminder-channel.js'
import { renderPushMessage } from '../src/reminders/push-message.js'
import { FakePushTransport } from '../src/reminders/push-transport.js'
import { WebPushReminderChannel } from '../src/reminders/web-push-reminder-channel.js'
import { FakeWebPushTransport, isKnownPushServiceEndpoint, VapidWebPushTransport, encryptWebPushPayload } from '../src/reminders/web-push-transport.js'
import { ReminderPlanner } from '../src/reminders/reminder-planner.js'
import { FakePushDeviceRepository, FakeWebPushSubscriptionRepository } from './fakes/fake-push.repositories.js'
import { FakeReminderRepository } from './fakes/fake-reminder.repository.js'

/** 2026-12-01 in Berlin: 30 days before the allowance of the fixtures ends (2026-12-31). */
const NOW = new Date('2026-12-01T11:00:00Z')

function setup(channel: 'push' | 'web-push') {
  const repository = new FakeReminderRepository()
  // The wage-tax allowance of 2026 ends on 2026-12-31: its one time, 30 days before, is today.
  repository.accounts.set('a', { email: 'a@beispiel.de', emailVerified: true, assessments: [], taxYears: [], wageTaxAllowances: [{ taxYear: 2026, validThroughYear: 2026 }] })
  repository.accounts.set('b', { email: 'b@beispiel.de', emailVerified: true, assessments: [], taxYears: [], wageTaxAllowances: [{ taxYear: 2026, validThroughYear: 2026 }] })
  const devices = new FakePushDeviceRepository()
  const subscriptions = new FakeWebPushSubscriptionRepository()
  const transport = new FakePushTransport()
  const webTransport = new FakeWebPushTransport()
  const adapter = channel === 'push' ? new PushReminderChannel(devices, { ios: transport, android: transport }) : new WebPushReminderChannel(subscriptions, webTransport)
  const planner = () => new ReminderPlanner(repository, [adapter], { appUrl: 'https://app.example', unsubscribe: (key) => ({ pageUrl: `https://app.example/u/${key.userId}`, oneClickUrl: `https://api.example/u/${key.userId}` }) })
  return { repository, devices, subscriptions, transport, webTransport, planner }
}

const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'p', auth: 'a' }

describe.each(['push', 'web-push'] as const)('the %s channel', (channel) => {
  it('sends nothing without a consent, even with a device and a reminder in its window', async () => {
    const kit = setup(channel)
    await kit.devices.register('a', 'sess-a', 'tok-a', 'ios', NOW)
    await kit.subscriptions.register('a', 'sess-a', SUB, NOW)
    await kit.planner().run(NOW)
    expect(kit.transport.sent).toEqual([])
    expect(kit.webTransport.sent).toEqual([])
  })

  it('sends one neutral message to each device of a consenting account, and only to it', async () => {
    const kit = setup(channel)
    await kit.repository.grant('a', 'wage-tax-allowance-expiry', channel, NOW)
    await kit.devices.register('a', 'sess-a', 'tok-1', 'ios', NOW)
    await kit.devices.register('a', 'sess-a', 'tok-2', 'android', NOW)
    await kit.devices.register('b', 'sess-b', 'tok-b', 'ios', NOW)
    await kit.subscriptions.register('a', 'sess-a', SUB, NOW)
    await kit.subscriptions.register('a', 'sess-a', { ...SUB, endpoint: 'https://fcm.googleapis.com/fcm/send/def' }, NOW)
    const result = await kit.planner().run(NOW)
    const messages = channel === 'push' ? kit.transport.sent : kit.webTransport.sent
    expect(messages).toHaveLength(2)
    expect(result).toMatchObject({ sent: 1, failed: 0 })
    if (channel === 'push') expect(kit.transport.sent.map((entry) => entry.token).sort()).toEqual(['tok-1', 'tok-2'])
  })

  it('never puts an amount, a tax ID, a name, a year or a date into the message', () => {
    for (const reminder of [
      { kind: 'filing-deadline', taxYear: 2025, endsOn: '2026-07-31', offsetDays: 7, remainingDays: 7 },
      { kind: 'prepayment-due', taxYear: 2026, endsOn: '2026-12-10', offsetDays: 7, remainingDays: 7 },
      { kind: 'wage-tax-allowance-expiry', taxYear: 2026, endsOn: '2026-12-31', offsetDays: 30, remainingDays: 30 },
      { kind: 'new-tax-office-reports', taxYears: [2025] },
      { kind: 'wage-tax-certificate', taxYear: 2025 },
    ] as const) {
      const message = renderPushMessage(reminder)
      expect(`${message.title} ${message.body}`).not.toMatch(/\d|€|EUR|Steuer-?ID|Frau|Herr/)
      expect(Object.keys(message).sort()).toEqual(['body', 'title'])
    }
  })

  it('sends once when two runs race (two instances)', async () => {
    const kit = setup(channel)
    await kit.repository.grant('a', 'wage-tax-allowance-expiry', channel, NOW)
    await kit.devices.register('a', 'sess-a', 'tok-1', 'ios', NOW)
    await kit.subscriptions.register('a', 'sess-a', SUB, NOW)
    await Promise.all([kit.planner().run(NOW), kit.planner().run(NOW)])
    expect(channel === 'push' ? kit.transport.sent : kit.webTransport.sent).toHaveLength(1)
  })

  it('deletes a token or subscription the provider reports gone, and keeps the others', async () => {
    const kit = setup(channel)
    await kit.repository.grant('a', 'wage-tax-allowance-expiry', channel, NOW)
    await kit.devices.register('a', 'sess-a', 'gone', 'ios', NOW)
    await kit.devices.register('a', 'sess-a', 'live', 'android', NOW)
    kit.transport.invalidTokens.add('gone')
    await kit.subscriptions.register('a', 'sess-a', { ...SUB, endpoint: 'https://fcm.googleapis.com/fcm/send/gone' }, NOW)
    await kit.subscriptions.register('a', 'sess-a', SUB, NOW)
    kit.webTransport.goneEndpoints.add('https://fcm.googleapis.com/fcm/send/gone')
    await kit.planner().run(NOW)
    expect((await kit.devices.listForUser('a')).map((device) => device.token)).toEqual(channel === 'push' ? ['live'] : ['gone', 'live'])
    expect((await kit.subscriptions.listForUser('a')).map((subscription) => subscription.endpoint)).toEqual(channel === 'push' ? ['https://fcm.googleapis.com/fcm/send/gone', SUB.endpoint] : [SUB.endpoint])
  })

  it('sends nothing to a device or browser whose registering session ended, and drops it', async () => {
    const kit = setup(channel)
    await kit.repository.grant('a', 'wage-tax-allowance-expiry', channel, NOW)
    await kit.devices.register('a', 'sess-old', 'tok-old', 'ios', NOW)
    await kit.devices.register('a', 'sess-a', 'tok-1', 'ios', NOW)
    await kit.subscriptions.register('a', 'sess-old', { ...SUB, endpoint: 'https://fcm.googleapis.com/fcm/send/old' }, NOW)
    await kit.subscriptions.register('a', 'sess-a', SUB, NOW)
    kit.devices.endSession('sess-old')
    kit.subscriptions.endSession('sess-old')
    await kit.planner().run(NOW)
    if (channel === 'push') expect(kit.transport.sent.map((entry) => entry.token)).toEqual(['tok-1'])
    else expect(kit.webTransport.sent.map((entry) => entry.subscription.endpoint)).toEqual([SUB.endpoint])
    expect(kit.devices.rows.map((row) => row.token)).toEqual(channel === 'push' ? ['tok-1'] : ['tok-old', 'tok-1'])
    expect(kit.subscriptions.rows.map((row) => row.endpoint)).toEqual(channel === 'push' ? ['https://fcm.googleapis.com/fcm/send/old', SUB.endpoint] : [SUB.endpoint])
  })

  it('gives the claim back when no device could be reached, so a later run tries again', async () => {
    const kit = setup(channel)
    await kit.repository.grant('a', 'wage-tax-allowance-expiry', channel, NOW)
    await kit.devices.register('a', 'sess-a', 'tok-1', 'ios', NOW)
    await kit.subscriptions.register('a', 'sess-a', SUB, NOW)
    kit.transport.failing.add('tok-1')
    kit.webTransport.failing.add(SUB.endpoint)
    expect(await kit.planner().run(NOW)).toMatchObject({ sent: 0, failed: 1 })
    kit.transport.failing.clear()
    kit.webTransport.failing.clear()
    expect(await kit.planner().run(NOW)).toMatchObject({ sent: 1, failed: 0 })
  })
})

describe('the web-push transport', () => {
  it('only posts to the push services of the browsers', () => {
    expect(isKnownPushServiceEndpoint('https://fcm.googleapis.com/fcm/send/x')).toBe(true)
    expect(isKnownPushServiceEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true)
    expect(isKnownPushServiceEndpoint('https://web.push.apple.com/x')).toBe(true)
    expect(isKnownPushServiceEndpoint('https://wns2-par02p.notify.windows.com/x')).toBe(true)
    for (const bad of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/latest', 'https://localhost/x', 'https://evil.example/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.example/x', 'https://user@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'nonsense']) {
      expect(isKnownPushServiceEndpoint(bad), bad).toBe(false)
    }
  })

  it('encrypts so the browser can read it (RFC 8291 test of the shape) and signs with VAPID', async () => {
    const browser = createECDH('prime256v1')
    browser.generateKeys()
    const auth = randomBytes(16)
    const body = encryptWebPushPayload(Buffer.from('{"title":"x"}'), browser.getPublicKey().toString('base64url'), auth.toString('base64url'))
    // header: salt(16) + record size(4) + key length(1) + the sender's public key(65), then the record
    expect(body.readUInt32BE(16)).toBe(4096)
    expect(body[20]).toBe(65)
    expect(body.length).toBe(16 + 4 + 1 + 65 + '{"title":"x"}'.length + 1 + 16)

    const server = createECDH('prime256v1')
    server.generateKeys()
    const calls: Array<{ url: string; init: RequestInit }> = []
    const transport = new VapidWebPushTransport(
      { publicKey: server.getPublicKey().toString('base64url'), privateKey: server.getPrivateKey().toString('base64url'), subject: 'mailto:ops@example.org' },
      (async (url: string, init: RequestInit) => {
        calls.push({ url, init })
        return new Response(null, { status: 201 })
      }) as unknown as typeof fetch,
    )
    expect(await transport.send({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', p256dh: browser.getPublicKey().toString('base64url'), auth: auth.toString('base64url') }, { title: 'SteuerEule', body: 'x' })).toBe('sent')
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.authorization).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/)
    expect(headers['content-encoding']).toBe('aes128gcm')
  })

  it('treats 404 and 410 as a gone subscription and other failures as a failed send', async () => {
    const server = createECDH('prime256v1')
    server.generateKeys()
    const browser = createECDH('prime256v1')
    browser.generateKeys()
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', p256dh: browser.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') }
    const answering = (status: number) =>
      new VapidWebPushTransport({ publicKey: server.getPublicKey().toString('base64url'), privateKey: server.getPrivateKey().toString('base64url'), subject: 'mailto:ops@example.org' }, (async () => new Response(null, { status })) as unknown as typeof fetch)
    expect(await answering(410).send(sub, { title: 't', body: 'b' })).toBe('invalid-token')
    expect(await answering(404).send(sub, { title: 't', body: 'b' })).toBe('invalid-token')
    await expect(answering(503).send(sub, { title: 't', body: 'b' })).rejects.toThrow()
  })
})
