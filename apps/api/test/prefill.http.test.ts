import { asCents } from '@steuereule/core'
// ADR-0121 over real HTTP, against the fake source: request, code, retrieval as proposals, the year's reports and
// ending the retrieval. The fake serves a wage-tax certificate and a health insurance report for every year.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { INTERVIEW_ANSWER_REPOSITORY } from '../src/interview/interview-answer.repository.js'
import { PENSION_REPOSITORY } from '../src/pension/pension.repository.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROVENANCE_REPOSITORY } from '../src/marking/marking.repository.js'
import { PREFILL_REPOSITORY } from '../src/prefill/prefill.repository.js'
import { PROFILE_REPOSITORY } from '../src/profile/profile.repository.js'
import { WAGE_TAX_CERTIFICATE_REPOSITORY } from '../src/lstb/lstb.repository.js'
import { FAKE_REFUSED_CODE, FakePrefillSource } from '../src/prefill/fake-prefill-source.js'
import type { FakePrefillRepository } from './fakes/fake-prefill.repository.js'
import { buildTestApp } from './support/build-test-app.js'

const USER = 'user-prefill'
const cookie = 'better-auth.session_token=tok-prefill'
const unverified = 'better-auth.session_token=tok-unverified'
const CODE = 'AB12C-3DE45'
const YEAR = 2025

