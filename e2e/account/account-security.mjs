import { revealLogin } from '../harness/disclosures.mjs'
// Account and security (#450 Teil 5A): the flows that so far were only opened and cancelled.
//   Row A — Profil bearbeiten: change, save, reload → the value stays.
//   Row B — Zwei-Faktor ist Pflicht (ADR-0117): the first sign-in meets the setup instead of the app, the API refuses
//           the account's data meanwhile (403 SECOND_FACTOR_SETUP_REQUIRED), the setup is walked (TOTP secret read
//           from the screen, code computed here per RFC 6238); then sign in with a wrong code (refused), with the
//           right code (in), and with a backup code (API).
//   Row C — Geräte: two browsers signed in; A signs B out → B is out on its next request.
//   Row D — OAuth consent and connected assistants: a local test client asks for access;
//           the screen names where the access goes; „Ablehnen“ redirects with access_denied, „Erlauben“ with a code; the token opens the
//           MCP endpoint; revoking the assistant in the profile → the token is refused.
//   Row E — Konto löschen, both ways: „Erst exportieren“ (a file is downloaded) and „Ohne Export
//           weiter“; afterwards the sign-in fails.
//   Row F — Passwort vergessen: request the reset from the login screen (neutral confirmation), take
//           the one-time token from the Verification table (this stack logs the mail instead of
//           sending it), follow the link the mail carries (the API callback, which redirects to
//           /passwort-zuruecksetzen), set a new password, sign in with it; the used link is refused.
// The e-mail verification banner has its own gate (e2e/visibility/visibility-refetch.mjs).
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { request as playwrightRequest } from 'playwright-core'
import { launchBrowser, closeBrowser, newContextAtBreakpoint, guardAgainst429 } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { fail, waitForBucketHeadroom } from '../harness/rate-limit.mjs'
import { skipSplash, signUpOutOfBand, submitLogin, submitLoginWithSecondFactor } from '../harness/flows.mjs'
import { completeSetupInBrowser } from '../harness/second-factor.mjs'
import { verifyEmailSql, whereEmail } from '../harness/email-hash.mjs'

const AUTH_BUCKET = { windowMs: 10_000, max: 3, shared: true }
const PASSWORD = 'Sicheres-Passwort-1!'
const TAG = 'account-security'
const REDIRECT_URI = 'http://127.0.0.1:9/callback'

async function account(apiOrigin, webOrigin, sql, label) {
  const email = `account-${label}-${Date.now()}@beispiel.de`
  await waitForBucketHeadroom(AUTH_BUCKET, 'sign-up/email', TAG)
  await signUpOutOfBand(apiOrigin, webOrigin, email, PASSWORD)
  sql(verifyEmailSql(email))
  return email
}

async function apiSignIn(apiOrigin, webOrigin, email) {
  const api = await playwrightRequest.newContext({ baseURL: apiOrigin, extraHTTPHeaders: { origin: webOrigin } })
  await waitForBucketHeadroom(AUTH_BUCKET, 'sign-in/email', TAG)
  const res = await api.post('/api/auth/sign-in/email', { data: { email, password: PASSWORD } })
  return { api, res, body: await res.json().catch(() => null) }
}

/** Opens a browser signed in as `email`, second factor included (ADR-0117); `complete: false` stops at the password step. */
async function browserSignIn(browser, webOrigin, email, breakpoint = 'l', { complete = true } = {}) {
  const ctx = await newContextAtBreakpoint(browser, breakpoint)
  const page = await ctx.newPage()
  guardAgainst429(page, fail, '/api/auth/')
  await skipSplash(page, webOrigin)
  await waitForBucketHeadroom(AUTH_BUCKET, 'sign-in/email', TAG)
  if (complete) await submitLoginWithSecondFactor(page, email, PASSWORD, TAG)
  else await submitLogin(page, email, PASSWORD)
  return { ctx, page }
}

/** RFC 6238 TOTP (SHA-1, 30 s, 6 digits) from an otpauth:// URI. */
function totp(uri, offsetSteps = 0) {
  const secret = new URL(uri).searchParams.get('secret')
  if (!secret) fail(`no secret in ${uri}`)
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const ch of secret.replace(/(?<!=)=+$/, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => Number.parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offsetSteps))
  const hmac = createHmac('sha1', key).update(counter).digest()
  const offset = hmac[hmac.length - 1] & 0xf
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
  return String(code).padStart(6, '0')
}

