// Contract-pinned MSW server for tests only (ADR-0001/0003): routes and payload shapes come
// straight from @steuereule/api-client's orval-generated mock handlers, so a test can never
// drift from the real Profile OpenAPI contract. Default GET resolves to the deterministic
// all-null profile (what a fresh guest actually gets) rather than the generated factory's
// random faker data, so tests aren't flaky; individual tests layer overrides with
// `server.use(...)` and get reset in test-setup.ts's afterEach.
import { setupServer } from 'msw/node'
import { http, HttpResponse } from 'msw'
import {
  getProfileControllerGetProfileMockHandler,
  getProfileControllerPutProfileMockHandler,
  getAuthCapabilitiesControllerGetCapabilitiesMockHandler,
  getCockpitControllerGetCockpitSummaryMockHandler,
  getCapabilitiesControllerGetCapabilitiesMockHandler,
  getDeviceControllerRequestCodeMockHandler,
  getInterviewControllerGetInterviewMockHandler,
  getLstbControllerGetLstbMockHandler,
  getChSalaryCertificateControllerGetMockHandler,
  getChSalaryCertificateControllerSetFieldMockHandler,
  getChSalaryCertificateControllerSetExchangeRateMockHandler,
  getPensionControllerGetMockHandler,
  getCapitalControllerGetMockHandler,
  getCapitalControllerGetMostFavourableCheckMockHandler,
  getRentalControllerGetMockHandler,
  getDeadlinesControllerGetDeadlinesMockHandler,
  getTakeoverControllerGetMockHandler,
  getWageTaxAllowanceControllerGetMockHandler,
  getConfirmationControllerGetMockHandler,
  getChildrenControllerListMockHandler,
  getLinkControllerGetMockHandler,
  getOwlModeControllerGetSettingMockHandler,
  getOwlModeControllerGetCardsMockHandler,
  getAdvisorControllerConnectionMockHandler,
  getAdvisorControllerListModelsMockHandler,
  getAdvisorControllerGetSessionMockHandler,
  getAssistantsControllerListConnectedMockHandler,
  getAccountSecondFactorControllerStatusMockHandler,
  getRemindersControllerGetSettingsMockHandler,
  getPrefillControllerGetStateMockHandler,
  getPrepaymentControllerGetMockHandler,
  getYearPreviewControllerGetMockHandler,
} from '@steuereule/api-client/msw'
import { SALARY_CERTIFICATE_FIELDS } from '@steuereule/core'
import type { WageTaxAllowanceDto, ProfileResponseDto, AuthCapabilitiesDto, DeviceCodeResponseDto, InterviewStateDto, LstbResponseDto, ChSalaryCertificateResponseDto, PensionResponseDto, KapitalResponseDto, RentalResponseDto, DeadlinesResponseDto, RolloverResponseDto, ConfirmationResponseDto, ChildrenResponseDto, LinkResponseDto, OwlSettingResponseDto, OwlCardsResponseDto, CommuteResponseDto, PrepaymentStateDto, YearPreviewDto } from '@steuereule/api-client'
import { receiptInboxHandler } from './test-receipt-inbox'

export const EMPTY_PROFILE_RESPONSE: ProfileResponseDto = {
  firstName: null,
  lastName: null,
  steuerId: null,
  steuernummer: null,
}

/**
 * Default capability answer (REQ-008): a deployment with Google configured, which is what
 * the auth screens are normally exercised against. A test that wants the unconfigured
 * deployment overrides with `CAPABILITIES_WITHOUT_SOCIAL` via `server.use(...)`. Pinned
 * explicitly rather than left to the generated faker factory, which would return random
 * provider names and make the gating tests meaningless.
 */
export const CAPABILITIES_WITH_GOOGLE: AuthCapabilitiesDto = { socialProviders: ['google'] }
export const CAPABILITIES_WITHOUT_SOCIAL: AuthCapabilitiesDto = { socialProviders: [] }

