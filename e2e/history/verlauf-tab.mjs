import { assertReviewControls } from '../harness/review-controls.mjs'
// ADR-0098 — the tab „Verlauf“ as a timeline (alternative A), end to end in the real app: the tab bar
// `Cockpit · Eule · Belege · Verlauf · Profil`, the old year-list links landing in the Verlauf, „Jetzt
// wichtig“ in the cockpit's dark block, one row per year, a year's own page (`/app/verlauf/:jahr`) with
// the Bescheid-Abgleich as a receipt (deadline chip, one diff line per change that opens to its values, reason and lesson), back to the tab, „Entwicklung ansehen“
// (`/app/verlauf/entwicklung`) with the four key figures, tiers, the person toggle and the data table,
// the upload entry behind „Ältere Jahre ergänzen“ into the one Beleg pipeline, the same Abgleich in
// „Bescheid prüfen“, the lesson at the next year's mask, and „Ich habe die Erklärung abgegeben“ in the
// cockpit. ADR-0099: the life events between the rows, „änderbar bis“, a year without data that asks
// „Schon abgegeben?“ once (inline, then in „Jetzt wichtig“) and starts into its cockpit, the checklist of
// the open year, the repeated cut and the couple comparison on the year page, the group tabs of
// „Entwicklung“, „Unterlagen“ (`/app/verlauf/unterlagen`), and the new fields in the masks (employer on
// the LStB, the rental's purchase date and repairs, the Einspruch's date and outcome).
//
// `GET /v1/verlauf` and the reading of the Bescheid are served here (route mocks with the API's
// response shape, the mock's example household from `fixtures/year-history.json`), so the row tests the
// app, not a seeded multi-year history; the Abgabe goes to the real server.
//
// Run against a running stack in ATTACH mode (API_ORIGIN, WEB_ORIGIN, DATABASE_URL set).
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { launchBrowser, closeBrowser, newContextAtBreakpoint, guardAgainst429 } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail } from '../harness/rate-limit.mjs'
import { skipSplash } from '../harness/flows.mjs'
import { createAccount, answer, browserLogin, call, until } from '../harness/api-account.mjs'
import { renderTextPdf } from '../fixtures/synthetic-documents.mjs'

const TAG = 'verlauf-tab'
const YEAR = 2025
const HISTORY = JSON.parse(readFileSync(new URL('../fixtures/year-history.json', import.meta.url), 'utf8'))
const NO_GROUPS = { crossBorder: null, rental: null, capital: null, pension: null, lossCarryForward: { status: 'notRecorded' } }
const EMPTY = {
  today: HISTORY.today,
  years: [],
  list: [],
  openItems: [],
  diffs: [],
  maskLessons: null,
  events: [],
  recurring: null,
  prepayments: { years: [], backPaymentYears: 0, consecutiveBackPayments: 0, averageBackPayment: null, hint: null },
  repeatedCuts: [],
  couples: [],
  groups: NO_GROUPS,
  documents: [],
  // ADR-0120: no insights across the years.
  trends: {
    taxRate: [],
    real: null,
    analysis: [],
    coldProgression: [],
    couples: { points: [], unavailable: [] },
    refundWaits: [],
    unusualPositions: [],
    statistics: [],
    balance: { incomeTaxAssessed: { sum: 0, years: [] }, incomeTaxEstimated: null, refundsReceived: { sum: 0, years: [] }, backPayments: { sum: 0, years: [] }, yearsWithoutFigures: [], owl: null },
    pensionRoom: [],
    pensionRoomUnavailable: [],
  },
}

/** ADR-0099 §1: the same household without 2022 in the app; it asks „Schon abgegeben?“ once and has no amount. */
const GAP_DEADLINE = { kind: 'abgabe-moeglich-bis', endsOn: '2026-12-31', remainingDays: 43, running: true, endsOnIfMandatory: null }
const OPEN_FIGURE = { tier: 'offen', missing: ['erklaerung'], delta: { kind: 'none', reason: 'offen' } }
function withGap2022(filedElsewhere, { withAppeal = true } = {}) {
  const ask = filedElsewhere.ask
  return {
    ...HISTORY,
    years: HISTORY.years.map((y) => (y.year === 2022 ? { ...y, tier: 'offen', missing: ['erklaerung'], erstattung: { ...y.erstattung, amount: OPEN_FIGURE, declared: null, difference: null } } : y)),
    list: HISTORY.list.map((l) =>
      l.year === 2022
        ? { ...l, status: 'entwurf', kind: 'offen', declaredRefund: null, assessedRefund: null, difference: null, deviations: 0, noDiffReason: 'kein-bescheid', hasData: false, filedElsewhere, withoutAssessment: false, deadline: GAP_DEADLINE }
        : l,
    ),
    openItems: [
      ...HISTORY.openItems.filter((o) => withAppeal || o.kind !== 'einspruchsfrist'),
      ...(filedElsewhere.answer === 'weiss-nicht' ? [] : [{ kind: 'offen', year: 2022, highlighted: false, missing: ['erklaerung'], filingDeadline: '2026-12-31', askFiledElsewhere: ask }]),
    ],
    diffs: HISTORY.diffs.filter((d) => d.year !== 2022),
    couples: HISTORY.couples.filter((c) => c.year !== 2022),
    documents: HISTORY.documents.filter((d) => d.year !== 2022),
  }
}
const ASKING = { answer: null, answeredOn: null, askAgainFrom: null, ask: true }
const ANSWERED_NO = { answer: 'nein', answeredOn: HISTORY.today, askAgainFrom: null, ask: false }

/** ADR-0099 §3, §7: every group tab — back payments, a second rental flat, a pension — on top of the household's Schweiz and Kapital. */
const RENTAL_YEARS = [
  { year: 2023, result: -3100, missing: [], depreciation: 3150, bookValueEnd: 206850 },
  { year: 2024, result: -800, missing: [], depreciation: 4200, bookValueEnd: 202650 },
  { year: 2025, result: 1450, missing: [], depreciation: 4200, bookValueEnd: 198450 },
]
const ALL_GROUPS = {
  ...HISTORY,
  prepayments: {
    years: [2022, 2023, 2024].map((year, i) => ({ year, refund: -[2100, 2600, 2500][i], backPayment: [2100, 2600, 2500][i], prepayments: 1200, adjustPrepayments: true })),
    backPaymentYears: 3,
    consecutiveBackPayments: 3,
    averageBackPayment: 2400,
    hint: 'Vorauszahlungen anpassen lassen (Antrag beim Finanzamt).',
  },
  groups: {
    ...HISTORY.groups,
    rental: {
      properties: [
        { propertyKey: 'objekt-1', label: 'Lindenstraße 4', acquiredOn: '2023-04-01', depreciation: { annual: 4200, ratePercent: 2 }, years: RENTAL_YEARS, bookValue: 198450, yearsLeft: 47, acquisitionRelated: { windowEnd: '2026-04-01', limitEur: 37500, withinWindowEur: 12300, exceeds: false, roomLeftEur: 25200, windowOpen: false, undatedCounted: 0 } },
        { propertyKey: 'objekt-2', label: null, acquiredOn: null, depreciation: null, years: RENTAL_YEARS, bookValue: null, yearsLeft: null, acquisitionRelated: null },
      ],
    },
    pension: { startYear: 2021, sharePercent: 81, allowance: 2944, allowanceYear: 2022, years: [{ year: 2024, amount: 18400, taxablePart: 15456 }, { year: 2025, amount: 19200, taxablePart: 16256 }] },
  },
}
const DIFF_2024 = HISTORY.diffs.find((d) => d.year === 2024)

const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) })

/** The reading of an old Bescheid (ADR-0098 §4): what was read, what not, and the Eckjahr it creates. */
const BESCHEID_READ = {
  mode: 'deterministic_fallback',
  securityBlocked: false,
  parsed: { vendorCategory: 'sonstiges', receiptDate: null, amountEur: null, suggestedScreen: null, suggestedField: null, suggestedValue: null, summary: '', taxYear: 2020 },
  stagedAction: null,
  assistantMessage: null,
  draftsTaxYear: 2020,
  filedInTaxYear: 2020,
  noValuesReason: null,
  duplicateOf: null,
  processing: { state: 'vorschlaege', reason: null, pending: 3, applied: 0, dismissed: 0, draftsTaxYear: 2020, open: true },
  assessmentNotice: {
    receiptId: null,
    taxYearOnDocument: 2020,
    assessmentDate: '2021-06-14',
    read: ['festgesetzteSteuer', 'erstattung'],
    notRead: ['bruttoarbeitslohnA'],
    explanations: 0,
    createsEckjahr: true,
    stagedActionIds: ['e2e-1', 'e2e-2', 'e2e-3'],
  },
}

