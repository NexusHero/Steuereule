import type { Recording } from './recorder'
import type { DictationSupport } from './support'

/** Everything the mic button needs, behind one seam so the UI can be tested without a browser GPU. */
export interface DictationEngine {
  support(): Promise<DictationSupport>
  isModelCached(): Promise<boolean>
  downloadModel(onProgress: (loaded: number, total: number) => void): Promise<void>
  record(): Promise<Recording>
  transcribe(audio: Float32Array): Promise<string>
  deleteModel(): Promise<void>
}
