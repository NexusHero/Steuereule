// The second factor every account has (ADR-0117): TOTP is mandatory for an account that signs in with a password, so
// every e2e account sets it up the way a person does (enable with the password, confirm one code) and answers its
// challenge on every later sign-in. The code is computed from the secret the server handed out, the same way an
// authenticator app does. Nothing here switches the rule off, and no environment flag exists that would.
import { createHmac } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { fail, waitForBucketHeadroom } from './rate-limit.mjs'

// better-auth counts every path on its own: 3 requests in a rolling 10 s.
const PER_PATH_BUCKET = { windowMs: 10_000, max: 3, shared: false }
const AUTH_BUCKET = { windowMs: 10_000, max: 3, shared: true }
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** The TOTP secret of every account this process set up, by e-mail. Each e2e step is its own process with its own accounts. */
const secrets = new Map()

/** RFC 6238: HMAC-SHA1, base32 secret, 6 digits, 30 s: what better-auth verifies and an authenticator app shows. */
export function totpCode(secret, now = Date.now()) {
  let buffer = 0
  let bits = 0
  const bytes = []
  for (const char of secret.toUpperCase().replace(/=+$/, '')) {
    const value = ALPHABET.indexOf(char)
    if (value === -1) fail(`not a base32 character in the TOTP secret: ${char}`)
    buffer = (buffer << 5) | value
    bits += 5
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)))
  const hmac = createHmac('sha1', Buffer.from(bytes)).update(counter).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const value = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3]
  return String(value % 1_000_000).padStart(6, '0')
}

/**
 * The secret the account was set up with, for a caller that has to answer the challenge itself (the browser). Without
 * an e-mail it is the secret of the one account this process set up; with several accounts the caller names one.
 */
export function secondFactorSecretOf(email) {
  if (email === undefined) {
    if (secrets.size !== 1) fail(`name the account: this process set up ${secrets.size} second factors, not exactly one`)
    return [...secrets.values()][0]
  }
  const secret = secrets.get(email)
  if (!secret) fail(`${email} has no second factor this process set up: create it with createAccount or enrolSecondFactor`)
  return secret
}

export function hasSecondFactor(email) {
  return secrets.has(email)
}

/** The code the authenticator app would show for the account now. */
export function currentCode(email) {
  return totpCode(secondFactorSecretOf(email))
}

/**
 * Sets the authenticator up for the account `api` is signed in as: enable with the password, then confirm one code.
 * Confirming replaces the session, so `api` carries the new session cookie afterwards.
 */
export async function enrolSecondFactor(api, email, password, tag, { headers, baseUrl = '' } = {}) {
  await waitForBucketHeadroom(PER_PATH_BUCKET, 'two-factor/enable', tag)
  const enabled = await api.post(`${baseUrl}/api/auth/two-factor/enable`, { data: { password }, ...(headers ? { headers } : {}) })
  if (!enabled.ok()) fail(`two-factor/enable answered ${enabled.status()}: ${(await enabled.text()).slice(0, 200)}`)
  const { totpURI } = await enabled.json()
  const secret = new URL(totpURI).searchParams.get('secret')
  if (!secret) fail('two-factor/enable answered without a secret in the otpauth URI')
  await waitForBucketHeadroom(PER_PATH_BUCKET, 'two-factor/verify-totp', tag)
  const confirmed = await api.post(`${baseUrl}/api/auth/two-factor/verify-totp`, { data: { code: totpCode(secret) }, ...(headers ? { headers } : {}) })
  if (!confirmed.ok()) fail(`two-factor/verify-totp (setup) answered ${confirmed.status()}: ${(await confirmed.text()).slice(0, 200)}`)
  secrets.set(email, secret)
}

/**
 * Signs `api` in as `email`, completely: an account that has its second factor answers the challenge with a code
 * computed from its secret; an account that has none yet (its first sign-in) sets it up. `api` carries the session
 * cookie afterwards.
 */