async function main() {
  const { apiOrigin, webOrigin, sql, stop } = await startStack()
  const browser = await launchBrowser()
  try {
    // --- A guest: the Verlauf asks for an account ---------------------------------------------------
    const guestCtx = await newContextAtBreakpoint(browser, 's')
    const guest = await guestCtx.newPage()
    await skipSplash(guest, webOrigin)
    await guest.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    for (const id of ['verlauf-gast', 'verlauf-gast-registrieren', 'verlauf-gast-anmelden']) {
      await guest.locator(`[data-testid="${id}"]`).waitFor({ state: 'visible', timeout: 15_000 }).catch(() => fail(`${id} should be visible for a guest`))
    }
    await guestCtx.close()
    console.log(`[${TAG}] ✅ Guest — the Verlauf asks for an account instead of showing numbers`)

    const user = await createAccount({ apiOrigin, webOrigin, sql, tag: TAG })
    const api = user.api
    await answer(api, YEAR, [['job', 'Angestellt'], ['ausland', 'Nein'], ['kinder', 'Nein'], ['familienstand', 'Ledig']])

    // --- Phone ----------------------------------------------------------------------------------------
    const ctx = await newContextAtBreakpoint(browser, 's')
    const page = await ctx.newPage()
    guardAgainst429(page, fail, '/api/auth/')
    await browserLogin(page, webOrigin, user.email, TAG)
    const byId = (id) => page.locator(`[data-testid="${id}"]`)
    const see = async (id, timeout = 15_000) => byId(id).waitFor({ state: 'visible', timeout }).catch(() => fail(`${id} should be visible`))
    const textOf = async (id) => (await byId(id).innerText()).replace(/ /g, ' ')
    // A derivation's rows as the list a screen reader hears: each item its label and its value.
    const rowsOf = async (id) => Promise.all((await byId(id).getByRole('listitem').all()).map(async (row) => (await row.locator(':scope > :first-child > *').allInnerTexts()).map((cell) => cell.replace(/\u00a0/g, ' '))))
    const hasRow = (rows, label, value) => rows.some(([l, v]) => l === label && v === value)

    let history = HISTORY
    await page.route('**/v1/verlauf', (route) => route.fulfill(json(history)))

    // The tab bar has the fifth tab, and it opens the Verlauf.
    await page.getByRole('tab', { name: 'Verlauf' }).click()
    await page.waitForURL((u) => u.pathname === '/app/verlauf', { timeout: 10_000 })
    await see('verlauf-titel')
    // An old link to the year list lands in the Verlauf (`linking.ts` aliases).
    await page.goto(`${webOrigin}/app/steuerjahre`, { waitUntil: 'networkidle' })
    await see('verlauf-titel')
    console.log(`[${TAG}] ✅ Tab „Verlauf“ — in the tab bar, and /app/steuerjahre lands there`)

    const atPath = (path) => page.waitForURL((u) => u.pathname === path, { timeout: 10_000 })

    // „Jetzt wichtig“: only the most urgent item, in the cockpit's dark block, the rest as one line.
    await see('verlauf-jetzt')
    const now = await textOf('verlauf-jetzt-inhalt')
    if (!now.includes('2024: Das Finanzamt hat gekürzt') || !now.includes('−92 €') || !now.includes('Einspruch noch 19 Tage möglich')) fail(`„Jetzt wichtig“ should name the cut of 2024 and its days, it says ${now}`)
    if ((await textOf('verlauf-jetzt-weitere')) !== '+ 2 weitere Jahre brauchen dich') fail('the other due years should be one quiet line')
    for (const gone of ['verlauf-held', 'verlauf-ansteht', 'verlauf-abgleich-2024', 'verlauf-karte']) {
      if (await byId(gone).count()) fail(`${gone} no longer belongs on the tab`)
    }
    await byId('verlauf-jetzt-weitere').click()
    await see('verlauf-jahre')
    console.log(`[${TAG}] ✅ Jetzt wichtig — the deadline of 2024 with euros and days, the rest as one line, no summary, no Abgleich, no chart on the tab`)

    // One row per year, newest first: one phrase, one amount.
    const years = await page.locator('[data-testid^="verlauf-jahr-20"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
    if (years.join() !== 'verlauf-jahr-2026,verlauf-jahr-2025,verlauf-jahr-2024,verlauf-jahr-2023,verlauf-jahr-2022,verlauf-jahr-2021') fail(`the timeline should list the years newest first, it is ${years.join()}`)
    if (!(await textOf('verlauf-jahr-2024')).includes('Bescheid −92 €')) fail('the cut year should say how much less came back')
    if (!(await textOf('verlauf-jahr-2025')).includes('+1.066–1.196 €')) fail('the waiting year should show its estimate as a range')
    if (!(await textOf('verlauf-jahr-2021')).includes('nur Bescheid')) fail('a year with only its Bescheid should say so')
    if (!(await textOf('verlauf-jahr-2023')).includes('änderbar bis 31.12.2027')) fail('an assessed year should say until when it can be changed')
    await see('verlauf-entwicklung')
    await see('verlauf-unterlagen')
    await see('verlauf-aeltere')
    // ADR-0099 §4: one marker per year with an event, between the rows.
    const markers = await page.locator('[data-testid^="verlauf-ereignis-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
    if (markers.join() !== 'verlauf-ereignis-2025,verlauf-ereignis-2024,verlauf-ereignis-2023') fail(`the life events should mark 2025, 2024 and 2023, they are ${markers.join()}`)
    if ((await textOf('verlauf-ereignis-2024')) !== 'neuer Arbeitgeber, Start als Grenzgänger') fail('the marker should name the events of its year, without repeating the year')
    // ADR-0099: the tab stays one phone screen — the link row ends within about 760 px of the timeline's top.
    const top = await byId('verlauf-jetzt').boundingBox()
    const end = await byId('verlauf-unterlagen').boundingBox()
    if (top === null || end === null || end.y + end.height - top.y > 760) fail(`the hero and the timeline should fit one phone screen, they take ${end && top ? Math.round(end.y + end.height - top.y) : '?'} px`)
    console.log(`[${TAG}] ✅ Timeline — one row per year with one phrase and one amount, a range stays a range, „änderbar bis“, the life events between the rows, „Unterlagen“ beside the development`)

    // „Ansehen“ opens the year's page with the Bescheid-Abgleich; back returns to the tab.
    await byId('verlauf-jetzt-ansehen').click()
    await atPath('/app/verlauf/2024')
    if ((await textOf('verlauf-jahr-titel')) !== '2024') fail('the year page should be titled by its year')
    if (!(await textOf('verlauf-jahr-satz')).includes('2 Positionen geändert')) fail('the year page should say in one sentence what the Finanzamt did')
    await see('verlauf-abgleich-2024')
    if (await byId('verlauf-jahr-betrag').count()) fail('a year with an Abgleich needs no figure of its own in the head')
    // The receipt (ADR-0098 §8): one figure, the deadline chip, one row per change; collapsed it fits one phone screen.
    const receipt = await byId('verlauf-abgleich-2024').boundingBox()
    if (receipt === null || receipt.height > 700) fail(`the collapsed Abgleich should fit one phone screen, it is ${receipt?.height} px high`)
    if ((await page.getByRole('heading', { name: /Erklärung ↔ Bescheid/ }).count()) > 0) fail('the year page should not repeat a title in the Abgleich')
    if ((await textOf('verlauf-abgleich-2024-wirkung')) !== '−92 €') fail('the receipt should head with the total effect on the refund')
    for (const gone of ['verlauf-abgleich-2024-anzahl', 'verlauf-abgleich-2024-kette', 'verlauf-abgleich-2024-lehren', 'verlauf-abgleich-2024-spalten']) {
      if (await byId(gone).count()) fail(`${gone} belongs to the old diff, not to the receipt`)
    }
    const rows = await page.locator('[data-testid^="verlauf-abgleich-2024-zeile-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
    if (rows[0] !== 'verlauf-abgleich-2024-zeile-homeofficeA') fail(`the largest effect should come first, the rows are ${rows.join()}`)
    // One line like a diff: sign, position (with the alert mark while the next year declared the same again), the unsigned effect.
    const homeRow = (await textOf('verlauf-abgleich-2024-zeile-homeofficeA')).replace(/\s+/g, ' ').trim()
    if (!homeRow.startsWith('−') || !homeRow.includes('Homeoffice-Pauschale') || (await byId('verlauf-abgleich-2024-wieder-homeofficeA').count()) !== 1 || !homeRow.endsWith('56 €')) fail(`the row should be one diff line, it says ${homeRow}`)
    if (homeRow.includes('180 statt 210 Tage') || homeRow.includes('1.260') || homeRow.includes('wieder')) fail(`the values and the reason should wait behind the tap, the row says ${homeRow}`)
    if (!(await textOf('verlauf-abgleich-2024-einspruch')).startsWith('Einspruch · 19 Tage')) fail('the deadline chip should name the days left')
    // While the deadline runs the letter is one tap away: what the Bescheid took away, with both figures, to
    // copy or to take along as a file. It starts closed, so the receipt stays one phone screen.
    if (await byId('verlauf-abgleich-2024-einspruch-entwurf-text').count()) fail('the objection draft should start closed')
    await byId('verlauf-abgleich-2024-einspruch-entwurf-umschalten').click()
    const letter = await textOf('verlauf-abgleich-2024-einspruch-entwurf-text')
    if (!letter.includes('Einspruch gegen den Einkommensteuerbescheid 2024 vom')) fail(`the draft should name the Bescheid, it says ${letter.slice(0, 200)}`)
    if (!/- Homeoffice-Pauschale: erklärt 1\.260\s€, im Bescheid 1\.080\s€ \(Abweichung 180\s€\)/.test(letter)) fail('the draft should list the cut position with both figures')
    if (!letter.includes('[Steuernummer]') || !letter.includes('[Begründung]')) fail('the draft should leave the tax number and the reasons to the user')
    if (!(await textOf('verlauf-abgleich-2024-einspruch-entwurf')).includes('keine Rechtsberatung')) fail('the draft should say that it is a template, not legal advice')
    const [letterFile] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), byId('verlauf-abgleich-2024-einspruch-entwurf-datei').click()])
    if (letterFile.suggestedFilename() !== 'einspruch-2024.txt') fail(`unexpected file name ${letterFile.suggestedFilename()}`)
    // On screen the amounts carry no-break spaces as plain ones and the last line break is not shown: the words are the same.
    const sameWords = (text) => text.replace(/\u00A0/g, ' ').trimEnd()
    const inFile = await readFile(await letterFile.path(), 'utf8')
    if (sameWords(inFile) !== sameWords(letter)) fail(`the file should hold the letter that is on screen, it holds ${JSON.stringify(inFile.slice(0, 300))}`)
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: webOrigin })
    await byId('verlauf-abgleich-2024-einspruch-entwurf-kopieren').click()
    await until(() => textOf('verlauf-abgleich-2024-einspruch-entwurf-kopieren'), 'Kopiert', 'the draft should confirm that it was copied')
    if ((await page.evaluate(() => navigator.clipboard.readText())) !== inFile) fail('the clipboard should hold the same letter as the file')
    await byId('verlauf-abgleich-2024-einspruch-entwurf-umschalten').click()
    if (await byId('verlauf-abgleich-2024-nichtlinear').count()) fail('the note on the sum should wait behind its info icon')
    await byId('verlauf-abgleich-2024-nichtlinear-umschalten').click()
    await see('verlauf-abgleich-2024-nichtlinear')
    if (await byId('verlauf-abgleich-2024-detail-homeofficeA').count()) fail('a row should start collapsed')
    await byId('verlauf-abgleich-2024-zeile-homeofficeA').getByRole('button').click()
    await see('verlauf-abgleich-2024-detail-homeofficeA')
    const homeDetail = (await textOf('verlauf-abgleich-2024-detail-homeofficeA')).replace(/\s+/g, ' ')
    if (!homeDetail.includes('1.260 → 1.080') || !homeDetail.includes('180 statt 210 Tage') || !homeDetail.includes('2025 wieder 210 erklärt')) fail(`an opened row should carry its values, the short reason and the next year, it says ${homeDetail}`)
    if (!homeDetail.includes('„Die Tätigkeit in der häuslichen Wohnung')) fail('an opened row should quote the Finanzamt')
    if (await byId('verlauf-abgleich-2024-formularansicht').count()) fail('the form view should start collapsed')
    if ((await textOf('verlauf-abgleich-2024')).includes('Eingereicht am')) fail('the dates should wait inside the form view')
    if ((await textOf('verlauf-abgleich-2024-formular')).trim() !== '5 weitere wie erklärt ›') fail('the footer row should count the positions as declared')
    await byId('verlauf-abgleich-2024-formular').click()
    await see('verlauf-abgleich-2024-formularansicht')
    if (!(await textOf('verlauf-abgleich-2024-formularansicht')).includes('Eingereicht am 21.09.2026 · Bescheid vom 02.11.2026')) fail('the form view should carry the submission and assessment dates')
    await see('verlauf-zum-cockpit-2024')
    await byId('verlauf-jahr-zurueck').click()
    await atPath('/app/verlauf')
    await see('verlauf-jetzt')
    console.log(`[${TAG}] ✅ Year page — /app/verlauf/2024 with the receipt: one figure, the deadline chip, one diff line per change opening to values, reason, quote and lesson, the form view with the dates on demand; back returns to the tab`)

    // The other kinds of years, each on its own page.
    await byId('verlauf-jahr-2023').click()
    await atPath('/app/verlauf/2023')
    await see('verlauf-abgleich-2023-gleich')
    await see('verlauf-abgleich-2023-frist-vorbei')
    if ((await textOf('verlauf-jahr-wechsel')) !== 'ab 2023 zusammen veranlagt') fail('the change of the filing type belongs on the year page')
    await byId('verlauf-jahr-zurueck').click()
    await atPath('/app/verlauf')
    await page.goto(`${webOrigin}/app/verlauf/2022`, { waitUntil: 'networkidle' })
    await see('verlauf-abgleich-2022-A')
    await see('verlauf-abgleich-2022-B')
    await page.goto(`${webOrigin}/app/verlauf/2021`, { waitUntil: 'networkidle' })
    if (!(await textOf('verlauf-jahr-satz')).startsWith('Nur der Bescheid. Die Erklärung lief nicht über SteuerEule')) fail('a year with only its Bescheid should say why there is no Abgleich')
    if ((await textOf('verlauf-jahr-betrag')) !== 'Erstattung 220 € laut Bescheid') fail('a Bescheid year without an Abgleich should show its refund in the head')
    if (await byId('verlauf-zum-cockpit-2021').count()) fail('2021 is no selectable year, so no way into its cockpit')
    await page.goto(`${webOrigin}/app/verlauf/2025`, { waitUntil: 'networkidle' })
    await see('verlauf-wartet-2025')
    if ((await textOf('verlauf-jahr-satz')) !== 'Abgegeben · wartet auf Bescheid') fail('a filed year should say that it waits for its Bescheid')
    if ((await textOf('verlauf-jahr-betrag')) !== 'Schätzung +1.066–1.196 €') fail('a filed year should show its estimate as a range in the head')
    const waiting = await textOf('verlauf-wartet-2025')
    if (waiting.includes('€')) fail('a year waiting for its Bescheid must not name an amount')
    if (waiting.includes('Eingereicht, der Bescheid steht aus')) fail('the card should not repeat the status sentence')
    await page.goto(`${webOrigin}/app/verlauf/2026`, { waitUntil: 'networkidle' })
    await see('verlauf-fehlt-2026')
    if (await byId('verlauf-jahr-betrag').count()) fail('an open year must not show a figure of its own')
    if (!(await textOf('verlauf-fehlt-2026')).includes('die Lohnsteuerbescheinigungen 2026 (kommen ab Februar 2027)')) fail('an open year should say concretely what it lacks')
    await see('verlauf-zum-cockpit-2026')
    await page.goto(`${webOrigin}/app/verlauf/1999`, { waitUntil: 'networkidle' })
    await see('verlauf-jahr-unbekannt')
    console.log(`[${TAG}] ✅ Years — „wie erklärt“ with the change of filing type, two single returns, „nur Bescheid“ with its refund, the waiting year with its estimate and no amount in the card, what an open year lacks`)

    // ADR-0099 §2, §5, §6: the checklist of the open year, the repeated cut and the couple comparison.
    await page.goto(`${webOrigin}/app/verlauf/2026`, { waitUntil: 'networkidle' })
    await see('verlauf-wiederkehrend-2026')
    if (!(await textOf('verlauf-wiederkehrend-2026-homeoffice')).includes('2023 und 2024 gekürzt')) fail('the checklist should name the cuts that came again')
    // Done items without a cut wait behind their count.
    if (await byId('verlauf-wiederkehrend-2026-kontofuehrung').count()) fail('a done item should be folded behind the count')
    if (!(await textOf('verlauf-wiederkehrend-2026-erledigt')).includes('2 erledigt')) fail('the toggle should count the done items')
    await byId('verlauf-wiederkehrend-2026-erledigt').click()
    await see('verlauf-wiederkehrend-2026-kontofuehrung')
    if (!(await textOf('verlauf-wiederkehrend-2026-kontofuehrung')).includes('2025: 32 €')) fail('the checklist should name last year’s amount as a hint')
    await byId('verlauf-wiederkehrend-2026-belege').click()
    await atPath('/app/belege')
    await page.goto(`${webOrigin}/app/verlauf/2024`, { waitUntil: 'networkidle' })
    await see('verlauf-muster-2024')
    if (!(await textOf('verlauf-muster-2024-homeofficeA')).startsWith('Zum zweiten Mal gekürzt: Homeoffice-Pauschale')) fail('the year page should name the repeated cut')
    if (await byId('verlauf-muster-2024-homeofficeA-detail').count()) fail('the years and amounts of the repeated cut should wait behind the tap')
    await byId('verlauf-muster-2024-homeofficeA').getByRole('button').click()
    await see('verlauf-muster-2024-homeofficeA-detail')
    if (!(await textOf('verlauf-muster-2024-homeofficeA-detail')).startsWith('Zum zweiten Mal gekürzt: Homeoffice-Pauschale 2023 und 2024, je 180 € weniger anerkannt.')) fail('the opened line should name the years and the amount of the repeated cut')
    if (!(await textOf('verlauf-paare-2024')).includes('Zusammen veranlagt hat etwa 1.010 € bis 1.230 € gebracht.')) fail('the year page should say what joint filing brought')
    if (await byId('verlauf-paare-2024-etwa').count()) fail('how the app got to the comparison should wait behind the tap')
    await byId('verlauf-paare-2024').getByRole('button').click()
    await see('verlauf-paare-2024-etwa')
    if (!(await textOf('verlauf-paare-2024-etwa')).startsWith('Rechnung der App')) fail('a joint Bescheid split by the app should say it is approximate')
    await see('verlauf-jahr-aenderbar')
    const changeable = await textOf('verlauf-jahr-aenderbar')
    if (!changeable.startsWith('Änderbar bis ') || changeable.includes('Festsetzungsfrist')) fail(`„Änderbar bis“ should be the date alone, it says ${changeable}`)
    console.log(`[${TAG}] ✅ Hints — „Kommt jedes Jahr wieder“ on 2026 with the done items behind their count and the way to the Belege, „Zum zweiten Mal gekürzt“ and the couple comparison as plain lines on 2024, their detail („etwa“) behind a tap`)

    // ADR-0099 §9: „Unterlagen“ — the Bescheide one by one, the time to them, the Einsprüche.
    await page.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    await byId('verlauf-unterlagen').click()
    await atPath('/app/verlauf/unterlagen')
    for (const id of ['verlauf-unterlagen-titel', 'verlauf-unterlagen-bescheide', 'verlauf-unterlagen-jahr-2024', 'verlauf-unterlagen-dauer', 'verlauf-unterlagen-dauer-2024', 'verlauf-unterlagen-nachfragen-2025', 'verlauf-unterlagen-einsprueche', 'verlauf-unterlagen-einspruch-2022-0']) await see(id)
    if (!(await textOf('verlauf-unterlagen-dauer-2024')).includes('6 Wochen')) fail('the Unterlagen should say how long the Bescheid took')
    if (!(await textOf('verlauf-unterlagen-einspruch-2022-0')).includes('teilweise stattgegeben')) fail('the appeal history should name the outcome')
    await page.route('**/v1/belege/bescheid-2024/datei', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF' }))
    await byId('verlauf-unterlagen-bescheid-bescheid-2024').click()
    await see('receipt-file-modal')
    await page.unroute('**/v1/belege/bescheid-2024/datei')
    await byId('verlauf-unterlagen-zurueck').click()
    await atPath('/app/verlauf')
    history = EMPTY
    await page.goto(`${webOrigin}/app/verlauf/unterlagen`, { waitUntil: 'networkidle' })
    await see('verlauf-unterlagen-leer')
    history = HISTORY
    console.log(`[${TAG}] ✅ Unterlagen — /app/verlauf/unterlagen: Bescheide per year with the preview, weeks to the Bescheid with „Nachfragen lohnt sich“, the Einsprüche, the empty state`)

    // ADR-0099 §3, §7: the group tabs on „Entwicklung“, only with data.
    await page.goto(`${webOrigin}/app/verlauf/entwicklung`, { waitUntil: 'networkidle' })
    if (await byId('verlauf-bereich-vorauszahlungen').count()) fail('a household without back payments has no prepayment tab')
    await byId('verlauf-bereich-schweiz').click()
    for (const id of ['verlauf-gruppe-schweiz', 'verlauf-gruppe-schweiz-kurs', 'verlauf-gruppe-schweiz-quellensteuer', 'verlauf-gruppe-schweiz-anteil', 'verlauf-gruppe-diagramm']) await see(id)
    await byId('verlauf-gruppe-tabelle-umschalten').click()
    await see('verlauf-gruppe-tabelle')
    await byId('verlauf-bereich-kapital').click()
    for (const id of ['verlauf-gruppe-kapital', 'verlauf-gruppe-kapital-pauschbetrag', 'verlauf-gruppe-kapital-guenstiger']) await see(id)
    // Pressing the active group chip again deselects it: the key figure's chart is back.
    await byId('verlauf-bereich-kapital').click()
    await see('verlauf-karte')
    if (await byId('verlauf-gruppe-kapital').count()) fail('a deselected group should leave the page')
    history = ALL_GROUPS
    await page.goto(`${webOrigin}/app/verlauf/entwicklung`, { waitUntil: 'networkidle' })
    await byId('verlauf-bereich-vorauszahlungen').click()
    await see('verlauf-gruppe-vorauszahlungen')
    if (!(await textOf('verlauf-gruppe-vorauszahlungen-hinweis')).includes('Vorauszahlungen anpassen lassen (Antrag beim Finanzamt).')) fail('back payments should lead to the prepayment hint')
    await byId('verlauf-bereich-vermietung').click()
    for (const id of ['verlauf-gruppe-vermietung', 'verlauf-gruppe-objekt-0', 'verlauf-gruppe-objekt-0-grenze', 'verlauf-gruppe-objekt-1', 'verlauf-gruppe-verlustvortrag']) await see(id)
    await byId('verlauf-gruppe-tabelle-1-umschalten').click()
    await see('verlauf-gruppe-tabelle-1')
    await byId('verlauf-bereich-rente').click()
    await see('verlauf-gruppe-rente')
    await see('verlauf-gruppe-rente-jahre')

    // ADR-0126: the analyses of a Bescheid year as chips beside the key figures, in the two groups.
    await page.goto(`${webOrigin}/app/verlauf/entwicklung`, { waitUntil: 'networkidle' })
    await byId('verlauf-auswertung-gesenkt').click()
    await see('verlauf-auswertung-karte')
    if ((await textOf('verlauf-karte-titel')) !== 'Was die Steuer gesenkt hat') fail('the chip should open the waterfall')
    await byId('verlauf-diagramm-jahr-2024').click()
    for (const id of ['verlauf-auswertung-detail', 'verlauf-wasserfall', 'verlauf-wasserfall-werbungskosten', 'verlauf-wasserfall-kinderfreibetrag']) await see(id)
    if (!(await textOf('verlauf-wasserfall-kinderfreibetrag')).includes('(wie erklärt)')) fail('a step the Bescheid does not show should be marked „wie erklärt“')
    if (!/Festgesetzte Steuer\s*12\.290\s€/.test(await textOf('verlauf-wasserfall'))) fail('the waterfall should end at the assessed tax')
    await byId('verlauf-diagramm-jahr-2025').click()
    if (!(await textOf('verlauf-auswertung-detail')).includes('Für 2025 liegt kein Bescheid vor.')) fail('a year without a Bescheid should say that it has no analysis')
    await byId('verlauf-auswertung-tausend').click()
    await byId('verlauf-diagramm-jahr-2024').click()
    await see('verlauf-hinweis-person')
    if (!/471\s€/.test(await textOf('verlauf-auswertung-summe'))) fail('1.000 € more gross should show what stays net for Person A')
    if (!(await textOf('verlauf-auswertung-detail')).includes('Durchschnittssatz')) fail('contributions at the average rate should say so')
    // ADR-0126 §6: nothing is counted before the notice is answered, so minutes sent before the answer are dropped.
    const early = await api.fetch(`/v1/steuerjahre/${YEAR}/aktive-zeit`, { method: 'POST', data: { minutes: 5 } })
    if (early.status() !== 204) fail(`sending active time before the answer answered ${early.status()}`)
    await byId('verlauf-auswertung-proStunde').click()
    if (!(await textOf('verlauf-auswertung-detail')).includes('Für 2024 wurde keine Zeit gemessen.')) fail('a year before the counter should say that no time was measured')
    await see('aktive-zeit-hinweis')
    await see('aktive-zeit-hinweis-zaehlen')
    await byId('aktive-zeit-hinweis-nicht').click()
    await byId('aktive-zeit-hinweis').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => fail('the notice should go once it is answered'))
    await byId('verlauf-kennzahl-erstattung').click()
    await see('verlauf-karte')
    // One year far from the others (a large back payment) is cut at the axis, and the chart says so.
    if (await byId('verlauf-diagramm-gekuerzt').count()) fail('a chart whose bars all fit should not speak of a cut bar')
    // The steps after this one still read the household with every group, so the stand before is put back.
    const beforeOutlier = history
    history = { ...beforeOutlier, years: beforeOutlier.years.map((y) => (y.year === 2021 ? { ...y, erstattung: { ...y.erstattung, amount: { ...y.erstattung.amount, value: -45600 } } } : y)) }
    await page.goto(`${webOrigin}/app/verlauf/entwicklung`, { waitUntil: 'networkidle' })
    await see('verlauf-diagramm-gekuerzt')
    history = beforeOutlier
    await page.goto(`${webOrigin}/app/verlauf/entwicklung`, { waitUntil: 'networkidle' })
    await see('verlauf-karte')
    console.log(`[${TAG}] ✅ Auswertungen — the waterfall with „wie erklärt“, the year without a Bescheid, 1.000 € more for Person A, pro Stunde without measured time and with the notice answered „Nicht zählen“, back to the key figure`)

    // ADR-0126 §6: the measured time in Datenschutz, against the real server: declined, on, minutes per year, off and on, delete.
    await page.goto(`${webOrigin}/app/profil/datenschutz`, { waitUntil: 'networkidle' })
    await see('aktive-zeit')
    if ((await textOf('aktive-zeit-stand')) !== 'Die Zeit wird nicht gezählt.') fail('declining the notice should leave the counting off')
    if (await byId(`aktive-zeit-${YEAR}`).count()) fail('minutes sent before the answer must not be stored')
    await byId('aktive-zeit-umschalten').click()
    await until(async () => textOf('aktive-zeit-stand'), 'Die Zeit wird gezählt.', 'the switch should turn the counting on')
    const counted = await api.fetch(`/v1/steuerjahre/${YEAR}/aktive-zeit`, { method: 'POST', data: { minutes: 3 } })
    if (counted.status() !== 204) fail(`counting active time answered ${counted.status()}`)
    await page.goto(`${webOrigin}/app/profil/datenschutz`, { waitUntil: 'networkidle' })
    await see(`aktive-zeit-${YEAR}`)
    if (!(await textOf(`aktive-zeit-${YEAR}`)).includes('3 Min.')) fail('the section should show the minutes of the tax year')
    await byId('aktive-zeit-umschalten').click()
    await until(async () => textOf('aktive-zeit-stand'), 'Die Zeit wird nicht gezählt.', 'the switch should turn the counting off')
    await byId('aktive-zeit-umschalten').click()
    await until(async () => textOf('aktive-zeit-stand'), 'Die Zeit wird gezählt.', 'the switch should turn the counting on again')
    await byId('aktive-zeit-loeschen').click()
    await byId('rueckfrage-activeTimeDelete-confirm').click()
    await byId(`aktive-zeit-${YEAR}`).waitFor({ state: 'detached', timeout: 15_000 }).catch(() => fail('deleting should remove the measured minutes'))
    await page.route('**/v1/aktive-zeit', (route) => route.fulfill(json({ message: 'e2e' }, 500)))
    await page.goto(`${webOrigin}/app/profil/datenschutz`, { waitUntil: 'networkidle' })
    await see('aktive-zeit-ladefehler', 40_000)
    await page.unroute('**/v1/aktive-zeit')
    console.log(`[${TAG}] ✅ Zeit in der App — nothing before the answer, minutes per tax year, off and on, delete after the confirmation, the load failure with a retry`)

    await page.goto(`${webOrigin}/app/verlauf/2024`, { waitUntil: 'networkidle' })
    await see('verlauf-vorauszahlung-2024')
    if ((await textOf('verlauf-vorauszahlung-2024')).trim() !== 'Vorauszahlungen anpassen lassen (Antrag beim Finanzamt).') fail('a year with a Nachzahlung should carry the prepayment hint as one plain line')
    history = HISTORY
    console.log(`[${TAG}] ✅ Development — group tabs only with data: Schweiz and Kapital for the household, Vorauszahlungen, Vermietung and Rente when there is data, each with its table`)

    // ADR-0099 §1: a year without data asks „Schon abgegeben?“ once, inline while the Einspruch is more urgent.
    const answers = []
    await page.route('**/v1/steuerjahre/2022/abgabe-anderswo', async (route) => {
      const body = route.request().postDataJSON()
      answers.push(body.answer)
      history = body.answer === 'nein' ? withGap2022(ANSWERED_NO) : withGap2022({ answer: body.answer, answeredOn: HISTORY.today, askAgainFrom: '2026-10-01', ask: false })
      return route.fulfill(json({ year: 2022, status: body.answer === 'ja' ? 'extern-erledigt' : 'entwurf', filedElsewhere: { answer: body.answer, answeredOn: HISTORY.today, askAgainFrom: null, ask: false }, deadline: GAP_DEADLINE }))
    })
    history = withGap2022(ASKING)
    await page.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    await see('verlauf-frage-2022-oeffnen')
    await byId('verlauf-frage-2022-oeffnen').click()
    await see('verlauf-frage-2022')
    if ((await textOf('verlauf-jahr-2022')).includes('€')) fail('a year without data must not show an amount')
    await byId('verlauf-frage-2022-nein').click()
    await byId('verlauf-frage-2022').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => fail('after the answer the row should not ask again'))
    if (!(await textOf('verlauf-jahr-2022')).includes('noch nicht abgegeben · bis 31.12.2026 möglich')) fail('after „Nein“ the row should say until when 2022 can be filed')
    // Without the Einspruch the year is the most urgent: the question moves into „Jetzt wichtig“.
    history = withGap2022(ASKING, { withAppeal: false })
    await page.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    await see('verlauf-jetzt-frage')
    if (await byId('verlauf-frage-2022').count()) fail('the question belongs in one place at a time')
    await byId('verlauf-jetzt-frage-weiss-nicht').click()
    await until(async () => answers.join(), 'nein,weiss-nicht', 'the answers should go to PUT /abgabe-anderswo')
    history = withGap2022(ANSWERED_NO, { withAppeal: false })
    await page.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    if (!(await textOf('verlauf-jetzt-inhalt')).includes('bis 31.12.2026 möglich')) fail('the open year should say until when it can be filed')
    history = withGap2022(ASKING)
    await page.goto(`${webOrigin}/app/verlauf/2022`, { waitUntil: 'networkidle' })
    await see('verlauf-jahr-frage-2022')
    history = withGap2022(ANSWERED_NO, { withAppeal: false })
    await page.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    await byId('verlauf-jetzt-anfangen').click()
    await page.waitForURL((u) => u.pathname === '/app' || u.pathname === '/app/', { timeout: 10_000 }).catch(() => fail('„2022 anfangen“ should open the cockpit'))
    await page.unroute('**/v1/steuerjahre/2022/abgabe-anderswo')
    await see('cockpit-stammdaten')
    if (await byId('cockpit-bescheid-stand').count()) fail('A new year must not claim to have an assessment')
    history = HISTORY
    console.log(`[${TAG}] ✅ Gap year — „Schon abgegeben?“ inline, then in „Jetzt wichtig“, no amount, „bis 31.12.2026 möglich“ after „Nein“, „2022 anfangen“ opens its cockpit`)

    // „Entwicklung ansehen“: the four key figures on their own page.
    await page.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    await byId('verlauf-entwicklung').click()
    await atPath('/app/verlauf/entwicklung')
    await see('verlauf-entwicklung-titel')
    await see('verlauf-karte')
    await see('verlauf-diagramm')
    await see('verlauf-diagramm-svg')
    await see('verlauf-eule')
    if ((await textOf('verlauf-karte-titel')) !== 'Erstattung und Nachzahlung') fail('the development should open with the refund')
    await see('verlauf-person')
    await byId('verlauf-person-B').click()
    await see('verlauf-hinweis-haushalt')
    await byId('verlauf-kennzahl-netto').click()
    if ((await textOf('verlauf-karte-titel')) !== 'Vom Brutto zum Netto · Person B') fail('Brutto → Netto should follow the person toggle')
    await byId('verlauf-person-beide').click()
    await byId('verlauf-diagramm-jahr-2021').click()
    await see('verlauf-detail')
    await see('verlauf-detail-lstb')
    await byId('verlauf-diagramm-jahr-2024').click()
    if ((await byId('verlauf-diagramm-jahr-2024').getAttribute('aria-pressed')) !== 'true') fail('2024 should be the selected year')
    await see('verlauf-detail-netto')
    await byId('verlauf-kennzahl-erstattung').click()
    await see('verlauf-detail-erstattung')
    await byId('verlauf-datentabelle-umschalten').click()
    await see('verlauf-datentabelle')
    await page.waitForFunction(() => {
      const cells = document.querySelectorAll('[data-testid="verlauf-datentabelle"] [role="cell"]')
      return cells.length > 0 && [...cells].every((cell) => {
        const { left, right } = cell.getBoundingClientRect()
        return left >= -1 && right <= window.innerWidth + 1 && cell.scrollWidth <= cell.clientWidth + 1
      })
    }, undefined, { timeout: 5000 }).catch(() => fail('All refund table cells must fit on a phone without sideways scrolling'))
    await byId('verlauf-detail-abgleich').click()
    await atPath('/app/verlauf/2024')
    await see('verlauf-abgleich-2024')
    await page.goto(`${webOrigin}/app/verlauf/entwicklung`, { waitUntil: 'networkidle' })
    await byId('verlauf-entwicklung-zurueck').click()
    await atPath('/app/verlauf')
    console.log(`[${TAG}] ✅ Development — /app/verlauf/entwicklung: refund first, person toggle, detail per year, data table, the Abgleich one tap away, back to the tab`)

    // ADR-0120: the insights across the years, each at the figure it explains, its derivation on a tap
    // (the response's `trends` in `fixtures/year-history.json`, in the shape of the API's DTOs).
    await page.goto(`${webOrigin}/app/verlauf/entwicklung`, { waitUntil: 'networkidle' })
    await see('verlauf-karte')
    const open = async (id) => {
      await byId(id).getByRole('button').click()
      if ((await byId(id).getByRole('button').getAttribute('aria-expanded')) !== 'true') fail(`${id} should open its derivation on a tap`)
    }
    await byId('verlauf-kennzahl-steuerquote').click()
    await byId('verlauf-diagramm-jahr-2024').click()
    await see('verlauf-warum-2024')
    if (!(await textOf('verlauf-warum-2024')).includes('Warum? Von 13,8 % (2023) auf 13,0 % (2024)')) fail('„Warum?“ should name both quotes')
    await open('verlauf-warum-2024')
    const why = await rowsOf('verlauf-warum-2024-herleitung')
    const expectedSplit = [['Tarif', '−0,4 Pp.'], ['Einkommen', '+0,3 Pp.'], ['Abzüge', '−0,6 Pp.'], ['Sonstiges', '−0,1 Pp.'], ['Änderung der Steuerquote', '−0,8 Pp.']]
    if (JSON.stringify(why) !== JSON.stringify(expectedSplit)) fail(`the split should list tariff, income, deductions in the fixed order with signs, it says ${JSON.stringify(why)}`)
    await byId('verlauf-kennzahl-netto').click()
    await byId('verlauf-diagramm-jahr-2024').click()
    await see('verlauf-real-2024')
    if (!(await textOf('verlauf-real-2024')).includes('In Preisen von 2025: Brutto 98.600 € · Netto 74.100 €')) fail('the real figures should be in the prices of 2025')
    await open('verlauf-real-2024')
    const realLine = await textOf('verlauf-real-2024-herleitung')
    if (!hasRow(await rowsOf('verlauf-real-2024-herleitung'), 'Kalte Progression', '+190 €') || !realLine.includes('Tabelle 61111-0001')) fail(`the derivation should name the cold progression in euros and the source, it says ${realLine}`)
    await byId('verlauf-kennzahl-werbungskosten').click()
    await byId('verlauf-diagramm-jahr-2025').click()
    await see('verlauf-statistik-2025-A')
    if (!(await textOf('verlauf-statistik-2025-A')).includes('Im Schnitt deiner Lohnklasse: 1.480 € (Destatis, 2022)')) fail('the class average should name Destatis and its year')
    await byId('verlauf-diagramm-jahr-2023').click()
    await see('verlauf-rente-2023-A')
    if (!(await textOf('verlauf-rente-2023-A')).includes('Person A:') || !(await textOf('verlauf-rente-2023-B')).includes('Person B:')) fail('two single returns should show a room per person')
    await byId('verlauf-diagramm-jahr-2024').click()
    await see('verlauf-rente-fehlt-2024-B')
    if (!(await textOf('verlauf-rente-fehlt-2024-B')).includes('Für den Spielraum fehlen die Vorsorgebeiträge von Person B')) fail('an unknown partner should give one honest line, not a figure')
    await byId('verlauf-diagramm-jahr-2025').click()
    await see('verlauf-rente')
    await see('verlauf-rente-2025')
    await open('verlauf-rente-2025')
    await byId('verlauf-diagramm-jahr-2026').click()
    await see('verlauf-rente-mehr-2026')
    if (!(await textOf('verlauf-rente-mehr-2026')).includes('1.000 € mehr würden etwa 280–330 € Steuer sparen')) fail('what 1.000 € more would bring should be a range')
    await see('verlauf-paare-serie')
    await see('verlauf-paare-serie-diagramm')
    await byId('verlauf-paare-serie-tabelle-umschalten').click()
    await see('verlauf-paare-serie-tabelle')
    if (!(await textOf('verlauf-paare-serie-tabelle')).includes('etwa +940–1.180 €')) fail('an approximate year of the couple series should say „etwa“ and stay a range')
    await see('verlauf-bilanz')
    if (!hasRow(await rowsOf('verlauf-bilanz'), 'Einkommensteuer laut Bescheid', '36.069 €')) fail('the balance should sum the Bescheide exactly')
    await see('verlauf-bilanz-eule')
    if (!(await textOf('verlauf-bilanz-eule')).includes('Seit 05.10.2026: etwa +250 € bis +390 €')) fail('the owl’s effect should say „seit“ its first confirmed draft, as a range')
    await open('verlauf-bilanz-rechnung')

    // The open year's page: a position the tax office often asks about.
    await page.goto(`${webOrigin}/app/verlauf/2026`, { waitUntil: 'networkidle' })
    await see('verlauf-auffaellig-2026')
    await see('verlauf-auffaellig-2026-arbeitsmittelA')
    if (!(await textOf('verlauf-auffaellig-2026-arbeitsmittelA')).includes('Das Finanzamt fragt hier oft nach – Belege bereithalten')) fail('the unusual position should say the tax office often asks')
    await open('verlauf-auffaellig-2026-arbeitsmittelA')
    if (!(await textOf('verlauf-auffaellig-2026-arbeitsmittelA-herleitung')).includes('2.600 €')) fail('the derivation should give the value')

    // „Unterlagen“: how long each refund lay with the tax office, and the way to the Freibetrag.
    await page.goto(`${webOrigin}/app/verlauf/unterlagen`, { waitUntil: 'networkidle' })
    await see('verlauf-unterlagen-wartezeit')
    await see('verlauf-unterlagen-wartezeit-2024')
    if (!(await textOf('verlauf-unterlagen-wartezeit-2024')).includes('2024: 11 Monate')) fail('the refund wait should count months')
    await open('verlauf-unterlagen-wartezeit-2024')
    await see('verlauf-unterlagen-freibetrag-2024')
    if (await byId('verlauf-unterlagen-freibetrag-2023').count()) fail('only a year the API suggests the allowance for should point to it')
    await byId('verlauf-unterlagen-freibetrag-link-2024').click()
    await page.waitForURL((u) => u.pathname === '/app' || u.pathname === '/app/', { timeout: 10_000 }).catch(() => fail('the Freibetrag hint should open the cockpit, where the Freibetrag card is'))
    console.log(`[${TAG}] ✅ Insights across the years — „Warum?“ at the Steuerquote, real figures and cold progression at Netto, class average at the work expenses, the couple series, the balance with the owl, the room for provisions, the unusual position on the open year, the refund wait with the way to the Freibetrag`)

    // The upload entry: the one Beleg pipeline with the kind `steuerbescheid`.
    let parseBody = null
    await page.route('**/v1/belege/parse', async (route) => {
      const body = route.request().postDataJSON()
      if (body.deviceReadFailure !== undefined) return route.continue()
      parseBody = body
      return route.fulfill(json(BESCHEID_READ))
    })
    // Each section opens its own page: it must not rely on where the section before it ended.
    await page.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    await see('verlauf-aeltere')
    await byId('verlauf-aeltere').click()
    await see('verlauf-upload')
    const pdf = await renderTextPdf(browser, ['Bescheid für 2020 über Einkommensteuer', 'Festgesetzt werden Einkommensteuer 6.410,00 EUR', 'Erstattung 280,00 EUR'])
    await byId('verlauf-upload-datei').setInputFiles({ name: 'bescheid-2020.pdf', mimeType: 'application/pdf', buffer: pdf })
    await see('verlauf-upload-bescheid', 60_000)
    await see('verlauf-upload-nicht-gelesen')
    await see('verlauf-upload-eckjahr')
    if (parseBody?.kind !== 'steuerbescheid' || parseBody?.expectedKind !== 'steuerbescheid') fail(`the Verlauf upload should read as \`steuerbescheid\`, it sent ${JSON.stringify(parseBody?.kind)}`)
    await until(async () => (await call(api, 'GET', '/v1/belege?limit=100')).items.some((r) => r.fileName === 'bescheid-2020.pdf' && r.kind === 'Steuerbescheid'), true, 'the Bescheid should be stored in the Belege tab as a Steuerbescheid', 30_000)
    await page.unroute('**/v1/belege/parse')
    console.log(`[${TAG}] ✅ Upload — same pipeline as the Belege tab, the reading says what it read, what not, and that an Eckjahr comes`)

    // „Einspruch vorbereiten“ leads into the year's Bescheidprüfung, which shows the same Abgleich.
    await page.route('**/v1/steuerjahre/2024/bescheid', async (route) => {
      if (route.request().method() !== 'GET') return route.continue()
      const real = await (await route.fetch()).json()
      return route.fulfill(json({ ...real, assessmentDate: '2026-11-02', frist: { assessmentDate: '2026-11-02', deadlineEnd: '2026-12-07', remainingDays: 19, running: true }, diff: DIFF_2024.diff }))
    })
    await page.goto(`${webOrigin}/app/verlauf/2024`, { waitUntil: 'networkidle' })
    await byId('verlauf-abgleich-2024-einspruch').click()
    await page.waitForURL((u) => u.pathname === '/app/steuerjahr/2024/bescheid', { timeout: 10_000 })
    await see('bescheid-abgleich')
    await see('bescheid-abgleich-frist')
    await page.unroute('**/v1/steuerjahre/2024/bescheid')
    console.log(`[${TAG}] ✅ „Einspruch vorbereiten“ — opens „Bescheid prüfen“ of 2024 with the same Abgleich`)

    // ADR-0099 §8: the Einspruch's date when lodging, then its outcome and amount (served here, the flow needs a Bescheid).
    let lodged = null
    const outcomes = []
    /** The refund of the first notice; once it is recorded the outcome is asked as the new notice's refund. */
    let firstRefund = null
    await page.route('**/v1/steuerjahre/2024/bescheid', async (route) => {
      if (route.request().method() !== 'GET') return route.continue()
      const response = await route.fetch()
      if (response.headers()['x-tax-money'] !== 'minor-v1') fail('The notice must identify the monetary units')
      const real = await response.json()
      const fields = firstRefund === null ? real.fields : [...real.fields.filter((f) => f.id !== 'erstattung'), { id: 'erstattung', kind: 'erfasst', value: { cent: firstRefund * 100 } }]
      const base = { ...real, fields, assessmentDate: '2026-11-02', frist: { assessmentDate: '2026-11-02', deadlineEnd: '2026-12-07', remainingDays: 19, running: true } }
      if (lodged === null) return route.fulfill({ response, json: { ...base, status: 'geprüft', nextStates: ['einspruch-eingelegt'] } })
      return route.fulfill({ response, json: { ...base, status: 'einspruch-eingelegt', nextStates: [], appealReason: lodged.reason, appealDate: lodged.date ?? HISTORY.today, appealOutcome: outcomes.at(-1)?.outcome ?? 'offen', appealOutcomeAmount: outcomes.at(-1)?.amount ?? null } })
    })
    await page.route('**/v1/steuerjahre/2024/bescheid/einspruch', async (route) => {
      lodged = route.request().postDataJSON()
      return route.fulfill(json({}))
    })
    await page.route('**/v1/steuerjahre/2024/bescheid/einspruch/ergebnis', async (route) => {
      outcomes.push(route.request().postDataJSON())
      return route.fulfill(json({}))
    })
    await page.goto(`${webOrigin}/app/steuerjahr/2024/bescheid`, { waitUntil: 'networkidle' })
    // The Einspruchsfrist goes into the user's calendar as a file: the last day, all day.
    const [deadlineFile] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), byId('bescheid-frist-kalender').click()])
    const deadlineEntry = await readFile(await deadlineFile.path(), 'utf8')
    if (deadlineFile.suggestedFilename() !== 'steuereule-einspruchsfrist-2024.ics') fail(`unexpected file name ${deadlineFile.suggestedFilename()}`)
    if (!deadlineEntry.includes('DTSTART;VALUE=DATE:20261207') || !deadlineEntry.includes('SUMMARY:Einspruchsfrist Steuerbescheid 2024')) fail(`the calendar entry should be the last day of the Einspruchsfrist: ${deadlineEntry}`)
    await byId('bescheid-einspruch-datum').fill('12.11.2026')
    await byId('bescheid-einspruch-grund-betrag-falsch').click()
    await see('bescheid-einspruch-eingelegt-am')
    if (lodged?.date !== '2026-11-12' || lodged?.reason !== 'betrag-falsch') fail(`the Einspruch should be lodged with its date, it sent ${JSON.stringify(lodged)}`)
    await see('bescheid-einspruch-ergebnis')
    await byId('bescheid-einspruch-ergebnis-teilweise').click()
    await byId('bescheid-einspruch-betrag').fill('140')
    await byId('bescheid-einspruch-betrag').press('Tab')
    await until(async () => JSON.stringify(outcomes.at(-1)), JSON.stringify({ outcome: 'teilweise', amount: { cent: 14000 } }), 'the outcome and its amount should be saved')
    // With the first notice's refund recorded (500 €), the user types the new notice's refund; the change is worked out.
    firstRefund = 500
    await page.goto(`${webOrigin}/app/steuerjahr/2024/bescheid`, { waitUntil: 'networkidle' })
    await see('bescheid-einspruch-neue-erstattung')
    if ((await byId('bescheid-einspruch-neue-erstattung').inputValue()) !== '640') fail('the new refund should start at 500 € plus the saved change of 140 €')
    await byId('bescheid-einspruch-neue-erstattung').fill('700')
    await see('bescheid-einspruch-aenderung')
    if (!(await textOf('bescheid-einspruch-aenderung')).includes('+200')) fail(`a new refund of 700 € after 500 € should be a change of +200 €, got "${await textOf('bescheid-einspruch-aenderung')}"`)
    await byId('bescheid-einspruch-neue-erstattung').press('Tab')
    await until(async () => JSON.stringify(outcomes.at(-1)), JSON.stringify({ outcome: 'teilweise', amount: { cent: 20000 } }), 'the worked-out change should be saved')
    for (const glob of ['**/v1/steuerjahre/2024/bescheid', '**/v1/steuerjahre/2024/bescheid/einspruch', '**/v1/steuerjahre/2024/bescheid/einspruch/ergebnis']) await page.unroute(glob)
    console.log(`[${TAG}] ✅ Einspruch — lodged with its date, then „teilweise stattgegeben“ with +140 €`)

    // ADR-0099 §8: the employer on the LStB and the rental's purchase date and repairs (real server).
    await page.goto(`${webOrigin}/app/steuerjahr/${YEAR}/lstb`, { waitUntil: 'networkidle' })
    await byId('lstb-arbeitgeber').fill('Roche AG')
    await byId('lstb-arbeitgeber').press('Tab')
    await until(async () => (await call(api, 'GET', `/v1/steuerjahre/${YEAR}/lstb-arbeitgeber`)).arbeitgeber, 'Roche AG', 'the employer should be stored with the LStB')
    await page.goto(`${webOrigin}/app/steuerjahr/${YEAR}/vermietung`, { waitUntil: 'networkidle' })
    if (!(await byId('vermietung-0-anschaffungsdatum').count())) await byId('objekt-hinzufuegen').click()
    await see('vermietung-0-erhaltung')
    await byId('vermietung-0-anschaffungsdatum').fill('01.04.2024')
    await byId('vermietung-0-erhaltung-hinzufuegen').click()
    await byId('vermietung-0-erhaltung-0-betrag').fill('12300')
    await byId('vermietung-0-erhaltung-0-betrag').press('Tab')
    await byId('vermietung-0-erhaltung-0-datum').fill('15.05.2025')
    const rental = async () => (await call(api, 'GET', `/v1/steuerjahre/${YEAR}/vermietung`)).properties[0]
    await until(async () => (await rental())?.anschaffungsdatum, '2024-04-01', 'the purchase date should be stored with the property')
    const repairs = async () => ((await rental())?.erhaltungsaufwand ?? []).map((r) => `${r.betrag}@${r.datum}`).join()
    await until(repairs, '12300@2025-05-15', 'the repair should be stored with its date')
    await byId('vermietung-0-erhaltung-0-entfernen').click()
    // WEB-37/WEB-38: the action asks first; confirm it.
    await byId('rueckfrage-rentalRemoveRepair-confirm').click()
    await until(repairs, '', 'a removed repair should leave the list')
    console.log(`[${TAG}] ✅ Masks — the employer on the LStB, the rental's purchase date and its repairs are stored`)

    // The lesson at the mask of the next open year.
    await page.goto(`${webOrigin}/app/steuerjahr/2026/arbeitstage`, { waitUntil: 'networkidle' })
    await see('maske-lehre-homeOfficeDays')
    if (!(await textOf('maske-lehre-homeOfficeDays')).includes('180 statt 210 Homeoffice-Tage')) fail('the home office mask should carry the 2024 lesson')
    console.log(`[${TAG}] ✅ Lessons — the home office mask of 2026 carries what 2024's Bescheid recognised`)

    // Honest states: an error and an empty history.
    history = null
    await page.unroute('**/v1/verlauf')
    await page.route('**/v1/verlauf', (route) => route.fulfill(json({ message: 'boom' }, 500)))
    await page.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    await see('verlauf-fehler')
    await page.unroute('**/v1/verlauf')
    await page.route('**/v1/verlauf', (route) => route.fulfill(json(EMPTY)))
    await page.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    await see('verlauf-leer')
    await see('verlauf-upload')
    await page.goto(`${webOrigin}/app/verlauf/entwicklung`, { waitUntil: 'networkidle' })
    await see('verlauf-entwicklung-leer')
    await page.unroute('**/v1/verlauf')
    await page.route('**/v1/verlauf', (route) => route.fulfill(json({ ...HISTORY, openItems: [] })))
    await page.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    await see('verlauf-jetzt-erledigt')
    if (await byId('verlauf-jetzt-ansehen').count()) fail('„Alles erledigt“ needs no button')
    await page.unroute('**/v1/verlauf')
    console.log(`[${TAG}] ✅ States — an error says so with a retry, an empty history says so and offers the upload, nothing due says „Alles erledigt“`)
    await ctx.close()

    // --- Desktop ------------------------------------------------------------------------------------
    const wide = await newContextAtBreakpoint(browser, 'l')
    const desk = await wide.newPage()
    guardAgainst429(desk, fail, '/api/auth/')
    await browserLogin(desk, webOrigin, user.email, TAG)
    await desk.route('**/v1/verlauf', (route) => route.fulfill(json(HISTORY)))
    await desk.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    const deskId = (id) => desk.locator(`[data-testid="${id}"]`)
    for (const id of ['verlauf-jetzt', 'verlauf-tabelle', 'verlauf-tabelle-2024', 'verlauf-entwicklung', 'verlauf-aeltere']) {
      await deskId(id).waitFor({ state: 'visible', timeout: 15_000 }).catch(() => fail(`${id} should be visible on the desktop`))
    }
    if (await deskId('verlauf-jahre').count()) fail('the desktop shows the table, not the phone list')
    const heads = await desk.locator('[data-testid="verlauf-tabelle"] [role="columnheader"]').allInnerTexts()
    if (heads.join('|') !== 'Jahr|Stand|Erklärt|Laut Bescheid') fail(`the table should have the four columns, it has ${heads.join('|')}`)
    if (await desk.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) fail('the Verlauf must not scroll sideways')
    await deskId('verlauf-tabelle-2023').click()
    await desk.waitForURL((u) => u.pathname === '/app/verlauf/2023', { timeout: 10_000 })
    await deskId('verlauf-abgleich-2023').waitFor({ state: 'visible', timeout: 10_000 })
    await desk.goto(`${webOrigin}/app/verlauf/2024`, { waitUntil: 'networkidle' })
    await deskId('verlauf-abgleich-2024').waitFor({ state: 'visible', timeout: 10_000 })
    const deskReceipt = await deskId('verlauf-abgleich-2024').boundingBox()
    if (deskReceipt === null || deskReceipt.width > 600) fail(`the receipt should not stretch across the desktop, it is ${deskReceipt?.width} px wide`)
    const deskRow = (await deskId('verlauf-abgleich-2024-zeile-homeofficeA').innerText()).replace(/\s+/g, ' ')
    if (!deskRow.includes('Homeoffice-Pauschale') || !deskRow.includes('56 €') || deskRow.includes('180 statt 210 Tage')) fail(`on a wide screen the row should be the same one diff line, it says ${deskRow}`)
    await deskId('verlauf-abgleich-2024-zeile-homeofficeA').getByRole('button').click()
    await assertReviewControls(desk)
    await deskId('verlauf-abgleich-2024-quelle-homeofficeA-anlage-n').waitFor({ state: 'visible', timeout: 5000 })
    const deskDetail = (await deskId('verlauf-abgleich-2024-detail-homeofficeA').innerText()).replace(/\s+/g, ' ')
    if (!deskDetail.includes('180 statt 210 Tage') || !deskDetail.includes('2025 wieder 210 erklärt')) fail(`on a wide screen the opened row should carry the short reason whole, it says ${deskDetail}`)
    await desk.goto(`${webOrigin}/app/verlauf/entwicklung`, { waitUntil: 'networkidle' })
    await deskId('verlauf-kpi-erstattung').waitFor({ state: 'visible', timeout: 15_000 }).catch(() => fail('the development should show the KPI tiles on the desktop'))
    await assertReviewControls(desk)
    await deskId('verlauf-kpi-werbungskosten').click()
    if (((await deskId('verlauf-karte-titel').innerText()) ?? '').trim() !== 'Werbungskosten je Jahr') fail('a KPI tile should pick its key figure')
    console.log(`[${TAG}] ✅ Desktop — hero, the timeline as a four-column table without sideways scroll, the year page, KPI tiles on the development page`)

    // „Ich habe die Erklärung abgegeben“ in the cockpit after printing, and its undo (real server).
    await desk.unroute('**/v1/verlauf')
    await desk.goto(`${webOrigin}/app`, { waitUntil: 'networkidle' })
    await deskId('cockpit-abgabe-marke').waitFor({ state: 'visible', timeout: 15_000 }).catch(() => fail('the cockpit should offer to mark the return as filed'))
    await deskId('cockpit-abgabe-marke-toggle').click()
    await deskId('cockpit-abgabe-datum').fill('10.03.2026')
    await deskId('cockpit-abgabe-abgegeben').click()
    await deskId('cockpit-abgabe-marke-stand').waitFor({ state: 'visible', timeout: 15_000 }).catch(() => fail('the filed year should say so'))
    if (!(await deskId('cockpit-abgabe-marke-stand').innerText()).includes('10.03.2026')) fail('the cockpit should name the day of filing')
    await desk.goto(`${webOrigin}/app/verlauf`, { waitUntil: 'networkidle' })
    await deskId(`verlauf-tabelle-${YEAR}`).waitFor({ state: 'visible', timeout: 15_000 })
    if (!(await deskId(`verlauf-tabelle-${YEAR}`).innerText()).includes('abgegeben · wartet auf Bescheid')) fail('the filed year should wait for its Bescheid in the Verlauf')
    await desk.goto(`${webOrigin}/app`, { waitUntil: 'networkidle' })
    await deskId('cockpit-abgabe-zuruecknehmen').click()
    // WEB-37/WEB-38: the action asks first; confirm it.
    await deskId('rueckfrage-submissionWithdraw-confirm').click()
    await deskId('cockpit-abgabe-marke-status').waitFor({ state: 'visible', timeout: 15_000 })
    await deskId('cockpit-abgabe-abgegeben').waitFor({ state: 'visible', timeout: 15_000 }).catch(() => fail('after the undo the cockpit should offer the button again'))
    console.log(`[${TAG}] ✅ Cockpit — „Ich habe die Erklärung abgegeben“ marks ${YEAR} as filed, „Abgabe zurücknehmen“ undoes it`)

    await wide.close()
    await api.dispose()
    console.log(`[${TAG}] PASS — the Verlauf timeline, its year pages and Abgleich, the development, upload entry, lessons and the Abgabe verified (ADR-0098).`)
  } finally {
    await closeBrowser(browser)
    await stop()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
