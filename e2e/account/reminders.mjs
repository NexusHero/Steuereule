// Deadline reminders (ADR-0118) in the browser, against the real stack.
//   Row A — Profil: both reminders start off; switching the Abgabefrist on is what the API records, and stays on
//           after a reload.
//   Row B — Profil, failures: a refused save says so and the switch keeps the recorded state; a failed read says
//           it could not load instead of showing every reminder as off.
//   Row C — Profil, address not confirmed: the switches cannot be used and the section says why.
//   Row D — Abmeldung: the link of the e-mail opens a page that changes nothing by being opened; its one button
//           turns that kind off, without a session, and leads to the profile. A failed request offers the button
//           again; a link this server did not sign is not valid.
// The run itself answers only a token Google signed (ADR-0118 §8), so this gate does not trigger it: the e-mail's
// unsubscribe link is built here with the token the API's `UnsubscribeTokens` makes (HMAC under a key derived from
// BETTER_AUTH_SECRET), as the mail would carry it.
import { createHmac, hkdfSync } from 'node:crypto'
import { launchBrowser, closeBrowser, newContextAtBreakpoint, guardAgainst429, authoredText } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail } from '../harness/rate-limit.mjs'
import { whereEmail } from '../harness/email-hash.mjs'
import { browserLogin, call, createAccount } from '../harness/api-account.mjs'
import { withPageSnapshot } from '../harness/failure-snapshot.mjs'

const TAG = 'reminders'
// The API's fallback outside production (apps/api/src/auth/better-auth-env.ts), for a stack booted locally.
const DEV_ONLY_FALLBACK_SECRET = 'dev-only-insecure-better-auth-secret-do-not-use-in-production'

const COPY = {
  saveFailed: 'Die Einstellung wurde nicht gespeichert. Versuche es noch einmal.',
  loadFailed: 'Deine Erinnerungen konnten nicht geladen werden.',
  unverified: 'Bestätige zuerst deine E-Mail-Adresse',
  question: 'Möchtest du diese Erinnerung nicht mehr per E-Mail bekommen?',
  doneFiling: 'Du bekommst keine Erinnerungen an die Abgabefrist mehr.',
  requestFailed: 'Das hat nicht geklappt. Versuche es später noch einmal.',
  invalid: 'Dieser Link ist ungültig.',
}

const byId = (page, id) => page.locator(`[data-testid="${id}"]`)
/** The switch of a kind: React Native Web puts the testID on the wrapper and the state on its input. */
const switchOf = (page, kind) => byId(page, `profil-erinnerung-${kind}`).locator('input[role="switch"]')
const cors = (webOrigin) => ({ 'access-control-allow-origin': webOrigin, 'access-control-allow-credentials': 'true' })
const answer503 = (webOrigin) => (route) =>
  route.fulfill({ status: 503, headers: cors(webOrigin), contentType: 'application/json', body: JSON.stringify({ message: 'Service Unavailable' }) })

async function seeText(page, id, expected, row) {
  const el = byId(page, id)
  await el.waitFor({ state: 'visible', timeout: 20_000 })
  const text = await authoredText(el)
  if (!text.includes(expected)) fail(`${row}: [${id}] must say „${expected}“, got „${text}“`)
}

async function expectChecked(page, kind, checked, row) {
  const input = switchOf(page, kind)
  await input.waitFor({ state: 'attached', timeout: 20_000 })
  await page.waitForFunction(
    ([selector, want]) => document.querySelector(selector)?.checked === want,
    [`[data-testid="profil-erinnerung-${kind}"] input[role="switch"]`, checked],
    { timeout: 20_000 },
  ).catch(() => fail(`${row}: the ${kind} switch must be ${checked ? 'on' : 'off'}`))
}

async function waitUsable(page, kind, row) {
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.disabled === false,
    `[data-testid="profil-erinnerung-${kind}"] input[role="switch"]`,
    { timeout: 20_000 },
  ).catch(() => fail(`${row}: the ${kind} switch must be usable for a confirmed address`))
}

