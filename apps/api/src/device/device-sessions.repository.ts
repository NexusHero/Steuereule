export interface ActiveDevice {
  readonly id: string
  readonly userAgent: string | null
  readonly region: string | null
  readonly updatedAt: string
}

export const DEVICE_SESSIONS = Symbol('DEVICE_SESSIONS')
export interface DeviceSessions {
  list(userId: string, now: Date): Promise<ActiveDevice[]>
}
