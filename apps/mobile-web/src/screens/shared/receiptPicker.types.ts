import type { ReactNode } from 'react'
import type { TextStyle } from 'react-native'

export const RECEIPT_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp'
/** Business receipts also take an E-Rechnung as XRechnung file (ADR-0101 §22). */
export const BUSINESS_RECEIPT_ACCEPT = `${RECEIPT_ACCEPT},application/xml,text/xml,.xml`

export interface ReceiptPickerButtonProps {
  readonly onFile: (file: File) => void
  readonly directory?: boolean
  readonly onFiles?: (files: File[]) => void
  /** Lets the user choose several files at once; `onFile` then runs once per file, in the order chosen. */
  readonly multiple?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly testID: string
  readonly children: ReactNode
  readonly variant?: 'primaer' | 'leise' | undefined
  /** Shown instead of the button where no file picker exists (a platform without one). */
  readonly unsupportedHint?: string | undefined
  readonly hintStyle?: TextStyle | undefined
  /** Web: defaults to `${testID}-input`. */
  readonly inputTestID?: string | undefined
  /** The file types the picker offers; PDFs and photos by default. */
  readonly accept?: string | undefined
}
