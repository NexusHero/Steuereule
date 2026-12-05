import type { DictationEngine } from './engineTypes'
import { deleteDictationModel, ensureDictationModel, isDictationModelCached } from './modelStore'
import { startRecording } from './recorder'
import { detectDictationSupport } from './support'
import { disposeTranscriber, transcribe } from './transcriber'

export type { DictationEngine } from './engineTypes'

export const browserDictationEngine: DictationEngine = {
  support: () => detectDictationSupport(),
  isModelCached: () => isDictationModelCached(),
  downloadModel: (onProgress) => ensureDictationModel(onProgress),
  record: () => startRecording(),
  transcribe: (audio) => transcribe(audio),
  deleteModel: async () => {
    disposeTranscriber()
    await deleteDictationModel()
  },
}

/** The dictation the running app uses: the browser's model on the web, the system's speech recognition in the native app (`engine.native.ts`). */
export const deviceDictationEngine: DictationEngine = browserDictationEngine
