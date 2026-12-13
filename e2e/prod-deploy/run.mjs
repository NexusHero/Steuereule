import { revealLoginOptions, revealRegistration } from '../harness/disclosures.mjs'
// Production-deploy smoke gate (#76 — the stakeholder's own local Docker reproduction).
//
// THE CLASS OF BUG THIS EXISTS TO CATCH: the stakeholder built a Docker setup by hand
// (API on :3000, web on :8080) and got all four symptoms at once — no Google button,
// "Als Gast ansehen" -> "Das hat nicht geklappt.", account creation failing,
// no QR code. Kaan's real-stack reproduction (PR discussion, #239-adjacent) found ALL FOUR
// are the SAME root cause wearing four faces: the browser genuinely could not reach the
// API, so every screen hit its own honestly-implemented error state. The likely mechanism
// is exactly what e2e/harness/README.md already documents — `expo export` without
// `--clear` baking in a stale EXPO_PUBLIC_API_BASE_URL, or CORS_ALLOWED_ORIGINS/
// WEB_APP_URL not matching the origin the browser is actually on.
//
// WHAT MAKES THIS GATE DIFFERENT FROM cross-origin-smoke/breakpoint-layout.mjs/
// device-authorization.mjs: those all attach to a stack assembled by hand-typed `run:`
// steps in ci.yml (build the API with `tsc`, run it with `node --import tsx`, `expo
// export` + a bare static server, all directly on the runner). This script attaches to
// the ACTUAL docker-compose.prod.yml stack — the real Dockerfiles, the real `docker
// compose build`, the real container boot order — because "the individual pieces work"
// and "the shipped artifact works" are different claims, and the stakeholder's own bug
// report was proof positive of the gap between them (see this repo's own README-facing
// note on this PR).
//
// Assumes the caller has already run, from the repo root:
//   cp .env.example .env
//   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
// and waited for API_ORIGIN/WEB_ORIGIN (the published ports) to answer — this script
// attaches via e2e/harness/stack.mjs's ATTACH mode (API_ORIGIN/WEB_ORIGIN/DATABASE_URL
// already set), it does not build or boot anything itself.
//
// Five checks, covering all FOUR of the stakeholder's own exact-worded symptoms plus the
// account this whole gate proves end to end:
//   1. Guest — "Erst mal als Gast umschauen" through onboarding to Cockpit, no error.
//   2. Registration — a real account, created for real (Konto anlegen); then „Mail erneut senden“ on its success
//      step: POST /send-verification-email answers 200 and a second verification mail reaches the compose
//      stack's own inbox (Mailpit, over SMTP with TLS). This is the one gate that can see a mail arrive, because
//      the gate stacks of the other CI jobs only log it. Needs MAILPIT_ORIGIN (default http://localhost:8025).
//   3. Login — signing back in with that same account.
//   4. The Google button — asserted inside loginFlow() (Musti's #274 review, F4): the
//      stakeholder's own FIRST-quoted symptom ("Google-Button fehlt komplett") was, until
//      this pass, listed here but never actually checked — a curl against
//      /v1/auth/capabilities (this job's own readiness step) proves the API side only,
//      not that the browser renders the button (that reads the capability probe against
//      whatever origin is baked into THIS web bundle, a genuinely different claim).
//   5. QR code — the device-authorization column actually renders a user_code, not just
//      an "Erneut versuchen" retry button.
//
// Exits non-zero on the first failed assertion — merge gate, not a report.
//
// WHAT THE PASS LINES BELOW MAY CLAIM (Salih's own finding against this file, 2026-08-05). This
// script ATTACHES; it does not start the stack, and an HTTP origin does not tell you what is
// behind it. Every PASS line here used to say "the containerised API" as a hardcoded literal
// regardless — measured false on a machine where the Docker daemon was not even running, and
// true in CI only because CI happens to `docker compose up` first. The phrase is now DERIVED
// from an actual observation of the compose project (`./api-target.mjs`), so an attached run
// that cannot confirm a container says so instead. Nothing about the assertions changed: the
// derivation describes a pass, it can never cause or prevent one.

import { randomBytes } from 'node:crypto'
import { launchBrowser, closeBrowser, newContextAtBreakpoint } from '../harness/browser.mjs'
import { startStack } from '../harness/stack.mjs'
import { resolveApiTarget } from './api-target.mjs'

