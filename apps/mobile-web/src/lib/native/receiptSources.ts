/**
 * Where a receipt can come from on the device (ADR-0122, #665): the camera, the photo library, the files app.
 * The native app picks with the system's own pickers; the web build never asks here (hidden file input).
 */
export interface PickedFile {
  readonly uri: string
  readonly name: string
  readonly mimeType: string | undefined
}

export type PickResult =
  | { readonly status: 'picked'; readonly files: readonly PickedFile[] }
  | { readonly status: 'cancelled' }
  /** The user refused the permission the source needs. */
  | { readonly status: 'denied' }

export interface ReceiptSources {
  readonly camera: () => Promise<PickResult>
  readonly library: (multiple: boolean) => Promise<PickResult>
  readonly document: (mimeTypes: readonly string[], multiple: boolean) => Promise<PickResult>
}

export const receiptSources: ReceiptSources = {
  camera: async () => ({ status: 'cancelled' }),
  library: async () => ({ status: 'cancelled' }),
  document: async () => ({ status: 'cancelled' }),
}