/**
 * Default `POST /v1/device/code` answer (#238) — pinned, not the generated factory's random
 * faker data, same reasoning as the capability answer above: a QR/`user_code` assertion against
 * a random string is no assertion at all. LoginScreen's own suite renders at jsdom's default
 * window width (1024px, breakpoint `m`), so the QR column mounts and requests a code in every
 * test that renders Login unless overridden — this is what keeps that request from becoming an
 * unhandled-request error in every one of them.
 */
export const DEVICE_CODE_RESPONSE: DeviceCodeResponseDto = {
  userCode: 'K7QX-9F2M',
  deviceCode: 'test-device-code',
  // `/device` — the app's own router route (#238 AC-1), matching `verificationUri`'s real,
  // fixed value (`${WEB_APP_URL}/device`, apps/api/src/auth/better-auth.ts). Was `/geraet`
  // here before Robin's fix landed the actual path; kept in sync now that it's settled.
  verificationUriComplete: 'http://localhost:8081/device?user_code=K7QX-9F2M',
  expiresIn: 120,
  interval: 5,
}

/**
 * Default `GET .../interview` answer (REQ-015/#318 task 2): a brand-new tax year with nothing
 * answered yet, matching the real API's honest re-entry shape — pinned, not the generated
 * factory's random faker data, same reasoning as `CAPABILITIES_WITH_GOOGLE` above. Tests that
 * need mid-flow re-entry or a load error override with `server.use(...)`.
 */
export const EMPTY_INTERVIEW_STATE: InterviewStateDto = { answers: {}, nextStep: { kind: 'question', id: 'job' }, openItems: 3 }

/**
 * Default `GET .../lstb` answer (REQ-016, ticket 08): a brand-new tax year with every field
 * `offen`, matching the real API's honest empty-mask shape — pinned, not the generated
 * factory's random faker data, same reasoning as `EMPTY_INTERVIEW_STATE` above. Tests that
 * need mid-mask re-entry or a widerspruch override with `server.use(...)`.
 */
export const EMPTY_LSTB_RESPONSE: LstbResponseDto = {
  bruttoarbeitslohn: { kind: 'offen' },
  lohnsteuer: { kind: 'offen' },
  sozialversicherung: { kind: 'offen' },
  state: { kind: 'unvollstaendig', open: ['bruttoarbeitslohn', 'lohnsteuer', 'sozialversicherung'], unclear: [] },
}

/**
 * Default `GET .../ch-lohnausweis` answer (REQ-021, ticket 16): a brand-new tax year with every
 * CHF field `offen`, no Wechselkurs and no derived status/fold — matching the real API's honest
 * empty-mask shape, pinned (not the generated faker) for the same reason as `EMPTY_LSTB_RESPONSE`.
 */
export const EMPTY_CH_SALARY_CERTIFICATE_RESPONSE: ChSalaryCertificateResponseDto = {
  fields: SALARY_CERTIFICATE_FIELDS.filter((f) => f.kind === 'chf-betrag').map((f) => ({ id: f.id, digit: f.digit, kind: 'offen' as const })),
  bemerkungen: null,
  exchangeRate: null,
  status: null,
  items: [],
  foldStatus: null,
  nGre: {
    arbeitgeberName: null,
    arbeitgeberStrasse: null,
    arbeitgeberPlzOrt: null,
    familienzulagenChf: null,
    krankentaggeldChf: null,
    pkArbeitnehmerChf: null,
    pkArbeitgeberChf: null,
    pkArbeitgeberGesamtChf: null,
    steuerfreiesKrankentaggeldChf: null,
    steuerfreiesUnfalltaggeldChf: null,
    taggeldQuelle: null,
    krankentaggeldArbeitgeberProzent: null,
    krankentaggeldArbeitgeberChf: null,
    nbuvArbeitgeberProzent: null,
    nbuvArbeitgeberChf: null,
    specialCases: null,
    krankenkasseZusatzChf: null,
    kvZuschussAnspruch: null,
    familienzulagenImBruttolohn: null,
  }
}