// German copy (app boots in `de`, ADR-0006), lifted from apps/mobile-web/src/i18n/resources.ts —
// exact strings, including the two the stakeholder himself quoted.
const COPY = {
  splashSkip: 'Weiter zur App',
  guest: 'Als Gast ansehen',
  register: 'Neu hier? Konto anlegen',
  weiter: 'Weiter',
  firstNamePlaceholder: 'Kim',
  lastNamePlaceholder: 'Yilmaz',
  steuerIdPlaceholder: '12 345 678 901',
  steuerNrLater: 'Später nachtragen',
  onboardingLoadErrorHeading: 'Das hat nicht geklappt.', // the stakeholder's own quoted words
  registrierungEmailPlaceholder: 'du@beispiel.de',
  registrierungPasswordPlaceholder: 'Mindestens 12 Zeichen',
  registrierungSubmit: 'Konto anlegen',
  registrierungSuccessCta: 'Bestätigt? Jetzt anmelden',
  // ADR-0045 (value-first funnel): the guest lands in the Minimal-Gate, then the Konto-Wand.
  job: 'Angestellt',
  nein: 'Nein',
  kinder: '2 oder mehr',
  familienstand: 'Ledig',
  kontoWandLater: 'Später, zum Cockpit',
  loginEmailPlaceholder: 'du@beispiel.de',
  loginPasswordPlaceholder: '••••••••',
  loginSubmit: 'Einloggen',
  loginGoogleButton: 'Weiter mit Google',
  tabCockpit: 'Cockpit',
  errGeneric: 'Das hat nicht geklappt. Prüf die Verbindung und versuch es noch einmal.',
  errInvalidCredentials: 'E-Mail oder Passwort stimmen nicht.',
  errEmailNotVerified: 'Bitte bestätige zuerst deine E-Mail-Adresse. Wir haben dir einen neuen Link geschickt.',
  // The banner on the registration's success step (de.json auth.verifyBanner).
  resendLink: 'Mail erneut senden',
  resendSent: 'Gesendet. Schau in dein Postfach.',
}

// The local inbox of the compose stack (Mailpit's HTTP API; the API reaches it over SMTP with TLS).
const MAILPIT_ORIGIN = process.env.MAILPIT_ORIGIN ?? 'http://localhost:8025'

function fail(message) {
  console.error(`::error::${message}`)
  process.exitCode = 1
  throw new Error(message)
}

/** Polls `read()` until it returns something other than `undefined`; fails with `message` at the deadline. */
async function pollFor(read, message, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await read()
    if (value !== undefined) return value
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return fail(message)
}

/** The messages in the local inbox addressed to `address`, newest first, each with its text body. */
async function inboxMessagesFor(address) {
  const search = await fetch(`${MAILPIT_ORIGIN}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`)
  if (!search.ok) fail(`Mailpit search answered ${search.status} — is the local inbox at ${MAILPIT_ORIGIN} up (MAILPIT_ORIGIN)?`)
  const { messages } = await search.json()
  return Promise.all(
    messages.map(async (message) => {
      const full = await fetch(`${MAILPIT_ORIGIN}/api/v1/message/${message.ID}`)
      if (!full.ok) fail(`Mailpit message ${message.ID} answered ${full.status}`)
      return full.json()
    }),
  )
}

async function skipSplash(page, webOrigin) {
  await page.goto(webOrigin, { waitUntil: 'networkidle' })
  const splashSkip = page.getByRole('button', { name: COPY.splashSkip })
  if (await splashSkip.count()) {
    await splashSkip.click()
  }
  await page.getByText(COPY.guest).waitFor({ state: 'visible', timeout: 10_000 })
}

