// The step-up as the downloads of a whole return meet it (printout PDF, its summary, the GoBD export): a session
// older than the step-up window is asked for its password inline (StepUpInline) before the file is handed out. An
// account has its second factor (ADR-0117), and a password alone is no step-up for such an account: the dialog signs
// in again in place and asks for the code, which these helpers answer with a code computed from the account's secret.
// Both helpers go through the real dialog / the real endpoints; nothing here switches the rule off.
import { fail, waitForBucketHeadroom } from './rate-limit.mjs'
import { secondFactorSecretOf, signInWithSecondFactor, totpCode } from './second-factor.mjs'

export const STEP_UP_PASSWORD = 'Sicheres-Passwort-1!'
const VERIFY_PASSWORD_BUCKET = { windowMs: 10_000, max: 3, shared: true }

/**
 * Clicks `trigger` and returns the browser download. When the screen asks for the step-up first
 * (`<stepUpTestId>-passwort` appears), the password is entered and confirmed, and for an account with its second factor
 * the dialog's sign-in and code prompt are answered with a code from the secret of `email` (omitted: the one account this process set up); the download then follows.
 */
export async function downloadWithStepUp(page, trigger, { stepUpTestId = 'ausdruck-stepup', password = STEP_UP_PASSWORD, email, timeout = 30_000 } = {}) {
  const download = page.waitForEvent('download', { timeout: timeout * 2 })
  download.catch(() => undefined)
  await trigger.click()
  const field = page.locator(`[data-testid="${stepUpTestId}-passwort"]`)
  const asked = field.waitFor({ state: 'visible', timeout }).then(() => true, () => false)
  const first = await Promise.race([download.then(() => 'download'), asked.then((visible) => (visible ? 'asked' : 'never'))])
  if (first === 'asked') {
    await field.fill(password)
    await page.locator(`[data-testid="${stepUpTestId}-bestaetigen"]`).click()
    const code = answerStepUpSecondFactor(page, stepUpTestId, email, timeout)
    await Promise.race([download, code])
  }
  return download
}

/**
 * The second half of the inline step-up of an account with its second factor: the password was confirmed, the dialog
 * offers to sign in again (`…-zweiter-faktor-anmelden`), then asks for the code. Does nothing when the dialog never
 * asks (the confirmation went through on its own).
 */
export async function answerStepUpSecondFactor(page, stepUpTestId, email, timeout = 30_000) {
  const reSignIn = `${stepUpTestId}-ohne-passwort-zweiter-faktor`
  const signInAgain = page.locator(`[data-testid="${reSignIn}-anmelden"]`)
  if (!(await signInAgain.waitFor({ state: 'visible', timeout }).then(() => true, () => false))) return
  await signInAgain.click()
  const input = page.locator(`[data-testid="${reSignIn}-eingabe"]`)
  await input.waitFor({ state: 'visible', timeout })
  await input.fill(totpCode(secondFactorSecretOf(email)))
  await page.locator(`[data-testid="${reSignIn}-bestaetigen"]`).click()
}

/**
 * The same step-up for a caller that talks to the API directly. A password alone proves it for an account without a
 * second factor; one that has it answers `SECOND_FACTOR_REQUIRED`, and the caller signs in again in place with the
 * code, as the web app does. The new session is fresh, which the step-up rule accepts.
 */
export async function stepUpViaApi(api, password = STEP_UP_PASSWORD, tag = 'step-up') {
  await waitForBucketHeadroom(VERIFY_PASSWORD_BUCKET, 'verify-password', tag)
  const res = await api.post('/api/auth/verify-password', { data: { password } })
  if (res.ok()) return
  const body = await res.json().catch(() => ({}))
  if (res.status() !== 403 || body.code !== 'SECOND_FACTOR_REQUIRED') fail(`step-up through /verify-password answered ${res.status()}: ${JSON.stringify(body).slice(0, 200)}`)
  // Read before signing in: the sign-in replaces this session's cookie with the challenge.
  const session = await (await api.get('/api/auth/get-session')).json()
  const email = session?.user?.email
  if (!email) fail('the step-up needs the signed-in account, and the session shows none')
  await signInWithSecondFactor(api, email, password, tag)
}
