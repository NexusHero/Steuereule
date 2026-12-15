import { asCents } from '@steuereule/core'
// Real-Postgres proof (ADR-0004) that the Jahresübernahme is one unit of work. It wrote every copied field, the
// copied Vermietungsobjekte and the record of the year one after another, outside a transaction: a failure halfway
// left markings that made every retry an ALREADY_TAKEN_OVER, and two concurrent requests both passed the check.
// Now the takeover runs in one transaction, and the unique index (userId, steuerjahr) of "Jahresuebernahme" lets
// exactly one of two concurrent takeovers through.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { runAsDatabaseUser } from '../src/common/database-identity.js'
import { WAGE_TAX_CERTIFICATE_REPOSITORY, type WageTaxCertificateRepository } from '../src/lstb/lstb.repository.js'
import { PrismaService } from '../src/prisma/prisma.service.js'
import { RENTAL_REPOSITORY, type RentalRepository } from '../src/rental/rental.repository.js'
import { TakeoverService } from '../src/takeover/takeover.service.js'
import { fixtureClient } from './support/database-fixture.js'

const LAST_YEAR = 2025
const TARGET_YEAR = 2026

describe('the Jahresübernahme commits as a whole — real Postgres', () => {
  let app: NestFastifyApplication
  let prisma: PrismaService
  let takeover: TakeoverService
  let lstb: WageTaxCertificateRepository
  let rental: RentalRepository
  const userIds: string[] = []

  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { logger: false })
    await app.init()
    prisma = fixtureClient(app.get(PrismaService))
    takeover = app.get(TakeoverService)
    lstb = app.get(WAGE_TAX_CERTIFICATE_REPOSITORY)
    rental = app.get(RENTAL_REPOSITORY)
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    for (const userId of userIds.splice(0)) {
      await prisma.marking.deleteMany({ where: { userId } })
      await prisma.lstb.deleteMany({ where: { userId } })
      await prisma.rentalProperty.deleteMany({ where: { userId } })
      await prisma.yearTakeover.deleteMany({ where: { userId } })
      await prisma.taxDataAccessLog.deleteMany({ where: { userId } })
    }
  })

  afterAll(async () => {
    await app.close()
  })

  async function userWithLastYear(): Promise<string> {
    const userId = `takeover-${randomUUID()}`
    userIds.push(userId)
    await runAsDatabaseUser(userId, async () => {
      await lstb.setField(userId, LAST_YEAR, 'bruttoarbeitslohn', asCents(5000000))
      await lstb.setField(userId, LAST_YEAR, 'lohnsteuer', asCents(800000))
      const property = await rental.create(userId, LAST_YEAR)
      await rental.setField(userId, LAST_YEAR, property.id, 'mieteinnahmen', asCents(960000))
    })
    return userId
  }

  async function targetYear(userId: string) {
    return {
      markings: await prisma.marking.count({ where: { userId, taxYear: TARGET_YEAR } }),
      lstb: await prisma.lstb.count({ where: { userId, taxYear: TARGET_YEAR } }),
      properties: await prisma.rentalProperty.count({ where: { userId, taxYear: TARGET_YEAR } }),
      records: await prisma.yearTakeover.count({ where: { userId, taxYear: TARGET_YEAR } }),
    }
  }

  it('a failure halfway rolls every write back, and the retry takes the year over', async () => {
    const userId = await userWithLastYear()
    vi.spyOn(rental, 'create').mockRejectedValueOnce(new Error('connection lost'))

    await expect(runAsDatabaseUser(userId, () => takeover.takeOver(userId, TARGET_YEAR, LAST_YEAR))).rejects.toThrow('connection lost')
    expect(await targetYear(userId)).toEqual({ markings: 0, lstb: 0, properties: 0, records: 0 })

    const retry = await runAsDatabaseUser(userId, () => takeover.takeOver(userId, TARGET_YEAR, LAST_YEAR))

    expect(retry.markings.map((m) => m.itemKey).filter((k) => k.startsWith('lstb.')).sort()).toEqual(['lstb.bruttoarbeitslohn', 'lstb.lohnsteuer'])
    expect(await targetYear(userId)).toMatchObject({ lstb: 1, properties: 1, records: 1 })
  })

  it('of two concurrent takeovers exactly one copies; the other is ALREADY_TAKEN_OVER', async () => {
    const userId = await userWithLastYear()

    const results = await Promise.allSettled([
      runAsDatabaseUser(userId, () => takeover.takeOver(userId, TARGET_YEAR, LAST_YEAR)),
      runAsDatabaseUser(userId, () => takeover.takeOver(userId, TARGET_YEAR, LAST_YEAR)),
    ])

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    expect(rejected.map((r) => (r.reason as { code?: string }).code)).toEqual(['ALREADY_TAKEN_OVER'])
    expect(await targetYear(userId)).toMatchObject({ lstb: 1, properties: 1, records: 1 })
  })
})
