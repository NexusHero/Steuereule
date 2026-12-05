import { browserAudioOutput } from './browserAudioOutput'
import type { AudioOutput } from './serverVoice'

/** The audio output of the device: the page's audio element here, the app's own player in the app (`audioOutput.native.ts`). */
export function deviceAudioOutput(): AudioOutput | null {
  return browserAudioOutput()
}
