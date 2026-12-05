import { ExpoSpeechRecognitionModule, type ExpoSpeechRecognitionResultEvent } from 'expo-speech-recognition'
import { GERMAN, intlLocale } from '../../i18n/localeFormat'
import type { DictationEngine } from './engineTypes'
import type { Recording } from './recorder'
import { createTranscriptCollector } from './transcriptCollector'

export type { DictationEngine }

/** The dictation is German, as the web model's is (ADR-0061); the locale name comes from the one formatter module. */
const LANGUAGE = intlLocale(GERMAN)
const NO_AUDIO = new Float32Array(0)

/**
 * Dictation by the system's speech recognition (ADR-0061 native slice, ADR-0122 rule 9). There is no model to
 * fetch and no audio in memory: the recognition runs through the same engine seam, so the mic button, the consent
 * and the transcript-into-the-input behaviour are the ones of the web. `record` opens the recognition, `stop`
 * ends it and `transcribe` hands back what was recognised (the "audio" in between is empty by design).
 *
 * Only on-device recognition is offered: the web promise is that the sound never leaves the device, so a device
 * that can only recognise on a server of its maker gets no mic button instead of a quiet exception.
 */
let lastTranscript = ''

export const deviceDictationEngine: DictationEngine = {
  support: async () => {
    const available = ExpoSpeechRecognitionModule.isRecognitionAvailable()
    const onDevice = available && ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()
    return onDevice ? { supported: true } : { supported: false, reason: 'no-microphone' }
  },
  // Nothing to download: the model belongs to the operating system.
  isModelCached: async () => true,
  downloadModel: async () => undefined,
  deleteModel: async () => undefined,
  record: async (): Promise<Recording> => {
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
    if (!permission.granted) throw new Error('Speech recognition or microphone permission was refused.')
    const collector = createTranscriptCollector()
    let ended: () => void = () => undefined
    const endedPromise = new Promise<void>((resolve) => (ended = resolve))
    const resultListener = ExpoSpeechRecognitionModule.addListener('result', (event: ExpoSpeechRecognitionResultEvent) => {
      collector.add(event.results.map((result) => ({ transcript: result.transcript, isFinal: event.isFinal })))
    })
    const endListener = ExpoSpeechRecognitionModule.addListener('end', () => ended())
    const errorListener = ExpoSpeechRecognitionModule.addListener('error', () => ended())
    const release = () => {
      resultListener.remove()
      endListener.remove()
      errorListener.remove()
    }
    ExpoSpeechRecognitionModule.start({ lang: LANGUAGE, interimResults: true, continuous: true, requiresOnDeviceRecognition: true })
    return {
      stop: async () => {
        ExpoSpeechRecognitionModule.stop()
        await endedPromise
        release()
        lastTranscript = collector.text()
        return NO_AUDIO
      },
      cancel: () => {
        ExpoSpeechRecognitionModule.abort()
        release()
      },
    }
  },
  transcribe: async () => {
    const text = lastTranscript
    lastTranscript = ''
    return text
  },
}
