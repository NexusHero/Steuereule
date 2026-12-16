// Real Postgres (ADR-0004, ADR-0121): the retrieval code and the reports are stored encrypted, a report is replaced
// only by a newer version, ending the retrieval removes everything, and one account never sees another's rows.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import { PrismaClient } from '@prisma/client'
import { asCents, type TaxOfficeReport } from '@steuereule/core'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { PREFILL_REPOSITORY, type PrefillRepository } from '../src/prefill/prefill.repository.js'
import { PrismaService } from '../src/prisma/prisma.service.js'
import { asDatabaseUser, fixtureClient } from './support/database-fixture.js'

const USERS = ['prefill-a', 'prefill-b']
const report = (version: number): TaxOfficeReport => ({
  id: 'm-lstb-2025',
  kind: 'lohnsteuerbescheinigung',
  taxYear: 2025,
  sender: 'Beispiel GmbH',
  reportedOn: '2026-02-20',
  version,
  amounts: { bruttoarbeitslohn: asCents(4800001), lohnsteuer: asCents(620000 + version) },
})

describe('PrismaPrefillRepository, real Postgres', () => {
  let app: NestFastifyApplication
  let prisma: PrismaClient
  let repository: PrefillRepository

  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { logger: false })
    await app.init()
    prisma = fixtureClient(app.get(PrismaService))
    repository = app.get<PrefillRepository>(PREFILL_REPOSITORY)
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    await prisma.prefillReport.deleteMany({ where: { userId: { in: USERS } } })
    await prisma.prefillAuthorization.deleteMany({ where: { userId: { in: USERS } } })
  })

  afterAll(async () => {
    await app.close()
  })

  it.each([undefined, 'minor-v1'])('keeps the report encrypted and reads both formats after a rollout change (%s)', async mode => {
    vi.stubEnv('TAX_MONEY_STORAGE', mode)
    const own = asDatabaseUser(USERS[0]!, repository)
    await own.saveAuthorization(USERS[0]!, { status: 'aktiv', requestedOn: '2026-12-03', code: 'AB12C-3DE45', activatedAt: new Date(), lastRetrievedAt: null })
    await own.storeReports(USERS[0]!, [report(1)], new Date())
    const [auth] = await prisma.$queryRawUnsafe<{ abrufcode: string }[]>(`SELECT "abrufcode" FROM "BelegabrufBerechtigung" WHERE "userId" = '${USERS[0]}'`)
    const [stored] = await prisma.$queryRawUnsafe<{ inhalt: string }[]>(`SELECT "inhalt" FROM "BelegabrufMeldung" WHERE "userId" = '${USERS[0]}'`)
    expect(auth!.abrufcode).not.toContain('AB12C')
    expect(stored!.inhalt).not.toContain('Beispiel')
    expect((await own.findAuthorization(USERS[0]!))?.code).toBe('AB12C-3DE45')
    vi.stubEnv('TAX_MONEY_STORAGE', mode ? undefined : 'minor-v1')
    expect(await own.listReports(USERS[0]!, 2025)).toEqual([report(1)])
  })

  it('replaces a report only with a newer version and names what changed', async () => {
    const own = asDatabaseUser(USERS[0]!, repository)
    expect(await own.storeReports(USERS[0]!, [report(1)], new Date())).toEqual(['m-lstb-2025'])
    expect(await own.storeReports(USERS[0]!, [report(1)], new Date())).toEqual([])
    expect(await own.storeReports(USERS[0]!, [report(2)], new Date())).toEqual(['m-lstb-2025'])
    expect(await own.listReports(USERS[0]!)).toEqual([report(2)])
  })

  it('ending the retrieval removes the authorisation and every report, and only the own', async () => {
    await asDatabaseUser(USERS[0]!, repository).storeReports(USERS[0]!, [report(1)], new Date())
    await asDatabaseUser(USERS[1]!, repository).storeReports(USERS[1]!, [report(1)], new Date())
    await asDatabaseUser(USERS[0]!, repository).saveAuthorization(USERS[0]!, { status: 'beantragt', requestedOn: '2026-12-03', code: null, activatedAt: null, lastRetrievedAt: null })
    await asDatabaseUser(USERS[0]!, repository).deleteAll(USERS[0]!)
    expect(await asDatabaseUser(USERS[0]!, repository).findAuthorization(USERS[0]!)).toBeNull()
    expect(await asDatabaseUser(USERS[0]!, repository).listReports(USERS[0]!)).toEqual([])
    expect(await asDatabaseUser(USERS[1]!, repository).listReports(USERS[1]!)).toHaveLength(1)
  })

  it('shows an account nothing of another’s rows', async () => {
    await asDatabaseUser(USERS[0]!, repository).storeReports(USERS[0]!, [report(1)], new Date())
    expect(await asDatabaseUser(USERS[1]!, repository).listReports(USERS[0]!)).toEqual([])
  })
})
