/**
 * Text recognition by the operating system (ADR-0060 native slice, ADR-0122 rule 9): Apple Vision on iOS, ML Kit
 * on Android. The photo is read on the device and goes nowhere for this. The web reads with tesseract instead
 * (`documentOcr.ts`) and never asks here.
 */
export interface TextRecognition {
  readonly isSupported: boolean
  /** The lines of text found in the image at `uri`, top to bottom. */
  readonly recognizeLines: (uri: string) => Promise<readonly string[]>
}

export const textRecognition: TextRecognition = {
  isSupported: false,
  recognizeLines: async () => {
    throw new Error('Text recognition by the system exists only in the native app.')
  },
}