describe('the Belegabruf (ADR-0121)', () => {
  let app: NestFastifyApplication
  let source: FakePrefillSource

  async function start(prefillSource?: FakePrefillSource) {
    app = (
      await buildTestApp({
        ...(prefillSource === undefined ? {} : { prefillSource }),
        sessionsByToken: { 'tok-prefill': USER, 'tok-unverified': { userId: 'user-unverified', emailVerified: false } },
      })
    ).app
    await app.get(PROFILE_REPOSITORY).upsert(USER, { firstName: 'Mara', lastName: 'Muster', steuerId: '98765432109', steuernummer: null })
  }

  afterEach(async () => {
    await app.close()
  })

  describe('without a source', () => {
    beforeEach(() => start())

    it('reports itself as not available and refuses every action', async () => {
      const state = await app.inject({ method: 'GET', url: '/v1/belegabruf', headers: { cookie } })
      expect(state.json()).toMatchObject({ verfuegbar: false, status: 'keiner' })
      expect((await app.inject({ method: 'POST', url: '/v1/belegabruf/antrag', headers: { cookie } })).statusCode).toBe(404)
      expect((await app.inject({ method: 'PUT', url: '/v1/belegabruf/code', headers: { cookie }, payload: { code: CODE } })).statusCode).toBe(404)
    })
  })

  describe('with the fake source', () => {
    beforeEach(async () => {
      source = new FakePrefillSource()
      await start(source)
    })

    it('needs a verified account', async () => {
      expect((await app.inject({ method: 'GET', url: '/v1/belegabruf' })).statusCode).toBe(401)
      const refused = await app.inject({ method: 'POST', url: '/v1/belegabruf/antrag', headers: { cookie: unverified } })
      expect(refused.statusCode).toBe(403)
      expect(refused.json()).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' })
    })

    it('needs the tax ID in the profile', async () => {
      await app.get(PROFILE_REPOSITORY).upsert(USER, { firstName: 'Mara', lastName: 'Muster', steuerId: null, steuernummer: null })
      const response = await app.inject({ method: 'POST', url: '/v1/belegabruf/antrag', headers: { cookie } })
      expect(response.statusCode).toBe(422)
      expect(response.json()).toMatchObject({ code: 'TAX_ID_MISSING' })
    })

    it('a request waits for the letter, two weeks after the request', async () => {
      const response = await app.inject({ method: 'POST', url: '/v1/belegabruf/antrag', headers: { cookie } })
      expect(response.statusCode).toBe(200)
      const body = response.json<{ status: string; beantragtAm: string; briefErwartetAm: string }>()
      expect(body.status).toBe('beantragt')
      expect(Date.parse(body.briefErwartetAm) - Date.parse(body.beantragtAm)).toBe(14 * 86_400_000)
    })

    it('refuses a code the tax office does not accept, and stores nothing', async () => {
      const response = await app.inject({ method: 'PUT', url: '/v1/belegabruf/code', headers: { cookie }, payload: { code: FAKE_REFUSED_CODE } })
      expect(response.statusCode).toBe(400)
      expect(response.json()).toMatchObject({ code: 'PREFILL_CODE_REFUSED' })
      expect(await app.get<FakePrefillRepository>(PREFILL_REPOSITORY).findAuthorization(USER)).toBeNull()
    })

    it('a code fills empty fields unconfirmed with the origin finanzamt, and offers a report beside a typed value', async () => {
      await app.get(WAGE_TAX_CERTIFICATE_REPOSITORY).setField(USER, YEAR, 'bruttoarbeitslohn', asCents(4750000))

      const response = await app.inject({ method: 'PUT', url: '/v1/belegabruf/code', headers: { cookie }, payload: { code: CODE.toLowerCase() } })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({ zustand: { status: 'aktiv' } })

      const lstb = await app.get(WAGE_TAX_CERTIFICATE_REPOSITORY).findForUserAndYear(USER, YEAR)
      expect(lstb?.bruttoarbeitslohn).toBe(4750000)
      expect(lstb?.lohnsteuer).toBe(620000)
      const markings = app.get(PROVENANCE_REPOSITORY)
      expect(await markings.find(USER, YEAR, 'lstb.lohnsteuer')).toMatchObject({ provenance: { kind: 'finanzamt', reportId: `fake-lstb-${YEAR}` }, confirmed: false })
      expect(await markings.find(USER, YEAR, 'lstb.bruttoarbeitslohn')).toMatchObject({ confirmed: true, proposal: { value: 4800000, provenance: { kind: 'finanzamt' } } })
    })

    it('keeps contributions and pension cents in the reports while proposing whole amounts for all opened fields', async () => {
      const base = { sender: 'Beispiel', taxYear: YEAR, reportedOn: '2026-02-20', version: 1 }
      vi.spyOn(source, 'retrieve').mockResolvedValueOnce([
        { ...base, id: 'm1', kind: 'rentenbezugsmitteilung', annualAmount: asCents(1823456), startYear: 2019, pensionKind: 'GesetzlicheRente' },
        { ...base, id: 'm2', kind: 'kranken-pflegeversicherung', basicHealth: asCents(543218), care: asCents(110000) },
        { ...base, id: 'm3', kind: 'altersvorsorgevertrag', contribution: asCents(17501) },
      ])
      const response = await app.inject({ method: 'PUT', url: '/v1/belegabruf/code', headers: { cookie }, payload: { code: CODE } })
      expect(response.statusCode).toBe(200)
      expect(await app.get(PENSION_REPOSITORY).findForUserAndYear(USER, YEAR)).toMatchObject({ jahresbetrag: 1823400 })
      const rows = await app.get(INTERVIEW_ANSWER_REPOSITORY).findAllForUserAndYear(USER, YEAR)
      expect(rows).toEqual(expect.arrayContaining([
        { questionId: 'kv-pv', value: 'Ja' }, { questionId: 'kv-pv-betrag', value: 543300 },
        { questionId: 'pv-betrag', value: 110000 }, { questionId: 'riester', value: 'Ja' },
        { questionId: 'riester-betrag', value: 17600 },
      ]))
      for (const tagged of [true, false]) {
        const headers = tagged ? { cookie, 'x-tax-money': 'minor-v1' } : { cookie }
        const res = await app.inject({ method: 'GET', url: `/v1/steuerjahre/${YEAR}/belegabruf`, headers })
        const result = res.json<{ meldungen: { felder: unknown[] }[]; abweichungen: unknown[] }>()
        expect(result.abweichungen).toEqual([])
        expect(result.meldungen.flatMap(r => r.felder)).toEqual(expect.arrayContaining([
          { key: 'rente.jahresbetrag', wert: tagged ? { cent: 1823456 } : '18234.56' },
          { key: 'interview.kv-pv-betrag', wert: tagged ? { cent: 543218 } : '5432.18' },
          { key: 'interview.riester-betrag', wert: tagged ? { cent: 17501 } : '175.01' },
        ]))
      }
    })

    it('a second retrieval writes only what changed, so a dismissed proposal stays dismissed', async () => {
      await app.inject({ method: 'PUT', url: '/v1/belegabruf/code', headers: { cookie }, payload: { code: CODE } })
      const service = app.get((await import('../src/prefill/prefill.service.js')).PrefillService)
      expect(await service.retrieve(USER)).toEqual({ changedReports: 0, filled: 0, proposed: 0, changedYears: [] })

      source.version = 2
      const corrected = await service.retrieve(USER)
      expect(corrected.changedReports).toBeGreaterThan(0)
      expect((await app.get(WAGE_TAX_CERTIFICATE_REPOSITORY).findForUserAndYear(USER, YEAR))?.lohnsteuer).toBe(620100)
    })

    it("lists the year's reports with what they fill, and names a confirmed value that differs", async () => {
      await app.get(WAGE_TAX_CERTIFICATE_REPOSITORY).setField(USER, YEAR, 'bruttoarbeitslohn', asCents(4750000))
      await app.inject({ method: 'PUT', url: '/v1/belegabruf/code', headers: { cookie }, payload: { code: CODE } })

      const response = await app.inject({ method: 'GET', url: `/v1/steuerjahre/${YEAR}/belegabruf`, headers: { cookie } })
      expect(response.statusCode).toBe(200)
      const body = response.json<{ meldungen: { art: string; felder: unknown[] }[]; abweichungen: unknown[] }>()
      expect(body.meldungen.map((m) => m.art).sort()).toEqual(['kranken-pflegeversicherung', 'lohnsteuerbescheinigung'])
      expect(body.abweichungen).toEqual([{ key: 'lstb.bruttoarbeitslohn', gemeldet: '48000', eingetragen: '47500', meldungId: `fake-lstb-${YEAR}` }])
      const tagged = await app.inject({ method: 'GET', url: `/v1/steuerjahre/${YEAR}/belegabruf`, headers: { cookie, 'x-tax-money': 'minor-v1' } })
      expect(tagged.json()).toMatchObject({
        abweichungen: [{ key: 'lstb.bruttoarbeitslohn', gemeldet: { cent: 4800000 }, eingetragen: { cent: 4750000 } }],
        meldungen: expect.arrayContaining([expect.objectContaining({ felder: expect.arrayContaining([
          { key: 'lstb.lohnsteuer', wert: { cent: 620000 } },
        ]) })]),
      })
    })

    it('ending the retrieval deletes the reports and the code and withdraws the authorisation', async () => {
      await app.inject({ method: 'PUT', url: '/v1/belegabruf/code', headers: { cookie }, payload: { code: CODE } })
      const response = await app.inject({ method: 'DELETE', url: '/v1/belegabruf', headers: { cookie } })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({ widerruf: 'widerrufen' })
      const repository = app.get<FakePrefillRepository>(PREFILL_REPOSITORY)
      expect(await repository.findAuthorization(USER)).toBeNull()
      expect(await repository.listReports(USER)).toEqual([])
    })
  })
})
