import { parseGoogleServiceAccount } from '../common/google-service-account.js'
import { ApnsPushTransport } from './apns-push-transport.js'
import { FcmPushTransport } from './fcm-push-transport.js'
import type { PushTransports } from './push-transport.js'

const set = (value: string | undefined): string | undefined => (value !== undefined && value.trim() !== '' ? value.trim() : undefined)

/**
 * The real transports, each on only when all its values are set (ADR-0122 rule 11); without them the platform is not
 * served and the push channel is not offered at all. A multi-line .p8 key may carry its line breaks as `\n`.
 *
 *  - iOS: APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY, APPLE_BUNDLE_ID (APNS_SANDBOX=true for development builds)
 *  - Android: FCM_PROJECT_ID, FCM_SERVICE_ACCOUNT_JSON
 */
export function resolvePushTransports(env: NodeJS.ProcessEnv = process.env): PushTransports {
  const keyId = set(env.APNS_KEY_ID)
  const teamId = set(env.APNS_TEAM_ID)
  const privateKey = set(env.APNS_PRIVATE_KEY)?.replace(/\\n/g, '\n')
  const bundleId = set(env.APPLE_BUNDLE_ID)
  const projectId = set(env.FCM_PROJECT_ID)
  const account = parseGoogleServiceAccount(env.FCM_SERVICE_ACCOUNT_JSON)
  return {
    ...(keyId && teamId && privateKey && bundleId ? { ios: new ApnsPushTransport({ keyId, teamId, privateKey, bundleId, sandbox: env.APNS_SANDBOX === 'true' }) } : {}),
    ...(projectId && account ? { android: new FcmPushTransport(projectId, account) } : {}),
  }
}
