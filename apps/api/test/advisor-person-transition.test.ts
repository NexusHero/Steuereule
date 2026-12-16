import { describe, expect, it } from 'vitest'
import type { AdvisorStreamEvent, AdvisorMessageMeta } from '@steuereule/core'
import { buildAdvisorTestKit, collect } from './fakes/advisor-test-kit.js'

const year = 2025
const a = 'local-a'
const b = 'local-b'
const stepUp = async (): Promise<void> => {}
const route = (oneWayKm: number) => ({ workdays: [1, 2, 3, 4, 5] as const, vacationDays: 0, sickDays: 0, homeOfficeDays: 0, oneWayKm, transport: null, workplace: null })
const actionOf = (events: readonly AdvisorStreamEvent[]) => {
  const end = events.find(e => e.event === 'done')
  if (!end) throw Error('missing response')
  return (end.data as { assistantMessage: { meta: AdvisorMessageMeta } }).assistantMessage.meta.action
}

describe('Re-evaluate the person, year and draft baseline at confirmation', () => {
  it.each(['pending', 'separate', 'single', 'changed'] as const)('protects the original and new owner when %s', async state => {
    const { service, linkRepo, linkService, commuteRepo } = buildAdvisorTestKit()
    const turn = async () => actionOf(await collect(service.streamMessage(a, year, { message: 'Person B fährt 24 km zur Arbeit.' })))
    const put = (user: string, km: number) => commuteRepo.save(user, year, route(km))
    const get = async (user: string) => (await commuteRepo.findForUserAndYear(user, year))?.oneWayKm
    await put(a, 12)
    await put(b, 61)
    const invitation = await linkService.set(a, year, { filingType: 'zusammen' }, new Date(), stepUp)
    expect(invitation.invitationCode).toBeTruthy()
    expect(await turn()).toBeUndefined()
    await linkService.updatePersonB(a, year, { firstName: 'Testperson', lastName: 'Berta' })
    const shadow = await linkService.dataUser(a, year, 'B')
    const action = await turn()
    expect(action).toMatchObject({ person: 'B', field: 'oneWayKm', newValue: '24' })
    const apply = (y: number) => service.applyAction(a, y, action!.actionId)
    await expect(apply(2024)).rejects.toMatchObject({ code: 'ADVISOR_ACTION_NOT_FOUND' })
    if (state === 'changed') await put(shadow, 53)
    if (state === 'single') await linkService.set(a, year, { filingType: 'einzel' }, new Date(), stepUp)
    if (state === 'pending' || state === 'separate') {
      await linkRepo.upsert(a, year, { personBUserId: b, filingType: 'zusammen', personBConsentedAt: state === 'pending' ? null : new Date() })
    }
    const code = { changed: 'ADVISOR_ACTION_STALE_CONFLICT', single: 'NO_ACTIVE_ZUSAMMENVERANLAGUNG', pending: 'PERSON_B_OWNS_DATA', separate: 'PERSON_B_OWNS_DATA' }[state]
    await expect(apply(year)).rejects.toMatchObject({ code })
    if (state !== 'changed') expect(await turn()).toBeUndefined()
    expect(await get(a)).toBe(12)
    expect(await get(b)).toBe(61)
    expect(await get(shadow)).toBe(state === 'changed' ? 53 : undefined)
  })
})

describe('the typed chat amount arrives at the repository in its own minor unit', () => {
  it.each([
    ['Spende am 1.12.2025 250 €', 'spenden-betrag', 25000],
    ['Ich habe 1.250 € gespendet', 'spenden-betrag', 125000],
    ['Umzug 2.400 €', 'umzug-kosten', 240000],
    ['Kurs 1.200 €, erstattet 1.000 € steuerfrei', 'fortbildung-kosten', 20000],
    ['Krankenkasse 4.200 CHF', 'krankenkasseChf', 420000],
    ['KVG 1.234,01 CHF', 'krankenkasseChf', 123401],
  ] as const)('saves %s after confirmation', async (message, field, units) => {
    const { service, chRepo, interviewRepo } = buildAdvisorTestKit()
    const draft = actionOf(await collect(service.streamMessage(a, year, { message })))
    expect(draft?.field).toBe(field)
    await service.applyAction(a, year, draft!.actionId)
    if (field === 'krankenkasseChf') {
      expect((await chRepo.findForUserAndYear(a, year))?.krankenkasseChf).toBe(units)
    } else {
      const row = (await interviewRepo.findAllForUserAndYear(a, year)).find(r => r.questionId === field)
      expect(row?.value).toBe(units)
    }
  })
})
