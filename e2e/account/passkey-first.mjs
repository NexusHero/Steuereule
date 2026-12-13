// Run against an isolated local stack with its own Mailpit inbox. No external mail or filing.
import { revealLoginOptions } from '../harness/disclosures.mjs'
import { submitLoginWithSecondFactor } from '../harness/flows.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { launchBrowser, closeBrowser, newContextAtBreakpoint } from '../harness/browser.mjs'

const web = process.env.WEB_ORIGIN ?? 'http://localhost:38678'
const inbox = process.env.MAILPIT_ORIGIN ?? 'http://127.0.0.1:38680'
for (const origin of [web, inbox]) assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname))
const email = 'passkey-' + randomUUID() + '@example.test'
assert.equal(process.env.AI_FAKE_KI, '1', 'Run with AI_FAKE_KI=1 and a local API using the scripted model')
const api = process.env.API_ORIGIN ?? 'http://localhost:38677'
assert.ok(['localhost', '127.0.0.1'].includes(new URL(api).hostname))
const browser = await launchBrowser()
const started = performance.now()
const report = (stage) => console.log(Math.round(performance.now() - started), stage)
const seen = new Set()

async function messageFromInbox(recipient) {
  for (let i = 0; i < 30; i++) {
    const { messages } = await (await fetch(inbox + '/api/v1/messages')).json()
    const mail = messages.find((m) => !seen.has(m.ID) && m.To.some((to) => to.Address === recipient))
    if (mail) {
      seen.add(mail.ID)
      const message = await (await fetch(inbox + '/api/v1/message/' + mail.ID)).json()
      return message.Text
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw Error('Confirmation message missing')
}

async function device(size) {
  const ctx = await newContextAtBreakpoint(browser, size)
  // Only test-local origins may receive the synthetic form, email and chat data.
  await ctx.route('**/*', (route) => {
    const target = new URL(route.request().url())
    return [web, api].includes(target.origin) || ['data:', 'blob:'].includes(target.protocol) ? route.continue() : route.abort()
  })
  // The synthetic key must never reach the host clipboard.
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(18000)
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  return { ctx, page }
}

async function enrol(page, previous) {
  await page.goto(web + (previous ? '/login' : '/registrierung'), { waitUntil: 'networkidle' })
  const hit = (s) => page.getByText(s, { exact: true }).first().click()
  if (previous) {
    await revealLoginOptions(page)
    await hit('Passkey verloren?')
  }
  const address = previous ? 'passkey-recovery-email' : 'registrierung-email'
  await page.locator('[data-testid="' + address + '"]').fill(email)
  await hit('E-Mail-Code anfordern')
  await page.getByPlaceholder('00000000').waitFor()
  const notice = await messageFromInbox(email)
  assert.ok(notice.includes(previous ? 'Wiederherstellung' : 'Einrichtung'))
  await page.getByPlaceholder('00000000').fill(notice.match(/\b\d{8}\b/)?.[0])
  if (previous) await page.locator('input[type=password]').first().fill(previous)
  await hit('Code bestätigen')
  const offline = await page.locator('[data-testid="passkey-offline-key"]').innerText()
  assert.equal(offline.length, 39)
  await page.getByTestId('passkey-copy').click()
  await page.getByText('Kopiert. Zwischenablage nach dem Speichern leeren.').waitFor()
  const download = page.waitForEvent('download')
  await page.getByTestId('passkey-download').click()
  const file = await download
  assert.match(file.suggestedFilename(), /^SteuerEule-Recovery-\d{4}-.*\.txt$/)
  await file.delete()
  const finished = page.waitForResponse((response) => response.url().endsWith('/passkey/verify-registration'))
  await hit('Gesichert – Passkey erstellen')
  assert.equal((await finished).status(), 200)
  await page.waitForLoadState('networkidle')
  return offline
}

try {
  const first = await device('l')
  const saved = await enrol(first.page)
  report('enrolled')
  const page = first.page
  const tab = (name) => page.getByRole('tab', { name }).click()
  const id = (value) => page.locator('[data-testid="' + value + '"]')
  await id('onboarding-vorname').fill('Anna')
  await id('onboarding-nachname').fill('Muster')
  await id('onboarding-weiter').click()
  await page.getByText('Später im Profil nachtragen', { exact: true }).click()
  await id('onboarding-weiter').click()
  await id('onboarding-speichern').click()
  await id('cockpit-interview').waitFor()
  await id('cockpit-topics').click()
  await id('cockpit-bescheid').waitFor()
  await id('cockpit-topics').click()
  await id('cockpit-start-receipts').click()
  await id('belege-upload-card').waitFor()
  await tab('Cockpit')
  await id('cockpit-start-owl').waitFor()
  await tab('Profil')
  await id('profil-sicherheit').click()
  const renew = page.getByText('Schlüssel erneuern', { exact: true })
  const proposed = page.getByText(/^[0-9a-f]{4}(-[0-9a-f]{4}){7}$/)
  await renew.click()
  // The enrolment session alone is not a recent passkey sign-in.
  await id('recovery-confirm').waitFor()
  await id('recovery-confirm-passkey').click()
  await proposed.waitFor()
  await page.getByText('Abbrechen', { exact: true }).click()
  await proposed.waitFor({ state: 'hidden' })
  await page.goto(web + '/app', { waitUntil: 'networkidle' })
  await tab('Profil')
  const logout = page.waitForResponse((r) => r.url().endsWith('/sign-out'))
  await id('profil-abmelden').click()
  await logout
  await page.waitForLoadState('networkidle')
  await page.goto(web + '/login', { waitUntil: 'networkidle' })
  await page.getByText('Mit Passkey anmelden', { exact: true }).click()
  // Wait for the signed-in state before switching tabs on either device.
  await id('cockpit-interview').waitFor()
  // A cold start must preserve the security deep link while session and factor status load.
  await page.goto(web + '/app/profil/sicherheit', { waitUntil: 'networkidle' })
  await renew.click()
  const renewed = await proposed.innerText()
  assert.ok(renewed !== saved, 'A replacement must be a new key')
  await page.getByText('Gespeichert und bisherigen Schlüssel ersetzen', { exact: true }).click()
  await page.getByText('Neuer Schlüssel aktiviert. Der bisherige ist ungültig.', { exact: true }).waitFor()
  assert.ok((await messageFromInbox(email)).includes('Wiederherstellungsschlüssel wurde erneuert'))
  report('renewed')
  await page.goto(web + '/app', { waitUntil: 'networkidle' })
  await id('cockpit-start-owl').click()
  await id('advisor-opening-start').waitFor()
  assert.equal(await id('advisor-composer-switches').count(), 0)
  await id('advisor-chips-more').click()
  await id('advisor-composer-switches').waitFor()
  await id('advisor-chips-more').click()
  await id('advisor-chat-input').fill('Ich war oft im Homeoffice')
  await id('advisor-chat-send').click()
  await page.getByText('Ich habe 60 Homeoffice-Tage als Entwurf vorbereitet.', { exact: false }).first().waitFor({ timeout: 18000 })
  await page.waitForLoadState('networkidle')
  const second = await device('s')
  const next = await enrol(second.page, renewed)
  assert.ok(renewed !== next, 'Recovery must issue a new key')
  await second.page.locator('[data-testid="cockpit-interview"]').waitFor()
  await second.page.getByRole('tab', { name: 'Eule' }).click()
  await second.page.getByText('Ich habe 60 Homeoffice-Tage als Entwurf vorbereitet.', { exact: false }).first().waitFor({ timeout: 18000 })
  await second.page.getByText('Homeoffice-Tage', { exact: true }).first().waitFor()
  const confirmation = await messageFromInbox(email)
  assert.ok(confirmation.includes('Passkeys und dein Wiederherstellungsschlüssel wurden ersetzt'))
  report('recovered')
  const fallback = await device('l')
  const alternative = fallback.page
  // Exercise the same errorCallbackURL that better-auth returns for a retired provider.
  await alternative.goto(web + '/login?sozial=1&error=PASSKEY_REQUIRED')
  await alternative.getByText('Dein Konto nutzt jetzt Passkeys. Melde dich mit deinem Passkey an.', { exact: true }).waitFor()
  await alternative.getByText('Mit Passkey anmelden', { exact: true }).waitFor()
  assert.equal(await alternative.getByTestId('sozial-anmeldung-fehlgeschlagen').count(), 0)
  const address = 'fallback-' + randomUUID() + '@example.test'
  const password = 'Test!' + randomUUID()
  await alternative.goto(web + '/registrierung', { waitUntil: 'networkidle' })
  await alternative.locator('[data-testid="registrierung-email"]').fill(address)
  await alternative.getByText('Passwort + Authenticator-App', { exact: true }).click()
  await alternative.locator('[data-testid="registrierung-passwort"]').fill(password)
  await alternative.locator('[data-testid="registrierung-submit"]').click()
  await alternative.locator('[data-testid="registrierung-success-login"]').waitFor()
  const link = (await messageFromInbox(address)).match(/https?:\/\/[^\s]+/)?.[0]
  assert.equal(new URL(link).origin, api)
  await alternative.goto(link, { waitUntil: 'networkidle' })
  await alternative.getByTestId('login-passwort-vergessen').waitFor({ state: 'visible' })
  await submitLoginWithSecondFactor(alternative, address, password, 'passkey-first')
  await alternative.getByRole('tab', { name: 'Eule' }).click()
  await alternative.locator('[data-testid="advisor-chat-input"]').waitFor()
  report('password + TOTP')
} finally {
  await closeBrowser(browser)
}
