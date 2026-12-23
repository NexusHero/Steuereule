import { readMeta } from '../src/common/draft-money.js'
import { asCents } from '@steuereule/core'
import type { AdvisorEnginePort } from '@steuereule/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildAdvisorTestKit, type AdvisorTestFacade, type AdvisorTestKit } from './fakes/advisor-test-kit.js'
import { DEFAULT_AI_TURN_LIMITS } from '../src/llm/ai-runtime-config.service.js'
import type { TransactionRunner } from '../src/common/transaction-runner.js'
import { InMemoryAdvisorRepository } from '../src/advisor/advisor.repository.js'
import { ConfirmationService } from '../src/confirmation/confirmation.service.js'
import { historySources } from '../src/advisor/advisor-shared.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeChSalaryCertificateRepository } from './fakes/fake-ch-salary-certificate.repository.js'
import { FakeChildRepository } from './fakes/fake-child.repository.js'
import { FakeCommuteRepository } from './fakes/fake-commute.repository.js'
import { FakeInterviewAnswerRepository } from './fakes/fake-interview-answer.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'
import { FakeMarkingRepository } from './fakes/fake-marking.repository.js'
import { FakeProfileRepository } from './fakes/fake-profile.repository.js'

const USER = 'user-advisor-1'
const YEAR = 2025

