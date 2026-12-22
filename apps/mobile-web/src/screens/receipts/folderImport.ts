import { fileDigest } from '../../lib/fileDigest'
import { PRODUCT_LIMITS } from '@steuereule/core'
import { detectDocumentMimeType } from '../../lib/documentOcrCore'

export const states = ['open', 'recognized', 'duplicate', 'excluded', 'failed'] as const
export type FolderStatus = typeof states[number]
type Stored = { id: string; fields: number; year?:number | null | undefined }
export type FolderEntry = { file: File; key: string; state: FolderStatus; id?: string; fields: number; issue?: string; year?:number | null | undefined }

export async function contentKey(file: File) {
  const bytes = typeof file.arrayBuffer === 'function' ? await file.arrayBuffer() : await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => resolve(reader.result as ArrayBuffer), { once: true })
    reader.addEventListener('error', reject, { once: true })
    reader.readAsArrayBuffer(file)
  })
  const digest = await fileDigest(bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function inspectFolder(files: File[], prior?: (key: string) => Stored | undefined) {
  const seen = new Set<string>()
  const entries: FolderEntry[] = []
  for (const file of files) {
    const entry: FolderEntry = { file, key: '', state: 'excluded', fields: 0 }
    entries.push(entry)
    if (file.size > PRODUCT_LIMITS.receiptFileBytes || !detectDocumentMimeType(new Uint8Array(0), file.type, file.name)) continue
    try {
      // The server also checks identity on retries, even if browser storage was cleared.
      entry.key = await contentKey(file)
      const found = prior?.(entry.key)
      if (seen.has(entry.key)) entry.state = 'duplicate'
      else if (found) Object.assign(entry, found, { state: 'recognized' })
      else entry.state = 'open'
      seen.add(entry.key)
    } catch { entry.state = 'failed' }
  }
  return entries
}

export function folderSummary(entries: FolderEntry[]) {
  const totals = { open: 0, recognized: 0, duplicate: 0, excluded: 0, failed: 0, fields: 0 }
  for (const row of entries) {
    totals[row.state]++
    totals.fields += row.fields
  }
  return totals
}

export async function runFolder(entries: FolderEntry[], read: (file: File) => Promise<Stored>, publish: (entry: FolderEntry) => void, stopped: () => boolean) {
  for (const row of entries) {
    if (stopped()) break
    if (row.state !== 'open' && row.state !== 'failed') continue
    try {
      const result = await read(row.file)
      Object.assign(row, result, { state: 'recognized' })
      delete row.issue
    } catch (error) {
      row.state = 'failed'
      if (error instanceof FolderReadError) row.issue = error.message
    }
    publish(row)
  }
}

export class FolderReadError extends Error {}