/**
 * Default `GET .../rente` answer (REQ-022, ticket 10.4): a brand-new tax year with no Rentenart
 * chosen, every field `offen`, no taxable posten and an `offen` fold — matching the real API's
 * honest empty-mask shape, pinned (not the generated faker) for the same reason as
 * `EMPTY_LSTB_RESPONSE`.
 */
export const EMPTY_PENSION_RESPONSE: PensionResponseDto = {
  kind: null,
  jahresbetrag: { kind: 'offen' },
  rentenbeginnJahr: { kind: 'offen' },
  alterBeiRentenbeginn: { kind: 'offen' },
  items: [],
  status: { kind: 'offen', einnahmen: 0, vorsorgeaufwand: 0, anrechnung: 0, openItems: 1, conflicts: 0, gated: [] },
}

/**
 * Default `GET .../kapital` answer (REQ-025, ticket 10.5): a brand-new tax year with the field
 * `offen`, no depot answer (`unbekannt`), no posten and an `offen` fold — matching the real
 * API's honest empty-mask shape, pinned (not the generated faker) for the same reason as
 * `EMPTY_RENTE_RESPONSE`. The Günstigerprüfung defaults to `null` (no tax year seeded — the
 * honest empty state).
 */
export const EMPTY_CAPITAL_RESPONSE: KapitalResponseDto = {
  kapitalertraege: { kind: 'offen' },
  sparerPauschbetrag: { kind: 'offen' },
  kapitalertragsteuer: { kind: 'offen' },
  solidaritaetszuschlag: { kind: 'offen' },
  kirchensteuer: { kind: 'offen' },
  requiredFields: ['kapitalertraege'],
  depot: { kind: 'unbekannt' },
  items: [],
  status: { kind: 'offen', einnahmen: 0, vorsorgeaufwand: 0, anrechnung: 0, openItems: 1, conflicts: 0, gated: [] },
  inhaber: null,
}

/**
 * Default `GET .../vermietung` answer (REQ-026, ticket 10.6): a brand-new tax year with no
 * objects, einordnung unbekannt and an empty fold — matching the real API's honest empty-mask
 * shape, pinned (not the generated faker) for the same reason as `EMPTY_RENTE_RESPONSE`.
 */
export const EMPTY_RENTAL_RESPONSE: RentalResponseDto = {
  classification: { kind: 'unbekannt' },
  properties: [],
  status: { kind: 'bestimmt', einnahmen: 0, vorsorgeaufwand: 0, anrechnung: 0, werbungskosten: 0, depreciation: 0, openItems: 0, conflicts: 0 },
}

/**
 * Default `GET .../fristen` answer (REQ-027, ticket 10.7): `keine` — the honest no-banner state
 * (the account is far from the frist), pinned not faked for the same reason as the other
 * EMPTY_* responses.
 */
export const EMPTY_DEADLINES_RESPONSE: DeadlinesResponseDto = {
  filingDeadline: '2027-08-02',
  today: '2026-10-25',
  level: 'keine',
  remainingDays: 279,
  lateFilingSurcharge: { minimumRateEur: 25, percentPerMonth: 0.25 },
}

/**
 * Default `GET .../uebernahme` answer (ticket 10.8, ADR-021): keine Kennzeichnungen — der
 * ruhige Übernahme-Hinweis erscheint nur, wenn welche da sind, gepinnt (nicht der generierte
 * Faker) aus demselben Grund wie die anderen EMPTY_*-Antworten.
 */
export const NO_WAGE_TAX_ALLOWANCE = (year: number): WageTaxAllowanceDto => ({
  state: 'keine-grundlage',
  taxYear: year,
  basisYear: year - 1,
  basis: 'vorjahr',
  window: { from: `${year - 1}-11-01`, to: `${year}-11-30` },
  recorded: null,
})

const EMPTY_TAKEOVER_RESPONSE: RolloverResponseDto = {
  markings: [],
}

