export interface Voice {
  readonly lang: string
}
export interface Utterance {
  lang: string
  voice: Voice | null
  addEventListener(type: 'end' | 'error', listener: () => void): void
}
export interface SpeechDevice {
  readonly synth: {
    speak(utterance: Utterance): void
    cancel(): void
    getVoices(): readonly Voice[]
    addEventListener?(type: 'voiceschanged', listener: () => void): void
    removeEventListener?(type: 'voiceschanged', listener: () => void): void
  }
  readonly utterance: (text: string) => Utterance
}

/** The browser's speech synthesis, or null where there is none (old browsers). */
export function browserSpeechDevice(): SpeechDevice | null {
  const scope = globalThis as unknown as { speechSynthesis?: SpeechDevice['synth']; SpeechSynthesisUtterance?: new (text: string) => Utterance }
  const { speechSynthesis: synth, SpeechSynthesisUtterance: Ctor } = scope
  if (!synth || !Ctor) return null
  return { synth, utterance: (text) => new Ctor(text) }
}