// --- Flow 1: guest browsing (the stakeholder's own first complaint) -----------------------
async function guestFlow(browser, webOrigin, target) {
  const context = await browser.newContext({ viewport: { width: 768, height: 1024 } })
  try {
    const page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(error.message))

    await skipSplash(page, webOrigin)
    if (pageErrors.length > 0) {
      fail(`Web bundle threw during guest flow: ${pageErrors.join('; ')}`)
    }
    console.log('[prod-deploy] web bundle booted cleanly, guest CTA visible')

    await page.getByText(COPY.guest).click()

    // ADR-0045 (value-first funnel): the guest no longer lands on Onboarding — the funnel is
    // Minimal-Gate -> Konto-Wand -> "Später" -> Cockpit. The Minimal-Gate's first paint is gated
    // behind its own real GET /v1/steuerjahre/{jahr}/interview, so an unreachable API fails HERE
    // (the same diagnostic class the onboarding step-1 field used to carry — see the control-
    // proof note above, now anchored to the interview instead of the name field).
    const loadError = page.getByText(COPY.onboardingLoadErrorHeading)
    const jobQuestion = page.getByText(COPY.job, { exact: true })
    await Promise.race([
      loadError.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {}),
      jobQuestion.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {}),
    ])
    if (await loadError.count()) {
      fail(
        `Guest flow: the Minimal-Gate shows "${COPY.onboardingLoadErrorHeading}" on its first paint — the ` +
          'exact error the stakeholder reported. The browser could not reach the API from the exported web ' +
          'bundle (stale EXPO_PUBLIC_API_BASE_URL baked into the bundle, or a CORS_ALLOWED_ORIGINS/WEB_APP_URL ' +
          'mismatch against the real published origin — see this file\'s own header comment).',
      )
    }
    if (!(await jobQuestion.count())) {
      fail('Guest flow: neither the Minimal-Gate nor the load-error state appeared within 15s.')
    }

    // Answer the Minimal-Gate — each answer is a real POST, so API reachability is proven end
    // to end (the same "the flow genuinely completed" standard the onboarding walk used to hold).
    // The Strom's basis page (ADR-0089) shows every question at once, so each answer is picked by
    // its question's test id ("Nein" alone is ambiguous) and "Weiter" posts the page.
    const pick = (id, value) => page.locator(`[data-testid="interview-option-${id}-${value}"]`).click()
    await pick('job', COPY.job)
    await pick('ausland', COPY.nein) // ausland: no gate
    await pick('kinder', COPY.kinder)
    await pick('familienstand', COPY.familienstand) // completes the Minimal-Gate (Familienstand, ADR-0054)
    await page.locator('[data-testid="strom-weiter"]').click()

    // The Konto-Wand is the funnel's honest next step for a guest; "Später" reaches the Cockpit.
    await page.getByText(COPY.kontoWandLater).waitFor({ state: 'visible', timeout: 15_000 }).catch(async () => {
      const loadError2 = page.getByText(COPY.onboardingLoadErrorHeading)
      if (await loadError2.count()) {
        fail(`Guest flow: the Konto-Wand shows "${COPY.onboardingLoadErrorHeading}" — the API became unreachable mid-flow.`)
      }
      fail('Guest flow: the Konto-Wand did not appear after the Minimal-Gate within 15s.')
    })
    await page.getByText(COPY.kontoWandLater).click()

    // Reaching this point means three real interview POSTs against whatever is serving
    // API_ORIGIN succeeded — the guest flow genuinely completed, not merely "didn't show an
    // error". Whether that server is a container is `target`'s business to state, not this
    // comment's to assume.
    await page.getByRole('tab', { name: COPY.tabCockpit }).waitFor({ state: 'visible', timeout: 15_000 }).catch(async () => {
      // Fallback locator, in case the accessibilityRole="tab" -> role="tab" mapping ever
      // changes shape (packages/ui/src/components/TabBar.tsx) — either way, something past
      // onboarding must be visible.
      await page.getByText(COPY.tabCockpit).first().waitFor({ state: 'visible', timeout: 5_000 })
    })
    console.log(`[prod-deploy] PASS — guest flow reached Cockpit through ${target.apiPhrase}.`)
  } finally {
    await context.close()
  }
}

