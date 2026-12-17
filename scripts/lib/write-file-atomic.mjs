import { createHash, randomUUID } from 'node:crypto'
import { closeSync, fchmodSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync, writeSync } from 'node:fs'
import path from 'node:path'

const MAX_BYTES = 128 * 1024 * 1024

/** Publish only well-formed UTF-8 data from a format-specific serializer. */
export function writeFileAtomic(file, text) {
  if (typeof text !== 'string' || text.length > MAX_BYTES || text.includes('\0') || !text.isWellFormed()) {
    throw new TypeError('Expected well-formed text without NUL characters')
  }
  const length = Buffer.byteLength(text, 'utf8')
  if (length > MAX_BYTES) throw new RangeError('Output too large')
  const bytes = new Uint8Array(length)
  const { read, written } = new TextEncoder().encodeInto(text, bytes)
  if (read !== text.length || written !== length) throw new Error('Incomplete UTF-8 encoding')
  publish(file, bytes)
}

/** Snapshot the caller’s view immediately, including its offset and length. Only the immutable PDF can be published. */
export async function writePinnedPdf(file, source, expectedSha256) {
  if (!(source instanceof Uint8Array) || source.byteLength > MAX_BYTES) throw new TypeError('Expected bounded PDF bytes')
  const form = new Blob([source], { type: 'application/pdf' })
  const head = await form.slice(0, 8).text()
  const tail = await form.slice(-1024).text()
  if (!/^%PDF-[12]\.\d$/.test(head) || !tail.trimEnd().endsWith('%%EOF')) throw new Error('Invalid PDF document')
  const digest = createHash('sha256')
  for await (const chunk of form.stream()) digest.update(chunk)
  const hash = digest.digest('hex')
  if (hash !== expectedSha256) throw new Error('PDF does not match the pinned SHA-256')
  publish(file, new Uint8Array(await form.arrayBuffer()))
}

function publish(file, bytes) {
  mkdirSync(path.dirname(file), { recursive: true })
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`)
  // Do not clean up a name we failed to create. Write only to our open file.
  const fd = openSync(temp, 'wx', 0o600)
  try {
    try {
      // Keep the staging file private until all validated bytes reach the descriptor.
      let offset = 0
      while (offset < bytes.byteLength) {
        const written = writeSync(fd, bytes, offset, bytes.byteLength - offset)
        if (!written) throw new Error('Incomplete file write')
        offset += written
      }
      fchmodSync(fd, 0o644 & ~process.umask())
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temp, file)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}