describe('AdvisorService (In-App Steuerberater Agent "Deine Eule")', () => {
  let advisorRepo: InMemoryAdvisorRepository
  let interviewRepo: FakeInterviewAnswerRepository
  let lstbRepo: FakeLstbRepository
  let chRepo: FakeChSalaryCertificateRepository
  let childRepo: FakeChildRepository
  let profileRepo: FakeProfileRepository
  let commuteRepo: FakeCommuteRepository
  let markingRepo: FakeMarkingRepository
  let auditRepo: FakeAuditRepository
  let confirmationService: ConfirmationService
  let advisorService: AdvisorTestFacade
  let kit: AdvisorTestKit

  beforeEach(async () => {
    kit = buildAdvisorTestKit()
    ;({ advisorRepo, interviewRepo, lstbRepo, chRepo, childRepo, profileRepo, commuteRepo, markingRepo, auditRepo, confirmationService } = kit)
    advisorService = kit.service

    // Seed baseline profile & LStB
    await profileRepo.upsert(USER, {
      firstName: 'Markus',
      lastName: 'Brenner',
      steuerId: '12345678901',
      steuernummer: '09/123/45678',
    })
    await childRepo.create(USER, YEAR, {
      firstName: 'Mila',
      lastName: 'Brenner',
      geburtsdatum: '2019-05-12',
    })
    await lstbRepo.setField(USER, YEAR, 'bruttoarbeitslohn', asCents(6500000))
    await lstbRepo.setField(USER, YEAR, 'lohnsteuer', asCents(1250000))
    await lstbRepo.setField(USER, YEAR, 'sozialversicherung', asCents(1200000))
    await interviewRepo.write({ userId: USER, taxYear: YEAR - 1, questionId: 'spenden-betrag', value: asCents(20000), openItems: 0 })
  })

  it('applies a draft with several fields to a commute record that does not exist yet (#476)', async () => {
    // Found against the real model: the first field created the record with its defaults (Mon–Fri),
    // and the next field of the same draft was then refused as "changed in the meantime".
    await advisorRepo.createMessage({
      userId: USER,
      taxYear: YEAR,
      role: 'assistant',
      content: 'Entwurf.',
      meta: readMeta({
        action: {
          actionId: 'act-commute-new', status: 'pending', screen: 'commute', field: 'oneWayKm', instance: null,
          companionFields: { transport: 'pkw', workdays: '1,2,3,4,5' },
          companionExpectedValues: { transport: null, workdays: null },
          label: 'Arbeitsweg', previousValue: null, expectedPreviousValue: null, newValue: '38',
          beforeRefundEur: 0, afterRefundEur: 600, deltaEur: 600, reason: 'r', sourceId: 'estg-9-1',
        },
      }),
    })

    const applied = await advisorService.applyAction(USER, YEAR, 'act-commute-new')
    expect(applied.action.status).toBe('applied')
    expect(await commuteRepo.findForUserAndYear(USER, YEAR)).toMatchObject({ oneWayKm: 38, transport: 'pkw', workdays: [1, 2, 3, 4, 5] })

    // Undo takes the values back again.
    const undone = await advisorService.undoAction(USER, YEAR, 'act-commute-new')
    expect(undone.action.status).toBe('undone')
    expect((await commuteRepo.findForUserAndYear(USER, YEAR))?.oneWayKm ?? null).toBeNull()
  })

  it('still refuses a draft whose field someone changed after it was made', async () => {
    await commuteRepo.save(USER, YEAR, { workdays: [1, 2, 3, 4, 5], vacationDays: 0, sickDays: 0, homeOfficeDays: 0, oneWayKm: 20, transport: 'pkw', workplace: null })
    await advisorRepo.createMessage({
      userId: USER,
      taxYear: YEAR,
      role: 'assistant',
      content: 'Entwurf.',
      meta: readMeta({
        action: {
          actionId: 'act-commute-stale', status: 'pending', screen: 'commute', field: 'oneWayKm', instance: null,
          label: 'Arbeitsweg', previousValue: '12', expectedPreviousValue: '12', newValue: '38',
          beforeRefundEur: 0, afterRefundEur: 600, deltaEur: 600, reason: 'r', sourceId: 'estg-9-1',
        },
      }),
    })
    await expect(advisorService.applyAction(USER, YEAR, 'act-commute-stale')).rejects.toMatchObject({ code: 'ADVISOR_ACTION_STALE_CONFLICT' })
    expect((await commuteRepo.findForUserAndYear(USER, YEAR))?.oneWayKm).toBe(20)
  })

  describe('the value check on the write itself (ADR-0066)', () => {
    const storedDraft = (actionId: string, field: string, newValue: string) =>
      advisorRepo.createMessage({
        userId: USER,
        taxYear: YEAR,
        role: 'assistant',
        content: 'Entwurf.',
        meta: readMeta({
          action: {
            actionId, status: 'pending', screen: 'lstb', field, instance: null, label: 'Lohn',
            previousValue: '65000', expectedPreviousValue: '65000', newValue,
            beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0, reason: 'r', sourceId: 'estg-9-1',
          },
        }),
      })

    it('stores the tidied value of a draft that was made in a looser form', async () => {
      await storedDraft('act-loose', 'bruttoarbeitslohn', '70.000 €')
      const applied = await advisorService.applyAction(USER, YEAR, 'act-loose')
      expect(applied.action.status).toBe('applied')
      expect((await lstbRepo.findForUserAndYear(USER, YEAR))?.bruttoarbeitslohn).toBe(7000000)
    })

    it('refuses a stored draft whose value the field cannot hold, and writes nothing', async () => {
      expect(() => storedDraft('act-invalid-text', 'bruttoarbeitslohn', 'xyz-unsinn')).toThrow('Invalid monetary value')
      await storedDraft('act-nonsense', 'bruttoarbeitslohn', '-1')
      await expect(advisorService.applyAction(USER, YEAR, 'act-nonsense')).rejects.toMatchObject({ code: 'FIELD_VALUE_INVALID' })
      expect((await lstbRepo.findForUserAndYear(USER, YEAR))?.bruttoarbeitslohn).toBe(6500000)
    })
  })

  it('keeps only validated interview choices in the year-specific context of a mixed couple', async () => {
    const choices = { job: 'Angestellt', ausland: 'Ja, in die Schweiz', 'de-job': 'Auch in Deutschland', 'partner-job': 'Nicht berufstätig', einkuenfte: 'Beides', spenden: 'Ja' }
    for (const [questionId, value] of Object.entries({ ...choices, 'partner-ausland': 'untrusted text', partner: 'Ja', 'spenden-betrag': '180' })) {
      await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId, value, openItems: 0 })
    }
    const digest = await advisorService.buildCaseDigest(USER, YEAR)
    expect(digest.interviewChoices).toEqual(choices)
    expect(JSON.stringify(digest)).not.toContain('untrusted text')
  })

  it('carries stated training costs into the CaseDigest, and none while the question is unanswered (#476)', async () => {
    expect((await advisorService.buildCaseDigest(USER, YEAR)).catalogExpenses.trainingCostsEur).toBeNull()
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'fortbildung', value: 'Ja', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'fortbildung-kosten', value: '850', openItems: 0 })
    const digest = await advisorService.buildCaseDigest(USER, YEAR)
    expect(digest.catalogExpenses).toMatchObject({ hasTraining: true, trainingCostsEur: 850 })
  })

  it('reads the saved commute with the estimate calendar, explicit days and the non-car cap', async () => {
    const route = { workdays: [1, 2, 3, 4, 5] as const, vacationDays: 30, sickDays: 5, homeOfficeDays: 80,
      publicHolidays: 9, publicHolidayRegion: 'BE', oneWayKm: 30, workplace: 'Berlin', transport: null }
    const saved = async () => (await advisorService.buildCaseDigest(USER, YEAR)).commuteAndWorkdays.savedAllowance
    await commuteRepo.save(USER, YEAR, route)
    expect(await saved()).toBeUndefined()
    await commuteRepo.save(USER, YEAR, { ...route, transport: 'pkw' })
    expect(await saved()).toEqual({ commuteDays: 137, commuteCents: 134300, homeOfficeCents: 48000 })
    await commuteRepo.save(USER, YEAR, { ...route, oneWayKm: 160, travelDays: 125, transport: 'oepnv' })
    expect(await saved()).toEqual({ commuteDays: 125, commuteCents: 450000, homeOfficeCents: 48000 })
  })

  it('tells the owl which yes/no gates are answered and with what, and the stored means of transport', async () => {
    expect((await advisorService.buildCaseDigest(USER, YEAR)).answeredGates).toEqual({})
    expect((await advisorService.buildCaseDigest(USER, YEAR)).commuteAndWorkdays.meansOfTransport).toEqual({ transport: null, secondTransport: null })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'haushalt-gate', value: 'Ja', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'gesundheit-gate', value: 'Nein', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'haushalt-handwerker-betrag', value: '900', openItems: 0 })
    await commuteRepo.save(USER, YEAR, { workdays: [1, 2, 3, 4, 5], vacationDays: 0, sickDays: 0, homeOfficeDays: 0, oneWayKm: 20, transport: 'pkw', workplace: null })
    const digest = await advisorService.buildCaseDigest(USER, YEAR)
    expect(digest.answeredGates).toEqual({ 'haushalt-gate': 'Ja', 'gesundheit-gate': 'Nein' })
    expect(digest.commuteAndWorkdays.meansOfTransport).toEqual({ transport: 'pkw', secondTransport: null })
  })

  it('builds a 100% PII-free CaseDigest and scrubs user free-text names, Steuer-IDs, and IBANs', async () => {
    const digest = await advisorService.buildCaseDigest(USER, YEAR)
    const serialized = JSON.stringify(digest)
    expect(serialized).not.toContain('Markus')
    expect(serialized).not.toContain('Brenner')
    expect(serialized).not.toContain('Mila')
    expect(serialized).not.toContain('12345678901')
    expect(digest.childrenCount).toBe(1)

    const res = await advisorService.sendMessage(USER, YEAR, {
      message:
        'Ich bin Markus Brenner (Kind Mila, Steuer-ID 12 345 678 901, IBAN DE89 3704 0044 0532 0130 00) und möchte 250 € Spenden eintragen.',
    })
    // The user's own message is kept and shown as written (real-data run: „[MANDANT]“ in the user's text after
    // the consent); only what goes to the model is masked, on every read of the history.
    expect(res.userMessage.content).toBe('Ich bin Markus Brenner (Kind Mila, Steuer-ID 12 345 678 901, IBAN DE89 3704 0044 0532 0130 00) und möchte 250 € Spenden eintragen.')
    const [forModel] = historySources([{ ...res.userMessage, meta: null, status: 'done' } as never], ['Markus', 'Brenner', 'Mila'])
    expect(forModel!.content).not.toContain('Markus')
    expect(forModel!.content).not.toContain('Mila')
    expect(forModel!.content).not.toContain('12 345 678 901')
    expect(forModel!.content).not.toContain('DE89 3704')
    expect(forModel!.content).toContain('[MANDANT]')
    expect(forModel!.content).toContain('[STEUER-ID-GESCHÜTZT]')
    expect(forModel!.content).toContain('[IBAN-GESCHÜTZT]')
  })

  it('enforces Zero-Write during chat, applies action with confirmed=true on 1-click Apply, and restores previousValue on 1-click Undo', async () => {
    // Seed an existing donation value of 100 €
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden', value: 'Ja', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden-betrag', value: asCents(10000), openItems: 0 })

    // 1. Chat turn proposes 300 € Spenden — Zero-Write check!
    const chatRes = await advisorService.sendMessage(USER, YEAR, {
      message: 'Bitte 300 € Spenden eintragen',
    })
    const action = chatRes.assistantMessage.meta?.action
    expect(action).toBeDefined()
    expect(action?.status).toBe('pending')
    expect(action?.newValue).toBe(30000)
    expect(action?.deltaEur).toBeGreaterThan(0)

    // Verify Zero-Write: DB still holds '100' before user clicks "✓ Jetzt übernehmen"
    const beforeApplyRows = await interviewRepo.findAllForUserAndYear(USER, YEAR)
    expect(beforeApplyRows.find((r) => r.questionId === 'spenden-betrag')?.value).toBe(10000)

    // 2. User clicks "✓ Jetzt übernehmen" (1-click Apply)
    const applyRes = await advisorService.applyAction(USER, YEAR, action!.actionId)
    expect(applyRes.action.status).toBe('applied')
    expect(applyRes.action.previousValue).toBe(10000)

    const afterApplyRows = await interviewRepo.findAllForUserAndYear(USER, YEAR)
    expect(afterApplyRows.find((r) => r.questionId === 'spenden-betrag')?.value).toBe(30000)

    // Verify Provenance is recorded as Assistent: SteuerEule AND already confirmed (no double confirmation!)
    expect(await confirmationService.missing(USER, YEAR)).toEqual([])
    const savedMarking = markingRepo.all().find((m) => m.key === 'interview.spenden-betrag')
    expect(savedMarking).toMatchObject({
      provenance: { kind: 'assistent', name: 'SteuerEule' },
      confirmed: true,
    })

    // 3. User clicks "↩ Rückgängig machen" (1-click Undo)
    const undoRes = await advisorService.undoAction(USER, YEAR, action!.actionId)
    expect(undoRes.action.status).toBe('undone')

    const afterUndoRows = await interviewRepo.findAllForUserAndYear(USER, YEAR)
    expect(afterUndoRows.find((r) => r.questionId === 'spenden-betrag')?.value).toBe(10000)
    expect(markingRepo.all().find((m) => m.key === 'interview.spenden-betrag')).toBeUndefined()
  })

  describe('turbo mode', () => {
    beforeEach(async () => {
      await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden', value: 'Ja', openItems: 0 })
      await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden-betrag', value: asCents(10000), openItems: 0 })
    })

    it('applies the drafts of the answer without a click, marks the answer and can be undone', async () => {
      const res = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen', turbo: true })
      const action = res.assistantMessage.meta?.action
      expect(action?.status).toBe('applied')
      expect(action?.previousValue).toBe(10000)
      expect(res.assistantMessage.meta?.turbo).toBe(true)
      const rows = await interviewRepo.findAllForUserAndYear(USER, YEAR)
      expect(rows.find((r) => r.questionId === 'spenden-betrag')?.value).toBe(30000)
      expect(markingRepo.all().find((m) => m.key === 'interview.spenden-betrag')).toMatchObject({ provenance: { kind: 'assistent', name: 'SteuerEule' } })

      const undone = await advisorService.undoAction(USER, YEAR, action!.actionId)
      expect(undone.action.status).toBe('undone')
      const after = await interviewRepo.findAllForUserAndYear(USER, YEAR)
      expect(after.find((r) => r.questionId === 'spenden-betrag')?.value).toBe(10000)
    })

    it('stays Zero-Write when turbo is off or not asked for', async () => {
      const off = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen', turbo: false })
      expect(off.assistantMessage.meta?.action?.status).toBe('pending')
      expect(off.assistantMessage.meta?.turbo).toBeUndefined()
      const none = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 400 € Spenden eintragen' })
      expect(none.assistantMessage.meta?.action?.status).toBe('pending')
      const rows = await interviewRepo.findAllForUserAndYear(USER, YEAR)
      expect(rows.find((r) => r.questionId === 'spenden-betrag')?.value).toBe(10000)
    })
  })

  it('drafts exactly the stated home-office days on the commute mask, and applies them there (K1)', async () => {
    const chatRes = await advisorService.sendMessage(USER, YEAR, { message: 'Ich war 2025 an 80 Tagen im Homeoffice.' })
    const meta = chatRes.assistantMessage.meta
    expect(meta?.twoPaths).toBeUndefined()
    expect(meta?.action).toMatchObject({ screen: 'commute', field: 'homeOfficeDays', newValue: '80' })
    expect(chatRes.assistantMessage.content).toContain('80 Tage × 6 € = 480 € Homeoffice-Pauschale')

    const applyRes = await advisorService.applyAction(USER, YEAR, meta!.action!.actionId)
    expect(applyRes.action.status).toBe('applied')
    expect((await commuteRepo.findForUserAndYear(USER, YEAR))?.homeOfficeDays).toBe(80)
  })

  describe('alternatives exclude each other (K1)', () => {
    const path = (actionId: string, field: string, newValue: string, alternativeGroup?: string) => ({
      actionId,
      status: 'pending' as const,
      screen: 'interview' as const,
      field,
      instance: null,
      ...(alternativeGroup ? { alternativeGroup } : {}),
      label: actionId,
      previousValue: null,
      expectedPreviousValue: null,
      newValue,
      beforeRefundEur: 0,
      afterRefundEur: 0,
      deltaEur: 0,
      reason: '',
      sourceId: 'estg-4-5-6c' as const,
    })
    const seedTwoPaths = (group: string | undefined) =>
      advisorRepo.createMessage({
        userId: USER,
        taxYear: YEAR,
        role: 'assistant',
        content: 'Zwei Wege',
        meta: readMeta({
          twoPaths: {
            title: 'Zwei Wege',
            sourceId: 'estg-4-5-6c',
            safePath: path('two-safe', 'spenden-betrag', '100', group),
            maxPath: { ...path('two-max', 'riester-betrag', '200', group), evidenceHint: 'Nachweis' },
          },
        }),
      })

    it.each([
      ['two-max', 'ADVISOR_BATCH_ALTERNATIVE_CONFLICT'],
      ['two-safe', 'ADVISOR_BATCH_DUPLICATE_ACTION'],
    ])('preview and apply reject the same selection ending in %s without writing', async (actionId, code) => {
      await seedTwoPaths('two')
      const dto = { drafts: [{ actionId: 'two-safe' }, { actionId }] }
      await expect(kit.drafts.previewBatch(USER, YEAR, dto)).rejects.toMatchObject({ code })
      await expect(kit.drafts.applyBatch(USER, YEAR, dto)).rejects.toMatchObject({ code })
      const rows = await interviewRepo.findAllForUserAndYear(USER, YEAR)
      expect(rows.filter(row => ['spenden-betrag', 'riester-betrag'].includes(row.questionId))).toEqual([])
    })

    it('preserves the first status failure when another selection cannot be found', async () => {
      await seedTwoPaths('two')
      await advisorService.applyAction(USER, YEAR, 'two-safe')
      const dto = { drafts: [{ actionId: 'two-safe' }, { actionId: 'unknown' }] }
      await expect(kit.drafts.applyBatch(USER, YEAR, dto)).rejects.toMatchObject({ code: 'ADVISOR_ACTION_ALREADY_APPLIED' })
      await expect(kit.drafts.previewBatch(USER, YEAR, dto)).rejects.toMatchObject({ code: 'ADVISOR_ACTION_ALREADY_APPLIED' })
    })

    it('honours consent withdrawn during the effect preview before the transaction', async () => {
      const [child] = await childRepo.listForUserAndYear(USER, YEAR)
      const action = { ...path('name', 'firstName', 'Nora'), screen: 'kind' as const, instance: child!.id }
      await advisorRepo.createMessage({ userId: USER, taxYear: YEAR, role: 'assistant', content: 'Name', meta: readMeta({ actions: [action] }) })
      await kit.consent.set(USER, true)
      const effects = {
        preview: async () => { await kit.consent.set(USER, false); return [] },
        record: vi.fn(), forget: vi.fn(),
      }
      const { drafts } = kit.rewire({ effects })
      await expect(drafts.applyBatch(USER, YEAR, { drafts: [{ actionId: 'name' }] })).rejects.toMatchObject({ code: 'AI_WRITE_FORBIDDEN' })
      expect(effects.record).not.toHaveBeenCalled()
    })

    it('rejects two drafts targeting the same field on either path', async () => {
      const actions = [path('first', 'spenden-betrag', '100'), path('second', 'spenden-betrag', '200')]
      await advisorRepo.createMessage({ userId: USER, taxYear: YEAR, role: 'assistant', content: 'Ein Feld', meta: readMeta({ actions }) })
      const dto = { drafts: actions.map(({ actionId }) => ({ actionId })) }
      const conflict = { code: 'ADVISOR_BATCH_TARGET_CONFLICT' }
      await expect(kit.drafts.previewBatch(USER, YEAR, dto)).rejects.toMatchObject(conflict)
      await expect(kit.drafts.applyBatch(USER, YEAR, dto)).rejects.toMatchObject(conflict)
    })

    it('checks independent targets without writing and then applies both', async () => {
      const actions = [path('first', 'spenden-betrag', '100'), path('second', 'riester-betrag', '200')]
      await advisorRepo.createMessage({ userId: USER, taxYear: YEAR, role: 'assistant', content: 'Zwei Felder', meta: readMeta({ actions }) })
      const dto = { drafts: actions.map(({ actionId }) => ({ actionId })) }
      const values = async () => (await interviewRepo.findAllForUserAndYear(USER, YEAR)).filter(row => actions.some(a => a.field === row.questionId))
      await kit.drafts.previewBatch(USER, YEAR, dto)
      expect(await values()).toEqual([])
      await kit.drafts.applyBatch(USER, YEAR, dto)
      expect(await values()).toHaveLength(2)
    })

    it('refuses to apply two paths of one comparison together', async () => {
      await seedTwoPaths('two')
      await expect(
        advisorService.applyBatch(USER, YEAR, { drafts: [{ actionId: 'two-safe' }, { actionId: 'two-max' }] }),
      ).rejects.toMatchObject({ code: 'ADVISOR_BATCH_ALTERNATIVE_CONFLICT' })
      const rows = await interviewRepo.findAllForUserAndYear(USER, YEAR)
      expect(rows.find((r) => r.questionId === 'spenden-betrag')).toBeUndefined()
    })

    it.each([['with a group', 'two'], ['stored before groups existed', undefined]])('drops the other path once one is applied (%s)', async (_label, group) => {
      const message = await seedTwoPaths(group)
      await advisorService.applyAction(USER, YEAR, 'two-safe')
      const session = await advisorService.getSession(USER, YEAR)
      const stored = session.messages.find((m) => m.id === message.id)
      expect(stored?.meta?.twoPaths?.safePath.status).toBe('applied')
      expect(stored?.meta?.twoPaths?.maxPath.status).toBe('superseded')
      await advisorService.undoAction(USER, YEAR, 'two-safe')
      const restored = await advisorService.getSession(USER, YEAR)
      expect(restored.messages.find(m => m.id === message.id)?.meta?.twoPaths?.maxPath.status).toBe('pending')
      await advisorService.applyAction(USER, YEAR, 'two-max')
    })
  })

  it('enforces the daily quota of 50 messages per user', async () => {
    for (let i = 0; i < DEFAULT_AI_TURN_LIMITS.dailyMessageLimit; i++) {
      await advisorRepo.createMessage({
        userId: USER,
        taxYear: YEAR,
        role: 'user',
        content: `Msg ${i}`,
        meta: null,
      })
    }

    await expect(
      advisorService.sendMessage(USER, YEAR, { message: 'Noch eine Frage' }),
    ).rejects.toMatchObject({
      code: 'ADVISOR_DAILY_LIMIT_EXCEEDED',
    })
  })

  it.each(['cost-main', 'statement-main', 'cost-first', 'statement-first', 'cost-only'])('keeps the rental statement consistent on apply and undo (%s)', async order => {
    const { id } = await kit.rentalRepo.create(USER, YEAR)
    const key = (field: string) => 'vermietung:' + id + '.' + field
    const put = (field: string, value: string) => confirmationService.writeConfirmedByAdvisor(USER, YEAR, key(field), value)
    const read = (field: string) => confirmationService.readRawValue(USER, YEAR, key(field))
    await put('depreciationAsLastYear', 'false')
    await put('baujahr', '1995')
    await put('anschaffungsdatum', '2024-03-01')
    await put('anschaffungskosten', '140000')
    await put('depreciationStatement', '2800')
    const base = {
      status: 'pending', screen: 'vermietung', instance: id, label: 'Gebäude', beforeRefundEur: 0,
      afterRefundEur: 0, deltaEur: 0, reason: 'Grundlage', sourceId: 'estg-9-1',
    } as const
    const cost = { ...base, field: 'anschaffungskosten', actionId: 'cost', expectedPreviousValue: '140000', previousValue: '140000', newValue: '150000' }
    const amount = { ...base, field: 'depreciationStatement', actionId: 'statement', expectedPreviousValue: '2800', previousValue: '2800', newValue: '3000' }
    const actions = order === 'cost-main' ? [{ ...cost, companionFields: { depreciationStatement: '3000' }, companionExpectedValues: { depreciationStatement: '2800' } }]
      : order === 'statement-main' ? [{ ...amount, companionFields: { anschaffungskosten: '150000' }, companionExpectedValues: { anschaffungskosten: '140000' } }]
        : order === 'cost-first' ? [cost, amount] : order === 'statement-first' ? [amount, cost] : [cost]
    await advisorRepo.createMessage({ userId: USER, taxYear: YEAR, role: 'assistant', content: 'AfA', meta: readMeta({ actions }) })
    const applied = await advisorService.applyBatch(USER, YEAR, { drafts: actions.map(({ actionId }) => ({ actionId })) })
    expect(applied.actions.map(a => a.actionId)).toEqual(actions.map(a => a.actionId))
    expect(await read('anschaffungskosten')).toBe('150000')
    expect(await read('depreciationStatement')).toBe(order === 'cost-only' ? null : '3000')
    if (actions.length === 2) await advisorService.undoAction(USER, YEAR, 'statement')
    await advisorService.undoAction(USER, YEAR, order === 'statement-main' ? 'statement' : 'cost')
    expect(await read('anschaffungskosten')).toBe('140000')
    expect(await read('depreciationStatement')).toBe('2800')
  })

  it('cannot revive a statement for another basis when reversing two changes out of order', async () => {
    const { id } = await kit.rentalRepo.create(USER, YEAR)
    const key = (field: string) => 'vermietung:' + id + '.' + field
    const put = (field: string, value: string) => confirmationService.writeConfirmedByAdvisor(USER, YEAR, key(field), value)
    const read = (field: string) => confirmationService.readRawValue(USER, YEAR, key(field))
    await put('anschaffungskosten', '140000')
    await put('baujahr', '1995')
    await put('depreciationStatement', '2800')
    const base = {
      status: 'pending', screen: 'vermietung', instance: id, label: 'Gebäude', beforeRefundEur: 0,
      afterRefundEur: 0, deltaEur: 0, reason: 'Grundlage', sourceId: 'estg-9-1',
    } as const
    const actions = [
      { ...base, field: 'anschaffungskosten', actionId: 'cost', expectedPreviousValue: '140000', previousValue: '140000', newValue: '150000' },
      { ...base, field: 'baujahr', actionId: 'year', expectedPreviousValue: '1995', previousValue: '1995', newValue: '1996' },
    ]
    await advisorRepo.createMessage({ userId: USER, taxYear: YEAR, role: 'assistant', content: 'AfA', meta: readMeta({ actions }) })
    await advisorService.applyBatch(USER, YEAR, { drafts: actions.map(({ actionId }) => ({ actionId })) })
    await expect(advisorService.undoAction(USER, YEAR, 'cost')).rejects.toMatchObject({ code: 'ADVISOR_ACTION_STALE_CONFLICT' })
    expect(await read('anschaffungskosten')).toBe('150000')
    expect(await read('depreciationStatement')).toBeNull()
    await advisorService.undoAction(USER, YEAR, 'year')
    expect(await read('depreciationStatement')).toBeNull()
    await advisorService.undoAction(USER, YEAR, 'cost')
    expect(await read('anschaffungskosten')).toBe('140000')
    expect(await read('baujahr')).toBe('1995')
    expect(await read('depreciationStatement')).toBe('2800')
  })

  it('limits journal edits to a single booking of the right year, preserving the original reference', async ({ onTestFinished }) => {
    vi.stubEnv('SELBSTSTAENDIGE_ENABLED', 'true')
    onTestFinished(() => { vi.unstubAllEnvs() })
    interviewRepo.seed(USER, YEAR, { job: 'Selbstständig' })
    const original = {
      date: '2025-02-01', text: 'Papier', documentNumber: 'RP1',
      lines: [{ account: '4930', amount: 990, side: 'debit' }, { account: '1200', amount: 990, side: 'credit' }],
    }
    const action = {
      status: 'pending', screen: 'buchung', field: 'entry', instance: 'beleg-1', label: 'Papier', previousValue: null,
      expectedPreviousValue: null, beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0, reason: 'r', sourceId: 'estg-4-3',
      actionId: 'paper', newValue: JSON.stringify(original),
    } as const
    await advisorRepo.createMessage({ userId: USER, taxYear: YEAR, role: 'assistant', content: 'Entwurf', meta: readMeta({ action }) })
    const post = (date: string) => advisorService.applyBatch(USER, YEAR, {
      drafts: [{ actionId: 'paper', reviewedBooking: JSON.stringify({ ...original, date, text: 'Andere', documentNumber: 'RP2' }) }],
    })
    await expect(post('2024-02-03')).rejects.toMatchObject({ code: 'BOOKING_DRAFT_INVALID' })
    const result = await post('2025-02-03')
    expect(result.actions[0]).toMatchObject({ actionId: 'paper', status: 'applied', instance: 'beleg-1' })
    const expected = { ...original, date: '2025-02-03', documentNumber: 'RP2' }
    expect(JSON.parse(String(result.actions[0]!.newValue))).toEqual(expected)
    const saved = (await advisorRepo.listForUserAndYear(USER, YEAR)).at(-1)?.meta?.action
    expect(JSON.parse(String(saved!.newValue))).toEqual(expected)
    expect(JSON.parse(String(saved!.undoSnapshot![0]!.appliedValue))).toEqual(expected)

    const recurring = { ...original, date: '2025-01-03', regularPayment: { dueDate: '2024-12-28', periodYear: 2024 } }
    const next = { ...action, instance: 'beleg-2', actionId: 'recurring', newValue: JSON.stringify(recurring) }
    await advisorRepo.createMessage({ userId: USER, taxYear: YEAR, role: 'assistant', content: 'Weitere Buchung', meta: readMeta({ action: next }) })
    const correct = (date: string) => advisorService.applyBatch(USER, YEAR, {
      drafts: [{ actionId: next.actionId, reviewedBooking: JSON.stringify({ ...original, date, documentNumber: 'RP3' }) }],
    })
    await expect(correct('2025-01-11')).rejects.toMatchObject({ code: 'BOOKING_DRAFT_INVALID' })
    const inside = await correct('2025-01-10')
    expect(JSON.parse(String(inside.actions[0]!.newValue))).toMatchObject({ regularPayment: recurring.regularPayment, date: '2025-01-10' })
  })

  it.each(['amount', 'correction'])('retires contradictory choices in the response and after reload when choosing %s', async chosen => {
    const base = {
      status: 'pending', screen: 'interview', instance: null, label: 'Entwurf', previousValue: null,
      expectedPreviousValue: null, beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0, reason: 'r', sourceId: 'estg-9-1',
    } as const
    const actions = [
      { ...base, field: 'spenden-betrag', newValue: '250', actionId: 'amount', companionFields: { spenden: 'Ja' }, companionExpectedValues: { spenden: null } },
      { ...base, field: 'spenden', newValue: 'Nein', actionId: 'correction' },
      { ...base, field: 'fortbildung-kosten', newValue: '300', actionId: 'training' },
      { ...base, field: 'homeoffice', newValue: 'Nein', actionId: 'remote' },
    ]
    const message = await advisorRepo.createMessage({ userId: USER, taxYear: YEAR, role: 'assistant', content: 'Vier Angaben', meta: readMeta({ actions }) })
    const other = chosen === 'amount' ? 'correction' : 'amount'
    const result = await advisorService.applyAction(USER, YEAR, chosen)
    const session = await advisorService.getSession(USER, YEAR)
    for (const saved of [session.messages.find(m => m.id === message.id), result.message]) {
      const byId = Object.fromEntries((saved?.meta?.actions ?? []).map(action => [action.actionId, action.status]))
      expect(byId).toEqual({ [chosen]: 'applied', [other]: 'superseded', training: 'pending', remote: 'pending' })
    }
    await expect(advisorService.applyBatch(USER, YEAR, { drafts: [{ actionId: 'training' }, { actionId: other }] }))
      .rejects.toMatchObject({ code: 'ADVISOR_ACTION_SUPERSEDED' })
    const rows = await interviewRepo.findAllForUserAndYear(USER, YEAR)
    expect(rows.find(x => x.questionId === 'fortbildung-kosten')).toBeUndefined()
    expect(rows.find(x => x.questionId === 'spenden')?.value).toBe(chosen === 'amount' ? 'Ja' : 'Nein')

    expect(result.message.meta?.actions?.find(a => a.actionId === other)?.supersededBy).toEqual([chosen])
    const undo = await advisorService.undoAction(USER, YEAR, chosen)
    const reloaded = await advisorService.getSession(USER, YEAR)
    for (const saved of [undo.message, reloaded.messages.find(m => m.id === message.id)]) {
      const alternative = saved?.meta?.actions?.find(a => a.actionId === other)
      expect(alternative?.status).toBe('pending')
      expect(alternative?.supersededBy).toBeUndefined()
    }
    const switched = await advisorService.applyAction(USER, YEAR, other)
    expect(switched.message.meta?.actions?.find(a => a.actionId === chosen)?.status).toBe('superseded')
    expect((await interviewRepo.findAllForUserAndYear(USER, YEAR)).find(x => x.questionId === 'spenden')?.value)
      .toBe(other === 'amount' ? 'Ja' : 'Nein')
    await advisorService.undoAction(USER, YEAR, other)
    await advisorService.applyAction(USER, YEAR, chosen)
  })

  it.each([
    ['yes', 'amount'], ['yes', 'yes'], ['amount', 'amount'], ['amount', 'yes'],
  ])('keeps a shared answer when applying %s first and undoing %s first', async (first, undoFirst) => {
    const base = {
      status: 'pending', screen: 'interview', instance: null, field: 'spenden', label: 'Spende', previousValue: null,
      expectedPreviousValue: null, beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0, reason: 'r', sourceId: 'estg-9-1',
    } as const
    const actions = [
      { ...base, newValue: 'Ja', actionId: 'yes' },
      { ...base, field: 'spenden-betrag', newValue: '250', actionId: 'amount', companionFields: { spenden: 'Ja' }, companionExpectedValues: { spenden: null } },
      { ...base, newValue: 'Nein', actionId: 'no' },
    ]
    await advisorRepo.createMessage({ userId: USER, taxYear: YEAR, role: 'assistant', content: 'Spende', meta: readMeta({ actions }) })
    const other = (id: string) => id === 'yes' ? 'amount' : 'yes'
    const read = () => confirmationService.readRawValue(USER, YEAR, 'interview.spenden')
    await advisorService.applyBatch(USER, YEAR, { drafts: [{ actionId: first }, { actionId: other(first) }] })
    await advisorService.undoAction(USER, YEAR, undoFirst)
    expect(await read()).toBe('Ja')
    await expect(advisorService.applyAction(USER, YEAR, 'no')).rejects.toMatchObject({ code: 'ADVISOR_ACTION_SUPERSEDED' })
    await advisorService.undoAction(USER, YEAR, other(undoFirst))
    expect(await read()).toBeNull()
    await advisorService.applyAction(USER, YEAR, 'no')
    expect(await read()).toBe('Nein')
  })

  it.each(['manual', 'newer'])('keeps the original guards on an excluded choice after a %s change', async change => {
    const base = {
      status: 'pending', screen: 'interview', instance: null, label: 'Spende', previousValue: null,
      expectedPreviousValue: null, beforeRefundEur: 0, afterRefundEur: 0, deltaEur: 0, reason: 'r', sourceId: 'estg-9-1',
    } as const
    const amount = { ...base, field: 'spenden-betrag', newValue: '250', actionId: 'amount', companionFields: { spenden: 'Ja' } }
    const correction = { ...base, field: 'spenden', newValue: 'Nein', actionId: 'correction' }
    await advisorRepo.createMessage({ userId: USER, taxYear: YEAR, role: 'assistant', content: 'Entwürfe', meta: readMeta({ actions: [amount, correction] }) })
    await expect(advisorService.applyBatch(USER, YEAR, { drafts: [{ actionId: 'amount', reviewedBooking: '{}' }] }))
      .rejects.toMatchObject({ code: 'BOOKING_DRAFT_INVALID' })
    const conflicting = { drafts: [{ actionId: 'amount' }, { actionId: 'correction' }] }
    await expect(kit.drafts.previewBatch(USER, YEAR, conflicting))
      .rejects.toMatchObject({ code: 'ADVISOR_BATCH_TARGET_CONFLICT' })
    await expect(advisorService.applyBatch(USER, YEAR, conflicting))
      .rejects.toMatchObject({ code: 'ADVISOR_BATCH_TARGET_CONFLICT' })
    await advisorService.applyAction(USER, YEAR, 'correction')
    const messages = await advisorRepo.listForUserAndYear(USER, YEAR)
    expect(messages.flatMap((m) => m.meta?.actions ?? []).find((d) => d.actionId === 'amount')?.status).toBe('superseded')
    if (change === 'manual') {
      await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden-betrag', value: asCents(25001), openItems: 0 })
    } else {
      await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 400 € Spenden eintragen' })
    }
    await advisorService.undoAction(USER, YEAR, 'correction')
    await expect(advisorService.applyAction(USER, YEAR, 'amount')).rejects.toMatchObject({
      code: change === 'manual' ? 'ADVISOR_ACTION_STALE_CONFLICT' : 'ADVISOR_ACTION_SUPERSEDED',
    })
  })

  it('captures raw expectedPreviousValue on drafts, rejects stale applies with 409 conflict, and marks older drafts superseded', async () => {
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden', value: 'Ja', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden-betrag', value: asCents(10000), openItems: 0 })

    const turn1 = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 250 € Spenden eintragen' })
    const draft1 = turn1.assistantMessage.meta?.action
    expect(draft1?.expectedPreviousValue).toBe(10000)

    // Sending a newer draft for the same field supersedes the earlier pending draft
    const turn2 = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 400 € Spenden eintragen' })
    const draft2 = turn2.assistantMessage.meta?.action
    expect(draft2?.expectedPreviousValue).toBe(10000)

    const session = await advisorService.getSession(USER, YEAR)
    const oldMsg = session.messages.find((m) => m.id === turn1.assistantMessage.id)
    expect(oldMsg?.meta?.action?.status).toBe('superseded')
    await expect(advisorService.applyAction(USER, YEAR, draft1!.actionId)).rejects.toMatchObject({
      code: 'ADVISOR_ACTION_SUPERSEDED',
    })

    // User manually changes the field in the mask before applying draft2 -> 409 Stale-Check conflict
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden-betrag', value: asCents(18000), openItems: 0 })
    await expect(advisorService.applyAction(USER, YEAR, draft2!.actionId)).rejects.toMatchObject({
      code: 'ADVISOR_ACTION_STALE_CONFLICT',
    })
    const stillUnchanged = await interviewRepo.findAllForUserAndYear(USER, YEAR)
    expect(stillUnchanged.find((r) => r.questionId === 'spenden-betrag')?.value).toBe(18000)
  })

  it('applies multiple drafts atomically via applyBatch and aborts all-or-nothing when any draft is stale', async () => {
    const saveKm = (oneWayKm: number) => commuteRepo.save(USER, YEAR, {
      workdays: [1, 2, 3, 4, 5], vacationDays: 0, sickDays: 0, homeOfficeDays: 0, oneWayKm, transport: 'pkw', workplace: null,
    })
    await saveKm(15)

    const t1 = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen' })
    const t2 = await advisorService.sendMessage(USER, YEAR, { message: 'Mein Arbeitsweg beträgt 28 km' })
    const d1 = t1.assistantMessage.meta!.action!
    const d2 = t2.assistantMessage.meta!.action!

    // Stale conflict on second item must prevent first item from writing anything!
    await saveKm(20)
    await expect(
      advisorService.applyBatch(USER, YEAR, {
        drafts: [
          { actionId: d1.actionId },
          { actionId: d2.actionId },
        ],
      }),
    ).rejects.toMatchObject({ code: 'ADVISOR_ACTION_STALE_CONFLICT' })

    const afterAbort = await interviewRepo.findAllForUserAndYear(USER, YEAR)
    expect(afterAbort.find((r) => r.questionId === 'spenden-betrag')).toBeUndefined()
    expect((await commuteRepo.findForUserAndYear(USER, YEAR))?.oneWayKm).toBe(20)

    // Now re-stage d2 cleanly against '20' and batch-apply both atomically
    const t2Fresh = await advisorService.sendMessage(USER, YEAR, { message: 'Mein Arbeitsweg beträgt 28 km' })
    const d2Fresh = t2Fresh.assistantMessage.meta!.action!
    expect(d2Fresh.expectedPreviousValue).toBe('20')

    const batchRes = await advisorService.applyBatch(USER, YEAR, {
      drafts: [
        { actionId: d1.actionId },
        { actionId: d2Fresh.actionId },
      ],
    })
    expect(batchRes.actions).toHaveLength(2)
    expect(batchRes.actions.every((a) => a.status === 'applied')).toBe(true)

    const afterCommit = await interviewRepo.findAllForUserAndYear(USER, YEAR)
    expect(afterCommit.find((r) => r.questionId === 'spenden-betrag')?.value).toBe(30000)
    expect((await commuteRepo.findForUserAndYear(USER, YEAR))?.oneWayKm).toBe(28)
    expect(await confirmationService.missing(USER, YEAR)).toEqual([])
  })

  it('runs every write of a batch inside one transaction and lets a mid-commit failure escape it, so the database rolls back', async () => {
    const t1 = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 250 € Spenden eintragen' })
    const d1 = t1.assistantMessage.meta!.action!
    await advisorRepo.createMessage({
      userId: USER,
      taxYear: YEAR,
      role: 'assistant',
      content: 'Urlaub korrigieren',
      meta: readMeta({
        action: {
          actionId: 'act-bad-commute',
          status: 'pending',
          screen: 'commute',
          field: 'vacationDays',
          instance: null,
          label: 'Urlaubstage',
          previousValue: null,
          expectedPreviousValue: null,
          newValue: '300',
          beforeRefundEur: 500,
          afterRefundEur: 500,
          deltaEur: 0,
          reason: 'Test rollback',
          sourceId: 'estg-9-1',
        },
      }),
    })

    const runs: Array<{ outcome: 'committed' | 'rolled-back'; error?: unknown }> = []
    let insideTransaction = false
    const recordingRunner: TransactionRunner = {
      rollsBack: false,
      isActive: () => false,
      async run(work) {
        insideTransaction = true
        try {
          const result = await work()
          runs.push({ outcome: 'committed' })
          return result
        } catch (error) {
          runs.push({ outcome: 'rolled-back', error })
          throw error
        } finally {
          insideTransaction = false
        }
      },
    }
    const writesOutsideTransaction: string[] = []
    const originalWrite = confirmationService.writeConfirmedByAdvisor.bind(confirmationService)
    confirmationService.writeConfirmedByAdvisor = async (...args) => {
      if (!insideTransaction) writesOutsideTransaction.push(args[2])
      return originalWrite(...args)
    }
    const transactional = kit.rewire({ transactions: recordingRunner }).service

    await expect(
      transactional.applyBatch(USER, YEAR, { drafts: [{ actionId: d1.actionId }, { actionId: 'act-bad-commute' }] }),
    ).rejects.toMatchObject({ code: 'ARBEITSTAGE_WIDERSPRUCH' })

    expect(runs).toHaveLength(1)
    expect(runs[0]!.outcome).toBe('rolled-back')
    expect(writesOutsideTransaction).toEqual([])
    // The draft keeps its pending status because the meta update sits in the same transaction.
    const session = await transactional.getSession(USER, YEAR)
    expect(session.messages.find((m) => m.id === t1.assistantMessage.id)?.meta?.action?.status).toBe('pending')
  })

  it('reports every stale field with its current value and applies once the client acknowledges exactly that value', async () => {
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden', value: 'Ja', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden-betrag', value: asCents(10000), openItems: 0 })
    const turn = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen' })
    const draft = turn.assistantMessage.meta!.action!

    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden-betrag', value: asCents(18000), openItems: 0 })
    const conflict = await advisorService.applyBatch(USER, YEAR, { drafts: [{ actionId: draft.actionId }] }).catch((e: unknown) => e)
    expect(conflict).toMatchObject({
      code: 'ADVISOR_ACTION_STALE_CONFLICT',
      details: { conflicts: [{ actionId: draft.actionId, key: 'interview.spenden-betrag', currentValue: '180' }] },
    })

    // Acknowledging a value the field does not hold is still rejected: it is a compare-and-set, not an override.
    await expect(
      advisorService.applyBatch(USER, YEAR, {
        drafts: [{ actionId: draft.actionId, acknowledgedCurrentValues: { 'interview.spenden-betrag': '999' } }],
      }),
    ).rejects.toMatchObject({ code: 'ADVISOR_ACTION_STALE_CONFLICT' })

    const applied = await advisorService.applyBatch(USER, YEAR, {
      drafts: [{ actionId: draft.actionId, acknowledgedCurrentValues: { 'interview.spenden-betrag': '180' } }],
    })
    expect(applied.actions[0]!.status).toBe('applied')
    expect(applied.actions[0]!.previousValue).toBe(18000)
    expect(applied.actions[0]).not.toHaveProperty('undoSnapshot')
    const rows = await interviewRepo.findAllForUserAndYear(USER, YEAR)
    expect(rows.find((r) => r.questionId === 'spenden-betrag')?.value).toBe(30000)
  })

  it('stale-checks companion fields too', async () => {
    const turn = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen' })
    const draft = turn.assistantMessage.meta!.action!
    expect(draft.companionFields).toEqual({ spenden: 'Ja' })
    expect(draft.companionExpectedValues).toEqual({ spenden: null })

    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden', value: 'Nein', openItems: 0 })
    await expect(advisorService.applyAction(USER, YEAR, draft.actionId)).rejects.toMatchObject({
      code: 'ADVISOR_ACTION_STALE_CONFLICT',
      details: { conflicts: [{ key: 'interview.spenden', currentValue: 'Nein' }] },
    })
  })

  it('undo restores the exact prior value and provenance of main and companion fields, and refuses after a manual edit', async () => {
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden', value: 'Ja', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden-betrag', value: asCents(10000), openItems: 0 })
    await markingRepo.save(USER, YEAR, {
      key: 'interview.spenden-betrag',
      provenance: { kind: 'uebernahme', lastYear: YEAR - 1 },
      confirmed: true,
      proposal: null,
    })

    const turn = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen' })
    const draft = turn.assistantMessage.meta!.action!
    await advisorService.applyAction(USER, YEAR, draft.actionId)
    await advisorService.undoAction(USER, YEAR, draft.actionId)

    const rows = await interviewRepo.findAllForUserAndYear(USER, YEAR)
    expect(rows.find((r) => r.questionId === 'spenden-betrag')?.value).toBe(10000)
    expect(rows.find((r) => r.questionId === 'spenden')?.value).toBe('Ja')
    expect(markingRepo.all().find((m) => m.key === 'interview.spenden-betrag')).toMatchObject({
      provenance: { kind: 'uebernahme', lastYear: YEAR - 1 },
      confirmed: true,
    })

    await advisorService.applyAction(USER, YEAR, draft.actionId)
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden-betrag', value: asCents(32000), openItems: 0 })
    await expect(advisorService.undoAction(USER, YEAR, draft.actionId)).rejects.toMatchObject({
      code: 'ADVISOR_ACTION_STALE_CONFLICT',
    })
    const afterRefusedUndo = await interviewRepo.findAllForUserAndYear(USER, YEAR)
    expect(afterRefusedUndo.find((r) => r.questionId === 'spenden-betrag')?.value).toBe(32000)
  })

  it('refuses to apply a stored draft that targets a locked field, even if it slipped past proposal validation', async () => {
    await advisorRepo.createMessage({
      userId: USER,
      taxYear: YEAR,
      role: 'assistant',
      content: 'Manipulierter Entwurf',
      meta: readMeta({
        action: {
          actionId: 'act-companion-pii',
          status: 'pending',
          screen: 'interview',
          field: 'spenden-betrag',
          instance: null,
          companionFields: { firstName: 'Mallory' },
          label: 'Spenden',
          previousValue: null,
          expectedPreviousValue: null,
          newValue: '50',
          beforeRefundEur: 0,
          afterRefundEur: 0,
          deltaEur: 0,
          reason: 'Test',
          sourceId: 'estg-10b',
        },
      }),
    })
    await expect(advisorService.applyAction(USER, YEAR, 'act-companion-pii')).rejects.toMatchObject({
      code: 'AI_WRITE_FORBIDDEN',
    })
    const rows = await interviewRepo.findAllForUserAndYear(USER, YEAR)
    expect(rows.find((r) => r.questionId === 'spenden-betrag')).toBeUndefined()
  })

  it('keeps the trail of an AI-applied change on the draft and a value-free row in the audit log', async () => {
    const turn = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen' })
    const draft = turn.assistantMessage.meta!.action!
    const applied = await advisorService.applyAction(USER, YEAR, draft.actionId)
    expect(applied.action.appliedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)

    const auditRow = (await auditRepo.findOwnRows(USER)).find((r) => r.resource === 'berater_aktion')
    expect(auditRow).toMatchObject({ action: 'WRITE', source: 'Assistent: SteuerEule' })
    expect(JSON.stringify(auditRow)).not.toContain('300')

    const stored = await advisorRepo.findMessageByActionId(USER, YEAR, draft.actionId)
    expect(stored?.meta?.engine).toEqual({ mode: 'deterministic_fallback', provider: 'deterministic' })
    expect(stored?.meta?.action).toMatchObject({ field: 'spenden-betrag', newValue: 30000, appliedAt: applied.action.appliedAt })

    const undone = await advisorService.undoAction(USER, YEAR, draft.actionId)
    expect(undone.action.undoneAt).toBeDefined()
    const reapplied = await advisorService.applyAction(USER, YEAR, draft.actionId)
    expect(reapplied.action.undoneAt).toBeUndefined()
  })

  it('treats AMOUNT_LATER catalog amounts as null (not NaN) in CaseDigest', async () => {
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'umzug', value: 'Ja', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'umzug-kosten', value: 'spaeter', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden', value: 'Ja', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden-betrag', value: 'spaeter', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'kv-pv', value: 'Ja', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'kv-pv-betrag', value: 'spaeter', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'riester', value: 'Ja', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'riester-betrag', value: 'spaeter', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'dhf', value: 'Ja', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'dhf-miete', value: 'spaeter', openItems: 0 })
    await interviewRepo.write({ userId: USER, taxYear: YEAR - 1, questionId: 'spenden-betrag', value: 'spaeter', openItems: 0 })

    const digest = await advisorService.buildCaseDigest(USER, YEAR)

    expect(digest.catalogExpenses).toEqual({
      hasTraining: false,
      trainingCostsEur: null,
      relocationCostsEur: null,
      donationsEur: null,
      selfPaidKvPvEur: null,
      riesterEur: null,
      doubleHouseholdRentEur: null,
      workExpenses: { professionalBodiesEur: null, workEquipmentEur: null, accountFeesEur: null, otherWorkExpensesEur: null },
      childcareDeductionEur: 0,
    })
    expect(digest.priorYearComparison.donationsEur).toBeNull()
  })

  it('hands the owl what still blocks the printout, in words, so „Fehlt noch etwas?“ names all of it', async () => {
    const printout = { check: async () => ({ missing: ['iban', 'grenzgaenger', 'kinder', 'anlageSO'] }) }
    const withPrintout = kit.rewire({ printout }).service
    const gaps = (await withPrintout.buildCaseDigest(USER, YEAR)).furtherFacts?.printoutGaps ?? []
    expect(gaps).toHaveLength(4)
    expect(gaps[0]).toContain('IBAN')
    expect(gaps[1]).toContain('Wechselkurs')
    expect(gaps[1]).toContain('Nichtrückkehrtage')
    expect(gaps[2]).toContain('Familienkasse')
    expect(gaps[3]).toContain('druckt die App noch nicht')
  })

  it('hands the owl a checklist of the fields that close the gaps, per child, read through the field access (ADR-0091, Nachtrag)', async () => {
    const printout = { check: async () => ({ missing: ['kinder', 'anlageSO'] }) }
    const withPrintout = kit.rewire({ printout }).service
    const [mila] = await childRepo.listForUserAndYear(USER, YEAR)
    await confirmationService.writeConfirmedByAdvisor(USER, YEAR, `kind:${mila!.id}.kinship`, '1', undefined, undefined, { personalDataConsent: true })
    const plan = (await withPrintout.buildCaseDigest(USER, YEAR)).furtherFacts?.printoutPlan
    const keys = plan?.questions.map((q) => q.key) ?? []
    expect(keys).toContain('A|kind:Kind 1.familyBenefitsOffice')
    expect(keys).toContain('A|kind:Kind 1.otherParent')
    expect(keys).not.toContain('A|kind:Kind 1.kinship')
    expect(plan?.unplanned).toEqual(['anlageSO'])
    // Without the consent the child's Steuer-ID is the user's to enter in the mask.
    expect(plan?.questions.find((q) => q.key === 'A|kind:Kind 1.taxId')).toMatchObject({ owlMayDraft: false, mask: 'Kinder' })
  })

  it('asks once whether a paid-out sickness benefit sits in a recorded Swiss gross wage (real-data run)', async () => {
    const printout = { check: async () => ({ missing: ['iban', 'finanzamt'] }) }
    const withPrintout = kit.rewire({ printout }).service
    await confirmationService.writeConfirmedByAdvisor(USER, YEAR, 'chLohnausweis.bruttolohn-total', '98000')
    const keys = (await withPrintout.buildCaseDigest(USER, YEAR)).furtherFacts?.printoutPlan?.questions.map((q) => q.key) ?? []
    // A recorded Swiss wage statement asks once where a daily benefit in the gross wage came from.
    expect(keys).toContain('A|chLohnausweis.taggeldQuelle')
    // The answer goes through the confirmed write path like any field; „Lohnfortzahlung“ deducts nothing.
    await confirmationService.writeConfirmedByAdvisor(USER, YEAR, 'chLohnausweis.taggeldQuelle', 'lohnfortzahlung')
    await confirmationService.writeConfirmedByAdvisor(USER, YEAR, 'chLohnausweis.steuerfreiesKrankentaggeldChf', '0')
    expect(await confirmationService.readRawValue(USER, YEAR, 'chLohnausweis.taggeldQuelle')).toBe('lohnfortzahlung')
    const after = (await withPrintout.buildCaseDigest(USER, YEAR)).furtherFacts?.printoutPlan?.questions.map((q) => q.key) ?? []
    expect(after).not.toContain('A|chLohnausweis.taggeldQuelle')
    expect(after).not.toContain('A|chLohnausweis.steuerfreiesKrankentaggeldChf')
  })

  it('writes an accident benefit (UVG/SUVA) through the confirmed write path, and it answers the daily-benefit question', async () => {
    await confirmationService.writeConfirmedByAdvisor(USER, YEAR, 'chLohnausweis.bruttolohn-total', '98000')
    await confirmationService.writeConfirmedByAdvisor(USER, YEAR, 'chLohnausweis.steuerfreiesUnfalltaggeldChf', '2250')
    expect((await chRepo.findForUserAndYear(USER, YEAR))?.nGre).toMatchObject({ steuerfreiesUnfalltaggeldChf: 225000, steuerfreiesKrankentaggeldChf: null })
    expect(await confirmationService.readRawValue(USER, YEAR, 'chLohnausweis.steuerfreiesUnfalltaggeldChf')).toBe('2250')
  })

  it('asks what still blocks the printout when the user asks „Fehlt noch etwas?“, without a model too (ADR-0091, Nachtrag)', async () => {
    const printout = { check: async () => ({ missing: ['kinder'] }) }
    const withPrintout = kit.rewire({ printout }).service
    const res = await withPrintout.sendMessage(USER, YEAR, { message: 'Fehlt jetzt noch etwas für den Ausdruck?' })
    expect(res.assistantMessage.content).toMatch(/Damit der Ausdruck vollständig ist, fehlt noch:/)
    expect(res.assistantMessage.content).toMatch(/Kind 1: .*Familienkasse/)
    // The asked gaps stay on the server, not in what the app is sent.
    expect(res.assistantMessage.meta).not.toHaveProperty('printoutGapsAsked')
    const stored = (await advisorRepo.listForConversation((await advisorRepo.listConversations(USER, YEAR))[0]!.id, USER)).at(-1)
    expect(stored?.meta?.printoutGapsAsked).toContain('A|kind:Kind 1.familyBenefitsOffice')
  })

  it('leaves the gaps out when the year has no printout to check', async () => {
    const printout = { check: async () => { throw new Error('no forms for this year') } }
    const withPrintout = kit.rewire({ printout }).service
    expect((await withPrintout.buildCaseDigest(USER, YEAR)).furtherFacts?.printoutGaps).toBeUndefined()
  })

  it('tells the engine to open with a plan only for the „Was hab ich vergessen?“ quick start (#451 slice 6)', async () => {
    const seen: Array<boolean | undefined> = []
    const recordingEngine: AdvisorEnginePort = {
      async runTurn() {
        throw new Error('not used')
      },
      async *streamTurn(request) {
        seen.push(request.planRequired)
        yield { event: 'done', data: { replyText: 'Ok.', meta: {}, mode: 'langgraph' } }
      },
    }
    const withEngine = kit.rewire({ engine: recordingEngine }).service
    await withEngine.sendMessage(USER, YEAR, { message: 'Was hab ich vergessen?', quickAction: 'forgotten_check' })
    await withEngine.sendMessage(USER, YEAR, { message: 'Was hab ich vergessen?' })
    expect(seen).toEqual([true, false])
  })

  it('keeps where the interview stands per tax year: hands it to the next turn, stores what the owl settled, never in the message', async () => {
    const seen: unknown[] = []
    const engine: AdvisorEnginePort = {
      async runTurn() {
        throw new Error('not used')
      },
      async *streamTurn(request) {
        seen.push(request.interview)
        yield { event: 'done', data: { replyText: 'Weiter.', meta: { interviewChanges: [{ area: 'kinder', status: 'not_applicable' }] }, mode: 'langgraph' } }
      },
    }
    const withEngine = kit.rewire({ engine }).service
    const first = await withEngine.sendMessage(USER, YEAR, { message: 'Fang an', skill: 'berater-interview' })
    await withEngine.sendMessage(USER, YEAR, { message: 'Weiter', skill: 'berater-interview' })
    expect(seen).toEqual([{}, { kinder: 'not_applicable' }])
    expect(JSON.stringify(first)).not.toContain('interviewChanges')
    expect(await advisorRepo.findInterview(USER, YEAR - 1)).toEqual({})
  })

  describe('tax years as projects, conversations side by side (#503)', () => {
    it('lists every year that has conversations, newest first, and always the open one', async () => {
      await advisorService.sendMessage(USER, YEAR - 1, { message: 'Frage zum Vorjahr' })
      const session = await advisorService.getSession(USER, YEAR)
      expect(session.projects.map((project) => project.taxYear)).toEqual([YEAR, YEAR - 1])
      expect(session.projects[1]!.conversations).toHaveLength(1)
      expect(session.projects[1]!.conversations[0]!.title).toBe('Frage zum Vorjahr')
    })

    it('marks a conversation that is answering, lets another one answer next to it, and refuses a second answer in the same', async () => {
      const first = (await advisorService.getSession(USER, YEAR)).conversationId
      // An answer that has been started and not finished: the turn is prepared, nothing is streamed yet.
      await advisorService.prepareTurn(USER, YEAR, { message: 'Erste Frage', conversationId: first })
      const second = (await advisorService.createConversation(USER, YEAR)).id

      const session = await advisorService.getSession(USER, YEAR, second)
      const byId = new Map(session.projects[0]!.conversations.map((c) => [c.id, c.answering]))
      expect(byId.get(first)).toBe(true)
      expect(byId.get(second)).toBe(false)

      await expect(advisorService.prepareTurn(USER, YEAR, { message: 'Zweite Frage', conversationId: first })).rejects.toMatchObject({ code: 'ADVISOR_CONVERSATION_BUSY' })
      // The other conversation is free: its answer runs at the same time.
      const answered = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen', conversationId: second })
      expect(answered.assistantMessage.status).toBe('complete')
    })
  })

  describe('the household’s situation (#501)', () => {
    it('is empty at first, is stored for every year, and reaches the engine', async () => {
      expect((await advisorService.getSession(USER, YEAR)).situation).toEqual({ text: '', updatedAt: null })
      const saved = await advisorService.saveSituation(USER, YEAR, '  Wir bauen 2027 ein Haus.  ')
      expect(saved.text).toBe('Wir bauen 2027 ein Haus.')
      // One text per user: another tax year reads the same.
      expect((await advisorService.getSession(USER, YEAR - 1)).situation.text).toBe('Wir bauen 2027 ein Haus.')

      const seen: Array<string | undefined> = []
      const recordingEngine: AdvisorEnginePort = {
        async runTurn() {
          throw new Error('not used')
        },
        async *streamTurn(request) {
          seen.push(request.situation)
          yield { event: 'done', data: { replyText: 'Ok.', meta: {}, mode: 'langgraph' } }
        },
      }
      const withEngine = kit.rewire({ engine: recordingEngine }).service
      await withEngine.sendMessage(USER, YEAR, { message: 'Hallo' })
      expect(seen).toEqual(['Wir bauen 2027 ein Haus.'])
    })

    it('stores no name and no identifier', async () => {
      await profileRepo.upsert(USER, { firstName: 'Markus', lastName: 'Brenner', steuerId: null, steuernummer: null })
      const saved = await advisorService.saveSituation(USER, YEAR, 'Markus Brenner zahlt mit IBAN DE89370400440532013000 den Kredit.')
      expect(saved.text).not.toContain('Brenner')
      expect(saved.text).not.toContain('DE89370400440532013000')
    })

    it('refuses a text that is too long, and an empty one clears it', async () => {
      await expect(advisorService.saveSituation(USER, YEAR, 'a'.repeat(1600))).rejects.toThrow(/höchstens 1500/)
      await advisorService.saveSituation(USER, YEAR, 'Etwas.')
      expect((await advisorService.saveSituation(USER, YEAR, '')).text).toBe('')
    })
  })

  it('hands the savings plan and the assessment check to the engine as tasks, the second with the notice as far as there is one (#501)', async () => {
    const seen: Array<{ task: unknown; plan: unknown; assessment: unknown }> = []
    const recordingEngine: AdvisorEnginePort = {
      async runTurn() {
        throw new Error('not used')
      },
      async *streamTurn(request) {
        seen.push({ task: request.task, plan: request.planRequired, assessment: request.assessment })
        yield { event: 'done', data: { replyText: 'Ok.', meta: {}, mode: 'langgraph' } }
      },
    }
    const withEngine = kit.rewire({ engine: recordingEngine }).service
    await withEngine.sendMessage(USER, YEAR, { message: 'Sparplan', quickAction: 'savings_plan' })
    await withEngine.sendMessage(USER, YEAR, { message: 'Bescheid prüfen', quickAction: 'assessment_check' })
    await withEngine.sendMessage(USER, YEAR, { message: 'Hallo' })
    expect(seen[0]).toEqual({ task: 'savings-plan', plan: true, assessment: undefined })
    // Without the assessment service or a recorded notice the owl is told so, and invents nothing.
    expect(seen[1]).toMatchObject({ task: 'assessment-check', plan: true, assessment: { recorded: false, deviations: [] } })
    expect(seen[2]).toEqual({ task: undefined, plan: false, assessment: undefined })
  })

  describe('replace a turn: regenerate and edit-and-resend (#451 slice 1b)', () => {
    beforeEach(async () => {
      await interviewRepo.write({ userId: USER, taxYear: YEAR, questionId: 'spenden', value: 'Ja', openItems: 0 })
    })

    it('replaces the last turn: the old answer leaves the session and its pending proposal is dismissed, never applied', async () => {
      const first = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen' })
      const oldAction = first.assistantMessage.meta!.action!
      expect(oldAction.status).toBe('pending')

      const second = await advisorService.sendMessage(USER, YEAR, {
        message: 'Bitte 350 € Spenden eintragen',
        replaceFromMessageId: first.userMessage.id,
      })

      const session = await advisorService.getSession(USER, YEAR)
      expect(session.messages.map((m) => m.id)).toEqual([second.userMessage.id, second.assistantMessage.id])
      await expect(advisorService.applyAction(USER, YEAR, oldAction.actionId)).rejects.toMatchObject({ code: 'ADVISOR_ACTION_DISMISSED' })
      expect(second.assistantMessage.meta?.action?.newValue).toBe(35000)
    })

    it('regenerates with the same question', async () => {
      const first = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen' })
      const again = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen', replaceFromMessageId: first.userMessage.id })
      const session = await advisorService.getSession(USER, YEAR)
      expect(session.messages).toHaveLength(2)
      expect(session.messages[0]!.id).toBe(again.userMessage.id)
    })

    it('refuses to replace anything but the latest question', async () => {
      const first = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen' })
      await advisorService.sendMessage(USER, YEAR, { message: 'Was ist der Pauschbetrag?' })
      await expect(
        advisorService.sendMessage(USER, YEAR, { message: 'x', replaceFromMessageId: first.userMessage.id }),
      ).rejects.toMatchObject({ code: 'ADVISOR_REPLACE_NOT_LATEST' })
      await expect(
        advisorService.sendMessage(USER, YEAR, { message: 'x', replaceFromMessageId: first.assistantMessage.id }),
      ).rejects.toMatchObject({ code: 'ADVISOR_REPLACE_NOT_LATEST' })
    })

    it('leaves an applied proposal applied: replacing only dismisses what is still pending', async () => {
      const first = await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen' })
      await advisorService.applyAction(USER, YEAR, first.assistantMessage.meta!.action!.actionId)
      await advisorService.sendMessage(USER, YEAR, { message: 'Bitte 300 € Spenden eintragen', replaceFromMessageId: first.userMessage.id })
      await expect(advisorService.applyAction(USER, YEAR, first.assistantMessage.meta!.action!.actionId)).rejects.toMatchObject({
        code: 'ADVISOR_ACTION_ALREADY_APPLIED',
      })
    })
  })
})