// --- Flow 2: registration (the stakeholder's own "Konto anlegen geht nicht") --------------
async function registrationFlow(browser, webOrigin, target) {
  const context = await browser.newContext({ viewport: { width: 768, height: 1024 } })
  try {
    const page = await context.newPage()
    await skipSplash(page, webOrigin)
    await page.getByText(COPY.register).click()

    const email = `prod-deploy-smoke-${Date.now()}-${randomBytes(3).toString('hex')}@example.com`
    const password = 'a-fine-strong-password-1'
    await page.getByPlaceholder(COPY.registrierungEmailPlaceholder).fill(email)
    await revealRegistration(page)
    await page.getByPlaceholder(COPY.registrierungPasswordPlaceholder).fill(password)
    await page.getByRole('button', { name: COPY.registrierungSubmit }).click()

    // Sign-up returns no session (ADR-0109): the success step only says a mail is on its way.
    await page.getByRole('button', { name: COPY.registrierungSuccessCta }).waitFor({ state: 'visible', timeout: 15_000 })
    console.log(`[prod-deploy] PASS — registration was accepted for a new account (${email}) against ${target.apiPhrase}.`)

    // POST /api/auth/send-verification-email, from its one caller (EmailVerificationBanner): „Mail erneut senden“.
    // The response is the API's own, and a second mail reaches the inbox over SMTP: the sign-up sent the first.
    await pollFor(async () => ((await inboxMessagesFor(email)).length === 1 ? true : undefined), `registration: the sign-up mail for ${email} did not reach the inbox`)
    const resent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/auth/send-verification-email'), { timeout: 15_000 })
    await page.getByText(COPY.resendLink, { exact: true }).click()
    const response = await resent
    if (response.status() !== 200) fail(`registration: „${COPY.resendLink}“ got ${response.status()} from /send-verification-email: ${(await response.text()).slice(0, 200)}`)
    const body = await response.json()
    if (body?.status !== true) fail(`registration: /send-verification-email must answer { status: true }, got ${JSON.stringify(body)}`)
    await page.getByText(COPY.resendSent, { exact: true }).waitFor({ state: 'visible', timeout: 10_000 })
    const mails = await pollFor(async () => {
      const found = await inboxMessagesFor(email)
      return found.length >= 2 ? found : undefined
    }, `registration: no second verification mail for ${email} reached the inbox after „${COPY.resendLink}“`)
    for (const mail of mails) {
      if (!(mail.Text ?? '').includes('verify-email')) fail(`registration: a mail to ${email} carries no verification link: ${(mail.Text ?? '').slice(0, 200)}`)
    }
    console.log(`[prod-deploy] PASS — „${COPY.resendLink}“ sent POST /send-verification-email (200) and a second verification mail reached the local inbox (${mails.length} for ${email}).`)
    return { email, password }
  } finally {
    await context.close()
  }
}

// --- Flow 3: login with the account just created -------------------------------------------
async function loginFlow(browser, webOrigin, { email, password }, target) {
  const context = await browser.newContext({ viewport: { width: 768, height: 1024 } })
  try {
    const page = await context.newPage()
    await skipSplash(page, webOrigin)

    // The stakeholder's own FIRST-quoted symptom (Musti's #274 review, F4): a
    // curl against /v1/auth/capabilities (this job's own readiness step) proves the API
    // is willing to offer the provider — it does NOT prove the browser renders the
    // button, which is a genuinely different claim (`useSocialSignInAvailable` reads the
    // capability probe against the origin actually baked into THIS web bundle). Without
    // this assertion, a GOOGLE_CLIENT_ID missing/wrong in .env — every other flow still
    // green — would sail straight through this gate uncaught, exactly the class of
    // omission REQ-008's own honesty rule exists to prevent.
    await revealLoginOptions(page)
    await page.getByText(COPY.loginGoogleButton).waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {
      fail(`Login flow: "${COPY.loginGoogleButton}" button did not render — the stakeholder's own first-reported symptom.`)
    })

    await page.getByPlaceholder(COPY.loginEmailPlaceholder).fill(email)
    await page.getByPlaceholder(COPY.loginPasswordPlaceholder).fill(password)
    await page.getByRole('button', { name: COPY.loginSubmit }).click()

    // The account was just registered and its address cannot be verified here (the mail goes to a real inbox),
    // so the honest answer is "confirm your address first" (ADR-0109): the API knows the account and the
    // password, and refuses only for the missing verification. A wrong-credentials or generic error is a fail.
    const invalidCreds = page.getByText(COPY.errInvalidCredentials)
    const genericErr = page.getByText(COPY.errGeneric)
    const notVerified = page.getByText(COPY.errEmailNotVerified)
    const loginGone = page.getByRole('button', { name: COPY.loginSubmit }).waitFor({ state: 'hidden', timeout: 15_000 })
    await Promise.race([
      invalidCreds.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {}),
      genericErr.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {}),
      notVerified.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {}),
      loginGone.catch(() => {}),
    ])
    if (await invalidCreds.count()) fail(`Login flow: got "${COPY.errInvalidCredentials}" for the account registrationFlow() just created.`)
    if (await genericErr.count()) fail(`Login flow: got "${COPY.errGeneric}" — the browser could not reach the API.`)
    if (!(await notVerified.count()) && (await page.getByRole('button', { name: COPY.loginSubmit }).count())) {
      fail('Login flow: the Einloggen button is still on screen 15s after submit — login neither succeeded nor surfaced a named error.')
    }
    console.log(`[prod-deploy] PASS — login reached ${target.apiPhrase} and was refused only for the unverified address.`)
  } finally {
    await context.close()
  }
}

