import { asCents } from '@steuereule/core'
// Real Postgres (ADR-0004, ADR-0120): the owl's recorded effect is stored encrypted, read back whole, and one
// account never sees the rows of another (row-level security).
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import { PrismaClient } from '@prisma/client'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { OWL_EFFECT_REPOSITORY, type OwlEffectRepository } from '../src/owl-effect/owl-effect.repository.js'
import { PrismaService } from '../src/prisma/prisma.service.js'
import { asDatabaseUser, fixtureClient } from './support/database-fixture.js'

const USERS = ['owl-effect-a', 'owl-effect-b']

describe('PrismaOwlEffectRepository, real Postgres', () => {
  let app: NestFastifyApplication
  let prisma: PrismaClient
  let repository: OwlEffectRepository

  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { logger: false })
    await app.init()
    prisma = fixtureClient(app.get(PrismaService))
    repository = app.get<OwlEffectRepository>(OWL_EFFECT_REPOSITORY)
  })

  afterEach(async () => {
    await prisma.owlEffect.deleteMany({ where: { userId: { in: USERS } } })
  })

  afterAll(async () => {
    await app.close()
  })

  it('keeps the field and the amount encrypted at rest and reads them back', async () => {
    await asDatabaseUser(USERS[0]!, repository).append([{ userId: USERS[0]!, taxYear: 2024, actionId: 'act-1', fieldKey: 'interview.spenden-betrag', effectFromCent: asCents(-19001), effectToCent: asCents(20501), confirmedOn: '2026-12-03' }])
    const [raw] = await prisma.$queryRawUnsafe<{ feldschluessel: string; wirkungBisEur: string }[]>(`SELECT "feldschluessel", "wirkungBisEur" FROM "EulenWirkung" WHERE "userId" = '${USERS[0]}'`)
    expect(raw!.wirkungBisEur).not.toMatch(/^(?:205\.01|ct1:20501)$/)
    expect(raw!.feldschluessel).not.toContain('spenden')
    expect(await asDatabaseUser(USERS[0]!, repository).listForUser(USERS[0]!)).toEqual([{ userId: USERS[0], taxYear: 2024, actionId: 'act-1', fieldKey: 'interview.spenden-betrag', effectFromCent: asCents(-19001), effectToCent: asCents(20501), confirmedOn: '2026-12-03' }])
  })

  it('shows an account nothing of another’s rows', async () => {
    await asDatabaseUser(USERS[0]!, repository).append([{ userId: USERS[0]!, taxYear: 2024, actionId: 'act-2', fieldKey: 'a.b', effectFromCent: asCents(100), effectToCent: asCents(200), confirmedOn: '2026-12-03' }])
    expect(await asDatabaseUser(USERS[1]!, repository).listForUser(USERS[0]!)).toEqual([])
  })

  it('records a draft once and removes only the own row of an undone draft', async () => {
    const row = (userId: string) => ({ userId, taxYear: 2024, actionId: 'act-3', fieldKey: 'a.b', effectFromCent: asCents(500), effectToCent: asCents(500), confirmedOn: '2026-12-03' })
    await asDatabaseUser(USERS[0]!, repository).append([row(USERS[0]!)])
    await expect(asDatabaseUser(USERS[0]!, repository).append([row(USERS[0]!)])).rejects.toBeDefined()
    await asDatabaseUser(USERS[1]!, repository).append([row(USERS[1]!)])
    await asDatabaseUser(USERS[0]!, repository).removeForAction(USERS[0]!, 'act-3')
    expect(await asDatabaseUser(USERS[0]!, repository).listForUser(USERS[0]!)).toEqual([])
    expect(await asDatabaseUser(USERS[1]!, repository).listForUser(USERS[1]!)).toHaveLength(1)
  })
})
