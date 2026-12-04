import { browserSpeechDevice, type SpeechDevice } from './browserSpeechDevice'

/** The device's own voice: the browser's speech synthesis here, the system's text to speech in the app (`speechDevice.native.ts`). */
export function deviceSpeech(): SpeechDevice | null {
  return browserSpeechDevice()
}
