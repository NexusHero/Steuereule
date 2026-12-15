const MAX_BYTES = 128 * 1024 * 1024

/** Bound the decoded response as it arrives, even with no length header or a compressed transfer. */
export async function readBounded(response, limit = MAX_BYTES) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_BYTES) throw new RangeError('Bad download limit')
  if (!response.body) throw new Error('Empty download')
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body.cancel()
    throw new RangeError('Download too large')
  }
  let size = 0
  const chunks = []
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > limit) throw new RangeError('Download too large')
    if (chunk.byteLength) chunks.push(chunk)
  }
  if (!size) throw new Error('Empty download')
  return Buffer.concat(chunks, size)
}
