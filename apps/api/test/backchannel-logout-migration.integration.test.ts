// ADR-0052 amendment 12: a back-channel logout target stored before registration refused it is cleared, so the
// plugin finds no address to POST to on logout. Runs the migration's own SQL against a real Postgres.
import { readFileSync } from 'node:fs'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDatabaseAdapter } from '../src/common/database-adapter.js'
import { fixtureClient } from './support/database-fixture.js'

const MIGRATION = new URL('../prisma/migrations/20261211090000_clear_backchannel_logout_targets/migration.sql', import.meta.url)

let prisma: PrismaClient

describe('migration 20261211090000_clear_backchannel_logout_targets', () => {
  beforeAll(() => {
    prisma = fixtureClient(new PrismaClient({ adapter: createDatabaseAdapter() }))
  })
  afterAll(async () => {
    await prisma.oauthClient.deleteMany({ where: { clientId: { startsWith: 'bcl-migration-' } } })
    await prisma.$disconnect()
  })

  it('clears every stored back-channel logout target and leaves the rest of the client as it was', async () => {
    await prisma.oauthClient.create({
      data: { clientId: 'bcl-migration-1', name: 'Old', redirectUris: ['https://app.example.com/cb'], backchannelLogoutUri: 'https://rebind.attacker.example/logout', backchannelLogoutSessionRequired: true },
    })
    await prisma.oauthClient.create({ data: { clientId: 'bcl-migration-2', name: 'Plain', redirectUris: ['https://app.example.com/cb'] } })

    await prisma.$executeRawUnsafe(readFileSync(MIGRATION, 'utf8'))

    const rows = await prisma.oauthClient.findMany({ where: { clientId: { startsWith: 'bcl-migration-' } }, orderBy: { clientId: 'asc' } })
    expect(rows.map((row) => [row.clientId, row.name, row.backchannelLogoutUri, row.backchannelLogoutSessionRequired])).toEqual([
      ['bcl-migration-1', 'Old', null, null],
      ['bcl-migration-2', 'Plain', null, null],
    ])
  })
})
