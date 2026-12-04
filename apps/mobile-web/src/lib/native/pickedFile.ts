import { apiFetch } from '../../net/apiFetch'
import { rememberFileUri } from './fileUris'
import type { PickedFile } from './receiptSources'

const FALLBACK_TYPE_BY_EXTENSION: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  xml: 'application/xml',
}

/** The type of a picked file: what the picker said, else what the extension says. */
export function mimeTypeOfPicked(file: PickedFile): string {
  if (file.mimeType !== undefined && file.mimeType !== '') return file.mimeType
  const extension = file.name.split('.').at(-1)?.toLowerCase() ?? ''
  return FALLBACK_TYPE_BY_EXTENSION[extension] ?? 'application/octet-stream'
}

export interface FileReader {
  readonly readBlob: (uri: string) => Promise<Blob>
}

/** Reads a local file URI as a blob; `apiFetch` is the app's one door to `fetch`, a local `file://` URI passes through. */
const localReader: FileReader = {
  readBlob: async (uri) => (await apiFetch(uri)).blob(),
}

/**
 * The `File` the rest of the app works with (the same one a browser's file input hands over), so the upload,
 * the OCR and the parsers take a photo or a PDF from the device exactly as they take one from the web.
 */
export async function pickedFileToFile(picked: PickedFile, reader: FileReader = localReader): Promise<File> {
  const blob = await reader.readBlob(picked.uri)
  const file = new File([blob], picked.name, { type: mimeTypeOfPicked(picked) })
  rememberFileUri(file, picked.uri)
  // React Native's FormData uploads a part that carries a `uri` straight from disk (the multipart upload is the
  // same code as on the web); the blob alone would be sent through the bridge as a string.
  Object.defineProperty(file, 'uri', { value: picked.uri, enumerable: true })
  return file
}
