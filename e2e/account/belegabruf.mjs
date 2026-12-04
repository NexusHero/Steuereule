// The Belegabruf (ADR-0121) in the browser, against the real stack with the fake source (BELEGABRUF_FAKE, job env;
// never in production). The fake serves a wage-tax certificate (Bruttoarbeitslohn 48.000) and a health insurance
// report for every open year, refuses the code 00000-00000 and withdraws the authorisation when it ends.
//   Row A — Profil, before anything: without the tax ID the request says what is missing; a failed read says it could
//           not load; an unconfirmed address cannot set the retrieval up and is told why.
//   Row B — Request and code: the request says when the letter should arrive; a code the tax office refuses is
//           said so; the right code retrieves at once and says what it filled.
//   Row C — The e-mail on new reports: a refused save says so; switched on, it is what the API records.
//   Row D — The check: a value the user typed that differs from the report is a notice with both values.
//   Row E — Ending: it asks first, then says the authorisation is withdrawn; a code already at hand can be entered.
import { launchBrowser, closeBrowser, newContextAtBreakpoint, guardAgainst429, authoredText } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail } from '../harness/rate-limit.mjs'
import { whereEmail } from '../harness/email-hash.mjs'
import { answer, browserLogin, call, createAccount } from '../harness/api-account.mjs'
import { withPageSnapshot } from '../harness/failure-snapshot.mjs'

const TAG = 'belegabruf'
const YEAR = 2025
const CODE = 'AB12C-3DE45'
const REFUSED_CODE = '00000-00000'
const STEUER_ID = '04452397686'

const COPY = {
  taxIdMissing: 'Trag zuerst deine Steuer-ID im Profil ein.',
  loadFailed: 'Der Stand des Abrufs ließ sich nicht laden.',
  unverified: 'Bestätige zuerst deine E-Mail-Adresse',
  onTheWay: 'Der Brief mit deinem Abrufcode ist unterwegs.',
  refused: 'Das Finanzamt hat den Abrufcode nicht angenommen.',
  retrieved: 'Abgerufen.',
  active: 'Der Abruf ist eingerichtet',
  saveFailed: 'Die Einstellung wurde nicht gespeichert. Versuche es noch einmal.',
  deviation: 'eingetragen 47.500',
  reported: 'gemeldet 48.000',
  ended: 'Berechtigung beim Finanzamt widerrufen',
}

const byId = (page, id) => page.locator(`[data-testid="${id}"]`)
const noticeSwitch = (page) => byId(page, 'profil-belegabruf-benachrichtigung').locator('input[role="switch"]')
const cors = (webOrigin) => ({ 'access-control-allow-origin': webOrigin, 'access-control-allow-credentials': 'true' })
const answer503 = (webOrigin) => (route) =>
  route.fulfill({ status: 503, headers: cors(webOrigin), contentType: 'application/json', body: JSON.stringify({ message: 'Service Unavailable' }) })

async function seeText(page, id, expected, row) {
  const el = byId(page, id)
  await el.waitFor({ state: 'visible', timeout: 20_000 })
  const text = await authoredText(el)
  if (!text.includes(expected)) fail(`${row}: [${id}] must say „${expected}“, got „${text}“`)
}

/** A button of the UI kit is usable once React Native Web no longer marks it aria-disabled. */
async function usable(page, id, row) {
  const el = byId(page, id)
  await el.waitFor({ state: 'visible', timeout: 20_000 })
  await page
    .waitForFunction((selector) => document.querySelector(selector)?.getAttribute('aria-disabled') !== 'true', `[data-testid="${id}"]`, { timeout: 20_000 })
    .catch(() => fail(`${row}: [${id}] must be usable`))
  return el
}

async function openProfile(page, webOrigin) {
  await page.goto(`${webOrigin}/app/profil`, { waitUntil: 'networkidle' })
  await byId(page, 'profil-belegabruf').waitFor({ state: 'visible', timeout: 20_000 })
}

