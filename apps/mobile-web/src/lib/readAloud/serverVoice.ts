import { getApiClientBaseUrl } from '@steuereule/api-client'
import { apiFetch } from '../../net/apiFetch'
import { deviceAudioOutput } from './audioOutput'

export { browserAudioOutput } from './browserAudioOutput'

/** Plays one piece of audio after the other on this device. */
export interface AudioOutput {
  /** Resolves when the piece was played to its end; rejects when the device could not play it. */
  play(audio: Blob): Promise<void>
  stop(): void
}

/** The owl's voice from the server (ADR-0115): one passage of text in, its audio out. */
export interface ServerVoice {
  passage(text: string, language: string, signal: AbortSignal): Promise<Blob>
  /** Called in the press itself, so the browser lets the audio that arrives later play. */
  output(): AudioOutput | null
}

/** The voice route of the API. A refusal (no voice, limit, provider down) rejects: the caller decides what reads instead. */
export const apiServerVoice: ServerVoice = {
  async passage(text, language, signal) {
    const response = await apiFetch(`${getApiClientBaseUrl()}/v1/eulen-modus/stimme`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language: language.toLowerCase().startsWith('en') ? 'en' : 'de' }),
      signal,
    })
    if (!response.ok) throw new Error('the voice route refused the passage')
    return response.blob()
  },
  output: deviceAudioOutput,
}