export async function signInWithSecondFactor(api, email, password, tag, { headers, baseUrl = '' } = {}) {
  await waitForBucketHeadroom(AUTH_BUCKET, 'sign-in/email', tag)
  const res = await api.post(`${baseUrl}/api/auth/sign-in/email`, { data: { email, password }, ...(headers ? { headers } : {}) })
  if (!res.ok()) fail(`sign-in failed (${res.status()})`)
  const body = await res.json().catch(() => ({}))
  if (body.twoFactorRedirect === true) {
    await waitForBucketHeadroom(PER_PATH_BUCKET, 'two-factor/verify-totp', tag)
    const answered = await api.post(`${baseUrl}/api/auth/two-factor/verify-totp`, { data: { code: currentCode(email) }, ...(headers ? { headers } : {}) })
    if (!answered.ok()) fail(`two-factor/verify-totp (sign-in) answered ${answered.status()}: ${(await answered.text()).slice(0, 200)}`)
    return
  }
  if (!secrets.has(email)) await enrolSecondFactor(api, email, password, tag, { headers, baseUrl })
}

/**
 * Answers the sign-in form's code prompt in the browser. The prompt appears after the password when the account has
 * its second factor; an account without it goes straight to the setup, which `completeSetupInBrowser` walks.
 */
export async function answerCodePromptInBrowser(page, email, timeout = 15_000) {
  const input = page.locator('[data-testid="login-zweifaktor-code"]')
  await input.waitFor({ state: 'visible', timeout })
  // A browser login spends the same verification budget as the setup and API sign-ins.
  // Wait before filling so the code still belongs to the current time step.
  await waitForBucketHeadroom(PER_PATH_BUCKET, 'two-factor/verify-totp', 'browser-login')
  await input.fill(currentCode(email))
  await page.locator('[data-testid="login-zweifaktor-bestaetigen"]').click()
}

/**
 * The gate an account without its second factor meets after signing in (`zweifaktor-pflicht`): the password, the QR
 * manual key, the first code. Reveals the manual key and the backup codes on demand and
 * returns `{ secret, backupCodes }` for a gate that goes on to use them.
 */
export async function completeSetupInBrowser(page, email, password, tag, timeout = 15_000) {
  await page.locator('[data-testid="zweifaktor-pflicht"]').waitFor({ state: 'visible', timeout })
  await waitForBucketHeadroom(PER_PATH_BUCKET, 'two-factor/enable', tag)
  await page.locator('[data-testid="zweifaktor-passwort"]').fill(password)
  await page.locator('[data-testid="zweifaktor-passwort-weiter"]').click()
  await page.getByTestId('zweifaktor-manual').click()
  const secret = (await page.getByTestId('zweifaktor-totp-uri').innerText()).replace(/\s/g, '')
  if (!secret) fail('manual setup key missing')
  await page.getByTestId('zweifaktor-reveal-codes').click()
  const backupCodes = (await page.locator('[data-testid="zweifaktor-backup-codes"]').innerText()).split(/\s+/).filter(Boolean)
  // Check real browser fonts. A DOM shim does not resolve React Native Web's injected font rules.
  for (const item of [page.getByTestId('zweifaktor-totp-uri'), page.getByTestId('zweifaktor-backup-codes').locator(':scope > *').first()]) {
    const readable = await item.evaluate((element) => {
      const style = getComputedStyle(element)
      return /mono/i.test(style.fontFamily) && parseFloat(style.fontSize) >= 16
    })
    if (!readable) fail('Setup key and recovery codes must use normal-size monospace text')
  }
  await page.getByTestId('zweifaktor-saved').click()
  secrets.set(email, secret)
  await waitForBucketHeadroom(PER_PATH_BUCKET, 'two-factor/verify-totp', tag)
  await page.locator('[data-testid="zweifaktor-code"]').fill(totpCode(secret))
  await page.locator('[data-testid="zweifaktor-code-bestaetigen"]').click()
  await page.locator('[data-testid="zweifaktor-pflicht"]').waitFor({ state: 'detached', timeout })
  return { secret, backupCodes }
}

// `node e2e/harness/second-factor.mjs <secret>` prints the code now, for the curl steps of the workflows that set
// an account's second factor up from a shell.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const secret = process.argv[2]
  if (!secret) {
    console.error('usage: node e2e/harness/second-factor.mjs <base32 secret>')
    process.exit(2)
  }
  console.log(totpCode(secret))
}
