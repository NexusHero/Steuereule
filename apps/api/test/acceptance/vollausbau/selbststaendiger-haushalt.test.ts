// Acceptance on an invented household (see selbststaendiger-haushalt.case.ts): the records are written the
// way the app writes them — HTTP for the couple, the children, the flats, the depot and both books, the
// owl's confirmed-write path for the interview and the master data, the app's own reader for B's wage tax
// certificate — and the Cockpit estimate must give the figures derived by hand in the core. Real Postgres,
// real HTTP against `buildApp()`.
import { centsFromEuro, provenanceKey, taxWire } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import { app, baseUrl, signUp, useAcceptanceServer } from '../../support/acceptance-server.js'
import { McpReportService } from '../../../src/mcp/mcp-report.service.js'
import { reportAmounts } from '../../../src/mcp/money.js'
import { runAsDatabaseUser } from '../../../src/common/database-identity.js'
import { SELBSTSTAENDIGER_HAUSHALT as CASE, type Booking, type Person } from './selbststaendiger-haushalt.case.js'

const ALLOWED_ORIGIN = 'https://allowed.example.com'

describe('Vollausbau: selbstständiger Haushalt mit Gewerbe, freiem Beruf, Kindern, Vermietung und Kapital (ADR-0101)', () => {
  useAcceptanceServer({
    env: {
      GUEST_SESSION_SECRET: 'vollausbau-haushalt-secret',
      BETTER_AUTH_SECRET: 'vollausbau-haushalt-better-auth-secret-0123',
      BETTER_AUTH_URL: 'http://127.0.0.1:39972',
      CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
      SELBSTSTAENDIGE_ENABLED: 'true',
    },
    // The case signs up its own account; the suite leaves its rows to the database of the run.
    cleanup: async () => {},
  })

  async function call(cookie: string, method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { cookie, origin: ALLOWED_ORIGIN, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await res.text()
    expect(res.status, `${method} ${path}: ${text.slice(0, 400)}`).toBeLessThan(300)
    return text === '' ? {} : (JSON.parse(text) as Record<string, unknown>)
  }

  it('credits both linked accounts, simulates a change for B and flags a possible duplicate', async () => {
    const path = '/v1/steuerjahre/2025/'
    const a = await signUp(`voll-a-${Date.now()}@example.com`)
    const b = await signUp(`voll-b-${Date.now()}@example.com`)
    const actors = [a, b]
    for (const { cookie } of actors) {
      for (const [questionId, value] of Object.entries({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet' })) {
        await call(cookie, 'POST', path + 'interview/antworten', { questionId, value })
      }
      for (const [field, value] of Object.entries({ bruttoarbeitslohn: 48_000, lohnsteuer: 5000, sozialversicherung: 10_008 })) {
        await call(cookie, 'PUT', path + 'lstb/' + field, { kind: 'erfasst', value })
      }
    }
    const { invitationCode } = await call(a.cookie, 'PUT', path + 'kopplung', { filingType: 'zusammen' })
    await call(b.cookie, 'POST', path + 'kopplung/beitreten', { code: invitationCode })
    const pay = (cookie: string, first: number) => call(cookie, 'PUT', path + 'vorauszahlungen', { amountsEur: [first, 0, 0, 0], noticeDate: null })
    const estimate = (cookie: string) => call(cookie, 'GET', path + 'steuerschaetzung')
    await pay(a.cookie, 1234)
    await pay(b.cookie, 19)
    for (const { cookie } of actors) expect(await estimate(cookie)).toMatchObject({ prepayments: 1253, anrechnung: 10_000 })
    const sim = await runAsDatabaseUser(b.userId, () => app.get(McpReportService).simulate(b.userId, 2025, 'interview', 'vorauszahlungen-betrag', '3000'))
    expect(sim).toMatchObject({ ok: true, deltaCent: 298_100 })
    expect(await estimate(b.cookie)).toMatchObject({ prepayments: 1253 })
    await pay(b.cookie, 1234)
    for (const { cookie } of actors) expect(await estimate(cookie)).toMatchObject({ kind: 'offen', missing: ['vorauszahlungen-doppelt'] })
    await pay(b.cookie, 0)
    for (const { cookie } of actors) expect(await estimate(cookie)).toMatchObject({ prepayments: 1234 })
  })

  it('keeps A’s business loss and own insurance out of B’s individual tariff base', async () => {
    const { cookie, userId } = await signUp(`verlust-${Date.now()}@example.com`)
    const path = '/v1/steuerjahre/2025/'
    await call(cookie, 'PUT', path + 'kopplung', { filingType: 'zusammen' })
    await call(cookie, 'PUT', path + 'kopplung/person-b', CASE.personB)
    const answers = {
      job: 'Selbstständig', familienstand: 'Verheiratet', kinder: 'Nein', ausland: 'Nein', lohnersatz: 'Nein',
      'kv-pv': 'Ja', 'kv-pv-art': 'Gesetzlich (freiwillig)', 'kv-pv-betrag': '2400', 'kv-krankengeld': 'Nein', 'pv-betrag': '480',
    }
    const { ConfirmationService } = await import('../../../src/confirmation/confirmation.service.js')
    for (const [field, value] of Object.entries(answers)) {
      await runAsDatabaseUser(userId, () => app.get(ConfirmationService).writeConfirmedByAdvisor(userId, 2025, provenanceKey('interview', field), value, undefined, { kind: 'nutzer' }, { personalDataConsent: true }))
    }
    await call(cookie, 'PUT', path + 'selbststaendig?person=A', { ...CASE.businessB.profile, smallBusiness: true })
    for (const [index, booking] of CASE.businessB.bookings.slice(0, 2).entries()) {
      const amount = index === 0 ? 1_200_000 : 4_200_000
      const lines = booking.lines.map(({ account, side }) => ({ account, side, amount }))
      await call(cookie, 'POST', path + 'selbststaendig/buchungen?person=A', { ...booking, lines })
    }
    const rawText = CASE.lstbB.text.replace('18.000,00', '72.000,00').replace('1.104,00', '12.100,00')
      .replaceAll('1.674,00', '4.278,15').replace('1.539,00', '3.933,03').replace('324,00', '828,07').replace('234,00', '598,02')
    const parsed = await call(cookie, 'POST', '/v1/belege/parse', { taxYear: 2025, fileName: CASE.lstbB.fileName, rawText, kind: 'lstb', person: 'B', area: 'B', textSource: 'pdf_text' })
    const ids = (parsed.lstb as { stagedActionIds: string[] }).stagedActionIds
    await call(cookie, 'POST', path + 'advisor/actions/apply-batch', { drafts: ids.map(actionId => ({ actionId })) })
    expect(await call(cookie, 'GET', path + 'steuerschaetzung')).toMatchObject({
      kind: 'spanne', taxableIncome: { to: 28936 }, incomeTax: { to: 768 }, business: { selfEmployedEur: -30000 },
    })
    // B alone: 72,000 − 1,230 − 8,882 − 36. Joint: A's loss and own 2,880, plus the second 36.
    const result = await runAsDatabaseUser(userId, () => app.get(McpReportService).compareFilingTypes(userId, 2025))
    expect(result).toMatchObject({
      zuVersteuerndesEinkommen: { personACent: 0, personBCent: 6185200, zusammenCent: 2893600 },
      einzelveranlagungCent: 1514300, zusammenveranlagungCent: 76800, differenzCent: -1437500,
    })
  })

  it('2025: the estimate from the records is the assessment derived by hand', async () => {
    const y = CASE.year
    const { cookie, userId } = await signUp(`vollausbau-${Date.now()}@example.com`)
    await call(cookie, 'PUT', '/v1/profile', CASE.personA).catch(() => undefined)
    await call(cookie, 'PUT', `/v1/steuerjahre/${y}/kopplung`, { filingType: 'zusammen' })
    await call(cookie, 'PUT', `/v1/steuerjahre/${y}/kopplung/person-b`, CASE.personB)

    const { ConfirmationService } = await import('../../../src/confirmation/confirmation.service.js')
    const { LinkService } = await import('../../../src/link/link.service.js')
    const confirmation = app.get(ConfirmationService)
    const asA = <T>(work: () => Promise<T>) => runAsDatabaseUser(userId, work)
    const spouse = await asA(() => app.get(LinkService).spouseForAdvisor(userId, y))
    expect(spouse, 'Person B is linked').not.toBeNull()
    const dataUser = (person?: Person) => (person === 'B' ? spouse!.spouseUserId : userId)
    const write = (person: Person | undefined, key: string, value: string) =>
      asA(() => confirmation.writeConfirmedByAdvisor(dataUser(person), y, key, value, undefined, { kind: 'nutzer' }, { personalDataConsent: true }))

    // The interview of the household first: it opens the masks.
    for (const a of CASE.answers.filter((x) => x.screen === 'interview' && !x.person)) await write(undefined, provenanceKey('interview', a.field), a.value)
    for (const a of CASE.answers.filter((x) => !(x.screen === 'interview' && !x.person))) await write(a.person, provenanceKey(a.screen, a.field), a.value)

    // B's wage tax certificate through the app's reader, its drafts taken over.
    const parsed = await call(cookie, 'POST', '/v1/belege/parse', { taxYear: y, fileName: CASE.lstbB.fileName, rawText: CASE.lstbB.text, kind: 'lstb', person: 'B', area: 'B', textSource: 'pdf_text' })
    const drafts = ((parsed.lstb ?? {}) as { stagedActionIds?: string[] }).stagedActionIds ?? []
    expect(drafts.length, 'drafts of the wage tax certificate').toBeGreaterThan(0)
    await call(cookie, 'POST', `/v1/steuerjahre/${y}/advisor/actions/apply-batch`, { drafts: drafts.map((actionId) => ({ actionId })) })

    for (const child of CASE.children) {
      const { healthBasicEur, careEur, ...person } = child
      const listed = (await call(cookie, 'POST', `/v1/steuerjahre/${y}/kinder`, person)) as { kinder: Array<{ id: string; firstName: string }> }
      const id = listed.kinder.find((k) => k.firstName === child.firstName)!.id
      await write(undefined, provenanceKey('kind', 'healthBasicEur', id), healthBasicEur)
      await write(undefined, provenanceKey('kind', 'careEur', id), careEur)
    }

    for (const flat of CASE.rentals) {
      const before = ((await call(cookie, 'GET', `/v1/steuerjahre/${y}/vermietung`)).properties as Array<{ id: string }>).map((o) => o.id)
      const after = (await call(cookie, 'POST', `/v1/steuerjahre/${y}/vermietung/objekte`)).properties as Array<{ id: string }>
      const id = after.map((o) => o.id).find((x) => !before.includes(x))!
      for (const field of ['mieteinnahmen', 'werbungskosten', 'anschaffungskosten', 'baujahr'] as const) {
        await call(cookie, 'PUT', `/v1/steuerjahre/${y}/vermietung/objekte/${id}/${field}`, { kind: 'erfasst', value: flat[field] })
      }
      await write(undefined, provenanceKey('vermietung', 'umlagen', id), flat.umlagen)
      await write(undefined, provenanceKey('vermietung', 'schuldzinsen', id), flat.schuldzinsen)
    }

    await call(cookie, 'PUT', `/v1/steuerjahre/${y}/kapital/kapitalertraege`, { kind: 'erfasst', value: CASE.capital.kapitalertraege })
    await call(cookie, 'PUT', `/v1/steuerjahre/${y}/kapital/inhaber`, { inhaber: CASE.capital.inhaber })

    const book = async (person: Person, business: { profile: object; bookings: readonly Booking[] }) => {
      await call(cookie, 'PUT', `/v1/steuerjahre/${y}/selbststaendig?person=${person}`, business.profile)
      for (const booking of business.bookings) await call(cookie, 'POST', `/v1/steuerjahre/${y}/selbststaendig/buchungen?person=${person}`, booking)
    }
    await book('A', CASE.businessA)
    await book('B', CASE.businessB)

    const estimate = (await call(cookie, 'GET', `/v1/steuerjahre/${y}/steuerschaetzung`)) as { kind: string; business: { tradeTaxCredit: unknown }; [key: string]: unknown }
    // Printed on purpose: a miss is read line by line against the derivation in the core test.
    console.log('[vollausbau 2025]', JSON.stringify(estimate))
    expect(estimate.kind).toBe('spanne')
    const e = CASE.expected
    expect(estimate.taxableIncome).toEqual({ from: e.taxableIncomeEur, to: e.taxableIncomeEur })
    expect(estimate.business).toMatchObject({ selfEmployedEur: e.freelanceProfitEur, tradeEur: e.tradeProfitEur })
    expect(estimate.provision).toEqual({ from: e.provisionEur, to: e.provisionEur })
    expect(estimate.business.tradeTaxCredit).toEqual({ from: e.tradeTaxCreditEur, to: e.tradeTaxCreditEur })
    expect(estimate.incomeTax).toEqual({ from: e.incomeTaxEur, to: e.incomeTaxEur })
    expect(estimate.solidaritaetszuschlag).toEqual({ from: e.soliEur, to: e.soliEur })
    expect(estimate.churchTax).toMatchObject({ kind: 'spanne', due: { from: e.churchTaxEur, to: e.churchTaxEur } })
    expect(estimate.result).toEqual({ from: e.resultEur, to: e.resultEur })

    const path = `/v1/steuerjahre/${y}/steuerschaetzung`
    const tagged = await fetch(baseUrl + path, { headers: { cookie, origin: ALLOWED_ORIGIN, 'x-tax-money': 'minor-v1' } })
    expect(tagged.status).toBe(200)
    const result = await tagged.json()
    expect(result).toMatchObject({
      solidaritaetszuschlag: { from: { cent: centsFromEuro(e.soliEur) }, to: { cent: centsFromEuro(e.soliEur) } },
      business: {
        tradeEur: { cent: centsFromEuro(e.tradeProfitEur) },
        selfEmployedEur: { cent: centsFromEuro(e.freelanceProfitEur) },
        losses: { newLossEur: { cent: 0 } },
        tradeTaxCredit: { from: { cent: centsFromEuro(e.tradeTaxCreditEur) } },
        tradeTaxCreditBasis: { volumeEur: { cent: expect.any(Number) } },
      },
    })
    expect(result).not.toHaveProperty('breakdown')
    expect(taxWire.decode(path, result)).toEqual(estimate)
    const detail = await asA(() => app.get(McpReportService).breakdown(userId, y))
    const due = centsFromEuro(e.churchTaxEur)
    const provision = centsFromEuro(e.provisionEur)
    expect(reportAmounts(detail)).toMatchObject({
      vorsorgeAbzugCent: provision,
      vorsorgeZeilen: { totalCent: provision },
      angerechnetCent: 110_400,
      vorauszahlungenCent: 4_120_000,
      personen: [
        { person: 'A', einkuenfteCent: 15_214_911 },
        { person: 'B', einkuenfteCent: 7_488_800 },
      ],
      vermietungCent: -430_000,
      summeDerEinkuenfteCent: 22_273_711,
      kirchensteuer: { dueCent: { vonCent: due, bisCent: due }, withheldCent: 0 },
    })
    expect(estimate).toMatchObject({ anrechnung: 1104, prepayments: 41_200 })
    const report = await asA(() => app.get(McpReportService).report(userId, y))
    expect(report.estimate).toMatchObject({
      creditedTaxEur: 110_400, prepaymentsEur: 4_120_000,
      breakdown: expect.arrayContaining([
        expect.objectContaining({ label: expect.stringContaining('Einkünfte Person A'), amountEur: 15_214_911 }),
        expect.objectContaining({ label: expect.stringContaining('Einkünfte Person B'), amountEur: 7_488_800 }),
      ]),
    })
    // Income after a 50/50 split of both flats: A 149,999.11, B 72,738. Divide 166,841 by those weights.
    const comparison = await asA(() => app.get(McpReportService).compareFilingTypes(userId, y))
    expect(comparison).toMatchObject({
      ok: true, zuVersteuerndesEinkommen: { personACent: 11_235_700, personBCent: 5_448_400 },
      einzelveranlagungCent: 5_053_803, zusammenveranlagungCent: 4_924_141, differenzCent: -129_662,
    })
  }, 120_000)
})