async function waitForCallback(page, box) {
  for (let i = 0; i < 40; i++) {
    if (box.value !== null) return
    await page.waitForTimeout(250)
  }
}

async function mcpStatus(apiOrigin, token) {
  const controller = new AbortController()
  try {
    const res = await fetch(`${apiOrigin}/mcp/sse`, { headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' }, signal: controller.signal })
    return res.status
  } finally {
    controller.abort()
  }
}

async function main() {
  const { apiOrigin, webOrigin, sql, stop } = await startStack()
  const browser = await launchBrowser()
  try {
    const alice = await account(apiOrigin, webOrigin, sql, 'alice')
    {
      const { ctx, page } = await browserSignIn(browser, webOrigin, alice, 'l', { complete: false })
      // Row B, first half: a password account without its second factor meets the setup, not the app, and the API
      // refuses its data until the factor is on.
      await page.locator('[data-testid="zweifaktor-pflicht"]').waitFor({ state: 'visible', timeout: 15_000 })
      // The setup is no dead end: whoever does not want to set the factor up now can sign out from it.
      await page.locator('[data-testid="zweifaktor-pflicht-abmelden"]').waitFor({ state: 'visible', timeout: 15_000 })
      const refused = await ctx.request.get(`${apiOrigin}/v1/profile`, { headers: { origin: webOrigin } })
      const refusal = await refused.json().catch(() => null)
      if (refused.status() !== 403 || refusal?.code !== 'SECOND_FACTOR_SETUP_REQUIRED') {
        fail(`Row B: an account without its second factor must be refused 403 SECOND_FACTOR_SETUP_REQUIRED, got ${refused.status()} ${JSON.stringify(refusal)}`)
      }
      const { uri, backupCodes } = await completeSetupInBrowser(page, alice, PASSWORD, TAG)
      await page.waitForURL((u) => u.pathname === '/app', { timeout: 15_000 })
      // Row A — Profil bearbeiten.
      await page.goto(`${webOrigin}/app/profil`, { waitUntil: 'networkidle' })
      await page.locator('[data-testid="profil-bearbeiten"]').click()
      await page.locator('[data-testid="profil-vorname"]').fill('Ada')
      await page.locator('[data-testid="profil-nachname"]').fill('Lovelace')
      // #67: the Steuer-ID field says when eleven digits cannot be a Steuer-ID, and says nothing about a number
      // with a correct check digit. The field goes back to what it held, so the row saves the name alone.
      const taxIdField = page.locator('[data-testid="profil-steuer-id"]')
      const taxIdHint = page.locator('[data-testid="profil-steuerid-hinweis"]')
      const storedTaxId = await taxIdField.inputValue()
      await taxIdField.fill('86095742718')
      await taxIdHint.waitFor({ state: 'visible', timeout: 10_000 })
      await taxIdField.fill('86095742719')
      await taxIdHint.waitFor({ state: 'detached', timeout: 10_000 })
      await taxIdField.fill(storedTaxId)
      await page.locator('[data-testid="profil-speichern"]').click()
      await page.locator('[data-testid="profil-gespeichert"]').waitFor({ state: 'visible', timeout: 10_000 })
      await page.reload({ waitUntil: 'networkidle' })
      const name = await page.locator('[data-testid="profil-name"]').innerText()
      if (!name.includes('Ada Lovelace')) fail(`Row A: after a reload the profile must show „Ada Lovelace“, got „${name}“`)
      console.log(`[${TAG}] ✅ Row A — profile edited, saved, still there after a reload`)

      // Row B, second half: the security screen shows the factor as on, with nothing left to recommend.
      await page.goto(`${webOrigin}/app/profil/sicherheit`, { waitUntil: 'networkidle' })
      await page.locator('[data-testid="zweifaktor-abschalten"]').waitFor({ state: 'visible', timeout: 10_000 })
      if ((await page.locator('[data-testid="sicherheit-empfehlung-zweiter-faktor"]').count()) > 0) fail('Row B: the second-factor recommendation must not show once TOTP is on')
      await ctx.close()

      // The code prompt is answered by hand below, wrong code first.
      const second = await browserSignIn(browser, webOrigin, alice, 'l', { complete: false })
      const codeInput = second.page.locator('[data-testid="login-zweifaktor-code"]')
      await codeInput.waitFor({ state: 'visible', timeout: 15_000 })
      const wrong = totp(uri) === '000000' ? '111111' : '000000'
      await codeInput.fill(wrong)
      await second.page.locator('[data-testid="login-zweifaktor-bestaetigen"]').click()
      await second.page.locator('[role="alert"]').first().waitFor({ state: 'visible', timeout: 10_000 })
      if (new URL(second.page.url()).pathname === '/app') fail('Row B: a wrong TOTP code must not sign in')
      await codeInput.fill(totp(uri))
      await second.page.locator('[data-testid="login-zweifaktor-bestaetigen"]').click()
      await second.page.waitForURL((u) => u.pathname === '/app', { timeout: 15_000 })
      await second.ctx.close()

      // Backup code: the sign-in asks for the second factor, a backup code completes it.
      const viaBackup = await apiSignIn(apiOrigin, webOrigin, alice)
      if (viaBackup.body?.twoFactorRedirect !== true) fail(`Row B: the sign-in must ask for the second factor, got ${JSON.stringify(viaBackup.body)}`)
      const backup = await viaBackup.api.post('/api/auth/two-factor/verify-backup-code', { data: { code: backupCodes[0] } })
      if (!backup.ok()) fail(`Row B: a backup code must complete the sign-in, got ${backup.status()}`)
      await viaBackup.api.dispose()
      console.log(`[${TAG}] ✅ Row B — 2FA set up from the screen; wrong code refused, TOTP and backup code sign in`)
    }

    // Row C — sign a second device out.
    const bob = await account(apiOrigin, webOrigin, sql, 'bob')
    {
      const a = await browserSignIn(browser, webOrigin, bob)
      await a.page.waitForURL((u) => u.pathname === '/app', { timeout: 15_000 })
      const b = await browserSignIn(browser, webOrigin, bob)
      await b.page.waitForURL((u) => u.pathname === '/app', { timeout: 15_000 })
      await a.page.goto(`${webOrigin}/app/profil`, { waitUntil: 'networkidle' })
      // Every other session (the sign-up left one too) is signed out, one after the other.
      const others = a.page.locator('[data-testid="geraet-abmelden"]')
      await others.first().waitFor({ state: 'visible', timeout: 10_000 })
      for (let count = await others.count(); count > 0; count = await others.count()) {
        const revoked = a.page.waitForResponse((r) => r.url().includes('/revoke-session') && r.request().method() === 'POST', { timeout: 10_000 })
        await others.first().click()
        if (!(await revoked).ok()) fail('Row C: „Gerät abmelden“ must succeed')
        await a.page.waitForFunction((n) => document.querySelectorAll('[data-testid="geraet-abmelden"]').length < n, count, { timeout: 10_000 })
      }
      if ((await a.page.locator('[data-testid="geraet-abmelden-aktuell"]').count()) !== 1) fail('Row C: the current device must stay listed')
      // The still-open app on B notices on its next session read (focus) and leads to the sign-in
      // instead of carrying on as a guest (#469).
      await b.page.evaluate(() => {
        document.dispatchEvent(new Event('visibilitychange'))
        window.dispatchEvent(new Event('focus'))
      })
      await b.page.locator('[data-testid="login-more"], [data-testid="login-passwort-vergessen"]').first().waitFor({ state: 'visible', timeout: 20_000 })
      // And it has no session any more, nor any account data.
      const session = await b.ctx.request.get(`${apiOrigin}/api/auth/get-session`, { headers: { origin: webOrigin } })
      const body = await session.json().catch(() => null)
      if (body !== null && body?.session) fail(`Row C: the signed-out device must have no session, got ${JSON.stringify(body).slice(0, 120)}`)
      const data = await b.ctx.request.get(`${apiOrigin}/v1/profile`, { headers: { origin: webOrigin } })
      const profile = await data.json().catch(() => null)
      if (data.ok() && profile?.firstName) fail('Row C: the signed-out device must not read the account profile')
      await a.ctx.close()
      await b.ctx.close()
      console.log(`[${TAG}] ✅ Row C — the other device signed out; the open app goes to the sign-in, has no session and reads no account data`)
    }

    // Row D — OAuth consent (deny, allow), token on MCP, revoke in the profile.
    {
      const registration = { application_type: 'native', client_name: 'E2E-Testassistent', redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: 'none', grant_types: ['authorization_code'], response_types: ['code'] }
      // The client registers itself before anyone signs in, as an MCP client does (ADR-0052 amendment 5).
      const reg = await fetch(`${apiOrigin}/api/auth/oauth2/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(registration) })
      if (!reg.ok) fail(`Row D: client registration answered ${reg.status}: ${(await reg.text()).slice(0, 200)}`)
      const client = await reg.json()
      const { ctx, page } = await browserSignIn(browser, webOrigin, bob)
      await page.waitForURL((u) => u.pathname === '/app', { timeout: 15_000 })
      /** @type {{ value: URL | null }} */
      const callbackBox = { value: null }
      await page.route('http://127.0.0.1:9/**', async (route) => {
        callbackBox.value = new URL(route.request().url())
        await route.fulfill({ status: 200, body: 'ok' })
      })
      // What the stack answers POST /oauth2/consent (the route OauthConsentScreen calls), per decision. The screen
      // navigates away as soon as it has the answer, and Chromium then drops the response body, so a `response`
      // listener reads nothing. The route below passes the request through to the real stack (`route.fetch`), keeps
      // the answer, and hands the page that same response unchanged.
      const consentAnswers = []
      await page.route(`${apiOrigin}/api/auth/oauth2/consent`, async (route) => {
        const response = await route.fetch()
        if (route.request().method() === 'POST') {
          consentAnswers.push({ accept: route.request().postDataJSON()?.accept, status: response.status(), body: await response.json().catch(() => null) })
        }
        await route.fulfill({ response })
      })
      const authorize = async () => {
        const verifier = randomBytes(32).toString('base64url')
        const challenge = createHash('sha256').update(verifier).digest('base64url')
        const params = new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: REDIRECT_URI, scope: 'openid steuerdaten:read', state: 'e2e', code_challenge: challenge, code_challenge_method: 'S256' })
        callbackBox.value = null
        await page.goto(`${apiOrigin}/api/auth/oauth2/authorize?${params}`, { waitUntil: 'networkidle' })
        return verifier
      }
      await authorize()
      await page.locator('[data-testid="oauth-ablehnen"]').click()
      await waitForCallback(page, callbackBox)
      if (callbackBox.value?.searchParams.get('error') !== 'access_denied') fail(`Row D: „Ablehnen“ must redirect with error=access_denied, got ${callbackBox.value}`)

      const verifier = await authorize()
      // The client picks its own name, so the screen says where the access goes (ADR-0052 amendment 8): this
      // client registered a loopback redirect, an app on the user's machine. Approving waits for that line.
      const destination = page.locator('[data-testid="oauth-destination"]')
      await destination.waitFor({ state: 'visible', timeout: 10_000 })
      const destinationText = (await destination.textContent()) ?? ''
      if (!/App auf diesem Gerät|app on this device/.test(destinationText)) fail(`Row D: the consent screen must name the loopback redirect as an app on this device, got „${destinationText}“`)
      await page.locator('[data-testid="oauth-erlauben"]').click()
      await waitForCallback(page, callbackBox)
      const code = callbackBox.value?.searchParams.get('code')
      if (!code) fail(`Row D: „Erlauben“ must redirect with a code, got ${callbackBox.value}`)
      // The consent route itself: declining answers 200 with the redirect carrying access_denied, accepting 200 with
      // the redirect carrying the very code the client then exchanged.
      const declined = consentAnswers.find((a) => a.accept === false)
      const accepted = consentAnswers.find((a) => a.accept === true)
      if (declined?.status !== 200 || new URL(declined.body?.url ?? 'about:blank').searchParams.get('error') !== 'access_denied') {
        fail(`Row D: POST /oauth2/consent with accept=false must answer 200 and the access_denied redirect, got ${JSON.stringify(declined)}`)
      }
      if (accepted?.status !== 200 || new URL(accepted.body?.url ?? 'about:blank').searchParams.get('code') !== code) {
        fail(`Row D: POST /oauth2/consent with accept=true must answer 200 and the redirect carrying the code „${code}“, got ${JSON.stringify(accepted)}`)
      }
      const tokenRes = await fetch(`${apiOrigin}/api/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, client_id: client.client_id, code_verifier: verifier }),
      })
      if (!tokenRes.ok) fail(`Row D: token exchange answered ${tokenRes.status}: ${(await tokenRes.text()).slice(0, 200)}`)
      const { access_token: accessToken } = await tokenRes.json()
      const before = await mcpStatus(apiOrigin, accessToken)
      if (before !== 200) fail(`Row D: the token must open the MCP endpoint, got ${before}`)

      await page.goto(`${webOrigin}/app/profil`, { waitUntil: 'networkidle' })
      const revokedAssistant = page.waitForResponse((r) => r.url().includes(`/v1/assistenten/${client.client_id}`) && r.request().method() === 'DELETE', { timeout: 10_000 })
      await page.locator(`[data-testid="assistent-widerrufen-${client.client_id}"]`).click()
      // NR-19: „Trennen“ asks first; confirm it.
      await page.locator('[data-testid="rueckfrage-assistantRevoke-confirm"]').click()
      if (!(await revokedAssistant).ok()) fail('Row D: revoking the assistant must succeed')
      const after = await mcpStatus(apiOrigin, accessToken)
      if (after === 200) fail('Row D: after revoking the assistant its token must be refused')
      await ctx.close()
      console.log(`[${TAG}] ✅ Row D — consent denied (access_denied) and allowed (code); token opens MCP (200), refused after revoking (${after})`)
    }

    // Row E — delete the account, with export first and without.
    for (const way of ['erst-exportieren', 'ohne-export']) {
      const email = await account(apiOrigin, webOrigin, sql, `delete-${way}`)
      const { ctx, page } = await browserSignIn(browser, webOrigin, email)
      await page.waitForURL((u) => u.pathname === '/app', { timeout: 15_000 })
      await page.goto(`${webOrigin}/app/profil/datenschutz`, { waitUntil: 'networkidle' })
      await page.locator('[data-testid="konto-loeschen-oeffnen"]').click()
      if (way === 'erst-exportieren') {
        const [download] = await Promise.all([page.waitForEvent('download', { timeout: 20_000 }), page.locator('[data-testid="konto-loeschen-erst-exportieren"]').click()])
        const file = await download.path()
        if (!file) fail('Row E: the export must download a file')
      }
      await page.locator('[data-testid="konto-loeschen-ohne-export"]').click()
      await page.locator('[data-testid="konto-loeschen-bestaetigen"]').click()
      // The password is asked only when the session is not fresh enough; otherwise the deletion runs.
      const passwordField = page.locator('[data-testid="konto-loeschen-passwort"]')
      const login = page.locator('[data-testid="login-more"], [data-testid="login-passwort-vergessen"]').first()
      await passwordField.or(login).first().waitFor({ state: 'visible', timeout: 20_000 })
      if (await passwordField.isVisible()) {
        await passwordField.fill(PASSWORD)
        await page.locator('[data-testid="konto-loeschen-endgueltig"]').click()
      }
      await login.waitFor({ state: 'visible', timeout: 20_000 })
      await ctx.close()
      const attempt = await apiSignIn(apiOrigin, webOrigin, email)
      if (attempt.res.ok()) fail(`Row E (${way}): a deleted account must not sign in`)
      await attempt.api.dispose()
      console.log(`[${TAG}] ✅ Row E — deleted (${way}); the sign-in fails afterwards`)
    }

    // Row F — password reset by e-mail. The Verification table holds only the SHA-256 of a reset identifier
    // (`reset-password:<token>`), so the token of the mail cannot be read from it, and this stack's mail sender
    // only logs. The gate checks that the request left such a hashed row for the account, then stores a token
    // of its own in the same form and follows the mail link with it. The mailed link itself is followed in
    // test/acceptance/req-005-password-reset.test.ts.
    {
      const email = await account(apiOrigin, webOrigin, sql, 'reset')
      const NEW_PASSWORD = 'Ganz-Neues-Passwort-2!'
      const ctx = await newContextAtBreakpoint(browser, 'l')
      const page = await ctx.newPage()
      guardAgainst429(page, fail, '/api/auth/')
      await skipSplash(page, webOrigin)
      await revealLogin(page)
      await page.locator('[data-testid="login-passwort-vergessen"]').click()
      await page.locator('[data-testid="passwort-vergessen-email"]').fill(email)
      await waitForBucketHeadroom(AUTH_BUCKET, 'request-password-reset', TAG)
      await page.locator('[data-testid="passwort-vergessen-senden"]').click()
      const confirmation = page.locator('[data-testid="passwort-vergessen-bestaetigung"]')
      await confirmation.waitFor({ state: 'visible', timeout: 10_000 })
      if (!(await confirmation.innerText()).includes('Wenn es zu dieser Adresse ein Konto gibt')) {
        fail('Row F: the request must answer with the neutral confirmation')
      }

      const userIdSql = `(SELECT id FROM "User" WHERE ${whereEmail(email)})`
      let stored = ''
      for (let i = 0; i < 20 && stored === ''; i++) {
        stored = sql(`SELECT identifier FROM "Verification" WHERE value = ${userIdSql} AND identifier NOT LIKE 'step-up:%' ORDER BY "createdAt" DESC LIMIT 1`)
        if (stored === '') await page.waitForTimeout(500)
      }
      if (stored === '') fail('Row F: the request must leave a reset token for the account')
      // base64url of a SHA-256: 43 characters, and nothing of `reset-password:<token>` readable in it.
      if (!/^[A-Za-z0-9_-]{43}$/.test(stored)) fail(`Row F: the reset token must be stored hashed, got an identifier of another form (${stored.slice(0, 15)}…)`)
      const token = randomBytes(18).toString('base64url')
      const hashed = createHash('sha256').update(`reset-password:${token}`).digest('base64url')
      sql(
        `INSERT INTO "Verification" (id, identifier, value, "expiresAt", "createdAt", "updatedAt") ` +
          `VALUES (gen_random_uuid(), '${hashed}', ${userIdSql}, now() + interval '30 minutes', now(), now())`,
      )
      const mailLink = `${apiOrigin}/api/auth/reset-password/${token}?callbackURL=${encodeURIComponent(`${webOrigin}/passwort-zuruecksetzen`)}`

      await page.goto(mailLink, { waitUntil: 'networkidle' })
      await page.locator('[data-testid="passwort-reset-neu"]').waitFor({ state: 'visible', timeout: 15_000 })
      if (new URL(page.url()).pathname !== '/passwort-zuruecksetzen') fail(`Row F: the mail link must land on /passwort-zuruecksetzen, got ${page.url()}`)
      // The token is taken out of the address once the screen has read it.
      await page.waitForFunction(() => !window.location.search.includes('token'), undefined, { timeout: 10_000 }).catch(() => {
        fail(`Row F: the token must not stay in the address, got ${page.url()}`)
      })
      await page.locator('[data-testid="passwort-reset-neu"]').fill(NEW_PASSWORD)
      await page.locator('[data-testid="passwort-reset-wiederholen"]').fill(NEW_PASSWORD)
      await page.locator('[data-testid="passwort-reset-speichern"]').click()
      await page.locator('[data-testid="passwort-reset-erfolg"]').waitFor({ state: 'visible', timeout: 15_000 })
      await page.locator('[data-testid="passwort-reset-zum-login"]').click()
      await waitForBucketHeadroom(AUTH_BUCKET, 'sign-in/email', TAG)
      await submitLoginWithSecondFactor(page, email, NEW_PASSWORD, TAG)
      await page.waitForURL((u) => u.pathname === '/app', { timeout: 15_000 })

      // The old password is gone, and the used link is refused.
      const old = await apiSignIn(apiOrigin, webOrigin, email)
      if (old.res.ok()) fail('Row F: the old password must not sign in after the reset')
      await old.api.dispose()
      await page.goto(mailLink, { waitUntil: 'networkidle' })
      await page.locator('[data-testid="passwort-reset-ungueltig"]').waitFor({ state: 'visible', timeout: 15_000 })
      await page.locator('[data-testid="passwort-reset-neuer-link"]').click()
      await page.locator('[data-testid="passwort-vergessen-zurueck"]').click()
      await page.locator('[data-testid="login-passwort-vergessen"]').waitFor({ state: 'visible', timeout: 10_000 })
      await ctx.close()
      console.log(`[${TAG}] ✅ Row F — reset requested, mail link followed, new password set and signed in; old password and used link refused`)
    }

    console.log(`[${TAG}] PASS — profile, 2FA, devices, OAuth/MCP, account deletion and password reset verified.`)
  } finally {
    await closeBrowser(browser)
    await stop()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
