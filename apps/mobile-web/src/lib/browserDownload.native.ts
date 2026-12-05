import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'

/**
 * Hands a blob to the user as a file (ADR-0122 rule 9): the native counterpart of the browser download. The file
 * goes to the app's cache for the moment the share sheet needs it, and is deleted again afterwards: the app keeps
 * no copy (the data export, a printout, a calendar entry). The user saves it from the share sheet, or not.
 */
export async function triggerBrowserDownload(blob: Blob, filename: string): Promise<void> {
  const file = new File(Paths.cache, filename)
  try {
    if (file.exists) file.delete()
    file.create()
    file.write(new Uint8Array(await new Response(blob).arrayBuffer()))
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, blob.type ? { mimeType: blob.type } : {})
  } catch {
    // A share the user cancelled, or a device without a share sheet: nothing to report, nothing left behind.
  } finally {
    if (file.exists) file.delete()
  }
}