/** The setting the API has recorded, read as the account. */
async function recorded(api, kind) {
  const { settings } = await call(api, 'GET', '/v1/erinnerungen')
  return settings.find((row) => row.kind === kind && row.channel === 'email')?.enabled
}

/** The unsubscribe token the reminder e-mail carries (apps/api/src/reminders/unsubscribe-token.ts). */
function unsubscribeToken(userId, kind) {
  const secret = process.env.BETTER_AUTH_SECRET || DEV_ONLY_FALLBACK_SECRET
  const key = Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.alloc(0), Buffer.from('steuereule-reminder-unsubscribe-v1'), 32))
  const payload = Buffer.from(JSON.stringify([userId, kind, 'email'])).toString('base64url')
  return `${payload}.${createHmac('sha256', key).update(payload).digest('base64url')}`
}

async function profile(browser, { apiOrigin, webOrigin, sql }, account) {
  const { email, api } = account
  const ctx = await newContextAtBreakpoint(browser, 'l')
  const page = await ctx.newPage()
  guardAgainst429(page, fail, '/api/auth/')
  await withPageSnapshot(page, `${TAG}-profile`, async () => {
    await browserLogin(page, webOrigin, email, TAG)

    // Row A — off until switched on; the switch shows what the API recorded.
    await page.goto(`${webOrigin}/app/profil`, { waitUntil: 'networkidle' })
    await byId(page, 'profil-erinnerungen').waitFor({ state: 'visible', timeout: 20_000 })
    await expectChecked(page, 'objection-deadline', false, 'Row A')
    await expectChecked(page, 'filing-deadline', false, 'Row A')
    await waitUsable(page, 'filing-deadline', 'Row A')
    await switchOf(page, 'filing-deadline').click()
    await expectChecked(page, 'filing-deadline', true, 'Row A')
    if ((await recorded(api, 'filing-deadline')) !== true) fail('Row A: switching the Abgabefrist on must be recorded by the API')
    await page.reload({ waitUntil: 'networkidle' })
    await expectChecked(page, 'filing-deadline', true, 'Row A')
    await expectChecked(page, 'objection-deadline', false, 'Row A')
    console.log(`[${TAG}] ✅ Row A — both off at first; the Abgabefrist switched on is recorded and stays on`)

    // Row B — a refused save, then a failed read.
    const settingWrites = `${apiOrigin}/v1/erinnerungen/*/*`
    await page.route(settingWrites, answer503(webOrigin))
    await waitUsable(page, 'objection-deadline', 'Row B')
    await switchOf(page, 'objection-deadline').click()
    await seeText(page, 'profil-erinnerungen-fehler', COPY.saveFailed, 'Row B')
    await expectChecked(page, 'objection-deadline', false, 'Row B')
    await page.unroute(settingWrites)
    if ((await recorded(api, 'objection-deadline')) !== false) fail('Row B: a refused save must leave the Einspruchsfrist off')

    const settingsRead = `${apiOrigin}/v1/erinnerungen`
    await page.route(settingsRead, (route) => (route.request().method() === 'GET' ? answer503(webOrigin)(route) : route.continue()))
    await page.reload({ waitUntil: 'networkidle' })
    await seeText(page, 'profil-erinnerungen-ladefehler', COPY.loadFailed, 'Row B')
    if ((await page.locator('[data-testid^="profil-erinnerung-"] input[role="switch"]').count()) !== 0) fail('Row B: a failed read must not show the switches as off')
    await page.unroute(settingsRead)
    console.log(`[${TAG}] ✅ Row B — a refused save says so and keeps the state; a failed read says it could not load`)

    // Row C — the address is not confirmed: no switch can be used, and the section says why.
    sql(`UPDATE "User" SET "emailVerified" = false WHERE ${whereEmail(email)}`)
    await page.reload({ waitUntil: 'networkidle' })
    await seeText(page, 'profil-erinnerungen-unbestaetigt', COPY.unverified, 'Row C')
    for (const kind of ['objection-deadline', 'filing-deadline']) {
      if (!(await switchOf(page, kind).isDisabled())) fail(`Row C: the ${kind} switch must be disabled for an unconfirmed address`)
    }
    sql(`UPDATE "User" SET "emailVerified" = true WHERE ${whereEmail(email)}`)
    console.log(`[${TAG}] ✅ Row C — an unconfirmed address cannot switch reminders on and is told why`)
  })
  await ctx.close()
}

