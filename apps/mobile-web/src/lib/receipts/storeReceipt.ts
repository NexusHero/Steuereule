import { uploadReceiptFile, type CreateReceiptDtoKind } from '@steuereule/api-client'
import { UnreadableReceiptFile, thrownUploadError, uploadFailureError } from '../../net/uploadFailure'

export type StoreReceiptResult = { readonly ok: true; readonly id: string } | { readonly ok: false; readonly error: unknown }

/**
 * Stores the original encrypted in the Belege inbox (ADR-0097 §4). A failure carries the error to classify
 * with `net/apiFailure` (WEB-10: 413, 429 and an account requirement are not "check the connection").
 */
export async function storeReceipt(file: File, kind: CreateReceiptDtoKind, resume = false): Promise<StoreReceiptResult> {
  // A stale network-drive handle fails locally. A failed multipart fetch alone is
  // indistinguishable from an offline server, so check the selected file first.
  try {
    await file.slice(0, 1).arrayBuffer?.()
  } catch {
    return { ok: false, error: new UnreadableReceiptFile() }
  }
  try {
    const result = await uploadReceiptFile({ file, fileName: file.name.normalize('NFC'), kind, ...(resume ? { resume } : {}) })
    return result.ok ? { ok: true, id: result.data.id } : { ok: false, error: uploadFailureError(result) }
  } catch (thrown) {
    return { ok: false, error: thrownUploadError(thrown) }
  }
}