async function main() {
  const stack = await startStack()
  const { apiOrigin, webOrigin, sql } = stack
  const browser = await launchBrowser()
  try {
    const account = await createAccount({ ...stack, tag: TAG })
    const { api, email } = account
    const state = await call(api, 'GET', '/v1/belegabruf')
    if (state.verfuegbar !== true) fail('the stack must run the fake source (BELEGABRUF_FAKE=1 outside production)')

    const ctx = await newContextAtBreakpoint(browser, 'l')
    const page = await ctx.newPage()
    guardAgainst429(page, fail, '/api/auth/')
    await withPageSnapshot(page, TAG, async () => {
      await browserLogin(page, webOrigin, email, TAG)

      // Row A — no tax ID, a failed read, an unconfirmed address.
      await call(api, 'PUT', '/v1/profile', { firstName: 'Mara', lastName: 'Muster', steuerId: null })
      await openProfile(page, webOrigin)
      await (await usable(page, 'profil-belegabruf-anfordern', 'Row A')).click()
      await seeText(page, 'profil-belegabruf-fehler', COPY.taxIdMissing, 'Row A')
      if ((await call(api, 'GET', '/v1/belegabruf')).status !== 'keiner') fail('Row A: a request without the tax ID must change nothing')

      const stateRead = `${apiOrigin}/v1/belegabruf`
      await page.route(stateRead, (route) => (route.request().method() === 'GET' ? answer503(webOrigin)(route) : route.continue()))
      await page.reload({ waitUntil: 'networkidle' })
      await seeText(page, 'profil-belegabruf-ladefehler', COPY.loadFailed, 'Row A')
      await page.unroute(stateRead)

      sql(`UPDATE "User" SET "emailVerified" = false WHERE ${whereEmail(email)}`)
      await openProfile(page, webOrigin)
      await seeText(page, 'profil-belegabruf-unbestaetigt', COPY.unverified, 'Row A')
      if ((await byId(page, 'profil-belegabruf-anfordern').getAttribute('aria-disabled')) !== 'true') fail('Row A: an unconfirmed address must not request the code')
      sql(`UPDATE "User" SET "emailVerified" = true WHERE ${whereEmail(email)}`)
      console.log(`[${TAG}] ✅ Row A — the missing tax ID, a failed read and an unconfirmed address are each told`)

      // Row B — request, a refused code, the code from the letter.
      await call(api, 'PUT', '/v1/profile', { firstName: 'Mara', lastName: 'Muster', steuerId: STEUER_ID })
      await answer(api, YEAR, [['job', 'Angestellt'], ['ausland', 'Nein'], ['kinder', 'Nein'], ['familienstand', 'Ledig']])
      // Typed before the retrieval: the report must stand beside it as a proposal, never replace it (Row D shows both).
      await call(api, 'PUT', `/v1/steuerjahre/${YEAR}/lstb/bruttoarbeitslohn`, { kind: 'erfasst', value: 47_500 })
      await openProfile(page, webOrigin)
      await (await usable(page, 'profil-belegabruf-anfordern', 'Row B')).click()
      await seeText(page, 'profil-belegabruf-unterwegs', COPY.onTheWay, 'Row B')
      if ((await call(api, 'GET', '/v1/belegabruf')).status !== 'beantragt') fail('Row B: the request must be recorded')

      await byId(page, 'profil-belegabruf-code').fill(REFUSED_CODE)
      await (await usable(page, 'profil-belegabruf-code-senden', 'Row B')).click()
      await seeText(page, 'profil-belegabruf-fehler', COPY.refused, 'Row B')

      await byId(page, 'profil-belegabruf-code').fill(CODE)
      await (await usable(page, 'profil-belegabruf-code-senden', 'Row B')).click()
      await seeText(page, 'profil-belegabruf-ergebnis', COPY.retrieved, 'Row B')
      await seeText(page, 'profil-belegabruf-aktiv', COPY.active, 'Row B')
      console.log(`[${TAG}] ✅ Row B — the request waits for the letter, a refused code is told, the code retrieves at once`)

      // Row C — the e-mail on new reports.
      const noticeWrite = `${apiOrigin}/v1/erinnerungen/new-tax-office-reports/email`
      await page.route(noticeWrite, answer503(webOrigin))
      await noticeSwitch(page).waitFor({ state: 'attached', timeout: 20_000 })
      await noticeSwitch(page).click()
      await seeText(page, 'profil-belegabruf-benachrichtigung-fehler', COPY.saveFailed, 'Row C')
      await page.unroute(noticeWrite)
      await noticeSwitch(page).click()
      await page
        .waitForFunction((selector) => document.querySelector(selector)?.checked === true, '[data-testid="profil-belegabruf-benachrichtigung"] input[role="switch"]', { timeout: 20_000 })
        .catch(() => fail('Row C: the switch must show the notice on'))
      const { settings } = await call(api, 'GET', '/v1/erinnerungen')
      if (settings.find((row) => row.kind === 'new-tax-office-reports')?.enabled !== true) fail('Row C: the notice must be recorded as on')
      console.log(`[${TAG}] ✅ Row C — a refused save is told; switched on, the notice is what the API records`)

      // Row D — the check names the typed value that differs from the report.
      await page.goto(`${webOrigin}/app/steuerjahr/${YEAR}/plausibilitaet`, { waitUntil: 'networkidle' })
      await byId(page, 'plausibilitaet-belegabruf').waitFor({ state: 'visible', timeout: 20_000 })
      await seeText(page, 'plausibilitaet-belegabruf-lstb.bruttoarbeitslohn', COPY.deviation, 'Row D')
      await seeText(page, 'plausibilitaet-belegabruf-lstb.bruttoarbeitslohn', COPY.reported, 'Row D')
      console.log(`[${TAG}] ✅ Row D — the check names the differing value with both figures`)

      // Row E — ending asks first; afterwards a code at hand can be entered.
      await openProfile(page, webOrigin)
      await (await usable(page, 'profil-belegabruf-beenden', 'Row E')).click()
      await byId(page, 'rueckfrage-prefillEnd').waitFor({ state: 'visible', timeout: 20_000 })
      if ((await call(api, 'GET', '/v1/belegabruf')).status !== 'aktiv') fail('Row E: opening the question must not end the retrieval')
      await byId(page, 'rueckfrage-prefillEnd-confirm').click()
      await seeText(page, 'profil-belegabruf-beendet', COPY.ended, 'Row E')
      if ((await call(api, 'GET', '/v1/belegabruf')).status !== 'keiner') fail('Row E: the retrieval must be ended')
      await (await usable(page, 'profil-belegabruf-code-vorhanden', 'Row E')).click()
      await byId(page, 'profil-belegabruf-code').waitFor({ state: 'visible', timeout: 20_000 })
      console.log(`[${TAG}] ✅ Row E — ending asks first and says the authorisation is withdrawn; a code at hand can be entered`)
    })
    await ctx.close()
    console.log(`[${TAG}] PASS — request, code, retrieval, notice switch, the check's deviation and the ending verified.`)
  } finally {
    await closeBrowser(browser)
    await stack.stop()
  }
}

main().catch((err) => {
  console.error(`[${TAG}] FAIL`, err)
  process.exit(1)
})
