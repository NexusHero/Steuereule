import { extractTextFromImage, isSupported } from 'expo-text-extractor'
import type { TextRecognition } from './textRecognition'

export const textRecognition: TextRecognition = {
  isSupported,
  recognizeLines: (uri) => extractTextFromImage(uri),
}
