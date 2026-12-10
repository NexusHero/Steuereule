// The new reminder kinds and the browser's own push channel (ADR-0118 amendment 2026-12-04, ADR-0122) in the browser,
// against the real stack. Outside production the API serves the fake web-push transport and its public key, so the
// section offers the browser channel; a real subscription needs the browser's push service and is covered by the
// unit tests of the manager, not here.
//   Row A — Profil: the three kinds beyond the two deadlines are listed, start off, and what is switched on is what
//           the API records and keeps after a reload.
//   Row B — Profil, web push: every kind offers the browser channel; a browser that refuses notifications says so,
//           the switch stays off and the API records nothing for that channel.
import { launchBrowser, closeBrowser, newContextAtBreakpoint, guardAgainst429, authoredText } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail } from '../harness/rate-limit.mjs'
import { browserLogin, call, createAccount } from '../harness/api-account.mjs'
import { withPageSnapshot } from '../harness/failure-snapshot.mjs'

const TAG = 'reminder-channels'
const NEW_KINDS = ['prepayment-due', 'wage-tax-allowance-expiry', 'wage-tax-certificate']
const ALL_KINDS = ['objection-deadline', 'filing-deadline', ...NEW_KINDS]

const COPY = {
  denied: 'Der Browser blockiert Benachrichtigungen für diese Seite.',
}

const byId = (page, id) => page.locator(`[data-testid="${id}"]`)
const switchAt = (page, testId) => byId(page, testId).locator('input[role="switch"]')

async function expectChecked(page, testId, checked, row) {
  await switchAt(page, testId).waitFor({ state: 'attached', timeout: 20_000 })
  await page
    .waitForFunction(([selector, want]) => document.querySelector(selector)?.checked === want, [`[data-testid="${testId}"] input[role="switch"]`, checked], { timeout: 20_000 })
    .catch(() => fail(`${row}: [${testId}] must be ${checked ? 'on' : 'off'}`))
}

async function waitUsable(page, testId, row) {
  await page
    .waitForFunction((selector) => document.querySelector(selector)?.disabled === false, `[data-testid="${testId}"] input[role="switch"]`, { timeout: 20_000 })
    .catch(() => fail(`${row}: [${testId}] must be usable for a confirmed address`))
}

/** What the API has recorded for a kind and channel, read as the account. */
async function recorded(api, kind, channel) {
  const { settings } = await call(api, 'GET', '/v1/erinnerungen')
  return settings.find((row) => row.kind === kind && row.channel === channel)?.enabled
}

async function main() {
  const stack = await startStack()
  const { webOrigin } = stack
  const browser = await launchBrowser()
  try {
    const { api, email } = await createAccount({ ...stack, tag: TAG })
    const ctx = await newContextAtBreakpoint(browser, 'l')
    const page = await ctx.newPage()
    guardAgainst429(page, fail, '/api/auth/')
    await withPageSnapshot(page, TAG, async () => {
      await browserLogin(page, webOrigin, email, TAG)
      await page.goto(`${webOrigin}/app/profil`, { waitUntil: 'networkidle' })
      await byId(page, 'profil-erinnerungen').waitFor({ state: 'visible', timeout: 20_000 })

      // What each reminder is for is one tap away, so the table itself stays short.
      const explanation = byId(page, 'profil-erinnerungen-erklaerung')
      const cardText = () => byId(page, 'profil-erinnerungen').innerText()
      const folded = await cardText()
      await explanation.click()
      await page.waitForFunction((id) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute('aria-expanded') === 'true', 'profil-erinnerungen-erklaerung', { timeout: 10_000 }).catch(() => fail('Row A: the explanation should open'))
      if ((await cardText()).length <= folded.length) fail('Row A: the opened explanation should say when each reminder comes')

      // Row A — the new kinds: off at first, switched on is recorded and stays.
      for (const kind of NEW_KINDS) {
        await expectChecked(page, `profil-erinnerung-${kind}`, false, 'Row A')
        await waitUsable(page, `profil-erinnerung-${kind}`, 'Row A')
        await switchAt(page, `profil-erinnerung-${kind}`).click()
        await expectChecked(page, `profil-erinnerung-${kind}`, true, 'Row A')
        if ((await recorded(api, kind, 'email')) !== true) fail(`Row A: switching ${kind} on must be recorded by the API`)
      }
      await page.reload({ waitUntil: 'networkidle' })
      for (const kind of NEW_KINDS) await expectChecked(page, `profil-erinnerung-${kind}`, true, 'Row A')
      console.log(`[${TAG}] ✅ Row A — the three new kinds start off; what is switched on is recorded and stays on`)

      // Row B — the browser channel. It is offered only where the API has a VAPID key (production-config); the gate
      // stacks have none, and then the switches must be absent rather than offered and broken. A stack without a key
      // is asserted as such; the channel itself is then driven with a public key the page is given, which is the one
      // thing the UI reads from the server (GET /v1/web-push-subscriptions/public-key).
      const keyUrl = `${stack.apiOrigin}/v1/web-push-subscriptions/public-key`
      const served = (await call(api, 'GET', '/v1/web-push-subscriptions/public-key')).publicKey
      if (served === null) {
        if ((await page.locator('[data-testid$="-web-push"]').count()) !== 0) fail('Row B: without a VAPID key the browser channel must not be offered')
        console.log(`[${TAG}] ✅ Row B — no VAPID key on this stack: the browser channel is not offered`)
      }
      // A well-formed key (uncompressed P-256 point, 65 bytes, base64url) is enough: the permission is refused first.
      const testKey = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url')
      const cors = { 'access-control-allow-origin': webOrigin, 'access-control-allow-credentials': 'true' }
      await page.route(keyUrl, (route) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ publicKey: served ?? testKey }) }))
      await page.reload({ waitUntil: 'networkidle' })
      for (const kind of ALL_KINDS) await switchAt(page, `profil-erinnerung-${kind}-web-push`).waitFor({ state: 'attached', timeout: 20_000 })
      await page.addInitScript(() => {
        Object.defineProperty(Notification, 'permission', { get: () => 'denied', configurable: true })
      })
      await page.reload({ waitUntil: 'networkidle' })
      await waitUsable(page, 'profil-erinnerung-filing-deadline-web-push', 'Row B')
      await switchAt(page, 'profil-erinnerung-filing-deadline-web-push').click()
      const problem = byId(page, 'profil-erinnerungen-web-push-denied')
      await problem.waitFor({ state: 'visible', timeout: 20_000 })
      const text = await authoredText(problem)
      if (!text.includes(COPY.denied)) fail(`Row B: the refusal must say „${COPY.denied}“, got „${text}“`)
      await expectChecked(page, 'profil-erinnerung-filing-deadline-web-push', false, 'Row B')
      if ((await recorded(api, 'filing-deadline', 'web-push')) === true) fail('Row B: a refused permission must not record the browser channel')
      console.log(`[${TAG}] ✅ Row B — every kind offers the browser channel; a refused permission is told and nothing is recorded`)
    })
    await ctx.close()
    console.log(`[${TAG}] PASS — the new reminder kinds and the browser channel verified.`)
  } finally {
    await closeBrowser(browser)
    await stack.stop()
  }
}

main().catch((err) => {
  console.error(`[${TAG}] FAIL`, err)
  process.exit(1)
})
