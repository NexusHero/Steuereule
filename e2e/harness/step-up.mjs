// The step-up as the downloads of a whole return meet it (printout PDF, its summary, the GoBD export): a session
// older than the step-up window is asked for its password inline (StepUpInline) before the file is handed out.
// Both helpers go through the real dialog / the real /verify-password; nothing here switches the rule off.
import { fail } from './rate-limit.mjs'

export const STEP_UP_PASSWORD = 'Sicheres-Passwort-1!'

/**
 * Clicks `trigger` and returns the browser download. When the screen asks for the step-up first
 * (`<stepUpTestId>-passwort` appears), the password is entered and confirmed; the download then follows.
 */
export async function downloadWithStepUp(page, trigger, { stepUpTestId = 'ausdruck-stepup', password = STEP_UP_PASSWORD, timeout = 30_000 } = {}) {
  const download = page.waitForEvent('download', { timeout: timeout * 2 })
  download.catch(() => undefined)
  await trigger.click()
  const field = page.locator(`[data-testid="${stepUpTestId}-passwort"]`)
  const asked = field.waitFor({ state: 'visible', timeout }).then(() => true, () => false)
  const first = await Promise.race([download.then(() => 'download'), asked.then((visible) => (visible ? 'asked' : 'never'))])
  if (first === 'asked') {
    await field.fill(password)
    await page.locator(`[data-testid="${stepUpTestId}-bestaetigen"]`).click()
  }
  return download
}

/** The same step-up for a caller that talks to the API directly: re-enter the password for this session. */
export async function stepUpViaApi(api, password = STEP_UP_PASSWORD) {
  const res = await api.post('/api/auth/verify-password', { data: { password } })
  if (!res.ok()) fail(`step-up through /verify-password answered ${res.status()}`)
}