async function unsubscribe(browser, { webOrigin, apiOrigin }, account, userId) {
  // A browser without a session, as the link opens from a mail client.
  const ctx = await newContextAtBreakpoint(browser, 'l')
  const page = await ctx.newPage()
  await withPageSnapshot(page, `${TAG}-unsubscribe`, async () => {
    const link = `${webOrigin}/erinnerungen/abmelden?token=${encodeURIComponent(unsubscribeToken(userId, 'filing-deadline'))}`

    // Row D — opening changes nothing; a failed request offers the button again.
    await page.goto(link, { waitUntil: 'networkidle' })
    await seeText(page, 'screen-container', COPY.question, 'Row D')
    if ((await recorded(account.api, 'filing-deadline')) !== true) fail('Row D: opening the unsubscribe page must not turn the reminder off')

    const unsubscribeRoute = `${apiOrigin}/v1/erinnerungen/abmelden**`
    await page.route(unsubscribeRoute, answer503(webOrigin))
    await byId(page, 'erinnerung-abmelden-bestaetigen').click()
    await seeText(page, 'erinnerung-abmelden-fehler', COPY.requestFailed, 'Row D')
    await page.unroute(unsubscribeRoute)
    if ((await recorded(account.api, 'filing-deadline')) !== true) fail('Row D: a failed request must leave the reminder on')

    // The button turns that kind off, and leads to the profile.
    await byId(page, 'erinnerung-abmelden-bestaetigen').click()
    await seeText(page, 'erinnerung-abmelden-fertig', COPY.doneFiling, 'Row D')
    if ((await recorded(account.api, 'filing-deadline')) !== false) fail('Row D: the button must turn the Abgabefrist reminder off')
    if (new URL(page.url()).searchParams.has('token')) fail('Row D: the token must be taken out of the address')
    await byId(page, 'erinnerung-abmelden-profil').click()
    await page.waitForURL((u) => u.pathname.startsWith('/app/profil'), { timeout: 20_000 }).catch(() => fail(`Row D: the profile link must open the profile, got ${page.url()}`))

    // A link the server did not sign.
    const [payload] = unsubscribeToken(userId, 'objection-deadline').split('.')
    await page.goto(`${webOrigin}/erinnerungen/abmelden?token=${payload}.forged`, { waitUntil: 'networkidle' })
    await byId(page, 'erinnerung-abmelden-bestaetigen').click()
    await seeText(page, 'erinnerung-abmelden-ungueltig', COPY.invalid, 'Row D')
    console.log(`[${TAG}] ✅ Row D — the page changes nothing when opened; its button turns the kind off without a session; failures and forged links are told apart`)
  })
  await ctx.close()
}

async function main() {
  const stack = await startStack()
  const browser = await launchBrowser()
  try {
    const account = await createAccount({ ...stack, tag: TAG })
    const userId = stack.sql(`SELECT id FROM "User" WHERE ${whereEmail(account.email)}`)
    await profile(browser, stack, account)
    await unsubscribe(browser, stack, account, userId)
    console.log(`[${TAG}] PASS — reminder switches, failures, unconfirmed address and the one-click unsubscribe verified.`)
  } finally {
    await closeBrowser(browser)
    await stack.stop()
  }
}

main().catch((err) => {
  console.error(`[${TAG}] FAIL`, err)
  process.exit(1)
})
