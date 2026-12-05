// ADR-0118 §4 over real HTTP: the consent to deadline reminders, per kind and channel, off until switched on.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { REMINDER_CHANNELS, REMINDER_KINDS } from '@steuereule/core'
import { REMINDER_REPOSITORY } from '../src/reminders/reminder.repository.js'
import type { FakeReminderRepository } from './fakes/fake-reminder.repository.js'
import { buildTestApp } from './support/build-test-app.js'

const URL = '/v1/erinnerungen'
const cookie = 'better-auth.session_token=tok-reminders'
const unverifiedCookie = 'better-auth.session_token=tok-unverified'

const OFF = REMINDER_KINDS.flatMap((kind) => REMINDER_CHANNELS.map((channel) => ({ kind, channel, enabled: false })))

describe('GET/PUT /v1/erinnerungen', () => {
  let app: NestFastifyApplication
  let reminders: FakeReminderRepository

  beforeEach(async () => {
    app = (
      await buildTestApp({
        sessionsByToken: { 'tok-reminders': 'user-reminders', 'tok-unverified': { userId: 'user-unverified', emailVerified: false } },
      })
    ).app
    reminders = app.get(REMINDER_REPOSITORY)
  })

  afterEach(async () => {
    await app.close()
  })

  it('needs an account', async () => {
    expect((await app.inject({ method: 'GET', url: URL })).statusCode).toBe(401)
    expect((await app.inject({ method: 'PUT', url: `${URL}/filing-deadline/email`, payload: { enabled: true } })).statusCode).toBe(401)
  })

  it('starts with every reminder off: no consent, nothing sent', async () => {
    const response = await app.inject({ method: 'GET', url: URL, headers: { cookie } })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ settings: OFF })
  })

  it('switches one kind on and off again, keeping the record of the consent', async () => {
    const on = await app.inject({ method: 'PUT', url: `${URL}/objection-deadline/email`, headers: { cookie }, payload: { enabled: true } })
    expect(on.statusCode).toBe(200)
    expect(on.json()).toEqual({ settings: [{ kind: 'objection-deadline', channel: 'email', enabled: true }, ...OFF.slice(1)] })
    expect(OFF).toHaveLength(18)

    const off = await app.inject({ method: 'PUT', url: `${URL}/objection-deadline/email`, headers: { cookie }, payload: { enabled: false } })
    expect(off.json()).toEqual({ settings: OFF })
    const [row] = await reminders.listConsents('user-reminders')
    expect(row).toMatchObject({ kind: 'objection-deadline', channel: 'email' })
    expect(row?.revokedAt).toBeInstanceOf(Date)
  })

  it('refuses an unknown kind or channel and a body that is not a decision', async () => {
    expect((await app.inject({ method: 'PUT', url: `${URL}/newsletter/email`, headers: { cookie }, payload: { enabled: true } })).statusCode).toBe(400)
    expect((await app.inject({ method: 'PUT', url: `${URL}/filing-deadline/sms`, headers: { cookie }, payload: { enabled: true } })).statusCode).toBe(400)
    expect((await app.inject({ method: 'PUT', url: `${URL}/filing-deadline/email`, headers: { cookie }, payload: { enabled: 'ja' } })).statusCode).toBe(400)
    expect(await reminders.listConsents('user-reminders')).toEqual([])
  })

  it('refuses e-mail reminders for an address that is not verified', async () => {
    const response = await app.inject({ method: 'PUT', url: `${URL}/filing-deadline/email`, headers: { cookie: unverifiedCookie }, payload: { enabled: true } })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' })
    expect(await reminders.listConsents('user-unverified')).toEqual([])
  })
})