/** Default `GET .../bestaetigung` answer (REQ-032): nothing to confirm — no hint, nothing blocked. */
export const EMPTY_CONFIRMATION_RESPONSE: ConfirmationResponseDto = { annexes: [], tasks: [] }

export const EMPTY_KINDER_RESPONSE: ChildrenResponseDto = {
  kinder: [],
  count: 0,
  childBenefitSum: 0,
  totalAllowance: 0,
  swissFamilyAllowanceSum: 0,
  differentialChildBenefitSum: 0,
}

export const EMPTY_LINK_RESPONSE: LinkResponseDto = {
  filingType: 'keine',
  personBUserId: null,
  invitationCode: null,
  personB: null,
}

export const EMPTY_OWL_SETTING_RESPONSE: OwlSettingResponseDto = {
  enabled: false,
  enabledAt: null,
}

export const EMPTY_OWL_CARDS_RESPONSE: OwlCardsResponseDto = {
  enabled: false,
  cards: [],
  legalStatus: '01.01.2025',
}

export const EMPTY_COMMUTE_RESPONSE: CommuteResponseDto = { inputs: null, workdays: null, commuterAllowance: null }

/** The prepayment state of a year without a notice (#652): what a fresh account gets. */
export function noPrepaymentNotice(year: number): PrepaymentStateDto {
  return { year, notice: null, nextDueDate: `${year}-03-10`, projectedFromMonths: null, proposal: { kind: 'open', reason: 'no-notice' }, reasons: [], letter: null }
}

/** ADR-0129: a running year without a case in either year. The preview has no estimate, so the cockpit shows no hint. */
export function noYearPreview(year: number): YearPreviewDto {
  return { taxYear: year, asOf: `${year}-12-09`, deadline: `${year}-12-31`, basedOnYear: year - 1, standIns: [], estimate: { kind: 'offen', missing: ['bruttoarbeitslohn'] }, levers: [] }
}

