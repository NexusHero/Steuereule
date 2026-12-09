// ADR-0127: the electronic filing beside the printout. The port, the switch and the placeholder adapter; no ERiC.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FilledReturn, FilledReturnState } from '../src/printout/filled-return.js'
import { ReturnTransmissionService } from '../src/return-transmission/return-transmission.service.js'
import type { PreviewOutcome, ReturnTransmitter, SendOptions, SendOutcome, ValidationOutcome } from '../src/return-transmission/return-transmitter.js'
import type { TransmissionRecord, TransmissionRecords } from '../src/return-transmission/transmission-records.js'
import { UnavailableReturnTransmitter } from '../src/return-transmission/unavailable-return-transmitter.js'
import type { UnlockStatus } from '../src/unlock/unlock.service.js'

const FILLED: FilledReturn = { taxYear: 2025, forms: [{ formular: 'anlage-n', instances: [{ person: 'A', entityId: null, values: { 'anlN.kz110': '42000' } }] }], kinds: { 'anlN.kz110': 'euro' }, persons: ['Anna Beispiel'] }

class FakeTransmitter implements ReturnTransmitter {
  available = true
  testOnly = false
  sent: FilledReturn[] = []
  options: SendOptions[] = []
  validation: ValidationOutcome = { status: 'ok', hints: [] }
  sendOutcome: SendOutcome | Error = { status: 'gesendet', transferTicket: 'et-1', protocolPdf: new Uint8Array([1, 2, 3]) }
  async validate(): Promise<ValidationOutcome> {
    return this.validation
  }
  async preview(): Promise<PreviewOutcome> {
    return { status: 'ok', pdf: new Uint8Array([9]) }
  }
  async send(filled: FilledReturn, options: SendOptions): Promise<SendOutcome> {
    this.sent.push(filled)
    this.options.push(options)
    if (this.sendOutcome instanceof Error) throw this.sendOutcome
    return this.sendOutcome
  }
}

class FakeRecords implements TransmissionRecords {
  readonly rows = new Map<string, TransmissionRecord>()
  failComplete = false
  async find(userId: string, taxYear: number) {
    return this.rows.get(`${userId}:${taxYear}`) ?? null
  }
  async claim(userId: string, taxYear: number) {
    const key = `${userId}:${taxYear}`
    if (this.rows.has(key)) return false
    this.rows.set(key, { userId, taxYear, status: 'wird-gesendet', transferTicket: null, protocolPdf: null, sentAt: null })
    return true
  }
  async complete(userId: string, taxYear: number, sent: { transferTicket: string; protocolPdf: Uint8Array | null; sentAt: Date }) {
    if (this.failComplete) throw new Error('database unreachable')
    this.rows.set(`${userId}:${taxYear}`, { userId, taxYear, status: 'gesendet', ...sent })
  }
  async release(userId: string, taxYear: number) {
    this.rows.delete(`${userId}:${taxYear}`)
  }
}

function build(options: { transmitter?: ReturnTransmitter; records?: TransmissionRecords | null; unlock?: UnlockStatus; missing?: string[] } = {}) {
  const transmitter = options.transmitter ?? new FakeTransmitter()
  const records = options.records === undefined ? new FakeRecords() : options.records
  const audit: { userId: string; action: string; resource: string }[] = []
  const reads: string[] = []
  const service = new ReturnTransmissionService(
    {
      filledReturn: async (_userId, _year, auditResource): Promise<FilledReturnState> => {
        reads.push(auditResource)
        return { filled: FILLED, missing: options.missing ?? [], hints: [] }
      },
    },
    { status: async () => options.unlock ?? 'freigeschaltet' },
    { append: async (entry) => void audit.push(entry) },
    transmitter,
    records,
  )
  return { service, transmitter, records, audit, reads }
}

