import type { SpeechDevice, Utterance, Voice } from './browserSpeechDevice'

/** The system's text to speech (expo-speech) as far as reading an answer aloud needs it. */
export interface SystemSpeech {
  readonly speak: (
    text: string,
    options: { readonly language?: string; readonly voice?: string; readonly onDone: () => void; readonly onStopped: () => void; readonly onError: () => void },
  ) => void
  readonly stop: () => unknown
  readonly voices: () => Promise<readonly { readonly identifier: string; readonly language: string }[]>
}

interface DeviceVoice extends Voice {
  readonly identifier: string
}

/**
 * The device's own voice in the app, behind the seam the web's speech synthesis fills (`SpeechDevice`): the voices
 * arrive asynchronously and announce themselves as the browser does (`voiceschanged`), a cancelled utterance ends
 * like a finished one, and a language with no voice offers no reading at all.
 */
export function createSystemSpeechDevice(speech: SystemSpeech): SpeechDevice {
  let voices: DeviceVoice[] = []
  const listeners = new Set<() => void>()
  void speech
    .voices()
    .then((found) => {
      voices = found.map((voice) => ({ lang: voice.language.replace('_', '-'), identifier: voice.identifier }))
      for (const listener of listeners) listener()
    })
    .catch(() => undefined)

  return {
    synth: {
      speak: (utterance) => (utterance as SystemUtterance).start(speech),
      cancel: () => void speech.stop(),
      getVoices: () => voices,
      addEventListener: (_type, listener) => void listeners.add(listener),
      removeEventListener: (_type, listener) => void listeners.delete(listener),
    },
    utterance: (text) => new SystemUtterance(text),
  }
}

class SystemUtterance implements Utterance {
  lang = ''
  voice: Voice | null = null
  private readonly ends: (() => void)[] = []
  private readonly errors: (() => void)[] = []

  constructor(private readonly text: string) {}

  addEventListener(type: 'end' | 'error', listener: () => void): void {
    ;(type === 'end' ? this.ends : this.errors).push(listener)
  }

  start(speech: SystemSpeech): void {
    const end = (): void => this.ends.forEach((listener) => listener())
    speech.speak(this.text, {
      ...(this.lang === '' ? {} : { language: this.lang }),
      ...(this.voice === null ? {} : { voice: (this.voice as DeviceVoice).identifier }),
      onDone: end,
      // A stopped utterance ends too, as in the browser: the caller only clears its state for the run that is current.
      onStopped: end,
      onError: () => this.errors.forEach((listener) => listener()),
    })
  }
}
