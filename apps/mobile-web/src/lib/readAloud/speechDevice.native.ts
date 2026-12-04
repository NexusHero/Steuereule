import * as Speech from 'expo-speech'
import { createSystemSpeechDevice } from './nativeSpeechDevice'
import type { SpeechDevice } from './browserSpeechDevice'

const device = createSystemSpeechDevice({
  speak: (text, options) => Speech.speak(text, options),
  stop: () => Speech.stop(),
  voices: () => Speech.getAvailableVoicesAsync(),
})

/** The system's text to speech: one adapter for the whole app, so its voices are asked for once. */
export function deviceSpeech(): SpeechDevice | null {
  return device
}
