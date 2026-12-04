import { parseGoogleServiceAccount } from '../common/google-service-account.js'
import { resolveBetterAuthUrl } from '../auth/better-auth-env.js'
import { SchedulerTokenVerifier, withoutTrailingSlashes } from '../reminders/scheduler-token.js'
import { AppleStoreVerifier } from './apple-store-verifier.js'
import { GoogleStoreVerifier } from './google-store-verifier.js'
import { FakeStoreVerifier, type StoreVerifiers } from './store-verifier.js'

const set = (value: string | undefined): string | undefined => (value !== undefined && value.trim() !== '' ? value.trim() : undefined)

/** The path Google's Pub/Sub pushes to; with the API's own origin it is the audience of the push's OIDC token. */
export const GOOGLE_NOTIFICATION_PATH = '/v1/zahlung/google/notifications'

/** Whether sandbox and license-test purchases unlock (STORE_ALLOW_TEST_PURCHASES=true): for a closed beta, never for the public store. */
export function storeTestPurchasesAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.STORE_ALLOW_TEST_PURCHASES === 'true'
}

/** The fake store of development and the test tier (STORE_FAKE_VERIFIER=1): refused in production, like PAYMENT_FAKE_PROVIDER. */
function fakeRequested(env: NodeJS.ProcessEnv): boolean {
  const flag = env.STORE_FAKE_VERIFIER?.trim().toLowerCase()
  const requested = flag === '1' || flag === 'true'
  if (requested && env.NODE_ENV === 'production') throw new Error('STORE_FAKE_VERIFIER is set in production — refusing to start (it would unlock the printout for free).')
  return requested
}

/**
 * The store verifiers, each on only when all its values are set (ADR-0122 rule 7):
 *  - App Store: APPLE_IAP_ISSUER_ID, APPLE_IAP_KEY_ID, APPLE_IAP_PRIVATE_KEY, APPLE_BUNDLE_ID
 *  - Google Play: GOOGLE_PLAY_PACKAGE_NAME, GOOGLE_PLAY_SERVICE_ACCOUNT_JSON; its notifications also need
 *    GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT (the e-mail of the service account the Pub/Sub push subscription signs with)
 * A platform without them is not served: store-intent and store-purchase answer 503 for it.
 */
export function resolveStoreVerifiers(env: NodeJS.ProcessEnv = process.env): StoreVerifiers {
  if (fakeRequested(env)) return { ios: new FakeStoreVerifier('ios'), android: new FakeStoreVerifier('android') }
  const issuerId = set(env.APPLE_IAP_ISSUER_ID)
  const keyId = set(env.APPLE_IAP_KEY_ID)
  const privateKey = set(env.APPLE_IAP_PRIVATE_KEY)?.replace(/\\n/g, '\n')
  const bundleId = set(env.APPLE_BUNDLE_ID)
  const packageName = set(env.GOOGLE_PLAY_PACKAGE_NAME)
  const account = parseGoogleServiceAccount(env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON)
  const pubsubAccount = set(env.GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT)
  const audience = `${withoutTrailingSlashes(resolveBetterAuthUrl(env))}${GOOGLE_NOTIFICATION_PATH}`
  return {
    ...(issuerId && keyId && privateKey && bundleId ? { ios: new AppleStoreVerifier({ issuerId, keyId, privateKey, bundleId }) } : {}),
    ...(packageName && account ? { android: new GoogleStoreVerifier({ packageName, account }, pubsubAccount ? new SchedulerTokenVerifier({ audience, serviceAccount: pubsubAccount }) : null) } : {}),
  }
}
