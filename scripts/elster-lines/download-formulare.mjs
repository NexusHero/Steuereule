#!/usr/bin/env node
// Fetches the BMF letters the ELSTER fill-in help is read from (ADR-0101 §16) into a local cache
// outside git and checks each against the SHA-256 pinned in sources.mjs. The letters stay out of the
// repo: they run to 40 pages each, and only the extracted lines are needed.
//
//   node scripts/elster-lines/download-formulare.mjs [--out <dir>]
//
// A letter the BMF has taken down is fetched from the Internet Archive capture of the same address.
// Only the BMF and the archive are asked, and a letter lands in the cache only once its bytes match the
// pinned SHA-256 (CodeQL #135, #140). The cache is the user's (~/.cache/steuereule/formulare by default).
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { writePinnedPdf } from '../lib/write-file-atomic.mjs'
import { fetchAllowed, readBounded, userCacheDir } from '../lib/download.mjs'
import { SOURCES } from './sources.mjs'

const UA = 'Mozilla/5.0 (compatible; steuereule-formulare/1.0)'
const BMF_HOSTS = ['www.bundesfinanzministerium.de']
const ARCHIVE_HOSTS = ['web.archive.org']
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
/** The cache of the BMF letters and the ELSTER help pages, a directory of this user. */
export const defaultCacheDir = () => userCacheDir('formulare')

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
const isPdf = (buf) => buf.subarray(0, 4).toString('latin1') === '%PDF'

async function fetchPdf(url, hosts) {
  const res = await fetchAllowed(url, { hosts, init: { headers: { 'user-agent': UA } } }).catch(() => null)
  if (!res) return null
  const buf = await readBounded(res)
  return isPdf(buf) ? buf : null
}

/**
 * The capture address of a CDX row, or null. The row comes from the network, so the address is built only
 * from a 14-digit timestamp and an original that is the letter's own address.
 */
export function captureUrl(row, letterUrl) {
  const [timestamp, original, mimetype, status] = row.split(' ')
  if (mimetype !== 'application/pdf' || status !== '200') return null
  if (!/^\d{14}$/.test(timestamp ?? '') || !original?.startsWith(letterUrl)) return null
  return `https://web.archive.org/web/${timestamp}id_/${original}`
}

// The archive keys captures by the full address including the BMF's `?__blob=...&v=n` suffix, and
// some captures of the bare address are HTML error pages; only a captured PDF counts.
async function archivedPdfUrl(url) {
  const cdx = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(url)}&matchType=prefix&fl=timestamp,original,mimetype,statuscode&limit=50`
  const res = await fetchAllowed(cdx, { hosts: ARCHIVE_HOSTS, init: { headers: { 'user-agent': UA } } }).catch(() => null)
  if (!res) return null
  for (const row of (await res.text()).split('\n')) {
    const capture = captureUrl(row, url)
    if (capture) return capture
  }
  return null
}

/** Returns the local path of every source PDF, downloading BMF letters that are not cached yet. */
export async function ensureSources(cacheDir = defaultCacheDir()) {
  const out = []
  for (const [form, years] of Object.entries(SOURCES)) {
    for (const [year, source] of Object.entries(years)) {
      if (source.kind === 'repo') {
        out.push({ form, year: Number(year), file: path.join(ROOT, source.file), source, servedBy: 'repo' })
        continue
      }
      const file = path.join(cacheDir, form, `${year}.pdf`)
      let buf = await readFile(file).catch(() => null)
      let servedBy = 'cache'
      if (!buf) {
        buf = await fetchPdf(`${source.url}?__blob=publicationFile`, BMF_HOSTS)
        servedBy = source.url
        if (!buf) {
          const capture = await archivedPdfUrl(source.url)
          buf = capture ? await fetchPdf(capture, ARCHIVE_HOSTS) : null
          servedBy = capture
        }
        if (!buf) throw new Error(`${form} ${year}: no PDF at ${source.url} nor in the archive`)
      }
      const hash = sha256(buf)
      if (hash !== source.sha256) {
        throw new Error(`${form} ${year}: SHA-256 ${hash} differs from the pinned ${source.sha256}; review the new PDF before re-pinning`)
      }
      // Only pinned bytes are cached.
      if (servedBy !== 'cache') await writePinnedPdf(file, buf, source.sha256)
      out.push({ form, year: Number(year), file, source, servedBy })
    }
  }
  return out
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const i = process.argv.indexOf('--out')
  for (const s of await ensureSources(i === -1 ? defaultCacheDir() : process.argv[i + 1])) {
    console.log(`[formulare] ${s.form} ${s.year}: ${s.servedBy} -> ${s.file}`)
  }
}
