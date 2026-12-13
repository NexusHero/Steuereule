import { revealLogin } from './disclosures.mjs'
// Shared drive sequences used by more than one real-stack gate script — splash dismissal, an
// out-of-band sign-up — plus the German copy those sequences need.
//
// WHY THIS FILE EXISTS (Musti's #331 review, F6). `session/return-visit.mjs` and
// `storage/no-client-persistence.mjs` had each grown a byte-identical (or near-identical) copy of
// `skipSplash`, `signUpOutOfBand`, the onboarding fill sequence, and the `COPY` keys those
// sequences read. `e2e/harness/rate-limit.mjs`'s own header already ruled on exactly this shape
// once (Musti's #300 review, G2) — two copies of a drive sequence are two things that can quietly
// drift apart, and the one that drifts silently is the one that stops testing what it claims to.
// That ruling reads: "a brand-new script growing a second copy instead of importing the first was
// never what the README's 'existing scripts not migrated' note licensed (that note is about not
// retrofitting already-committed scripts reflexively, not about a new file being free to
// duplicate)." `no-client-persistence.mjs` was the second copy the day it landed; this file is the
// one canonical version, imported by both callers as of the same change that introduces it.
//
// `completeOnboarding`/`fillOnboardingThroughSummary` were removed with ADR-0045 (value-first
// funnel): a guest AND a returning signed-in account go straight to the app — the onboarding walk
// no longer exists for either of the two callers (registration via the UI is the one remaining
// onboarding path, and no real-stack gate drives it). Dead drive sequences are deleted, not kept
// as no-ops — the same ruling the #283/C3 removal note quotes.

import { fail } from './rate-limit.mjs'
import { answerCodePromptInBrowser, completeSetupInBrowser, hasSecondFactor } from './second-factor.mjs'

export const FLOW_COPY = {
  splashSkip: 'Weiter zur App',
  loginEmailPlaceholder: 'du@beispiel.de',
  loginPasswordPlaceholder: '••••••••',
  loginSubmit: 'Einloggen',
  // ADR-0045: the onboarding walk is gone for guests/returning accounts; this placeholder is the
  // SAME string the Profil edit form uses for the first name (i18n `profil.firstNamePlaceholder`).
  onboardingFirstNamePlaceholder: 'Kim',
  profilTab: 'Profil',
}

/** Dismisses the splash screen if it's showing (a fresh context always shows it; an already-past
 *  one may not, hence the `count()` guard rather than an unconditional click). */
export async function skipSplash(page, webOrigin) {
  await page.goto(webOrigin, { waitUntil: 'networkidle' })
  const splashSkip = page.getByRole('button', { name: FLOW_COPY.splashSkip })
  if (await splashSkip.count()) await splashSkip.click()
}

/** Registers a real account via the API directly (not through the UI) — every caller needs a
 *  provisioned account before it starts driving the browser, and doing that through the UI on
 *  every call would spend rate-limit budget and page time on a step no row is actually testing. */
/** Fills the login form the page is showing and submits it; the caller waits for where it leads. */
export async function submitLogin(page, email, password) {
  await revealLogin(page)
  await page.getByPlaceholder(FLOW_COPY.loginEmailPlaceholder).fill(email)
  await page.getByPlaceholder(FLOW_COPY.loginPasswordPlaceholder).fill(password)
  await page.getByRole('button', { name: FLOW_COPY.loginSubmit }).click()
}

/**
 * Signs in through the login form like `submitLogin` and completes the second factor (ADR-0117), which every account
 * has: an account this process set up answers the code prompt with a code computed from its secret; an account that
 * has none yet (its first sign-in) meets the setup and walks it. For the sign-ins that are meant to succeed; the ones
 * that test a refusal use `submitLogin`.
 */
export async function submitLoginWithSecondFactor(page, email, password, tag) {
  await submitLogin(page, email, password)
  await completeSecondFactor(page, email, password, tag)
}

/** The step after the sign-in button was clicked by a script that fills the form itself: answers the code prompt or walks the setup. */
export async function completeSecondFactor(page, email, password, tag) {
  if (hasSecondFactor(email)) await answerCodePromptInBrowser(page, email)
  else await completeSetupInBrowser(page, email, password, tag)
}

export async function signUpOutOfBand(apiOrigin, webOrigin, email, password) {
  const res = await fetch(`${apiOrigin}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: webOrigin },
    body: JSON.stringify({ name: '', email, password }),
  })
  if (!res.ok) fail(`out-of-band sign-up failed for ${email}: ${res.status} ${await res.text()}`)
}

/** The quiet Cockpit buttons that stand in for a topic while no tiles show yet (empty Cockpit, guests). */
const TOPIC_FALLBACK_BUTTONS = {
  kapital: ['cockpit-kapital'],
  vermietung: ['cockpit-vermietung'],
  kinder: ['cockpit-kinder', 'cockpit-empty-kinder'],
}

/**
 * Opens a Cockpit topic the way a user does: its tile (`cockpit-kachel-<topic>`); if the persona has
 * it under „Weitere Themen“, that section is opened first (never closed again if already open); while
 * no tiles show yet, the Cockpit's own button for it.
 */
export async function openCockpitTopic(page, topic, timeout = 10_000) {
  const fallbacks = TOPIC_FALLBACK_BUTTONS[topic]
  if (!fallbacks) throw new Error(`openCockpitTopic: unknown topic "${topic}"`)
  const tile = page.locator(`[data-testid="cockpit-kachel-${topic}"]`)
  const button = page.locator(fallbacks.map((id) => `[data-testid="${id}"]`).join(', ')).first()
  const more = page.locator('[data-testid="cockpit-weitere-themen"]')
  const topics = page.getByTestId('cockpit-topics')
  await tile.or(button).or(more).or(topics).first().waitFor({ state: 'visible', timeout })
  if (await tile.isVisible()) return tile.click()
  if (await button.isVisible()) return button.click()
  if (await topics.isVisible()) {
    await topics.click()
    return button.click()
  }
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click()
  await tile.waitFor({ state: 'visible', timeout })
  await tile.click()
}
