import { centsFromEuro } from '@steuereule/core'
// Real-Postgres cascade (ADR-0004), run via `pnpm --filter @steuereule/api test:integration` against a
// migrated database. Proves what the fakes cannot: the Abgabe writes the FilingVersion encrypted at rest
// (ADR-0008), replaces it on a corrected return, flips TaxYear.status and logs the write, all in one
// transaction; the undo removes it again. Only this file's own user rows are touched.
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import type { PrismaClient } from '@prisma/client'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { FILING_VERSION_REPOSITORY, type FilingVersionRepository } from '../src/assessment/filing-version.repository.js'
import { PrismaService } from '../src/prisma/prisma.service.js'
import { SUBMISSION_REPOSITORY, type SubmissionRepository } from '../src/submission/submission.repository.js'
import { asDatabaseUser, fixtureClient } from './support/database-fixture.js'

const USER = 'submission-integration-user'
const YEAR = 2025

describe('PrismaSubmissionRepository — real Postgres (ADR-0098 §8)', () => {
  let app: NestFastifyApplication
  let prisma: PrismaClient
  let submissions: SubmissionRepository
  let versions: FilingVersionRepository

  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { logger: false })
    await app.init()
    prisma = fixtureClient(app.get(PrismaService))
    // As USER's requests reach them (P11).
    submissions = asDatabaseUser(USER, app.get(SUBMISSION_REPOSITORY))
    versions = asDatabaseUser(USER, app.get(FILING_VERSION_REPOSITORY))
  })

  afterEach(async () => {
    const where = { userId: USER }
    await prisma.filingVersion.deleteMany({ where })
    await prisma.taxYear.deleteMany({ where })
    await prisma.taxDataAccessLog.deleteMany({ where })
    await prisma.legalHold.deleteMany({ where })
  })

  afterAll(async () => {
    await app.close()
  })

  it.each([undefined, 'minor-v1'])('reads a frozen cent remainder across rollout changes (writer %s)', async (mode) => {
    await prisma.taxYear.create({ data: { userId: USER, taxYear: YEAR, baseEstimate: 0, openItems: 0 } })
    const positions = { bruttoarbeitslohnA: centsFromEuro(48200.01), anrechnung: centsFromEuro(7457.99), erstattung: centsFromEuro(-50.01) }
    const estimateAtSubmission = { from: centsFromEuro(-51.02), to: centsFromEuro(25.99) }
    try {
      vi.stubEnv('TAX_MONEY_STORAGE', mode)
      await submissions.record({ userId: USER, taxYear: YEAR, filingType: 'einzel', submittedOn: '2026-03-14', positions, estimateAtSubmission })
      vi.stubEnv('TAX_MONEY_STORAGE', mode ? undefined : 'minor-v1')
      expect(await versions.findLatest(USER, YEAR)).toMatchObject({ positions, estimateAtSubmission })
      expect(await versions.listLatestForUser(USER)).toMatchObject([{ positions, estimateAtSubmission }])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('API-24: each recorded submission retains its hold until that specific entry is undone', async () => {
    await prisma.taxYear.create({ data: { userId: USER, taxYear: YEAR, baseEstimate: 0, openItems: 0 } })
    const version = { userId: USER, taxYear: YEAR, filingType: 'einzel', submittedOn: '2026-03-14', positions: { bruttoarbeitslohnA: centsFromEuro(48_200) }, estimateAtSubmission: null } as const
    await submissions.record(version)
    await submissions.record({ ...version, submittedOn: '2026-04-02' })
    const [first, current] = await prisma.filingVersion.findMany({ where: { userId: USER }, orderBy: { number: 'asc' } })
    const holds = await prisma.legalHold.findMany({ where: { userId: USER } })
    expect(holds).toHaveLength(2)
    expect(holds.find(h => h.resourceId === current!.id)).toMatchObject({ resource: 'filingVersion', resourceId: current!.id, reason: '§ 169, § 170 AO' })
    expect(holds[0]!.holdUntil.toISOString()).toBe('2031-01-01T00:00:00.000Z')

    await submissions.withdraw(USER, YEAR, current!.id)
    await expect(submissions.withdraw(USER, YEAR, current!.id)).rejects.toMatchObject({ code: 'SUBMISSION_VERSION_CHANGED' })
    expect(await prisma.legalHold.findMany({ where: { userId: USER } })).toMatchObject([{ resourceId: first!.id }])
    await submissions.withdraw(USER, YEAR, (await versions.findLatest(USER, YEAR))!.versionId!)
    expect(await prisma.legalHold.count({ where: { userId: USER } })).toBe(0)
  })

  it('freezes the version encrypted, replaces it on a corrected return, and undoes it', async () => {
    await prisma.taxYear.create({ data: { userId: USER, taxYear: YEAR, baseEstimate: 0, openItems: 0 } })
    expect(await submissions.yearStatus(USER, YEAR)).toBe('entwurf')

    const first = await submissions.record({ userId: USER, taxYear: YEAR, filingType: 'einzel', submittedOn: '2026-03-14', positions: { bruttoarbeitslohnA: centsFromEuro(48_200), erstattung: centsFromEuro(904) }, estimateAtSubmission: { from: centsFromEuro(829), to: centsFromEuro(979) } })
    expect(first).toEqual({ replacedPrevious: false })
    expect(await submissions.yearStatus(USER, YEAR)).toBe('eingereicht')
    const raw = await prisma.$queryRawUnsafe<{ positionen: string }[]>(`SELECT "positionen" FROM "Fassung" WHERE "userId" = $1`, USER)
    expect(raw[0]!.positionen).not.toContain('48200')

    const second = await submissions.record({ userId: USER, taxYear: YEAR, filingType: 'einzel', submittedOn: '2026-04-02', positions: { bruttoarbeitslohnA: centsFromEuro(48_200), erstattung: centsFromEuro(950) }, estimateAtSubmission: null })
    expect(second).toEqual({ replacedPrevious: true })
    expect(await prisma.filingVersion.count({ where: { userId: USER } })).toBe(2)
    expect(await versions.findLatest(USER, YEAR)).toMatchObject({ number: 2, submittedOn: '2026-04-02', positions: { erstattung: centsFromEuro(950) }, estimateAtSubmission: null })

    await submissions.withdraw(USER, YEAR, (await versions.findLatest(USER, YEAR))!.versionId!)
    expect(await versions.findLatest(USER, YEAR)).toMatchObject({ number: 1, positions: { erstattung: centsFromEuro(904) } })
    expect(await submissions.yearStatus(USER, YEAR)).toBe('eingereicht')
    await submissions.withdraw(USER, YEAR, (await versions.findLatest(USER, YEAR))!.versionId!)
    expect(await versions.findLatest(USER, YEAR)).toBeNull()
    expect(await submissions.yearStatus(USER, YEAR)).toBe('entwurf')
    expect(await prisma.taxDataAccessLog.count({ where: { userId: USER, action: 'WRITE', resource: 'abgabe' } })).toBe(4)
  })
})
