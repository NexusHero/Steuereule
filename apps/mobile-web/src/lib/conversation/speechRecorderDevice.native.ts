import { File, Paths } from 'expo-file-system'
import {
  AVAudioSessionCategory,
  AVAudioSessionCategoryOptions,
  AVAudioSessionMode,
  ExpoSpeechRecognitionModule,
} from 'expo-speech-recognition'
import { apiFetch } from '../../net/apiFetch'
import { GERMAN, intlLocale } from '../../i18n/localeFormat'
import type { SpeechRecorderDevice, WavFiles } from './nativeMicrophone'

const WAV_RATE = 16_000
const VOLUME_STEP_MS = 50

/**
 * The system's speech recognition as the recorder of a spoken conversation: on the device only, German like the
 * dictation, recording its session to a WAV file. The play-and-record session lets the owl's voice play while the
 * microphone stays open; voice processing keeps that voice out of the recording.
 */
export const speechRecorderDevice: SpeechRecorderDevice = {
  isAvailable: () => ExpoSpeechRecognitionModule.isRecognitionAvailable() && ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(),
  requestPermission: async () => (await ExpoSpeechRecognitionModule.requestPermissionsAsync()).granted,
  start: () =>
    ExpoSpeechRecognitionModule.start({
      lang: intlLocale(GERMAN),
      interimResults: false,
      continuous: true,
      requiresOnDeviceRecognition: true,
      volumeChangeEventOptions: { enabled: true, intervalMillis: VOLUME_STEP_MS },
      recordingOptions: { persist: true, outputSampleRate: WAV_RATE, outputEncoding: 'pcmFormatInt16' },
      iosCategory: {
        category: AVAudioSessionCategory.playAndRecord,
        categoryOptions: [AVAudioSessionCategoryOptions.defaultToSpeaker, AVAudioSessionCategoryOptions.allowBluetooth],
        mode: AVAudioSessionMode.default,
      },
      iosVoiceProcessingEnabled: true,
    }),
  stop: () => ExpoSpeechRecognitionModule.stop(),
  abort: () => ExpoSpeechRecognitionModule.abort(),
  onVolume: (listener) => {
    const subscription = ExpoSpeechRecognitionModule.addListener('volumechange', (event) => listener(event.value))
    return () => subscription.remove()
  },
  onAudioEnd: (listener) => {
    const subscription = ExpoSpeechRecognitionModule.addListener('audioend', (event) => listener(event.uri))
    return () => subscription.remove()
  },
  onEnd: (listener) => {
    const subscription = ExpoSpeechRecognitionModule.addListener('end', () => listener())
    return () => subscription.remove()
  },
}

/** WAV files in the app's cache; every one is removed again once it was read (ADR-0122 rule 10). */
export const wavFiles: WavFiles = {
  read: async (uri) => (await apiFetch(uri)).arrayBuffer(),
  remove: (uri) => {
    try {
      const file = new File(uri)
      if (file.exists) file.delete()
    } catch {
      // A file the system already took away.
    }
  },
  blobOf: async (wav) => {
    const file = new File(Paths.cache, `aeusserung-${Date.now()}.wav`)
    try {
      file.create()
      file.write(new Uint8Array(wav))
      return await (await apiFetch(file.uri)).blob()
    } finally {
      if (file.exists) file.delete()
    }
  },
}
