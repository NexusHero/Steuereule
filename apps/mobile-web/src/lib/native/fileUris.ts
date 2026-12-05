/**
 * The device location of a file the native pickers handed over. The recognition of the operating system reads a
 * file by its URI, while the rest of the app passes the `File` around; the URI is remembered beside it, in
 * memory, for as long as the `File` lives (nothing is stored: ADR-0122 rule 10).
 */
const uris = new WeakMap<Blob, string>()

export function rememberFileUri(file: Blob, uri: string): void {
  uris.set(file, uri)
}

export function fileUriOf(file: Blob): string | null {
  return uris.get(file) ?? null
}
