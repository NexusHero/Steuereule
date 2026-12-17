import { describe, expect, it } from 'vitest'
import type { AdvisorStreamEvent, AdvisorMessageMeta } from '@steuereule/core'
import { AIMessageChunk } from '@langchain/core/messages'
import { LangGraphAdvisorEngine } from '../src/ki/langgraph-advisor.engine.js'
import { runtime, ScriptedModel } from './fakes/scripted-model.js'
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

describe('the saved commute controls the estimate and printout', () => {
  it.each([null, '15'])('writes the first distance to the real commute, even with a former answer of %s', async previous => {
    const { service, commuteRepo, interviewRepo } = buildAdvisorTestKit()
    if (previous) await interviewRepo.write({ userId: a, taxYear: year, questionId: 'weg', value: previous, openItems: 0 })
    const action = actionOf(await collect(service.streamMessage(a, year, { message: 'Mein Arbeitsweg beträgt 24 km' })))
    expect(action).toMatchObject({ screen: 'commute', field: 'oneWayKm', newValue: '24', expectedPreviousValue: null })
    await service.applyAction(a, year, action!.actionId)
    const saved = await commuteRepo.findForUserAndYear(a, year)
    expect(saved?.oneWayKm).toBe(24)
    expect(saved?.travelDays ?? null).toBeNull()
    expect(saved?.transport).toBeNull()
    expect((await interviewRepo.findAllForUserAndYear(a, year)).find(r => r.questionId === 'weg')?.value ?? null).toBe(previous)
  })

  it('updates and undoes the distance on the existing route without touching the old interview', async () => {
    const { service, commuteRepo, interviewRepo } = buildAdvisorTestKit()
    await interviewRepo.write({ userId: a, taxYear: year, questionId: 'weg', value: '11', openItems: 0 })
    await commuteRepo.save(a, year, { ...route(15), travelDays: 100, transport: 'pkw' })
    const action = actionOf(await collect(service.streamMessage(a, year, { message: 'Seit 1.1.2025 120 km Arbeitsweg' })))
    expect(action).toMatchObject({ screen: 'commute', field: 'oneWayKm', newValue: '120', expectedPreviousValue: '15' })
    await service.applyAction(a, year, action!.actionId)
    expect(await commuteRepo.findForUserAndYear(a, year)).toMatchObject({ oneWayKm: 120, travelDays: 100 })
    await service.undoAction(a, year, action!.actionId)
    expect(await commuteRepo.findForUserAndYear(a, year)).toMatchObject({ oneWayKm: 15, travelDays: 100 })
    expect((await interviewRepo.findAllForUserAndYear(a, year)).find(r => r.questionId === 'weg')?.value).toBe('11')
  })

  it('does not silently choose the first of two workplaces', async () => {
    const { service, commuteRepo } = buildAdvisorTestKit()
    await commuteRepo.save(a, year, { ...route(15), secondOneWayKm: 50, periodTo: '30.06.2025', secondFrom: '01.07.2025' })
    const answer = await service.sendMessage(a, year, { message: 'Mein Arbeitsweg ist 24 km' })
    expect(answer.assistantMessage.meta?.action).toBeUndefined()
    expect(answer.assistantMessage.content).toContain('zwei Arbeitswege')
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

describe('the model context contains no contact digits or fragments', () => {
  it('separates a phone expense from a phone number after a month in the actual model input', async () => {
    const model = new ScriptedModel([new AIMessageChunk({ content: 'Verstanden.' })])
    const { service } = buildAdvisorTestKit(new LangGraphAdvisorEngine(runtime, () => model))
    const message = 'Handy 2025 120 € beruflich genutzt, Telefon 2025 600 CHF. Neue Nummer ab 01/2025 0151 12345678'
    await collect(service.streamMessage(a, year, { message }))
    expect(model.seen.join(' ')).toContain('Handy 2025 120 € beruflich genutzt, Telefon 2025 600 CHF. Neue Nummer ab 01/2025 [KONTAKT-GESCHÜTZT]')
    expect(model.seen.join(' ')).not.toContain('12345678')
  })

  it('passes adjacent payslip months and a stated zero to the model without contact digits', async () => {
    const model = new ScriptedModel([new AIMessageChunk({ content: 'Verstanden.' })])
    const { service } = buildAdvisorTestKit(new LangGraphAdvisorEngine(runtime, () => model))
    const statement = 'Monate 01/2025 02/2025 03/2025. Seit 03/2025 0 Tage Homeoffice. Lohn 01/2025 0 €.'
    await collect(service.streamMessage(a, year, { message: statement + ' Tel 0151 12345678' }))
    expect(model.seen.join(' ')).toContain(statement + ' Tel [KONTAKT-GESCHÜTZT]')
  })

  it('retains the payslip month and amount while removing the entire contact and tax number', async () => {
    const model = new ScriptedModel([new AIMessageChunk({ content: 'Verstanden.' })])
    const { service } = buildAdvisorTestKit(new LangGraphAdvisorEngine(runtime, () => model))
    const message = 'Lohn 09/2025: 4.200 €, Tel 7621 123456, Steuernummer 22/815/0815/4.'
    await collect(service.streamMessage(a, year, { message }))
    expect(model.seen.join(' ')).toContain('Lohn 09/2025: 4.200 €, Tel [KONTAKT-GESCHÜTZT], Steuernummer [STEUERNR-GESCHÜTZT].')
  })

  it.each([
    ['Steuernummer', '93815/08152'], ['Steuernummer', '29 815 08158'],
    ['Steuernummer', '2181508150'], ['StNr', '2893081508152'],
    ['St.-Nr.', '2181508150'], ['Steuer-Nr.:', '01234567890'],
    ['StNr.', '123 456 12345'], ['Steuernummer', '12 / 345 / 67890'],
  ])('keeps %s %s out of the model input', async (label, value) => {
    const model = new ScriptedModel([new AIMessageChunk({ content: 'Verstanden.' })])
    const { service } = buildAdvisorTestKit(new LangGraphAdvisorEngine(runtime, () => model))
    await collect(service.streamMessage(a, year, { message: label + ' ' + value + ', Spende 125,39 €.' }))
    expect(model.seen.join(' ')).toContain(label + ' [STEUERNR-GESCHÜTZT], Spende 125,39 €.')
    expect(model.seen.join(' ')).not.toContain(value)
  })

  it.each([['Tel.', '(07621) 123456'], ['Fax:', '07621 / 12 34 56']])('masks the complete %s number from a signature', async (label, phone) => {
    const model = new ScriptedModel([new AIMessageChunk({ content: 'Verstanden.' })])
    const { service } = buildAdvisorTestKit(new LangGraphAdvisorEngine(runtime, () => model))
    await collect(service.streamMessage(a, year, { message: label + ' ' + phone + ', Spende 125,39 €.' }))
    expect(model.seen.join(' ')).toContain(label + ' [KONTAKT-GESCHÜTZT], Spende 125,39 €.')
  })

  it('keeps the person, currency and smallest units on four wage lines and childcare while removing the identifiers', async () => {
    const model = new ScriptedModel([new AIMessageChunk({ content: 'Verstanden.' })])
    const { service } = buildAdvisorTestKit(new LangGraphAdvisorEngine(runtime, () => model))
    const identifiers = ['07621 12 34 56', '12 034 567 891', '09/123/45678', 'DE89 3704 0044 0532 0130 00']
    const lines = [
      'Person A Bruttoarbeitslohn 52.000,01 EUR, Lohnsteuer 9.810,39 EUR',
      'Person A Lohnausweis Bruttolohn 85’000.01 CHF, Quellensteuer 3’500.01 CHF',
      'Person B Lohnsteuerbescheinigung Bruttolohn 35.210,07 EUR, Lohnsteuer 2.101,23 EUR',
      'Person B Lohnausweis Brutto 104 800.15 CHF, AHV 5 400.84 CHF, Netto 92 000.09 CHF',
      'Kinderbetreuung 2.337,29 EUR',
    ]
    const header = 'Telefon ' + identifiers[0] + ', Steuer-ID ' + identifiers[1] + ', Steuernummer ' + identifiers[2] + ', IBAN ' + identifiers[3] + '.'
    const message = [header, ...lines].join('\n')
    await collect(service.streamMessage(a, year, { message }))
    const context = model.seen.join(' ')
    expect(context).toContain('Telefon [KONTAKT-GESCHÜTZT], Steuer-ID [STEUER-ID-GESCHÜTZT], Steuernummer [STEUERNR-GESCHÜTZT], IBAN [IBAN-GESCHÜTZT].')
    for (const identifier of identifiers) expect(context).not.toContain(identifier)
    for (const line of lines) expect(context).toContain(line)
  })

  it.each([
    '(07621) 123456', '07621 / 12 34 56', '(0761) 12 34 56', '(030) 1234567',
    '07621 / 123456', '0151 / 123 456 78', '+49 (0) 7621 / 123456', '(030) 123-45-67',
    '+41 (0)61 123 45 67', '0041 61 123 45 67', '(07621) 123 45 67 89', '(030) 12345',
    '+49 170 123 456 78', '+49 (0)7621 123456', '07621 12 34 56', '0 7621 123456', '+43 1 2345678',
    '0049 7621 123456', '+41 61 123 45 67', '07621 123456', '0151-12345678', '0171/1234567',
  ])('keeps the expense but removes %s', async phone => {
    const model = new ScriptedModel([new AIMessageChunk({ content: 'Verstanden.' })])
    const { service } = buildAdvisorTestKit(new LangGraphAdvisorEngine(runtime, () => model))
    const message = 'Mein Kontakt: ' + phone + '. Spende am 1.12.2025 250 €.'
    await collect(service.streamMessage(a, year, { message }))
    expect(model.seen.join(' ')).toContain('Mein Kontakt: [KONTAKT-GESCHÜTZT]. Spende am 1.12.2025 250 €.')
  })
})