describe('ReturnTransmissionService (ADR-0127)', () => {
  const before = process.env.ELSTER_EST_TRANSMISSION_ENABLED
  beforeEach(() => {
    process.env.ELSTER_EST_TRANSMISSION_ENABLED = 'on'
  })
  afterEach(() => {
    if (before === undefined) delete process.env.ELSTER_EST_TRANSMISSION_ENABLED
    else process.env.ELSTER_EST_TRANSMISSION_ENABLED = before
  })

  describe('availability', () => {
    it('is off by default: without the switch nothing is offered, even with a transmitter and a store', () => {
      delete process.env.ELSTER_EST_TRANSMISSION_ENABLED
      expect(build().service.availability()).toEqual({ available: false, testOnly: false, missing: ['ELSTER_EST_TRANSMISSION_ENABLED'] })
    })

    it('stays off with the switch on while the transmitter is the placeholder and no store is bound (this build)', async () => {
      const { service } = build({ transmitter: new UnavailableReturnTransmitter(), records: null })
      expect(service.availability()).toEqual({ available: false, testOnly: false, missing: ['transmitter', 'record-store'] })
      expect(await service.state('u1', 2025)).toEqual({ available: false, testOnly: false, sent: null })
      await expect(service.check('u1', 2025)).rejects.toMatchObject({ code: 'TRANSMISSION_UNAVAILABLE', kind: 'not-found' })
      await expect(service.preview('u1', 2025)).rejects.toMatchObject({ code: 'TRANSMISSION_UNAVAILABLE' })
      await expect(service.send('u1', 2025)).rejects.toMatchObject({ code: 'TRANSMISSION_UNAVAILABLE' })
      await expect(service.protocol('u1', 2025)).rejects.toMatchObject({ code: 'TRANSMISSION_UNAVAILABLE' })
    })

    it('never reads the return while the way is off', async () => {
      const { service, reads } = build({ records: null })
      await expect(service.send('u1', 2025)).rejects.toMatchObject({ code: 'TRANSMISSION_UNAVAILABLE' })
      expect(reads).toEqual([])
    })

    it('the placeholder adapter refuses every step itself', async () => {
      const placeholder = new UnavailableReturnTransmitter()
      expect(placeholder.available).toBe(false)
      await expect(placeholder.validate()).rejects.toMatchObject({ code: 'TRANSMISSION_UNAVAILABLE' })
      await expect(placeholder.preview()).rejects.toMatchObject({ code: 'TRANSMISSION_UNAVAILABLE' })
      await expect(placeholder.send()).rejects.toMatchObject({ code: 'TRANSMISSION_UNAVAILABLE' })
    })
  })

  describe('check', () => {
    it('is free: runs the official check without the unlock', async () => {
      const { service, reads } = build({ unlock: 'offen' })
      expect(await service.check('u1', 2025)).toEqual({ status: 'ok', missing: [], messages: [] })
      expect(reads).toEqual(['uebermittlung-pruefung'])
    })

    it('names what the return lacks first and does not ask the official check about an incomplete return', async () => {
      const transmitter = new FakeTransmitter()
      transmitter.validate = async () => {
        throw new Error('must not run')
      }
      const { service } = build({ transmitter, missing: ['iban'] })
      expect(await service.check('u1', 2025)).toEqual({ status: 'unvollstaendig', missing: ['iban'], messages: [] })
    })

    it('passes the messages of a refusal on', async () => {
      const transmitter = new FakeTransmitter()
      const messages = [{ severity: 'fehler' as const, text: 'Kz 110 fehlt', fieldId: 'anlN.kz110' }]
      transmitter.validation = { status: 'abgelehnt', messages }
      expect(await build({ transmitter }).service.check('u1', 2025)).toEqual({ status: 'abgelehnt', missing: [], messages })
    })
  })

  describe('preview and send are paid and need a complete return', () => {
    it('refuses both without the unlock', async () => {
      const { service, transmitter } = build({ unlock: 'offen' })
      await expect(service.preview('u1', 2025)).rejects.toMatchObject({ code: 'TRANSMISSION_NOT_UNLOCKED', kind: 'payment-required' })
      await expect(service.send('u1', 2025)).rejects.toMatchObject({ code: 'TRANSMISSION_NOT_UNLOCKED' })
      expect((transmitter as FakeTransmitter).sent).toEqual([])
    })

    it('refuses both while the return lacks something', async () => {
      const { service, records } = build({ missing: ['finanzamt'] })
      await expect(service.preview('u1', 2025)).rejects.toMatchObject({ code: 'RETURN_INCOMPLETE', details: { missing: ['finanzamt'] } })
      await expect(service.send('u1', 2025)).rejects.toMatchObject({ code: 'RETURN_INCOMPLETE' })
      expect((records as FakeRecords).rows.size).toBe(0)
    })

    it('hands out the preview of the same filled return', async () => {
      expect(await build().service.preview('u1', 2025)).toEqual(new Uint8Array([9]))
    })
  })

  describe('send', () => {
    it('sends the filled return once, keeps ticket and protocol, and writes the audit row', async () => {
      const { service, transmitter, audit } = build()
      const result = await service.send('u1', 2025)
      expect(result).toMatchObject({ status: 'gesendet', transferTicket: 'et-1', testOnly: false, recorded: true })
      expect((transmitter as FakeTransmitter).sent).toEqual([FILLED])
      expect(audit).toEqual([{ userId: 'u1', action: 'WRITE', resource: 'uebermittlung' }])
      expect(await service.state('u1', 2025)).toMatchObject({ available: true, sent: { transferTicket: 'et-1' } })
      expect(await service.protocol('u1', 2025)).toEqual(new Uint8Array([1, 2, 3]))
    })

    it('refuses a second send of a sent year', async () => {
      const { service, transmitter } = build()
      await service.send('u1', 2025)
      await expect(service.send('u1', 2025)).rejects.toMatchObject({ code: 'RETURN_ALREADY_SENT', kind: 'conflict' })
      expect((transmitter as FakeTransmitter).sent).toHaveLength(1)
    })

    it('keeps the year claimed when the outcome is unknown, so no second return can follow', async () => {
      const transmitter = new FakeTransmitter()
      transmitter.sendOutcome = new Error('connection reset after the request went out')
      const { service } = build({ transmitter })
      await expect(service.send('u1', 2025)).rejects.toThrow('connection reset')
      transmitter.sendOutcome = { status: 'gesendet', transferTicket: 'et-2', protocolPdf: new Uint8Array() }
      await expect(service.send('u1', 2025)).rejects.toMatchObject({ code: 'TRANSMISSION_OUTCOME_OPEN' })
      expect(transmitter.sent).toHaveLength(1)
      expect(await service.state('u1', 2025)).toMatchObject({ sent: null })
    })

    it.each([
      [{ status: 'abgelehnt', messages: [] }],
      [{ status: 'nicht-gesendet', reason: 'ELSTER nicht erreichbar' }],
    ] as const)('gives the claim back after %o: a new attempt may start', async (outcome) => {
      const transmitter = new FakeTransmitter()
      transmitter.sendOutcome = outcome
      const { service, audit } = build({ transmitter })
      expect(await service.send('u1', 2025)).toEqual(outcome)
      expect(audit).toEqual([])
      transmitter.sendOutcome = { status: 'gesendet', transferTicket: 'et-3', protocolPdf: new Uint8Array() }
      expect(await service.send('u1', 2025)).toMatchObject({ status: 'gesendet', transferTicket: 'et-3' })
    })

    it('a test-only transmitter files nothing: no record, no protocol, and it says so', async () => {
      const transmitter = new FakeTransmitter()
      transmitter.testOnly = true
      const { service, audit } = build({ transmitter })
      expect(service.availability()).toMatchObject({ available: true, testOnly: true })
      expect(await service.send('u1', 2025)).toMatchObject({ status: 'gesendet', testOnly: true })
      expect(audit).toEqual([{ userId: 'u1', action: 'WRITE', resource: 'uebermittlung-test' }])
      expect(await service.state('u1', 2025)).toMatchObject({ sent: null })
      await expect(service.protocol('u1', 2025)).rejects.toMatchObject({ code: 'TRANSMISSION_NOT_FOUND', kind: 'not-found' })
    })

    it('asks for the data of the Bescheid exactly when this deployment offers its retrieval (ADR-0128)', async () => {
      const retrievalBefore = process.env.ELSTER_NOTICE_RETRIEVAL_ENABLED
      try {
        delete process.env.ELSTER_NOTICE_RETRIEVAL_ENABLED
        const off = build()
        await off.service.send('u1', 2025)
        expect((off.transmitter as FakeTransmitter).options).toEqual([{ requestNoticeData: false }])
        process.env.ELSTER_NOTICE_RETRIEVAL_ENABLED = 'on'
        const on = build()
        await on.service.send('u1', 2025)
        expect((on.transmitter as FakeTransmitter).options).toEqual([{ requestNoticeData: true }])
      } finally {
        if (retrievalBefore === undefined) delete process.env.ELSTER_NOTICE_RETRIEVAL_ENABLED
        else process.env.ELSTER_NOTICE_RETRIEVAL_ENABLED = retrievalBefore
      }
    })

    it('still hands the ticket out when the answer cannot be recorded, and lets no second return follow', async () => {
      const records = new FakeRecords()
      records.failComplete = true
      const { service, transmitter, audit } = build({ records })
      expect(await service.send('u1', 2025)).toMatchObject({ status: 'gesendet', transferTicket: 'et-1', recorded: false })
      expect(audit).toEqual([{ userId: 'u1', action: 'WRITE', resource: 'uebermittlung-nachweis-offen' }])
      await expect(service.send('u1', 2025)).rejects.toMatchObject({ code: 'TRANSMISSION_OUTCOME_OPEN' })
      expect((transmitter as FakeTransmitter).sent).toHaveLength(1)
    })
  })

  describe('settle', () => {
    async function openYear() {
      const transmitter = new FakeTransmitter()
      transmitter.sendOutcome = new Error('connection reset after the request went out')
      const built = build({ transmitter })
      await expect(built.service.send('u1', 2025)).rejects.toThrow('connection reset')
      return { ...built, transmitter }
    }

    it('records an open year as sent once the operator knows it arrived', async () => {
      const { service, audit } = await openYear()
      const sentAt = new Date('2026-05-02T10:00:00Z')
      await service.settle('u1', 2025, { status: 'gesendet', transferTicket: 'et-9', sentAt, protocolPdf: null })
      expect(await service.state('u1', 2025)).toMatchObject({ sent: { transferTicket: 'et-9', sentAt } })
      await expect(service.send('u1', 2025)).rejects.toMatchObject({ code: 'RETURN_ALREADY_SENT' })
      await expect(service.protocol('u1', 2025)).rejects.toMatchObject({ code: 'TRANSMISSION_NOT_FOUND' })
      expect(audit).toEqual([{ userId: 'u1', action: 'WRITE', resource: 'uebermittlung-geklaert-gesendet' }])
    })

    it('frees an open year once the operator knows nothing arrived: a new send may start', async () => {
      const { service, transmitter } = await openYear()
      await service.settle('u1', 2025, { status: 'nicht-gesendet' })
      transmitter.sendOutcome = { status: 'gesendet', transferTicket: 'et-4', protocolPdf: new Uint8Array() }
      expect(await service.send('u1', 2025)).toMatchObject({ status: 'gesendet', transferTicket: 'et-4' })
    })

    it('settles only an open year: a sent one and one never sent stay as they are', async () => {
      const { service } = build()
      await expect(service.settle('u1', 2025, { status: 'nicht-gesendet' })).rejects.toMatchObject({ code: 'TRANSMISSION_NOT_OPEN', kind: 'conflict' })
      await service.send('u1', 2025)
      await expect(service.settle('u1', 2025, { status: 'nicht-gesendet' })).rejects.toMatchObject({ code: 'TRANSMISSION_NOT_OPEN' })
      expect(await service.state('u1', 2025)).toMatchObject({ sent: { transferTicket: 'et-1' } })
    })
  })
})
