import type { NativePlatform } from '@steuereule/core'
import { pushDevicesControllerRegister, pushDevicesControllerUnregister } from '@steuereule/api-client'

const JSON_HEADERS = { 'content-type': 'application/json' }

/**
 * Push devices of the account (ADR-0122 rule 11, #666). The token is the NATIVE device token (APNs on iOS, FCM
 * on Android), not an Expo push token: the API sends to Apple and Google directly.
 *
 * Two calls of the generated client; its request bodies are not typed in the OpenAPI document, so they go in as JSON.
 */
export async function registerPushDevice(token: string, platform: NativePlatform): Promise<void> {
  await pushDevicesControllerRegister({ headers: JSON_HEADERS, body: JSON.stringify({ token, platform }) })
}

export async function unregisterPushDevice(token: string): Promise<void> {
  await pushDevicesControllerUnregister({ headers: JSON_HEADERS, body: JSON.stringify({ token }) })
}

export type PermissionState = 'granted' | 'denied' | 'undetermined'

/** What the device offers for push; `unavailable` where there is no push (the web build, a simulator without APNs). */
export interface PushDeviceSystem {
  readonly platform: NativePlatform | null
  readonly getPermission: () => Promise<PermissionState>
  readonly requestPermission: () => Promise<PermissionState>
  /** The native device token, or null when the device cannot get one. */
  readonly getDeviceToken: () => Promise<string | null>
}

export type PushRegistration = 'registered' | 'denied' | 'unavailable'

export interface PushDeviceManager {
  /**
   * Registers this device for push. With `prompt: false` it only registers when the user already allowed
   * notifications (after a sign-in); with `prompt: true` it asks (the user just switched a push reminder on).
   */
  readonly register: (options: { readonly prompt: boolean }) => Promise<PushRegistration>
  /** Drops this device from the account (sign-out). Never throws: a failed drop must not keep the user signed in. */
  readonly unregister: () => Promise<void>
  /** The system rotated the device token: the new one replaces the old one on the server. */
  readonly replaceToken: (token: string) => Promise<void>
}

export interface PushDeviceApi {
  readonly register: (token: string, platform: NativePlatform) => Promise<void>
  readonly unregister: (token: string) => Promise<void>
}

const deviceApi: PushDeviceApi = { register: registerPushDevice, unregister: unregisterPushDevice }

export function createPushDeviceManager(system: PushDeviceSystem, api: PushDeviceApi = deviceApi): PushDeviceManager {
  let current: string | null = null

  async function send(token: string, platform: NativePlatform): Promise<void> {
    await api.register(token, platform)
    current = token
  }

  return {
    async register({ prompt }) {
      const { platform } = system
      if (platform === null) return 'unavailable'
      let permission = await system.getPermission()
      if (permission === 'undetermined' && prompt) permission = await system.requestPermission()
      if (permission !== 'granted') return prompt ? 'denied' : 'unavailable'
      const token = await system.getDeviceToken()
      if (token === null) return 'unavailable'
      if (token !== current) await send(token, platform)
      return 'registered'
    },
    async unregister() {
      const token = current
      if (token === null) return
      current = null
      try {
        await api.unregister(token)
      } catch {
        // The sign-out goes on; the server drops devices of a signed-out account on its side as well.
      }
    },
    async replaceToken(token) {
      const { platform } = system
      if (platform === null || token === current) return
      const previous = current
      await send(token, platform)
      if (previous !== null) await api.unregister(previous).catch(() => undefined)
    },
  }
}
