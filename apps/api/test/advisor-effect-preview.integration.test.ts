// ADR-0066 — the euro effect on a draft card is the app's own estimate, run twice against real
// Postgres: once for the stored return, once with the draft written. The second run happens in a
// transaction that is rolled back, so a preview must leave no trace.
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { advisorOf, type AdvisorTestFacade } from './fakes/advisor-test-kit.js'
import { AppModule } from '../src/app.module.js'
import { ConfirmationService } from '../src/confirmation/confirmation.service.js'
import { PrismaService } from '../src/prisma/prisma.service.js'
import { RENTAL_REPOSITORY, type RentalRepository } from '../src/rental/rental.repository.js'
import { readMeta } from '../src/common/draft-money.js'
import { AdvisorDrafts } from '../src/advisor/advisor-drafts.js'
import { ADVISOR_REPOSITORY, type AdvisorRepository } from '../src/advisor/advisor.repository.js'
import { AdvisorEffectPreviewer } from '../src/advisor/advisor-effect-previewer.js'
import { TaxEstimateService } from '../src/tax-estimate/tax-estimate.service.js'
import { runAsDatabaseUser } from '../src/common/database-identity.js'
import { fixtureClient } from './support/database-fixture.js'

const YEAR = 2025

describe('effect preview through the real estimate', () => {
  let app: NestFastifyApplication
  let prisma: PrismaService
  let advisor: AdvisorTestFacade
  let confirmation: ConfirmationService
  let estimate: TaxEstimateService
  const employee = `it-preview-${randomUUID()}`
  const blank = `it-preview-blank-${randomUUID()}`

  const combinations = ['commute', 'home', 'both'].flatMap(mode =>
    [false, true].map(course => ({ mode, course, id: `it-preview-${randomUUID()}` })))

  // Each test runs as the user whose return it works on, as the owl's requests do (P11).
  const write = (userId: string, key: string, value: string) => runAsDatabaseUser(userId, () => confirmation.writeConfirmedByAdvisor(userId, YEAR, key, value))

  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { logger: false })
    await app.init()
    prisma = fixtureClient(app.get(PrismaService))
    advisor = advisorOf(app)
    confirmation = app.get(ConfirmationService)
    estimate = app.get(TaxEstimateService)

    await write(employee, 'interview.job', 'Angestellt')
    await write(employee, 'interview.familienstand', 'Ledig')
    await write(employee, 'lstb.bruttoarbeitslohn', '62000')
    await write(employee, 'lstb.lohnsteuer', '11800')
    await write(employee, 'lstb.sozialversicherung', '11400')
    await write(blank, 'interview.job', 'Angestellt')
  }, 60_000)

  afterAll(async () => {
    for (const userId of [employee, blank, ...combinations.map(item => item.id)]) {
      const tables = prisma as unknown as Record<string, { deleteMany(args: unknown): Promise<unknown> } | undefined>
      for (const table of ['advisorChatMessage', 'advisorConversation', 'marking', 'interviewAnswer', 'taxDataAccessLog', 'commute', 'lstb', 'rentalProperty', 'taxYear']) {
        await tables[table]?.deleteMany({ where: { userId } }).catch(() => {})
      }
    }
    await app.close()
  })

  it('starts from a return the estimate can compute', () => runAsDatabaseUser(employee, async () => {
    expect((await estimate.getState(employee, YEAR)).kind).toBe('spanne')
  }))

  it('leaves a distance-only draft open until transport and journeys are known', () => runAsDatabaseUser(employee, async () => {
    const preview = advisor.previewEffectFor(employee, YEAR)!
    expect((await preview({ screen: 'commute', instance: null, values: [['oneWayKm', '38']] })).kind).toBe('not-computable')
    expect(await confirmation.readRawValue(employee, YEAR, 'commute.oneWayKm')).toBeNull()
  }))

  it('computes a combined preview through the stored drafts and leaves both amounts untouched', () => runAsDatabaseUser(employee, async () => {
    const base = {
      status: 'pending', instance: null, previousValue: null, expectedPreviousValue: null,
      beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0, reason: '', sourceId: 'estg-9-1',
    } as const
    const actions = [
      { ...base, actionId: randomUUID(), screen: 'interview' as const, label: 'Spende', field: 'spenden-betrag', newValue: '1000', companionFields: { spenden: 'Ja' } },
      { ...base, actionId: randomUUID(), screen: 'commute' as const, label: 'Fahrtweg', field: 'oneWayKm', newValue: '38', companionFields: { transport: 'pkw', travelDays: '210' } },
    ]
    await app.get<AdvisorRepository>(ADVISOR_REPOSITORY).createMessage({
      userId: employee, taxYear: YEAR, role: 'assistant', content: 'Vorschläge', meta: readMeta({ actions }),
    })
    const before = await estimate.getState(employee, YEAR)
    const result = await app.get(AdvisorDrafts).previewBatch(employee, YEAR, { drafts: actions.map(({ actionId }) => ({ actionId })) })
    expect(result.kind).toBe('computed')
    expect(await confirmation.readRawValue(employee, YEAR, 'interview.spenden-betrag')).toBeNull()
    expect(await confirmation.readRawValue(employee, YEAR, 'commute.oneWayKm')).toBeNull()
    expect(await estimate.getState(employee, YEAR)).toEqual(before)
  }))

  it('rolls back both parts of a combined preview', () => runAsDatabaseUser(employee, async () => {
    const before = await estimate.getState(employee, YEAR)
    const result = await app.get(AdvisorEffectPreviewer).previewTogether(employee, YEAR, [
      { screen: 'interview', instance: null, values: [['spenden', 'Ja'], ['spenden-betrag', '1000']] },
      { screen: 'commute', instance: null, values: [['oneWayKm', '38'], ['transport', 'pkw'], ['travelDays', '210']] },
    ])
    expect(result.kind).toBe('computed')
    if (result.kind === 'computed') expect(result.to).toBeGreaterThan(100)
    for (const key of ['interview.spenden-betrag', 'commute.oneWayKm', 'commute.transport', 'commute.travelDays'] as const) {
      expect(await confirmation.readRawValue(employee, YEAR, key)).toBeNull()
    }
    expect(await estimate.getState(employee, YEAR)).toEqual(before)
  }))

  it('puts a donation in euros and stores nothing', () => runAsDatabaseUser(employee, async () => {
    const preview = advisor.previewEffectFor(employee, YEAR)!
    const before = await estimate.getState(employee, YEAR)

    const effect = await preview({ screen: 'interview', instance: null, values: [['spenden', 'Ja'], ['spenden-betrag', '1000']] })

    expect(effect.kind).toBe('computed')
    if (effect.kind !== 'computed') return
    expect(effect.deltaEur).toBeGreaterThan(100)
    expect(effect.afterRefundEur - effect.beforeRefundEur).toBe(effect.deltaEur)
    // Nothing of the preview is left: no answer, no marking, the same estimate as before.
    expect(await confirmation.readRawValue(employee, YEAR, 'interview.spenden-betrag')).toBeNull()
    expect(await confirmation.readRawValue(employee, YEAR, 'interview.spenden')).toBeNull()
    expect(await estimate.getState(employee, YEAR)).toEqual(before)
  }))

  it.each(combinations)('matches a saved return for $mode, course=$course', ({ mode, course, id }) =>
    runAsDatabaseUser(id, async () => {
      await write(id, 'interview.job', 'Angestellt')
      await write(id, 'interview.familienstand', 'Ledig')
      await write(id, 'lstb.bruttoarbeitslohn', '62000')
      await write(id, 'lstb.lohnsteuer', '11800')
      await write(id, 'lstb.sozialversicherung', '11400')
      await write(id, 'commute.transport', 'pkw')
      await write(id, 'commute.travelDays', '160')
      await write(id, 'commute.oneWayKm', '1')
      const before = await estimate.getState(id, YEAR)
      const route: [string, string][] = []
      if (mode !== 'home') route.push(['oneWayKm', '38'])
      if (mode !== 'commute') route.push(['homeOfficeDays', '50'], ['claimHomeOffice', 'true'], ['otherWorkplaceAvailable', 'true'])
      const targets: Parameters<AdvisorEffectPreviewer['previewTogether']>[2][number][] = [
        { screen: 'commute', instance: null, values: route },
      ]
      if (course) targets.push({ screen: 'interview', instance: null, values: [['fortbildung', 'Ja'], ['fortbildung-kosten', '595']] })
      const effect = await app.get(AdvisorEffectPreviewer).previewTogether(id, YEAR, targets)
      expect(await estimate.getState(id, YEAR)).toEqual(before)
      for (const { screen, values } of targets) {
        for (const [field, value] of values) await write(id, screen + '.' + field, String(value))
      }
      const after = await estimate.getState(id, YEAR)
      if (before.kind !== 'spanne' || after.kind !== 'spanne') throw new Error('Expected two estimates')
      const changes = [after.result.from - before.result.from, after.result.to - before.result.to]
      expect(effect).toEqual({ kind: 'computed', from: Math.min(...changes), to: Math.max(...changes) })
    }))

  it('agrees with what the estimate says once the draft is really applied', () => runAsDatabaseUser(employee, async () => {
    const preview = advisor.previewEffectFor(employee, YEAR)!
    const effect = await preview({ screen: 'commute', instance: null, values: [['oneWayKm', '38'], ['transport', 'pkw'], ['travelDays', '210']] })
    expect(effect.kind).toBe('computed')

    await write(employee, 'commute.oneWayKm', '38')
    await write(employee, 'commute.transport', 'pkw')
    await write(employee, 'commute.travelDays', '210')
    const applied = await estimate.getState(employee, YEAR)
    expect(applied.kind).toBe('spanne')
    if (effect.kind !== 'computed' || applied.kind !== 'spanne') return
    expect(Math.round((applied.result.from + applied.result.to) / 200)).toBe(effect.afterRefundEur)
  }))

  it('separates invalid travel totals from unavailable estimates without changing the saved route', () => runAsDatabaseUser(blank, async () => {
    await write(blank, 'commute.travelDays', '210')
    const preview = advisor.previewEffectFor(blank, YEAR)!
    const days = (count: string) => preview({ screen: 'commute', instance: null, values: [['homeOfficeDays', count]] })
    const before = await confirmation.readRawValue(blank, YEAR, 'commute.homeOfficeDays')
    expect(await days('120')).toMatchObject({ kind: 'conflict', hint: expect.stringContaining('Fahrtage') })
    expect((await days('12')).kind).not.toBe('conflict')
    expect(await confirmation.readRawValue(blank, YEAR, 'commute.homeOfficeDays')).toBe(before)
    expect(await confirmation.readRawValue(blank, YEAR, 'commute.travelDays')).toBe('210')
  }))

  it('previews a rental object by its stored record', () => runAsDatabaseUser(employee, async () => {
    const rental = await app.get<RentalRepository>(RENTAL_REPOSITORY).create(employee, YEAR)
    const preview = advisor.previewEffectFor(employee, YEAR)!
    const effect = await preview({ screen: 'vermietung', instance: rental.id, values: [['mieteinnahmen', '9600']] })
    expect(['computed', 'not-computable']).toContain(effect.kind)
    expect(await confirmation.readRawValue(employee, YEAR, `vermietung:${rental.id}.mieteinnahmen`)).toBeNull()
  }))

  it('names no figure while the return cannot be estimated yet', () => runAsDatabaseUser(blank, async () => {
    const preview = advisor.previewEffectFor(blank, YEAR)!
    const effect = await preview({ screen: 'interview', instance: null, values: [['spenden', 'Ja'], ['spenden-betrag', '1000']] })
    expect(effect).toMatchObject({ kind: 'not-computable' })
    expect(await confirmation.readRawValue(blank, YEAR, 'interview.spenden-betrag')).toBeNull()
  }))

  it('refuses to guess when the draft itself cannot be written', () => runAsDatabaseUser(employee, async () => {
    const preview = advisor.previewEffectFor(employee, YEAR)!
    const effect = await preview({ screen: 'interview', instance: null, values: [['spenden-betrag', 'viel']] })
    expect(effect).toMatchObject({ kind: 'not-computable' })
  }))
})
