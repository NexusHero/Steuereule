import { createPushDeviceManager } from './pushDevices'
import { pushDeviceSystem } from './pushSystem'

/** The one push device manager of the running app: sign-in registers, the profile switch prompts, sign-out drops. */
export const pushManager = createPushDeviceManager(pushDeviceSystem)
