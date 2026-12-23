import type { AudioOutput } from './audioOutput.types'

/** The player of the app (expo-audio) as far as one piece of audio needs it. */
export interface PlayerDevice {
  readonly replace: (uri: string) => void
  readonly play: () => void
  readonly pause: () => void
  /** `finished` once the piece played to its end. Returns the way to stop listening. */
  readonly onStatus: (listener: (status: { readonly finished: boolean }) => void) => () => void
}

export interface TempAudioFiles {
  /** Keeps the audio as a file the player can open; `remove` deletes it again. */
  readonly keep: (audio: Blob) => Promise<{ readonly uri: string; readonly remove: () => void }>
}

/**
 * The owl's voice on the device (ADR-0115): each passage is kept as a file in the app's cache for as long as it
 * plays, then deleted. One player for the whole conversation; `stop` ends the piece for its caller too, so nobody
 * waits for an end that never comes.
 */
export function createNativeAudioOutput(makePlayer: () => PlayerDevice, files: TempAudioFiles): AudioOutput {
  const player = makePlayer()
  let settle: ((error?: Error) => void) | null = null
  let off: (() => void) | null = null
  return {
    async play(audio) {
      const kept = await files.keep(audio)
      return new Promise<void>((resolve, reject) => {
        let over = false
        const end = (error?: Error): void => {
          if (over) return
          over = true
          settle = null
          off?.()
          off = null
          kept.remove()
          if (error) reject(error)
          else resolve()
        }
        settle = end
        off = player.onStatus((status) => status.finished && end())
        try {
          player.replace(kept.uri)
          player.play()
        } catch {
          end(new Error('audio playback failed'))
        }
      })
    },
    stop() {
      player.pause()
      settle?.()
    },
  }
}
