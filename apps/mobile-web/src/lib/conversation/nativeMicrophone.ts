import type { Microphone } from './microphone'
import { samplesOfWav, wavFromSamples } from './wav'

/**
 * The speech recognition of the operating system used as a recorder (ADR-0115 on the device, ADR-0122 rule 9): it
 * measures the loudness and persists the audio of a session as a WAV file. Its text is not used: the utterance goes to
 * the same server transcription as on the web. Only on-device recognition is allowed, so no second party hears the
 * sound.
 */
export interface SpeechRecorderDevice {
  /** The device recognises speech on itself (no sound goes to the maker of the system). */
  readonly isAvailable: () => boolean
  readonly requestPermission: () => Promise<boolean>
  /** Starts a session that records. */
  readonly start: () => void
  /** Ends the session; its file is final with the next `onAudioEnd`. */
  readonly stop: () => void
  /** Ends the session and drops what it recorded. */
  readonly abort: () => void
  /** The volume the system measures (-2 to 10; below 0 is inaudible). */
  readonly onVolume: (listener: (value: number) => void) => () => void
  /** A session's file is final: its address, or null when nothing was recorded. */
  readonly onAudioEnd: (listener: (uri: string | null) => void) => () => void
  /** The system ended a session by itself (a silence timeout, an interruption). */
  readonly onEnd: (listener: () => void) => () => void
}

export interface WavFiles {
  readonly read: (uri: string) => Promise<ArrayBuffer>
  readonly remove: (uri: string) => void
  /** The WAV bytes as a blob the upload can send (React Native cannot build a blob from bytes, a file it can fetch). */
  readonly blobOf: (wav: ArrayBuffer) => Promise<Blob>
}

/** How long the recording of a finished session may take to arrive. */
const FILE_TIMEOUT_MS = 5_000

/**
 * The volume of the system as the loudness (RMS, 0 to 1) the voice activity measures. The system calls everything
 * below 0 inaudible; from there speech grows from the threshold of the activity detector (0.02) up.
 */
export function levelOfVolume(value: number): number {
  if (!(value > 0)) return 0
  return Math.min(1, 0.02 + value * 0.03)
}

export function createNativeMicrophone(device: SpeechRecorderDevice, files: WavFiles, timeoutMs = FILE_TIMEOUT_MS): Microphone {
  return {
    async open(onLevel) {
      if (!device.isAvailable()) throw new Error('no speech recognition on the device')
      if (!(await device.requestPermission())) throw new Error('the microphone was refused')

      let running = false
      let closed = false
      /** Files of sessions that were thrown away: their `audioend` is not the one a `take` waits for. */
      let stale = 0
      const waiting: ((uri: string | null) => void)[] = []

      const begin = (): void => {
        running = true
        device.start()
      }
      const offVolume = device.onVolume((value) => onLevel(levelOfVolume(value)))
      const offAudioEnd = device.onAudioEnd((uri) => {
        if (stale > 0) {
          stale -= 1
          if (uri !== null) files.remove(uri)
          return
        }
        const taker = waiting.shift()
        if (taker) taker(uri)
        else if (uri !== null) files.remove(uri)
      })
      // A recognition that ends on its own (Android after a silence) is started again: the microphone stays open.
      const offEnd = device.onEnd(() => {
        if (running && !closed) begin()
      })
      begin()

      return {
        async take(lastMs) {
          const finished = new Promise<string | null>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('the recording did not finish')), timeoutMs)
            waiting.push((uri) => {
              clearTimeout(timer)
              resolve(uri)
            })
          })
          running = false
          device.stop()
          let uri: string | null
          try {
            uri = await finished
          } catch (error) {
            // The file may still arrive: it belongs to no one then. The microphone goes on.
            stale += 1
            if (!closed) begin()
            throw error
          }
          if (!closed) begin()
          if (uri === null) throw new Error('nothing was recorded')
          try {
            const recorded = samplesOfWav(await files.read(uri))
            if (recorded === null) throw new Error('the recording is not a WAV file')
            const wanted = Math.round((lastMs / 1000) * recorded.sampleRate)
            const last = recorded.samples.subarray(Math.max(0, recorded.samples.length - wanted))
            return await files.blobOf(wavFromSamples(last, recorded.sampleRate))
          } finally {
            files.remove(uri)
          }
        },
        restart() {
          if (closed) return
          running = false
          stale += 1
          device.abort()
          begin()
        },
        close() {
          closed = true
          running = false
          offVolume()
          offEnd()
          // The session that is still open ends with an `audioend` nobody waits for: it is removed there.
          device.abort()
          setTimeout(offAudioEnd, timeoutMs)
        },
      }
    },
  }
}
