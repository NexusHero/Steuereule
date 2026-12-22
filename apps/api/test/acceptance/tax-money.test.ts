import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createAssistantToken } from '../support/assistant-token.js'
import { certificate } from '../fixtures/swiss-certificate.js'
import * as deadlines from '../../src/deadlines/deadlines.service.js'
import { taxWire } from '@steuereule/core'
import { PrismaAdvisorRepository } from '../../src/advisor/advisor.repository.prisma.js'
import { PrismaMarkingRepository } from '../../src/marking/marking.repository.prisma.js'
import { PrismaInterviewAnswerRepository } from '../../src/interview/interview-answer.repository.prisma.js'
import { PrismaAssessmentRepository } from '../../src/assessment/assessment.repository.prisma.js'
import { PrismaRentalRepository } from '../../src/rental/rental.repository.prisma.js'
import { PrismaCapitalRepository } from '../../src/capital/capital.repository.prisma.js'
import { PrismaPensionRepository } from '../../src/pension/pension.repository.prisma.js'
import { PrismaChildRepository } from '../../src/children/child.repository.prisma.js'
import { PrismaPrepaymentNoticeRepository } from '../../src/prepayment/prepayment-notice.repository.prisma.js'
import { PrismaCommuteRepository } from '../../src/commute/commute.repository.prisma.js'
import { PrismaChSalaryCertificateRepository } from '../../src/ch-salary-certificate/ch-salary-certificate.repository.prisma.js'
import { PrismaLstbRepository } from '../../src/lstb/lstb.repository.prisma.js'
import { decryptStringSync, encryptStringSync } from '@47ng/cloak'
import { PrismaClient } from '@prisma/client'
import { createDatabaseAdapter } from '../../src/common/database-adapter.js'
import { resolveFieldEncryptionKey } from '../../src/prisma/field-encryption-key.js'
import { prismaRotationStore, rotationKeys } from '../../src/prisma/field-key-rotation.js'
import { backfillTaxMoney } from '../../src/prisma/tax-money-backfill.js'
import { describe, expect, it, vi } from 'vitest'
import { app, baseUrl, prisma, signUp, useAcceptanceServer } from '../support/acceptance-server.js'

const yearUrl = () => baseUrl + '/v1/steuerjahre/2025/'

/** Fill only the surrounding income needed by the estimate. The amount under test comes from the mask. */
async function incomeForEstimate(cookie: string, type: 'de' | 'ch' | 'rente' = 'de') {
  const headers = { cookie, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
  for (const [questionId, value] of Object.entries({
    job: type === 'rente' ? 'Rente' : 'Angestellt', ausland: type === 'ch' ? 'Ja, in die Schweiz' : 'Nein',
  })) {
    const response = await fetch(yearUrl() + 'interview/antworten', { method: 'POST', headers, body: JSON.stringify({ questionId, value }) })
    expect(response.status, questionId).toBe(200)
  }
  if (type !== 'de') return
  for (const [field, cent] of Object.entries({ bruttoarbeitslohn: 5000001, lohnsteuer: 850001, sozialversicherung: 1000000 })) {
    const response = await fetch(yearUrl() + 'lstb/' + field, { method: 'PUT', headers, body: JSON.stringify({ kind: 'erfasst', value: { cent } }) })
    expect(response.status, field).toBe(200)
  }
}

async function savedEstimate(userId: string) {
  const { runAsDatabaseUser } = await import('../../src/common/database-identity.js')
  const { TaxEstimateService } = await import('../../src/tax-estimate/tax-estimate.service.js')
  const status = await runAsDatabaseUser(userId, () => app.get(TaxEstimateService).getState(userId, 2025))
  if (status.kind !== 'spanne') throw new Error(JSON.stringify(status))
  return status
}

/** Render the actual, saved form instance and reopen the interactive PDF instead of inspecting the input map. */
async function checkPdf(userId: string, formName: string, fields: Record<string, string>) {
  const { PDFDocument } = await import('pdf-lib')
  const { runAsDatabaseUser } = await import('../../src/common/database-identity.js')
  const { PrintoutService } = await import('../../src/printout/printout.service.js')
  const { renderForms, FIELD_SETS } = await import('../../src/printout/form-renderer.js')
  const { forms } = await runAsDatabaseUser(userId, () => app.get(PrintoutService).liveValues(userId, 2025))
  const instance = forms.find(form => form.formular === formName)?.instances[0]
  expect(instance, formName).toBeDefined()
  const bytes = await renderForms(FIELD_SETS[2025]!, instance!.values, {
    templatesDirectory: new URL('../../assets/vordrucke/2025/', import.meta.url), editable: true,
  })
  const pdf = (await PDFDocument.load(bytes)).getForm()
  for (const [key, value] of Object.entries(fields)) expect(pdf.getTextField(key).getText(), key).toBe(value)
}

/** Read the same account over Streamable HTTP, with no direct calls to the assistant service. */
async function checkMcp(userId: string, screen: string, expected: Record<string, { cent: number } | { rappen: number }>, instance?: string) {
  const { rawToken } = await createAssistantToken(userId, 'Money round trip', ['openid', 'steuerdaten:read'])
  const client = new Client({ name: 'money-readback', version: '1' })
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(baseUrl + '/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + rawToken } },
    }))
    const result = await client.callTool({ name: 'maske_lesen', arguments: { screen, taxYear: 2025, nurGefuellte: true, instance } })
    expect(result.isError, screen).not.toBe(true)
    const { felder } = JSON.parse((result.content as { text: string }[])[0]!.text) as { felder: { feld: string; wert: unknown }[] }
    const fields = new Map(felder.map(({ feld, wert }) => [feld, wert]))
    for (const [field, value] of Object.entries(expected)) expect(fields.get(field), screen + '.' + field).toEqual(value)
  } finally {
    await client.close()
  }
}

