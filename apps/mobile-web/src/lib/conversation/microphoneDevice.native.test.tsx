// The microphone of the spoken conversation on a device: where it is offered, and what it is made of.
import { describe, expect, it, vi } from 'vitest'

const device = vi.hoisted(() => ({ available: true }))
vi.mock('./speechRecorderDevice.native', () => ({
  speechRecorderDevice: { isAvailable: () => device.available },
  wavFiles: {},
}))
vi.mock('./nativeMicrophone', () => ({ createNativeMicrophone: (recorder: unknown, files: unknown) => ({ recorder, files }) }))

import { canConverseHere, deviceMicrophone } from './microphoneDevice.native'

describe('microphoneDevice (native)', () => {
  it('is built from the speech recorder and the WAV files of the device', () => {
    expect(deviceMicrophone).toMatchObject({ recorder: { isAvailable: expect.any(Function) }, files: {} })
  })

  it('offers the conversation only where the recognition runs on the device', () => {
    expect(canConverseHere()).toBe(true)
    device.available = false
    expect(canConverseHere()).toBe(false)
  })
})
