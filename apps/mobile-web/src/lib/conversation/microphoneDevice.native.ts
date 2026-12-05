import type { Microphone } from './microphone'
import { createNativeMicrophone } from './nativeMicrophone'
import { speechRecorderDevice, wavFiles } from './speechRecorderDevice.native'

export const deviceMicrophone: Microphone = createNativeMicrophone(speechRecorderDevice, wavFiles)

/** Only where the device recognises speech on itself: the sound goes to our server for the words, to nobody else. */
export function canConverseHere(): boolean {
  return speechRecorderDevice.isAvailable()
}