describe('minor-v1, real HTTP and encrypted Postgres', () => {
  useAcceptanceServer({
    env: {
      TAX_MONEY_STORAGE: 'minor-v1',
      CORS_ALLOWED_ORIGINS: 'https://allowed.example.com',
      GUEST_SESSION_SECRET: 'money-test-secret',
      BETTER_AUTH_SECRET: 'money-test-secret-0123456789-abcdefgh',
      BETTER_AUTH_URL: 'http://127.0.0.1:39992',
    },
    cleanup: async () => {
      await prisma.advisorChatMessage.deleteMany()
      await prisma.advisorConversation.deleteMany()
      await prisma.marking.deleteMany()
      await prisma.assessment.deleteMany()
      await prisma.rentalProperty.deleteMany()
      await prisma.prepaymentNotice.deleteMany()
      await prisma.capital.deleteMany()
      await prisma.pension.deleteMany()
      await prisma.child.deleteMany()
      await prisma.commute.deleteMany()
      await prisma.lstb.deleteMany()
      await prisma.chSalaryCertificate.deleteMany()
      await prisma.interviewAnswer.deleteMany()
      await prisma.taxYear.deleteMany()
      await prisma.taxDataAccessLog.deleteMany()
      await prisma.session.deleteMany()
      await prisma.account.deleteMany()
      await prisma.user.deleteMany()
    },
  })

  it('carries original receipt cents through the draft, persisted chat session and old HTTP display', async () => {
    const { cookie } = await signUp('minor-receipt@example.com')
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const upload = (headers: typeof legacy, rawText: string, stageDraft: boolean) => fetch(baseUrl + '/v1/belege/parse', {
      method: 'POST', headers, body: JSON.stringify({ taxYear: 2025, fileName: 'monitor.pdf', rawText, stageDraft, textSource: 'pdf_text' }),
    })
    const moving = await upload(tagged, 'Spedition Umzug 1.250,49 EUR', false)
    expect(await moving.json()).toMatchObject({ parsed: { amountEur: { cent: 125049 }, originalAmount: { cent: 125049 }, suggestedField: 'umzug-kosten', suggestedValue: { cent: 125100 } } })
    const donation = await upload(legacy, 'Spende 321,49 EUR', false)
    expect(await donation.json()).toMatchObject({ parsed: { amountEur: 321.49, originalAmount: { cent: 32149 }, suggestedValue: '322' } })
    const text = 'Monitor 1.234,01 EUR'
    const old = await upload(legacy, text, false)
    expect(old.status).toBe(200)
    expect(await old.json()).toMatchObject({ parsed: { amountEur: 1234.01, originalAmount: { cent: 123401 }, suggestedValue: '1234.01' } })
    const review = await upload(tagged, "Monitor CHF 1'234.01", true)
    expect(await review.json()).toMatchObject({
      parsed: { originalAmount: { rappen: 123401 }, amountEur: null, suggestedValue: null }, stagedAction: null,
    })
    const receipt = await upload(tagged, text, true)
    const amount = { cent: 123401 }
    const action = { field: 'workEquipmentEur', newValue: amount }
    expect(await receipt.json()).toMatchObject({
      parsed: { amountEur: amount, originalAmount: amount, suggestedValue: amount },
      stagedAction: action,
      assistantMessage: { meta: { action } },
    })
    const url = baseUrl + '/v1/steuerjahre/2025/advisor/session'
    const read = await (await fetch(url, { headers: tagged })).json()
    expect(read).toMatchObject({ messages: [{ meta: { action } }] })
    const installed = await (await fetch(url, { headers: legacy })).json()
    expect(installed).toMatchObject({ messages: [{ meta: { action: { newValue: '1234.01' } } }] })
    expect(taxWire.decode(new URL(url).pathname, read)).toEqual(installed)
  })

  it('returns a one-rappen remainder unchanged in the Swiss scan, card and session', async () => {
    const { cookie } = await signUp('minor-certificate@example.com')
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const rawText = certificate('Muster Kemal', "1'234.01")
    const url = baseUrl + '/v1/belege/parse'
    const scan = (headers: typeof legacy, stageDraft: boolean) => fetch(url, {
      method: 'POST', headers, body: JSON.stringify({ taxYear: 2025, kind: 'chLohnausweis', fileName: 'lohnausweis.pdf', rawText, person: 'A', stageDraft, textSource: 'pdf_text' }),
    })
    const old = await scan(legacy, false)
    expect(old.status).toBe(200)
    expect(await old.json()).toMatchObject({
      chLohnausweis: { fields: expect.arrayContaining([expect.objectContaining({ field: 'quellensteuer', value: 1234.01 })]) },
    })
    const value = { rappen: 123401 }
    const actions = expect.arrayContaining([expect.objectContaining({ field: 'quellensteuer', newValue: value })])
    const current = await scan(tagged, true)
    expect(current.status).toBe(200)
    expect(await current.json()).toMatchObject({
      chLohnausweis: { fields: expect.arrayContaining([expect.objectContaining({ field: 'quellensteuer', value })]) },
      assistantMessage: { meta: { actions } },
    })
    const session = await fetch(baseUrl + '/v1/steuerjahre/2025/advisor/session', { headers: tagged })
    expect(await session.json()).toMatchObject({ messages: [{ meta: { actions } }] })
  })

  it('migrates only the synthetic account and reads the same amount before and after a retry', async () => {
    const { userId } = await signUp('minor-backfill@example.com')
    const keys = rotationKeys(resolveFieldEncryptionKey(process.env))
    const owner = new PrismaClient({ adapter: createDatabaseAdapter() })
    try {
      const row = await owner.lstb.create({ data: {
        userId, taxYear: 2025, lohnsteuer: encryptStringSync('100.01', keys.encryptionKey),
      } })
      const where = { id: row.id }
      const certs = new PrismaLstbRepository(prisma)
      const store = prismaRotationStore(owner)
      const scope = { ownerIds: [userId] }
      expect((await certs.findForUserAndYear(userId, 2025))?.lohnsteuer).toBe(10001)
      expect(await backfillTaxMoney(store, keys, scope)).toMatchObject({ pending: 1, changed: 0 })
      expect((await owner.lstb.findUniqueOrThrow({ where })).lohnsteuer).toBe(row.lohnsteuer)
      expect(await backfillTaxMoney(store, keys, { ...scope, apply: true })).toMatchObject({ changed: 1, unreadable: 0 })
      const migrated = await owner.lstb.findUniqueOrThrow({ where })
      expect(decryptStringSync(migrated.lohnsteuer!, keys.encryptionKey)).toBe('ct1:10001')
      expect(migrated.updatedAt).toEqual(row.updatedAt)
      expect((await certs.findForUserAndYear(userId, 2025))?.lohnsteuer).toBe(10001)
      expect(await backfillTaxMoney(store, keys, { ...scope, apply: true })).toMatchObject({ changed: 0, unreadable: 0 })
    } finally {
      await owner.$disconnect()
    }
  })

  it('applies and undoes a card without confusing the label with the raw prior amount', async () => {
    const { userId, cookie } = await signUp('minor-apply@example.com')
    const year = baseUrl + '/v1/steuerjahre/2025/'
    const tagged = { cookie, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    const previous = { cent: 30033 }
    const response = await fetch(year + 'kapital/kapitalertragsteuer', {
      method: 'PUT', headers: tagged, body: JSON.stringify({ kind: 'erfasst', value: previous }),
    })
    expect(response.status).toBe(200)
    const repo = new PrismaAdvisorRepository(prisma)
    const conversation = await repo.defaultConversation(userId, 2025)
    const action = {
      actionId: 'act-capital', screen: 'kapital', field: 'kapitalertragsteuer', instance: null, status: 'pending',
      label: 'Steuer', reason: 'Vergleich', sourceId: 'estg-9-1', beforeRefundEur: 1, afterRefundEur: 1, deltaEur: 0,
      previousValue: '300,33 €', expectedPreviousValue: '300.33', newValue: '308.64',
    }
    const { id } = await prisma.advisorChatMessage.create({ data: {
      userId, conversationId: conversation.id, taxYear: 2025, role: 'assistant', content: 'Test', metaJson: JSON.stringify({ action }),
    } })
    const mutate = (verb: string) => fetch(year + 'advisor/actions/act-capital/' + verb, { method: 'POST', headers: tagged, body: '{}' })
    const applied = await mutate('apply')
    expect(applied.status).toBe(200)
    expect(await applied.json()).toMatchObject({ action: { previousValue: previous, expectedPreviousValue: previous, newValue: { cent: 30864 } } })
    const data = await prisma.advisorChatMessage.findUniqueOrThrow({ where: { id } })
    expect(data.metaJson).toMatch(/^ad1:/)
    expect(JSON.parse(data.metaJson!.slice(4))).toMatchObject({ action: { previousValue: previous, undoSnapshot: [{ previousValue: previous }] } })
    for (const [headers, expected] of [[tagged, previous], [{ cookie }, '300.33']] as const) {
      const session = await fetch(year + 'advisor/session', { headers })
      expect(await session.json()).toMatchObject({ messages: [{ meta: { action: { previousValue: expected, expectedPreviousValue: expected } } }] })
    }
    expect((await mutate('undo')).status).toBe(200)
    expect(await (await fetch(year + 'kapital', { headers: tagged })).json()).toMatchObject({ kapitalertragsteuer: { value: previous } })
  })

  it('keeps chat drafts, companions and undo values in their own minor units', async () => {
    const { userId, cookie } = await signUp('minor-chat@example.com')
    const repo = new PrismaAdvisorRepository(prisma)
    const conversation = await repo.defaultConversation(userId, 2025)
    const draft = {
      label: 'Test', instance: null, status: 'pending', previousValue: '0 €', reason: 'Vergleich',
      sourceId: 'estg-9-1', beforeRefundEur: 1.01, afterRefundEur: 1, deltaEur: -0.01,
    }
    const meta = { actions: [
      { ...draft, actionId: 'de', screen: 'lstb', field: 'lohnsteuer', newValue: '1234.01', expectedPreviousValue: '0',
        companionFields: { bruttoarbeitslohn: '50000.99' }, companionExpectedValues: { bruttoarbeitslohn: null },
        undoSnapshot: [{ key: 'lstb.lohnsteuer', previousValue: '1.23', appliedValue: '1234.01', previousMarking: null }] },
      { ...draft, actionId: 'ch', screen: 'chLohnausweis', field: 'krankenkasseChf', previousValue: '4000', newValue: '1234.01' },
      { ...draft, actionId: 'days', screen: 'interview', field: 'ch-nichtrueckkehrtage', newValue: '12' },
    ] }
    const { id } = await prisma.advisorChatMessage.create({ data: {
      userId, conversationId: conversation.id, taxYear: 2025, role: 'assistant', content: '1234.01 CHF', metaJson: JSON.stringify(meta),
    } })
    const record = await repo.findMessage(id, userId)
    expect(record?.meta?.actions).toMatchObject([
      { newValue: 123401, beforeRefundEur: 101, afterRefundEur: 100, deltaEur: -1, expectedPreviousValue: 0,
        companionFields: { bruttoarbeitslohn: 5000099 }, companionExpectedValues: { bruttoarbeitslohn: null },
        undoSnapshot: [{ previousValue: 123, appliedValue: 123401 }] },
      { newValue: 123401, previousValue: 400000 }, { newValue: '12' },
    ])
    await repo.updateMessageMeta(id, userId, record!.meta!)
    const saved = await prisma.advisorChatMessage.findUniqueOrThrow({ where: { id } })
    expect(saved.metaJson).toMatch(/^ad1:/)
    expect(JSON.parse(saved.metaJson!.slice(4)).actions).toMatchObject([
      { newValue: { cent: 123401 }, undoSnapshot: [{ previousValue: { cent: 123 }, appliedValue: { cent: 123401 } }] },
      { newValue: { rappen: 123401 }, previousValue: { rappen: 400000 } }, { newValue: '12' },
    ])
    expect((await repo.findMessage(id, userId))?.meta).toEqual(record!.meta)
    const root = baseUrl + '/v1/steuerjahre/2025/advisor/session'
    for (const tagged of [false, true]) {
      const result = await fetch(root, { headers: tagged ? { cookie, 'x-tax-money': 'minor-v1' } : { cookie } })
      expect(result.status).toBe(200)
      const session = await result.json() as { messages: unknown[] }
      expect(session.messages).toMatchObject([{ content: '1234.01 CHF', meta: { actions: [
        { newValue: tagged ? { cent: 123401 } : '1234.01', previousValue: '0 €', deltaEur: tagged ? { cent: -1 } : -0.01 },
        { newValue: tagged ? { rappen: 123401 } : '1234.01', previousValue: tagged ? { rappen: 400000 } : '4000' }, { newValue: '12' },
      ] } }])
      expect(JSON.stringify(session)).not.toContain('undoSnapshot')
    }
  })

  it('distinguishes cents and rappen for proposals and their accepted values', async () => {
    const { userId, cookie } = await signUp('minor-proposals@example.com')
    const root = baseUrl + '/v1/steuerjahre/2025/bestaetigung'
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const repo = new PrismaMarkingRepository(prisma)
    for (const [itemKey, annex, unit] of [
      ['lstb.lohnsteuer', 'anlageN', 'cent'],
      ['chLohnausweis.krankenkasseChf', 'anlageNGre', 'rappen'],
    ] as const) {
      await prisma.marking.create({ data: {
        userId, taxYear: 2025, itemKey, annex, confirmed: true, provenanceKind: 'nutzer',
        proposalValue: '1234.01', proposalProvenanceKind: 'assistent', proposalProvenanceName: 'Test',
      } })
      const record = await repo.find(userId, 2025, itemKey)
      expect(record?.proposal?.value).toBe(123401)
      await repo.save(userId, 2025, record!)
      const stored = await prisma.marking.findFirstOrThrow({ where: { userId, itemKey } })
      expect(stored.proposalValue).toBe(unit === 'cent' ? 'ct1:123401' : 'rp1:123401')
      for (const [headers, expected] of [[tagged, { [unit]: 123401 }], [legacy, '1234.01']] as const) {
        expect(await (await fetch(root, { headers })).json()).toMatchObject({
          annexes: expect.arrayContaining([expect.objectContaining({ annex, values: [
            expect.objectContaining({ key: itemKey, proposal: expect.objectContaining({ value: expected }) }),
          ] })]),
        })
      }
      const accepted = await fetch(root + '/vorschlaege/' + itemKey, {
        method: 'PUT', headers: tagged, body: JSON.stringify({ decision: 'annehmen' }),
      })
      expect(accepted.status).toBe(200)
      expect((await repo.find(userId, 2025, itemKey))?.proposal).toBeNull()
    }
    expect((await new PrismaLstbRepository(prisma).findForUserAndYear(userId, 2025))?.lohnsteuer).toBe(123401)
    expect(await new PrismaChSalaryCertificateRepository(prisma).findForUserAndYear(userId, 2025)).toMatchObject({ krankenkasseChf: 123401 })
  })

  it.each([undefined, 'minor-v1'])('copies a complete notice into the interview once in cents (storage %s)', async (mode) => {
    const { userId, cookie } = await signUp('notice-' + (mode ?? 'legacy') + '@example.com')
    const year = baseUrl + '/v1/steuerjahre/2025/'
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const answers = new PrismaInterviewAnswerRepository(prisma)
    try {
      vi.stubEnv('TAX_MONEY_STORAGE', mode)
      await incomeForEstimate(cookie)
      const before = await savedEstimate(userId)
      for (const [headers, quarter, total] of [[legacy, 1234.56, 493824], [tagged, { cent: 125001 }, 500004]] as const) {
        const response = await fetch(year + 'vorauszahlungen', {
          method: 'PUT', headers, body: JSON.stringify({ amountsEur: Array(4).fill(quarter), noticeDate: '2024-11-14' }),
        })
        expect(response.status).toBe(200)
        expect(await answers.findAllForUserAndYear(userId, 2025)).toContainEqual({ questionId: 'vorauszahlungen-betrag', value: total, updatedAt: expect.any(Date) })
        expect(await savedEstimate(userId)).toMatchObject({
          prepayments: total, result: { from: before.result.from + total, to: before.result.to + total },
        })
        await checkMcp(userId, 'vorauszahlung', { amount1: { cent: total / 4 } })
        // A prepayment changes the balance but is not employer withholding.
        await checkPdf(userId, 'anlage-n', { 'anlN.kz140': '8500,01' })
        for (const [readHeaders, expected] of [[legacy, String(total / 100)], [tagged, { cent: total }]] as const) {
          expect(await (await fetch(year + 'interview', { headers: readHeaders })).json()).toMatchObject({
            answers: { 'vorauszahlungen-gate': 'Ja', 'vorauszahlungen-betrag': expected },
          })
        }
      }
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('distinguishes monetary interview answers from selections, days and deferred values', async () => {
    const { userId, cookie } = await signUp('minor-interview@example.com')
    await incomeForEstimate(cookie, 'de')
    const root = baseUrl + '/v1/steuerjahre/2025/interview'
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const answers = new PrismaInterviewAnswerRepository(prisma)
    const post = (questionId: string, value: unknown, headers: typeof legacy = tagged) => fetch(root + '/antworten', {
      method: 'POST', headers, body: JSON.stringify({ questionId, value }),
    })
    expect((await post('spenden', 'Ja')).status).toBe(200)
    expect((await post('spenden-betrag', '1234', legacy)).status).toBe(200)
    expect(await answers.findAllForUserAndYear(userId, 2025)).toContainEqual({ questionId: 'spenden-betrag', value: 123400, updatedAt: expect.any(Date) })
    expect((await post('spenden-betrag', { rappen: 123400 })).status).toBe(400)
    expect((await post('spenden-betrag', { cent: 123401 })).status).toBe(400)
    expect((await post('spenden-betrag', { cent: 0 })).status).toBe(200)
    expect(await (await fetch(root, { headers: tagged })).json()).toMatchObject({ answers: { 'spenden-betrag': { cent: 0 } } })
    expect((await post('spenden-betrag', { cent: 32100 })).status).toBe(200)
    await checkMcp(userId, 'interview', { 'spenden-betrag': { cent: 32100 } })
    expect(await savedEstimate(userId)).toMatchObject({ specialExpenses: 32100 })
    await checkPdf(userId, 'anlage-sonderausgaben', { 'anlSo.spenden': '321' })
    expect((await post('ch-wohnsitz', 'Deutschland')).status).toBe(200)
    expect((await post('ch-nichtrueckkehrtage', 12)).status).toBe(400)
    expect((await post('ch-nichtrueckkehrtage', '12')).status).toBe(200)
    for (const [headers, expected] of [[tagged, { cent: 32100 }], [legacy, '321']] as const) {
      expect(await (await fetch(root, { headers })).json()).toMatchObject({
        answers: { spenden: 'Ja', 'spenden-betrag': expected, 'ch-nichtrueckkehrtage': '12' },
      })
    }
    const nextYear = baseUrl + '/v1/steuerjahre/2026/'
    expect((await fetch(baseUrl + '/v1/eulen-modus/einstellung', {
      method: 'PUT', headers: legacy, body: JSON.stringify({ enabled: true }),
    })).status).toBe(200)
    // Older interviews recorded these two answers. The current interview writes the commute mask instead.
    await answers.write({ userId, taxYear: 2026, questionId: 'homeoffice', value: 'Fast immer', openItems: 0 })
    await answers.write({ userId, taxYear: 2026, questionId: 'tage', value: '210', openItems: 0 })
    for (const [headers, expected, minimum] of [[tagged, { cent: 9600 }, { cent: 2500 }], [legacy, 96, 25]] as const) {
      const cards = await (await fetch(nextYear + 'eulen-karten', { headers })).json() as { cards: unknown[] }
      expect(cards).toMatchObject({
        cards: expect.arrayContaining([
          expect.objectContaining({ amountEur: expected, message: expect.stringContaining('321 €') }),
          expect.objectContaining({ paths: expect.arrayContaining([expect.objectContaining({ amountEur: headers === tagged ? { cent: 126000 } : 1260 })]) }),
        ]),
      })
      const session = await (await fetch(nextYear + 'advisor/session', { headers })).json()
      expect(session).toMatchObject({ openCards: cards.cards })
      expect(await (await fetch(nextYear + 'fristen', { headers })).json()).toMatchObject({
        lateFilingSurcharge: { minimumRateEur: minimum, percentPerMonth: 0.25 },
      })
    }
    expect((await post('spenden-betrag', 'spaeter')).status).toBe(200)
    expect(await answers.findAllForUserAndYear(userId, 2025)).toContainEqual({ questionId: 'spenden-betrag', value: 'spaeter', updatedAt: expect.any(Date) })
  })

  it('uses cents for the signed assessment and its reconciliation with the exact wage from a different mask', async () => {
    const { userId, cookie } = await signUp('minor-assessment@example.com')
    await incomeForEstimate(cookie, 'de')
    const year = baseUrl + '/v1/steuerjahre/2025/'
    const root = year + 'bescheid'
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const assessment = new PrismaAssessmentRepository(prisma)
    const put = (path: string, value: unknown, headers: typeof legacy = tagged) => fetch(year + path, {
      method: 'PUT', headers, body: JSON.stringify({ kind: 'erfasst', value }),
    })
    expect((await fetch(year + 'interview/antworten', {
      method: 'POST', headers: tagged, body: JSON.stringify({ questionId: 'job', value: 'Angestellt' }),
    })).status).toBe(200)
    expect((await put('lstb/bruttoarbeitslohn', { cent: 5000001 })).status).toBe(200)
    const before = await savedEstimate(userId)
    expect(before).toMatchObject({ anrechnung: 850001, breakdown: { persons: [{ grossWageEur: 5000001 }] } })
    expect((await put('bescheid/feld/erstattung', -1234.01, legacy)).status).toBe(200)
    expect(await assessment.findForUserAndYear(userId, 2025)).toMatchObject({ fields: { erstattung: -123401 } })
    expect((await put('bescheid/feld/einnahmen', { cent: 5000000 })).status).toBe(200)
    expect((await put('bescheid/feld/sonderausgaben', { cent: 31000 })).status).toBe(200)
    // The assessed amount belongs to reconciliation. It cannot change the declared wage or the estimate.
    expect(await savedEstimate(userId)).toEqual(before)
    await checkPdf(userId, 'anlage-n', { 'anlN.kz110': '50000', 'anlN.kz140': '8500,01' })
    await checkMcp(userId, 'assessment', { erstattung: { cent: -123401 }, einnahmen: { cent: 5000000 } })
    expect((await put('bescheid/feld/erstattung', { rappen: 100 })).status).toBe(400)
    expect((await put('bescheid/feld/sonderausgaben', { cent: 1 })).status).toBe(400)
    expect(await assessment.findForUserAndYear(userId, 2025)).toMatchObject({
      fields: { einnahmen: 5000000, erstattung: -123401 }, positions: { sonderausgaben: 31000 },
    })
    const read = async (headers: typeof legacy) => (await fetch(root, { headers })).json()
    expect(await read(tagged)).toMatchObject({
      fields: expect.arrayContaining([{ id: 'erstattung', kind: 'erfasst', value: { cent: -123401 } }]),
      reconciliation: { deviations: [] },
    })
    expect(await read(legacy)).toMatchObject({
      fields: expect.arrayContaining([{ id: 'erstattung', kind: 'erfasst', value: -1234.01 }]),
      reconciliation: { deviations: [] },
    })
  })

  it('distinguishes rent and repairs from years and shares, including untagged address text', async () => {
    const { userId, cookie } = await signUp('minor-rental@example.com')
    await incomeForEstimate(cookie, 'de')
    const root = baseUrl + '/v1/steuerjahre/2025/vermietung'
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const rental = new PrismaRentalRepository(prisma)
    const created = await fetch(root + '/objekte', { method: 'POST', headers: tagged, body: '{}' })
    expect(created.status).toBe(201)
    const id = (await created.json() as { properties: { id: string }[] }).properties[0]!.id
    const put = (field: string, value: unknown, headers: typeof legacy = tagged) => fetch(root + '/objekte/' + id + '/' + field, {
      method: 'PUT', headers, body: JSON.stringify(field === 'adresse' ? value : { kind: 'erfasst', value }),
    })
    expect((await put('mieteinnahmen', 12001, legacy)).status).toBe(200)
    expect(await rental.listForUserAndYear(userId, 2025)).toMatchObject([{ mieteinnahmen: 1200100 }])
    expect((await put('anschaffungskosten', { cent: 20000000 })).status).toBe(200)
    expect((await put('baujahr', 1999)).status).toBe(200)
    expect((await put('werbungskosten', { cent: 150000 })).status).toBe(200)
    expect((await put('adresse', { umlagen: '99', anteilA: '50' }, legacy)).status).toBe(200)
    expect((await put('adresse', { schuldzinsen: { cent: 10000 }, erhaltungsaufwand: [{ betrag: { cent: 4900 } }] })).status).toBe(200)
    const owner = new PrismaClient({ adapter: createDatabaseAdapter() })
    try {
      const row = await owner.rentalProperty.findFirstOrThrow({ where: { userId, taxYear: 2025 } })
      const keys = rotationKeys(resolveFieldEncryptionKey(process.env))
      expect(decryptStringSync(row.mieteinnahmen!, keys.encryptionKey)).toBe('ct1:1200100')
      expect(decryptStringSync(row.erhaltungsaufwand!, keys.encryptionKey)).toBe('[{"betragCent":4900,"datum":null}]')
    } finally {
      await owner.$disconnect()
    }
    await checkMcp(userId, 'vermietung', { mieteinnahmen: { cent: 1200100 }, werbungskosten: { cent: 150000 } }, id)
    expect(await savedEstimate(userId)).toMatchObject({ breakdown: { rentalSurplusEur: 645100 } })
    await checkPdf(userId, 'anlage-v', { 'anlV.kz01': '12001', 'anlV.kz49': '1500', 'anlV.kz33': '100', 'anlV.kz36': '49' })
    expect((await put('mieteinnahmen', { cent: 1 })).status).toBe(400)
    expect((await put('adresse', { umlagen: { rappen: 1600 } })).status).toBe(400)
    expect(await rental.listForUserAndYear(userId, 2025)).toMatchObject([{
      umlagen: 9900, schuldzinsen: 10000, anteilA: '50', erhaltungsaufwand: [{ betrag: 4900, datum: null }],
    }])
    const read = async (headers: typeof legacy) => (await fetch(root, { headers })).json()
    expect(await read(tagged)).toMatchObject({
      properties: [{ baujahr: { value: 1999 }, erhaltungsaufwand: [{ betrag: { cent: 4900 } }], umlagen: { cent: 9900 } }],
      status: { einnahmen: { cent: 1200100 }, depreciation: { cent: 400000 }, werbungskosten: { cent: 154900 } },
    })
    expect(await read(legacy)).toMatchObject({
      properties: [{ mieteinnahmen: { value: 12001 }, erhaltungsaufwand: [{ betrag: 49 }], umlagen: '99', schuldzinsen: '100' }],
      status: { depreciation: 4000, werbungskosten: 1549 },
    })
  })

  it('distinguishes capital amounts from the owner, preserving every cent of the comparison', async () => {
    const { userId, cookie } = await signUp('minor-capital@example.com')
    const year = baseUrl + '/v1/steuerjahre/2025/'
    const root = year + 'kapital'
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const capital = new PrismaCapitalRepository(prisma)
    const put = (field: string, value: unknown, headers: typeof legacy = tagged) => fetch(year + field, {
      method: 'PUT', headers, body: JSON.stringify({ kind: 'erfasst', value }),
    })
    expect((await put('kapital/kapitalertraege', 20000, legacy)).status).toBe(200)
    expect(await capital.findForUserAndYear(userId, 2025)).toMatchObject({ kapitalertraege: 2000000 })
    expect((await put('kapital/kapitalertragsteuer', { cent: 475000 })).status).toBe(200)
    expect((await put('kapital/solidaritaetszuschlag', { rappen: 26100 })).status).toBe(400)
    expect((await put('kapital/kapitalertraege', { cent: 1 })).status).toBe(400)
    expect((await put('kapital/kirchensteuer', { cent: 1 })).status).toBe(200)
    expect((await put('kapital/kapitalertragsteuer', 308.64, legacy)).status).toBe(200)
    expect((await put('kapital/solidaritaetszuschlag', { cent: 1697 })).status).toBe(200)
    expect(await capital.findForUserAndYear(userId, 2025)).toMatchObject({
      kapitalertragsteuer: 30864, solidaritaetszuschlag: 1697, kirchensteuer: 1,
    })
    expect((await fetch(root + '/inhaber', { method: 'PUT', headers: tagged, body: JSON.stringify({ inhaber: 'A' }) })).status).toBe(200)
    expect(await (await fetch(root, { headers: tagged })).json()).toMatchObject({
      inhaber: 'A', kapitalertraege: { value: { cent: 2000000 } }, kapitalertragsteuer: { value: { cent: 30864 } }, status: { einnahmen: { cent: 2000000 } },
    })
    expect(await (await fetch(root, { headers: legacy })).json()).toMatchObject({ kapitalertragsteuer: { value: 308.64 }, solidaritaetszuschlag: { value: 16.97 }, kirchensteuer: { value: 0.01 } })
    for (const [questionId, value] of Object.entries({
      job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', dhf: 'Nein', umzug: 'Nein', abfindung: 'Nein',
      lohnersatz: 'Nein', einkuenfte: 'Kapitalerträge', 'kap-depot': 'Deutscher Broker',
    })) {
      const result = await fetch(year + 'interview/antworten', { method: 'POST', headers: tagged, body: JSON.stringify({ questionId, value }) })
      expect(result.status, questionId).toBe(200)
    }
    for (const [field, cent] of Object.entries({ bruttoarbeitslohn: 6000001, lohnsteuer: 950000, sozialversicherung: 1200000 })) {
      expect((await put('lstb/' + field, { cent })).status).toBe(200)
    }
    const read = async (headers: typeof legacy) => (await fetch(root + '/guenstigerpruefung', { headers })).json()
    await checkMcp(userId, 'kapital', { kirchensteuer: { cent: 1 }, kapitalertragsteuer: { cent: 30864 } })
    expect((await put('kapital/sparerPauschbetrag', { cent: 0 })).status).toBe(200)
    // Payroll + capital withholding + Soli. The separate church credit is printed on Kz 282.
    // The breakdown has capital income tax alone, the comparison below includes Soli.
    expect(await savedEstimate(userId)).toMatchObject({ anrechnung: 950000 + 30864 + 1697, breakdown: { capitalFlatTaxEur: 475000 } })
    await checkPdf(userId, 'anlage-kap', { 'anlKap.kz280': '308,64', 'anlKap.kz281': '16,97', 'anlKap.kz282': '0,01' })
    expect(await read(tagged)).toMatchObject({ flatRateTax: { cent: 501125 }, provenance: { kapitalertraege: { cent: 2000000 } } })
    expect(await read(legacy)).toMatchObject({ flatRateTax: 5011.25, provenance: { kapitalertraege: 20000 } })
  })

  it('keeps contributions through preview, legacy and tagged HTTP without rounding to whole euros', async () => {
    const { cookie } = await signUp('minor-preview@example.com')
    const root = baseUrl + '/v1/steuerjahre/2025/'
    const headers = { cookie, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    for (const [questionId, value] of Object.entries({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })) {
      const result = await fetch(root + 'interview/antworten', { method: 'POST', headers, body: JSON.stringify({ questionId, value }) })
      expect(result.status, questionId).toBe(200)
    }
    for (const [field, cent] of Object.entries({ bruttoarbeitslohn: 4800001, lohnsteuer: 710000 })) {
      const result = await fetch(root + 'lstb/' + field, { method: 'PUT', headers, body: JSON.stringify({ kind: 'erfasst', value: { cent } }) })
      expect(result.status, field).toBe(200)
    }
    const lines = { rvArbeitnehmer: 4464.01, rvArbeitgeber: 4464, kvArbeitnehmer: 3900, pvArbeitnehmer: 900, avArbeitnehmer: 624 }
    const written = await fetch(root + 'lstb-zeilen', { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(lines) })
    expect(written.status).toBe(200)
    const subsidies = await fetch(root + 'lstb-zuschuesse', { method: 'PUT', headers, body: JSON.stringify({ zuschuesseKvPv: { cent: 0 } }) })
    expect(subsidies.status).toBe(200)
    const url = baseUrl + '/v1/steuerjahre/2026/vorschau'
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-03-15T12:00:00Z'))
      const tagged = await (await fetch(url, { headers })).json()
      expect(tagged).toMatchObject({
        taxYear: 2026, basedOnYear: 2025, estimate: { kind: 'spanne' },
        levers: expect.arrayContaining([expect.objectContaining({ id: 'altersvorsorge', enteredEur: { cent: 892801 }, roomEur: { cent: 2189799 } })]),
      })
      const legacy = await (await fetch(url, { headers: { cookie } })).json()
      expect(legacy).toMatchObject({ levers: expect.arrayContaining([expect.objectContaining({ id: 'altersvorsorge', enteredEur: 8928.01, roomEur: 21897.99 })]) })
      expect(taxWire.decode(new URL(url).pathname, tagged)).toEqual(legacy)
    } finally {
      vi.useRealTimers()
    }
  })

  it('carries an employee’s prior-year figures into the allowance with matching old and new ranges', async () => {
    const { cookie } = await signUp('minor-allowance@example.com')
    const root = baseUrl + '/v1/steuerjahre/2025/'
    const headers = { cookie, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    for (const [questionId, value] of Object.entries({
      job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', dhf: 'Nein', umzug: 'Nein', abfindung: 'Nein',
      lohnersatz: 'Nein', spenden: 'Ja', 'spenden-betrag': { cent: 150000 },
    })) {
      const result = await fetch(root + 'interview/antworten', { method: 'POST', headers, body: JSON.stringify({ questionId, value }) })
      expect(result.status, questionId).toBe(200)
    }
    for (const [field, cent] of Object.entries({ bruttoarbeitslohn: 6000001, lohnsteuer: 950000, sozialversicherung: 1200000 })) {
      const result = await fetch(root + 'lstb/' + field, { method: 'PUT', headers, body: JSON.stringify({ kind: 'erfasst', value: { cent } }) })
      expect(result.status, field).toBe(200)
    }
    const url = baseUrl + '/v1/steuerjahre/2026/lohnsteuer-freibetrag'
    const calendar = vi.spyOn(deadlines, 'todayInBerlin').mockReturnValue('2026-03-15')
    try {
      const proposal = await (await fetch(url, { headers })).json()
      expect(proposal).toMatchObject({
        state: 'vorschlag', months: 9, limitEur: { cent: 60000 }, annualEur: { cent: 146400 },
        parts: { specialExpensesEur: { cent: 146400 } },
        perPerson: [{ annualEur: { cent: 146400 }, monthlyEur: { cent: 16267 } }],
        monthly: { from: { cent: 5889 }, to: { cent: 5967 } }, annual: { from: { cent: 53000 }, to: { cent: 53700 } },
      })
      expect(taxWire.decode(new URL(url).pathname, proposal)).toEqual(await (await fetch(url, { headers: { cookie } })).json())
    } finally {
      calendar.mockRestore()
    }
  })

  it('distinguishes pension amounts from the pension start year and age in the same field DTO', async () => {
    const { userId, cookie } = await signUp('minor-pension@example.com')
    await incomeForEstimate(cookie, 'rente')
    const root = baseUrl + '/v1/steuerjahre/2025/rente'
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const pensions = new PrismaPensionRepository(prisma)
    const put = (field: string, value: unknown, headers: typeof legacy = tagged) => fetch(root + '/' + field, {
      method: 'PUT', headers, body: JSON.stringify(field === 'art' ? { kind: value } : { kind: 'erfasst', value }),
    })
    expect((await put('art', 'GesetzlicheRente')).status).toBe(200)
    expect((await put('jahresbetrag', 20001, legacy)).status).toBe(200)
    expect((await pensions.findForUserAndYear(userId, 2025))?.jahresbetrag).toBe(2000100)
    expect((await put('rentenbeginnJahr', 2025)).status).toBe(200)
    expect((await put('alterBeiRentenbeginn', 65)).status).toBe(200)
    const read = async (headers: typeof legacy) => (await fetch(root, { headers })).json()
    expect(await read(tagged)).toMatchObject({
      jahresbetrag: { value: { cent: 2000100 } }, rentenbeginnJahr: { value: 2025 }, alterBeiRentenbeginn: { value: 65 },
      status: { einnahmen: { cent: 1670100 } }, items: [{ amount: { cent: 1670100 } }],
    })
    expect((await put('jahresbetrag', { cent: 2000200 })).status).toBe(200)
    expect((await put('rentenbeginnJahr', 2020)).status).toBe(200)
    expect((await put('rentenfreibetrag', { cent: 400000 })).status).toBe(200)
    expect(await read(legacy)).toMatchObject({
      jahresbetrag: { value: 20002 }, rentenfreibetrag: { value: 4000 }, rentenbeginnJahr: { value: 2020 }, status: { einnahmen: 16002 },
    })
    await checkMcp(userId, 'rente', { jahresbetrag: { cent: 2000200 }, rentenfreibetrag: { cent: 400000 } })
    expect(await savedEstimate(userId)).toMatchObject({ breakdown: { totalIncomeEur: 1590000 } })
    await checkPdf(userId, 'anlage-r', { 'anlR.kz101': '20002' })
    expect((await put('jahresbetrag', { rappen: 123400 })).status).toBe(400)
    expect((await put('jahresbetrag', { cent: 123401 })).status).toBe(400)
  })

  it('keeps monetary child fields as cents through legacy create, tagged edit, reads and allowance totals', async () => {
    const { userId, cookie } = await signUp('minor-children@example.com')
    await incomeForEstimate(cookie, 'de')
    const root = baseUrl + '/v1/steuerjahre/2025/kinder'
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const children = new PrismaChildRepository(prisma)
    const result = await fetch(root, { method: 'POST', headers: legacy, body: JSON.stringify({
      firstName: 'Lina', lastName: 'Muster', geburtsdatum: '2020-03-15', childcareEur: '1234',
      healthBasicEur: '1050', careEur: '0', swissFamilyAllowanceEur: '2000',
    }) })
    expect(result.status).toBe(201)
    const [child] = await children.listForUserAndYear(userId, 2025)
    expect(child).toMatchObject({ childcareEur: 123400, healthBasicEur: 105000, careEur: 0, swissFamilyAllowanceEur: 200000 })
    const edit = (body: object) => fetch(root + '/' + child!.id, { method: 'PUT', headers: tagged, body: JSON.stringify(body) })
    expect((await edit({ childcareEur: { cent: 150000 }, childBenefitClaimEur: { cent: 306000 } })).status).toBe(200)
    expect(await children.listForUserAndYear(userId, 2025)).toMatchObject([{ childcareEur: 150000, childBenefitClaimEur: 306000 }])
    const read = async (headers: typeof legacy) => (await fetch(root, { headers })).json()
    expect(await read(tagged)).toMatchObject({
      kinder: [{ childcareEur: { cent: 150000 }, careEur: { cent: 0 }, differentialChildBenefitEur: { cent: 106000 } }],
      childBenefitSum: { cent: 306000 }, swissFamilyAllowanceSum: { cent: 200000 },
    })
    expect(await read(legacy)).toMatchObject({
      kinder: [{ childcareEur: '1500', careEur: '0', differentialChildBenefitEur: '1060' }],
      childBenefitSum: 3060, swissFamilyAllowanceSum: 2000,
    })
    await checkMcp(userId, 'kind', { childcareEur: { cent: 150000 }, childBenefitClaimEur: { cent: 306000 } }, child!.id)
    expect(await savedEstimate(userId)).toMatchObject({ specialExpenses: 120000 })
    await checkPdf(userId, 'anlage-kind', { 'anlKind.kz51': '1500' })
    expect((await edit({ careEur: { rappen: 12500 } })).status).toBe(400)
    expect((await edit({ childcareEur: { cent: 150001 } })).status).toBe(400)
  })

  it('keeps expense cents at the commute repository boundary in either HTTP version', async () => {
    const { userId, cookie } = await signUp('minor-commute@example.com')
    await incomeForEstimate(cookie, 'de')
    const root = baseUrl + '/v1/steuerjahre/2025/arbeitsweg'
    const legacy = { cookie, 'content-type': 'application/json' }
    const tagged = { ...legacy, 'x-tax-money': 'minor-v1' }
    const repository = new PrismaCommuteRepository(prisma)
    const inputs = {
      workdays: [1, 2, 3, 4, 5], vacationDays: 0, sickDays: 0, homeOfficeDays: 0,
      oneWayKm: 10, transport: 'pkw', workplace: null, travelDays: 210,
    }
    const put = (workEquipmentEur: unknown, headers: typeof legacy) => fetch(root, {
      method: 'PUT', headers, body: JSON.stringify({ ...inputs, workEquipmentEur }),
    })
    for (const headers of [legacy, tagged]) {
      const expected = headers === legacy ? 1234.01 : { cent: 123401 }
      const result = await put(expected, headers)
      expect(result.status).toBe(200)
      expect(await result.json()).toMatchObject({ inputs: { workEquipmentEur: expected }, commuterAllowance: headers === legacy ? 630 : { cent: 63000 } })
      expect(await repository.findForUserAndYear(userId, 2025)).toMatchObject({ workEquipmentEur: 123401, travelDays: 210 })
      for (const read of [legacy, tagged]) {
        expect(await (await fetch(root, { headers: read })).json()).toMatchObject({
          inputs: { workEquipmentEur: read === legacy ? 1234.01 : { cent: 123401 } },
        })
      }
    }
    const owner = new PrismaClient({ adapter: createDatabaseAdapter() })
    try {
      const row = await owner.commute.findFirstOrThrow({ where: { userId, taxYear: 2025 } })
      const keys = rotationKeys(resolveFieldEncryptionKey(process.env))
      expect(decryptStringSync(row.workEquipmentEur!, keys.encryptionKey)).toBe('ct1:123401')
    } finally {
      await owner.$disconnect()
    }
    await checkMcp(userId, 'commute', { workEquipmentEur: { cent: 123401 } })
    expect(await savedEstimate(userId)).toMatchObject({ werbungskosten: 186500 })
    await checkPdf(userId, 'anlage-n', { 'anlN.kz320': '1235' })
    expect((await put({ rappen: 123401 }, tagged)).status).toBe(400)
    expect((await put({ cent: 100000001 }, tagged)).status).toBe(400)
    expect((await put(0.001, legacy)).status).toBe(400)
  })

  it('keeps individual rappen in the Swiss certificate, N-Gre and encrypted columns across both versions', async () => {
    const { userId, cookie } = await signUp('minor-swiss@example.com')
    await incomeForEstimate(cookie, 'ch')
    const root = baseUrl + '/v1/steuerjahre/2025/ch-lohnausweis'
    const legacy = { cookie, 'content-type': 'application/json' }
    const headers = { ...legacy, 'x-tax-money': 'minor-v1' }
    const put = (field: string, value: unknown, tagged = true) => fetch(root + '/' + field, {
      method: 'PUT', headers: tagged ? headers : legacy, body: JSON.stringify(value),
    })
    for (const [questionId, value] of [['ch-wohnsitz', 'Deutschland'], ['ch-nichtrueckkehrtage', '10']]) {
      const result = await fetch(baseUrl + '/v1/steuerjahre/2025/interview/antworten', {
        method: 'POST', headers, body: JSON.stringify({ questionId, value }),
      })
      expect(result.status).toBe(200)
    }
    expect((await put('wechselkurs', { month: '2025', rate: 1.065, mode: 'jahresdurchschnitt' })).status).toBe(200)
    expect((await put('bruttolohn-total', { kind: 'erfasst', value: 1234.01 }, false)).status).toBe(200)
    expect((await put('andere-leistungen', { kind: 'erfasst', value: { rappen: -1 } })).status).toBe(200)
    for (const [field, rappen] of [['ahv-beitraege', 7130], ['quellensteuer', 3501], ['berufliche-vorsorge', 1000]] as const) {
      expect((await put(field, { kind: 'erfasst', value: { rappen } })).status, field).toBe(200)
    }
    expect((await put('n-gre', {
      familienzulagenChf: { rappen: 12001 }, agreedDays: 220, nbuvArbeitgeberProzent: 50, specialCases: false,
      krankentaggeldChf: { rappen: 0 }, pkArbeitnehmerChf: { rappen: 1000 }, pkArbeitgeberChf: { rappen: 1000 }, taggeldQuelle: 'kein',
    })).status).toBe(200)
    const pending = await fetch(yearUrl() + 'steuerschaetzung', { headers })
    expect(pending.status).toBe(200)
    expect(await pending.json()).toMatchObject({ kind: 'offen', missing: expect.arrayContaining(['zulage-bruttolohn']) })
    expect((await put('n-gre', { familienzulagenImBruttolohn: true })).status).toBe(200)
    // ADR-0094: the assessed credit rounds up. The form keeps the actual converted hundredths.
    expect(await savedEstimate(userId)).toMatchObject({ anrechnung: 3800 })
    await checkPdf(userId, 'anlage-n-gre', {
      'anlNGre.z6Chf': '1234', 'anlNGre.z8Chf': '120', 'anlNGre.z15Chf': '1114', 'anlNGre.z25Chf': '35,01', 'anlNGre.z25Eur': '37,29',
    })
    await checkMcp(userId, 'chLohnausweis', { quellensteuer: { rappen: 3501 }, 'bruttolohn-total': { rappen: 123401 }, 'andere-leistungen': { rappen: -1 }, familienzulagenChf: { rappen: 12001 } })
    for (const value of [{ cent: 123401 }, { rappen: 1234.01 }, 123401, { rappen: -1 }]) {
      expect((await put('bruttolohn-total', { kind: 'erfasst', value })).status).toBe(400)
    }
    const certs = new PrismaChSalaryCertificateRepository(prisma)
    expect(await certs.findForUserAndYear(userId, 2025)).toMatchObject({
      fields: { 'bruttolohn-total': 123401, 'andere-leistungen': -1 },
      nGre: { familienzulagenChf: 12001, familienzulagenImBruttolohn: true, agreedDays: '220', nbuvArbeitgeberProzent: '50' },
    })
    const owner = new PrismaClient({ adapter: createDatabaseAdapter() })
    try {
      const row = await owner.chSalaryCertificate.findFirstOrThrow({ where: { userId, taxYear: 2025 } })
      const keys = rotationKeys(resolveFieldEncryptionKey(process.env))
      expect(decryptStringSync(row.grossWageTotal!, keys.encryptionKey)).toBe('rp1:123401')
      expect(decryptStringSync(row.familienzulagenChf!, keys.encryptionKey)).toBe('rp1:12001')
    } finally {
      await owner.$disconnect()
    }
    for (const tagged of [true, false]) {
      const body = await (await fetch(root, { headers: tagged ? headers : legacy })).json()
      expect(body).toMatchObject({
        fields: expect.arrayContaining([
          expect.objectContaining({ id: 'bruttolohn-total', value: tagged ? { rappen: 123401 } : 1234.01 }),
          expect.objectContaining({ id: 'andere-leistungen', value: tagged ? { rappen: -1 } : -0.01 }),
        ]),
        items: expect.arrayContaining([expect.objectContaining({
          kind: 'Bruttolohn',
          amountChf: tagged ? { rappen: 123401 } : 1234.01,
          amountEur: tagged ? { cent: 131422 } : 1314.22,
        })]),
        foldStatus: { einnahmen: tagged ? { cent: 131422 } : 1314.22 },
        nGre: { familienzulagenChf: tagged ? { rappen: 12001 } : 120.01, agreedDays: 220, nbuvArbeitgeberProzent: 50 },
      })
    }
    expect((await put('n-gre', { familienzulagenImBruttolohn: false })).status).toBe(200)
    await checkPdf(userId, 'anlage-n-gre', { 'anlNGre.z6Chf': '1234', 'anlNGre.z8Chf': '0', 'anlNGre.z15Chf': '1234' })
    expect((await certs.findForUserAndYear(userId, 2025))?.nGre).toMatchObject({ familienzulagenChf: 12001, familienzulagenImBruttolohn: false })
  })

  it('reads legacy amounts, refuses currency errors and preserves a cent or a rappen across requests', async () => {
    const { userId, cookie } = await signUp('minor-transport@example.com')
    const root = baseUrl + '/v1/steuerjahre/2025/'
    const headers = { cookie, 'content-type': 'application/json', 'x-tax-money': 'minor-v1' }
    const send = (path: string, body: unknown) => fetch(root + path, { method: 'PUT', headers, body: JSON.stringify(body) })
    const subCent = await fetch(root + 'lstb', {
      method: 'PUT', headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ bruttoarbeitslohn: 0.015, lohnsteuer: 0, sozialversicherung: 0 }),
    })
    expect(subCent.status).toBe(400)
    expect(await subCent.json()).toMatchObject({ code: 'VALIDATION_FAILED', fields: [{ field: 'bruttoarbeitslohn' }] })
    const nested = await send('lstb', { bruttoarbeitslohn: { cent: 20 }, lines: { kirchensteuer: { rappen: 1 } } })
    expect(nested.status).toBe(400)
    expect(await nested.json()).toMatchObject({ code: 'MONEY_UNIT_INVALID', fields: [{ field: 'lines.kirchensteuer' }] })
    const rollover = await fetch(root + 'uebernahme', { headers: { cookie } })
    const negotiated = await fetch(root + 'uebernahme', { headers })
    expect(rollover.status).toBe(200)
    expect(negotiated.status).toBe(rollover.status)
    expect(await negotiated.json()).toEqual(await rollover.json())
    const unknown = await fetch(root + 'uebernahme', { headers: { ...headers, 'x-tax-money': 'minor-v99' } })
    expect(unknown.status).toBe(400)
    expect(await unknown.json()).toMatchObject({ code: 'MONEY_VERSION_INVALID' })
    const old = await fetch(root + 'lstb/bruttoarbeitslohn', { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'erfasst', value: 50000 }) })
    expect(old.ok).toBe(true)
    const update = await send('lstb/lohnsteuer', { kind: 'erfasst', value: { cent: 150001 } })
    expect(update.status).toBe(200)
    expect(update.headers.get('x-tax-money')).toBe('minor-v1')
    for (const value of [1500, '15.00', { rappen: 1500 }, { cent: 15.01 }, { cent: 1500, rappen: 1500 }]) {
      const wrong = await send('lstb/lohnsteuer', { kind: 'erfasst', value })
      expect(wrong.status).toBe(400)
      expect(await wrong.json()).toMatchObject({ code: 'MONEY_UNIT_INVALID' })
    }
    expect(await (await fetch(root + 'lstb', { headers })).json()).toMatchObject({
      lohnsteuer: { value: { cent: 150001 } }, bruttoarbeitslohn: { value: { cent: 5000000 } },
    })
    expect(await (await fetch(root + 'lstb', { headers: { cookie } })).json()).toMatchObject({ lohnsteuer: { value: 1500.01 } })
    await checkMcp(userId, 'lstb', { lohnsteuer: { cent: 150001 } })
    await checkPdf(userId, 'anlage-n', { 'anlN.kz110': '50000', 'anlN.kz140': '1500,01' })
    const setGross = (cent: number) => send('lstb/bruttoarbeitslohn', { kind: 'erfasst', value: { cent } })
    expect((await setGross(5200050)).status).toBe(200)
    expect(await (await fetch(root + 'lstb', { headers })).json()).toMatchObject({ bruttoarbeitslohn: { value: { cent: 5200050 } } })
    expect(await (await fetch(root + 'lstb', { headers: { cookie } })).json()).toMatchObject({ bruttoarbeitslohn: { value: 52000.50 } })
    expect((await setGross(5000000)).status).toBe(200)
    const compare = (params: string) => fetch(root + 'veranlagungsartenvergleich?verheiratet=true&' + params, { headers })
    for (const params of ['zveB=20000', 'zveBCent=2000001', 'zveBCent=5.1', 'zveBCent=1&zveB=1', 'zveBCent=100&zveBCent=100']) {
      const wrong = await compare(params)
      expect(wrong.status).toBe(400)
      expect(await wrong.json()).toMatchObject({ code: 'MONEY_UNIT_INVALID' })
    }
    const result = await compare('zveBCent=2000000')
    expect(result.status).toBe(200)
    for (const [questionId, value] of [['job', 'Angestellt'], ['ausland', 'Nein'], ['kinder', '1 Kind'], ['familienstand', 'Verheiratet']]) {
      const answer = await fetch(root + 'interview/antworten', { method: 'POST', headers, body: JSON.stringify({ questionId, value }) })
      expect(answer.status).toBe(200)
    }
    const taggedFiling = await compare('zveBCent=2000000')
    const legacyFiling = await fetch(root + 'veranlagungsartenvergleich?verheiratet=true&zveB=20000', { headers: { cookie } })
    expect(taggedFiling.status).toBe(200)
    expect(legacyFiling.status).toBe(200)
    const filing = await taggedFiling.json()
    expect(filing).toMatchObject({
      provenance: { zveA: { cent: 5000000 }, zveB: { cent: 2000000 } },
      single: { cent: expect.any(Number) }, joint: { cent: expect.any(Number) }, delta: { cent: expect.any(Number) },
    })
    expect(taxWire.decode('/v1/steuerjahre/2025/veranlagungsartenvergleich', filing)).toEqual(await legacyFiling.json())
    for (const invalid of ['zveB=20000.001', 'zveB=20000&zveB=20000']) {
      const wrong = await fetch(root + 'veranlagungsartenvergleich?verheiratet=true&' + invalid, { headers: { cookie } })
      expect(wrong.status).toBe(400)
    }
    expect((await setGross(5000001)).status).toBe(200)
    const cockpit = await fetch(root + 'cockpit', { headers })
    expect(cockpit.status).toBe(200)
    const summary = await cockpit.json()
    expect(summary).toMatchObject({ status: { from: { cent: 4994001 }, to: { cent: 5006001 }, unconfirmedSum: { cent: 0 } } })
    const legacySummary = await fetch(root + 'cockpit', { headers: { cookie } })
    expect(taxWire.decode('/v1/steuerjahre/2025/cockpit', summary)).toEqual(await legacySummary.json())
    expect((await setGross(5000000)).status).toBe(200)
    const taxClass = (params: string) => fetch(root + 'steuerklassenvergleich?' + params, { headers })
    for (const bad of ['bruttoB=25000', 'bruttoACent=1&bruttoA=1', 'bruttoBCent=12.34', 'bruttoBCent=1&bruttoBCent=1']) {
      expect((await taxClass(bad)).status).toBe(400)
    }
    const classes = await taxClass('bruttoBCent=2500000')
    expect(classes.status).toBe(200)
    expect(await classes.json()).toMatchObject({
      kind: 'vergleich', source: { grossA: 'lstb', grossB: 'eingabe' }, prefill: { grossA: { cent: 5000000 } },
      annualTax: { total: { cent: expect.any(Number) } },
    })
    const centQuery = await taxClass('bruttoACent=6000001&bruttoBCent=2500029')
    const euroQuery = await fetch(root + 'steuerklassenvergleich?bruttoA=60000.01&bruttoB=25000.29', { headers: { cookie } })
    expect(centQuery.status).toBe(200)
    expect(euroQuery.status).toBe(200)
    const taggedComparison = await centQuery.json()
    expect(taxWire.decode('/v1/steuerjahre/2025/steuerklassenvergleich', taggedComparison)).toEqual(await euroQuery.json())
    expect(taggedComparison).toMatchObject({
      variants: expect.arrayContaining([expect.objectContaining({
        partnerA: expect.objectContaining({ gross: { cent: 500000 } }),
        partnerB: expect.objectContaining({ gross: { cent: 208335 } }),
      })]),
    })
    const quarters = [{ cent: 250100 }, null, { cent: 0 }, { cent: 249900 }]
    const pay = (amountsEur: unknown) => send('vorauszahlungen', { amountsEur, noticeDate: null })
    const payments = new PrismaPrepaymentNoticeRepository(prisma)
    const legacyQuarters = [2501, null, 0, 2499]
    const stored = [250100, null, 0, 249900]
    const legacyNotice = await fetch(root + 'vorauszahlungen', {
      method: 'PUT', headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ amountsEur: legacyQuarters, noticeDate: null }),
    })
    expect(legacyNotice.status).toBe(200)
    expect(await payments.find(userId, 2025)).toMatchObject({ amountsEur: stored })
    expect((await pay(quarters)).status).toBe(200)
    await checkMcp(userId, 'vorauszahlung', { amount1: { cent: 250100 }, amount3: { cent: 0 }, amount4: { cent: 249900 } })
    expect(await payments.find(userId, 2025)).toMatchObject({ amountsEur: stored })
    expect(await (await fetch(root + 'vorauszahlungen', { headers: { cookie } })).json()).toMatchObject({ notice: { amountsEur: legacyQuarters } })
    expect(await (await fetch(root + 'vorauszahlungen', { headers })).json()).toMatchObject({ notice: { amountsEur: quarters } })
    for (const bad of [null, [], [null, null], ...[-100, 0.1, 10000000100].map(cent => [null, null, null, { cent }])]) {
      expect((await pay(bad)).status).toBe(400)
    }
    const tools = await send('arbeitsweg', {
      workdays: [1, 2, 3, 4, 5], vacationDays: 0, sickDays: 0, homeOfficeDays: 0,
      oneWayKm: null, transport: null, workplace: null, workEquipmentEur: { cent: 123456 },
    })
    expect(tools.status).toBe(200)
    expect(await (await fetch(root + 'arbeitsweg', { headers })).json()).toMatchObject({
      inputs: { workEquipmentEur: { cent: 123456 } },
    })
    const premium = await send('ch-lohnausweis/vorsorge', { krankenkasseChf: { rappen: 123456 } })
    expect(premium.status).toBe(200)
    const history = await fetch(baseUrl + '/v1/verlauf', { headers })
    expect(history.status).toBe(200)
    const timeline = await history.json()
    const legacyTimeline = await fetch(baseUrl + '/v1/verlauf', { headers: { cookie } })
    expect(legacyTimeline.status).toBe(200)
    expect(taxWire.decode('/v1/verlauf', timeline)).toEqual(await legacyTimeline.json())
    // The mask keeps 1,234.56. History uses workExpenseCents, the same full-euro
    // line as the return, and transmits that line as a count.
    expect(timeline).toHaveProperty('years', expect.arrayContaining([expect.objectContaining({
      year: 2025, werbungskosten: expect.objectContaining({
        A: expect.objectContaining({ parts: expect.objectContaining({ arbeitsmittel: { cent: 123500 } }) }),
      }),
    })]))
    expect(await (await fetch(root + 'ch-lohnausweis', { headers })).json()).toMatchObject({ krankenkasseChf: { rappen: 123456 } })
  })
})