// --- Flow 4: the QR code (the stakeholder's own "kein QR-Code, nur Erneut versuchen") -----
async function qrFlow(browser, webOrigin, target) {
  // Wide breakpoint only — the QR column renders at m/l (Decision 3a), matching
  // e2e/device/device-authorization.mjs's own Context A.
  const context = await newContextAtBreakpoint(browser, 'l')
  try {
    const page = await context.newPage()
    const codeResponsePromise = page
      .waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/v1/device/code'), { timeout: 15_000 })
      .catch(() => null)
    await skipSplash(page, webOrigin)

    const codeResponse = await codeResponsePromise
    if (!codeResponse) {
      fail(
        'QR flow: no POST /v1/device/code was observed within 15s of Login mounting at the `l` breakpoint — ' +
          'the QR column never even attempted to mint a code (the exact "kein QR-Code, nur Erneut versuchen" shape).',
      )
    }
    if (codeResponse.status() !== 201) {
      fail(`QR flow: POST /v1/device/code returned ${codeResponse.status()}, expected 201.`)
    }
    const deviceCode = await codeResponse.json()
    // Checked BEFORE it is used as a selector, not after — this is the one assertion in this
    // file that takes its own expected value straight from the response it is checking, so an
    // empty/absent `userCode` would otherwise be handed to `getByText('')`, which asks the page
    // "is there an element with no text", not "is the code on screen". Whether that then errors
    // (strict-mode, several empty nodes) or quietly passes (exactly one) depends on the DOM the
    // day it happens — an assertion whose verdict turns on that is not an assertion. `user_code`
    // is minted server-side (device.service.ts maps better-auth's `user_code` through), so a
    // blank one is a real API defect and must be named as one, not silently converted into a
    // selector that can't fail honestly.
    if (typeof deviceCode.userCode !== 'string' || !/^\S{6,}$/.test(deviceCode.userCode)) {
      fail(
        `QR flow: POST /v1/device/code returned 201 but no usable user_code (got ${JSON.stringify(deviceCode.userCode)}) — ` +
          'the API minted a code-shaped response with nothing in it.',
      )
    }
    await page.getByText(deviceCode.userCode, { exact: true }).waitFor({ state: 'visible', timeout: 5_000 })
    console.log(`[prod-deploy] PASS — QR column rendered a real user_code (${deviceCode.userCode}) from ${target.apiPhrase}.`)
  } finally {
    await context.close()
  }
}

async function main() {
  const { apiOrigin, webOrigin } = await startStack()
  // Resolved ONCE, before the browser opens, and threaded into every PASS line — so all five
  // lines of this run's report make the same, single, measured claim about the same stack rather
  // than each restating a literal nobody re-checks.
  const target = resolveApiTarget(apiOrigin)
  console.log(`[prod-deploy] attached — API ${apiOrigin}, web ${webOrigin}`)
  console.log(`[prod-deploy] target — ${target.apiPhrase}`)
  console.log(`[prod-deploy] target — ${target.note}`)

  const browser = await launchBrowser()
  try {
    await guestFlow(browser, webOrigin, target)
    const account = await registrationFlow(browser, webOrigin, target)
    await loginFlow(browser, webOrigin, account, target)
    await qrFlow(browser, webOrigin, target)
    console.log(`[prod-deploy] PASS — all four of the stakeholder's own flows work against ${target.stackPhrase}.`)
  } finally {
    await closeBrowser(browser)
  }
}

main().catch((error) => {
  console.error('[prod-deploy] FAIL —', error?.message ?? error)
  process.exit(1)
})