export const server = setupServer(
  // Background reads on otherwise unrelated screens. Only match the real year shape,
  // so a missing route parameter still fails the test instead of returning an empty list.
  http.get(/\/v1\/steuerjahre\/\d{4}\/advisor\/conversations$/, () => HttpResponse.json([])),
  http.get(/\/v1\/steuerjahre\/\d{4}\/advisor\/opening$/, () => HttpResponse.json({ shouldOpen: false, stage: 'start', lastOpening: null })),
  http.get(/\/v1\/steuerjahre\/\d{4}\/steuerschaetzung$/, () => HttpResponse.json({ kind: 'offen', missing: [] })),
  http.get(/\/v1\/steuerjahre\/\d{4}\/haushalt$/, () => HttpResponse.json({ householdUserId: 'u', persons: [], candidates: [], partnerLink: null })),
  http.get('*/v1/arbeitgeber', () => HttpResponse.json([])),
  http.get('*/v1/web-push-subscriptions/public-key', () => HttpResponse.json({ publicKey: null })),
  http.get('*/api/auth/list-accounts', () => HttpResponse.json([{ providerId: 'credential' }])),
  http.post('*/api/auth/enrol/key/status', () => HttpResponse.json({ expiresAt: null, providerRetired: false })),
  getProfileControllerGetProfileMockHandler(EMPTY_PROFILE_RESPONSE),
  getProfileControllerPutProfileMockHandler(),
  getAuthCapabilitiesControllerGetCapabilitiesMockHandler(CAPABILITIES_WITH_GOOGLE),
  getInterviewControllerGetInterviewMockHandler(EMPTY_INTERVIEW_STATE),
  // REQ-016 (ticket 08) — the LStB guided mask: empty `offen` mask by default, same "fresh
  // tax year" honesty as the interview default. The PUT defaults to a generic 200 (the
  // response body is never asserted by a test that doesn't override it); tests proving the
  // widerspruch/unreadable states override with `server.use(...)`.
  getLstbControllerGetLstbMockHandler(EMPTY_LSTB_RESPONSE),
  // ADR-0091 — the owl's consent to process personal data: not granted by default.
  http.get('*/v1/eulen-modus/personendaten-einwilligung', () => HttpResponse.json({ granted: false, version: '1', grantedAt: null }, { status: 200 })),
  http.put('*/v1/eulen-modus/personendaten-einwilligung', async ({ request }) => {
    const body = (await request.json()) as { granted: boolean }
    return HttpResponse.json({ granted: body.granted, version: '1', grantedAt: body.granted ? '2026-11-14T10:00:00.000Z' : null }, { status: 200 })
  }),
  // ADR-0126 §6 — the active time: counted by default, nothing measured yet; a report is accepted.
  http.get('*/v1/aktive-zeit', () => HttpResponse.json({ tracking: true, informed: true, years: [] }, { status: 200 })),
  http.post('*/v1/steuerjahre/:jahr/aktive-zeit', () => new HttpResponse(null, { status: 204 })),
  http.get('*/v1/stammdaten', () => HttpResponse.json({ missing: [] }, { status: 200 })),
  http.get('*/v1/steuerjahre/:jahr/entwurf/calendar', () => HttpResponse.json({ revision: 0, payload: null })),
  http.get('*/v1/steuerjahre/:jahr/arbeitsweg', () => HttpResponse.json(EMPTY_COMMUTE_RESPONSE, { status: 200 })),
  // What the printout would fill: nothing by default, so the structured preview names the masks' figures.
  http.get('*/v1/steuerjahre/:jahr/ausdruck/werte', () => HttpResponse.json({ forms: [] }, { status: 200 })),
  http.get('*/v1/steuerjahre/:jahr/ausdruck/pruefung', () => HttpResponse.json({ missing: [], missingChildFields: [], hints: [] }, { status: 200 })),
  // A year that is payable and not paid, with no price to show: the unlock page and the return trip read it.
  http.get('*/v1/steuerjahre/:jahr/freischaltung', () => HttpResponse.json({ status: 'offen', price: null }, { status: 200 })),
  http.put('*/v1/steuerjahre/:jahr/lstb/:feld', () =>
    HttpResponse.json(EMPTY_LSTB_RESPONSE, { status: 200 }),
  ),
  // #450 Teil 6F — the optional church tax lines (Zeilen 6 und 7): nothing entered by default.
  http.get('*/v1/steuerjahre/:jahr/lstb-kirchensteuer', () =>
    HttpResponse.json({ kirchensteuer: null, kirchensteuerEhegatte: null }, { status: 200 }),
  ),
  http.put('*/v1/steuerjahre/:jahr/lstb-kirchensteuer', async ({ request }) => HttpResponse.json(await request.json(), { status: 200 })),
  // ADR-0090 — the optional subsidies line (Zeile 24): nothing entered by default.
  http.get('*/v1/steuerjahre/:jahr/lstb-zeilen', () =>
    HttpResponse.json(
      {
        rvArbeitnehmer: null,
        rvArbeitgeber: null,
        kvArbeitnehmer: null,
        pvArbeitnehmer: null,
        avArbeitnehmer: null,
        zuschussPv: null,
        solidaritaetszuschlag: null,
        zuschuesseKvPv: null,
        zuschussKv: null,
        sozialversicherung: null,
        subsidyOpen: false,
      },
      { status: 200 },
    ),
  ),
  http.put('*/v1/steuerjahre/:jahr/lstb-zeilen', async ({ request }) => HttpResponse.json(await request.json(), { status: 200 })),
  http.get('*/v1/steuerjahre/:jahr/lstb-zuschuesse', () => HttpResponse.json({ zuschuesseKvPv: null }, { status: 200 })),
  http.put('*/v1/steuerjahre/:jahr/lstb-zuschuesse', async ({ request }) => HttpResponse.json(await request.json(), { status: 200 })),
  // ADR-0099 §8: the employer on the LStB, empty until entered.
  http.get('*/v1/steuerjahre/:jahr/lstb-arbeitgeber', () => HttpResponse.json({ arbeitgeber: null }, { status: 200 })),
  http.put('*/v1/steuerjahre/:jahr/lstb-arbeitgeber', async ({ request }) => HttpResponse.json(await request.json(), { status: 200 })),
  // REQ-021 (ticket 16) — the CH-Lohnausweis guided mask + fold: empty `offen` mask by default,
  // same "fresh tax year" honesty as the interview/LStB defaults.
  getChSalaryCertificateControllerGetMockHandler(EMPTY_CH_SALARY_CERTIFICATE_RESPONSE),
  getChSalaryCertificateControllerSetFieldMockHandler(),
  getChSalaryCertificateControllerSetExchangeRateMockHandler(),
  // REQ-022 (ticket 10.4) — the Rentner guided mask: empty `offen` mask by default, same
  // "fresh tax year" honesty as the LStB/CH defaults. The PUTs default to a generic 200 (the
  // response body is never asserted by a test that doesn't override it).
  getPensionControllerGetMockHandler(EMPTY_PENSION_RESPONSE),
  http.put('*/v1/steuerjahre/:jahr/rente/art', () => HttpResponse.json(EMPTY_PENSION_RESPONSE, { status: 200 })),
  http.put('*/v1/steuerjahre/:jahr/rente/:feld', () => HttpResponse.json(EMPTY_PENSION_RESPONSE, { status: 200 })),
  // REQ-025 (ticket 10.5) — the Kapital guided mask + Günstigerprüfung: empty `offen` mask and
  // a null comparison by default, same "fresh tax year" honesty as the Rente defaults.
  getCapitalControllerGetMockHandler(EMPTY_CAPITAL_RESPONSE),
  http.put('*/v1/steuerjahre/:jahr/kapital/:feld', () => HttpResponse.json(EMPTY_CAPITAL_RESPONSE, { status: 200 })),
  getCapitalControllerGetMostFavourableCheckMockHandler(null),
  // REQ-026 (ticket 10.6) — the Vermietung guided mask: empty object list by default, same
  // "fresh tax year" honesty as the Rente defaults. The POST/PUTs default to a generic 200
  // (the response body is never asserted by a test that doesn't override it).
  getRentalControllerGetMockHandler(EMPTY_RENTAL_RESPONSE),
  http.post('*/v1/steuerjahre/:jahr/vermietung/objekte', () => HttpResponse.json(EMPTY_RENTAL_RESPONSE, { status: 201 })),
  http.put('*/v1/steuerjahre/:jahr/vermietung/objekte/:objektId/adresse', () => HttpResponse.json(EMPTY_RENTAL_RESPONSE, { status: 200 })),
  http.put('*/v1/steuerjahre/:jahr/vermietung/objekte/:objektId/:feld', () => HttpResponse.json(EMPTY_RENTAL_RESPONSE, { status: 200 })),
  getChildrenControllerListMockHandler(EMPTY_KINDER_RESPONSE),
  getLinkControllerGetMockHandler(EMPTY_LINK_RESPONSE),
  http.put('*/v1/steuerjahre/:jahr/kopplung', () => HttpResponse.json(EMPTY_LINK_RESPONSE, { status: 200 })),
  http.put('*/v1/steuerjahre/:jahr/kopplung/person-b', () => HttpResponse.json(EMPTY_LINK_RESPONSE, { status: 200 })),
  getOwlModeControllerGetSettingMockHandler(EMPTY_OWL_SETTING_RESPONSE),
  getOwlModeControllerGetCardsMockHandler(EMPTY_OWL_CARDS_RESPONSE),
  getAdvisorControllerConnectionMockHandler({ state: 'connected', provider: 'Gemini', model: 'gemini-test', checkedAt: '2026-01-01T00:00:00.000Z' }),
  // No model to pick by default: the picker and Max stay hidden unless a test offers models (ADR-0096).
  getAdvisorControllerListModelsMockHandler({ standard: null, models: [] }),
  getAdvisorControllerGetSessionMockHandler({
    enabled: false,
    greeting: 'Hallo! Ich bin deine SteuerEule.',
    openCards: [],
    conversationId: 'conversation-1',
    conversations: [{ id: 'conversation-1', title: null, createdAt: '2026-01-01T00:00:00.000Z', lastUsedAt: '2026-01-01T00:00:00.000Z', answering: false, chatModel: null, unread: false }],
    projects: [{ taxYear: 2026, conversations: [{ id: 'conversation-1', title: null, createdAt: '2026-01-01T00:00:00.000Z', lastUsedAt: '2026-01-01T00:00:00.000Z', answering: false, chatModel: null, unread: false }] }],
    context: { usedTokens: 0, maxTokens: 6000, percent: 0, level: 'ok', canSummarize: false },
    notes: [],
    situation: { text: '', updatedAt: null },
    messages: [],
    quickChips: ['Kanzlei-Endprüfung starten', 'Homeoffice vs. Arbeitszimmer prüfen'],
    legalSources: [],
  }),
  // REQ-027 (ticket 10.7) — der Fristen-Warnmodus: `keine` by default (the honest no-banner
  // state, ADR-0039 — a fresh account far from the frist shows nothing), pinned not faked;
  // banner tests override with `server.use(...)`.
  getDeadlinesControllerGetDeadlinesMockHandler(EMPTY_DEADLINES_RESPONSE),
  // #652: no notice of income tax prepayments entered, so the cockpit and the book show no hint.
  getPrepaymentControllerGetMockHandler(({ params }) => noPrepaymentNotice(Number(params.jahr))),
  // ADR-0129: no preview to show, so the cockpit of the running year stays as it was.
  getYearPreviewControllerGetMockHandler(({ params }) => noYearPreview(Number(params.jahr))),
  // Ticket 10.8 (ADR-021) — die Jahresübernahme: leer by default (keine Kennzeichnungen — der
  // ruhige Hinweis erscheint nur, wenn welche da sind); das Bestätigen defaultet auf ein
  // generisches 200 (Tests, die den Fluss prüfen, überschreiben mit `server.use(...)`).
  getTakeoverControllerGetMockHandler(EMPTY_TAKEOVER_RESPONSE),
  // #650: no figures of the year before, no recorded Freibetrag — the card stays away, the banner unchanged.
  getWageTaxAllowanceControllerGetMockHandler(({ params }) => NO_WAGE_TAX_ALLOWANCE(Number(params.jahr))),
  getConfirmationControllerGetMockHandler(EMPTY_CONFIRMATION_RESPONSE),
  // Default `POST .../interview/antworten` answer: a generic 200 — InterviewScreen renders the
  // next step from the local graph, not from this response body (#318 task 2's own "the graph
  // stays local" brief), so the exact `nextStep`/`openItems` values here are never asserted on
  // by a test that doesn't override this handler. Tests proving the 400/409/network paths, or
  // the exact request body sent, override with `server.use(...)`.
  http.post('*/v1/steuerjahre/:jahr/interview/antworten', () =>
    HttpResponse.json({ nextStep: { kind: 'question', id: 'ausland' }, openItems: 2 }, { status: 200 }),
  ),
  // Cockpit's honest empty state ("noch keine Angaben") — a fresh guest genuinely has no
  // tax year yet, so this is what the real API returns. Present by default so shell-level
  // tests that merely pass through Cockpit don't each have to stub it; CockpitScreen's own
  // suite overrides it with real figures where the numbers are the point.
  getCockpitControllerGetCockpitSummaryMockHandler(null),
  // The self-employment switch off, as the vitest env pins it (ADR-0101 §20); a suite that needs it on overrides.
  getCapabilitiesControllerGetCapabilitiesMockHandler({ selbststaendig: false, runningTaxYear: 2026, eulenStimme: false, belegabruf: false, elsterAbgabe: false }),
  // Ticket 10 (Slice 1) — the Beleg-Posteingang: a fresh guest genuinely has no Belege yet,
  // so the default inbox is the honest empty list. Present by default so shell-level tests
  // that pass through the Belege tab don't each have to stub it; BelegeScreen's own suite
  // overrides it with real Belege where the Zuordnung states are the point.
  http.get('*/v1/belege/prueffelder/:jahr', () => HttpResponse.json([])),
  receiptInboxHandler([]),
  getDeviceControllerRequestCodeMockHandler(DEVICE_CODE_RESPONSE),
  // Task 6's polling default — "still pending" (RFC 8628 `authorization_pending`, HTTP 400,
  // the exact shape `translateDeviceApiError` relays), not the generated mock's 200 `AckResponseDto`:
  // that would auto-approve every test that renders the QR column and happens to run its polling
  // timer, silently faking the very phone-approval step the poll exists to wait for. Tests that
  // need "approved"/"denied"/"expired"/an error override with `server.use(...)`.
  http.post('*/v1/device/token', () => HttpResponse.json({ error: 'authorization_pending' }, { status: 400 })),
  // better-auth's own session read — not orval-generated (better-auth owns this contract,
  // ADR-0012 §1), so it's not in @steuereule/api-client. Defaults to "no session" (`null`),
  // which is also the fail-closed default any screen deriving "verified"/"signed in" from
  // this read must land on absent a positive answer (#194, RegistrierungScreen). Tests that
  // need a real session (or a session-fetch error) override with `server.use(...)`.
  http.get('*/api/auth/get-session', () => HttpResponse.json(null)),
  // #238 — the device list's own `listSessions()` read. Defaults to an empty list, the
  // simplest answer that keeps every existing ProfilScreen-rendering test undisturbed by a
  // section it isn't testing; DeviceListSection's own suite overrides with real session rows
  // (and with an error response, for its own honest-failure test) via `server.use(...)`.
  http.get('*/v1/device/sessions', () => HttpResponse.json([])),
  // REQ-007 passkey half (ticket 14) — the security screen's `list-user-passkeys` read. Defaults
  // to an empty list (a fresh account genuinely has no passkeys) so every SicherheitScreen test
  // stays undisturbed by the passkey section; the passkey suite overrides with real rows (and
  // with the delete route) via `server.use(...)`.
  http.get('*/api/auth/passkey/list-user-passkeys', () => HttpResponse.json([])),
  // ADR-0098 — the Verlauf: a fresh account has no year yet, so the masks show no lesson and the tab its empty state.
  http.get('*/v1/verlauf', () => HttpResponse.json({ today: '2026-11-18', years: [], list: [], openItems: [], diffs: [], maskLessons: null })),
  // ADR-0052 §10 — connected assistants read defaults to an empty list.
  getAssistantsControllerListConnectedMockHandler([]),
  // ADR-0118 §4 — every reminder starts off: no consent until the user switches one on.
  getRemindersControllerGetSettingsMockHandler({
    settings: [
      { kind: 'objection-deadline', channel: 'email', enabled: false },
      { kind: 'filing-deadline', channel: 'email', enabled: false },
      { kind: 'new-tax-office-reports', channel: 'email', enabled: false },
    ],
  }),
  // ADR-0121 rule 16 — the Belegabruf stays invisible until a source is set up.
  getPrefillControllerGetStateMockHandler({ verfuegbar: false, status: 'keiner', beantragtAm: null, briefErwartetAm: null, letzterAbrufAm: null }),
  // ADR-0117 — an account is taken to have its second factor; a test of the setup gate says otherwise.
  getAccountSecondFactorControllerStatusMockHandler({ required: true, enabled: true }),
  // #451 slice 3 — the Arbeitstage mask reads the address for the holiday region; a fresh
  // account has none, so the default is the honest empty answer, not random faker data.
  http.get('*/v1/stammdaten', () =>
    HttpResponse.json({
      geburtsdatum: null, strasse: null, hausnummer: null, hausnummerZusatz: null, plz: null, wohnort: null, beruf: null,
      religion: null, familienstand: null, familienstandSeit: null, iban: null, kontoinhaber: null, finanzamt: null, telefon: null,
      missing: [],
    }),
  ),
)
