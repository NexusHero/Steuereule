import { apiFetch } from '../../net/apiFetch'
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
  return new File([blob], picked.name, { type: mimeTypeOfPicked(picked) })
}
