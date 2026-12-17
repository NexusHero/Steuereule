import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { gunzipSync } from 'node:zlib'
import { readBounded } from '../../../scripts/lib/read-bounded.mjs'
import { writeFileAtomic } from './lib/write-file-atomic.js'

export interface FetchGeoIpDatabaseOptions {
  sourceUrl: string
  expectedSha256: string
  licence: string
  outputCsvPath: string
  now?: () => Date
}

async function download(sourceUrl: string): Promise<Buffer> {
  const response = await fetch(sourceUrl, { redirect: 'error' })
  if (!response.ok) {
    throw new Error(`fetch-geoip-database: ${sourceUrl} responded ${response.status} ${response.statusText}`)
  }
  return readBounded(response)
}

// A truncated response from the data host can interrupt an otherwise reproducible build.
// Retry once, before checksum verification. Never retry a checksum or HTTP failure.
async function downloadComplete(sourceUrl: string): Promise<Buffer> {
  try {
    return await download(sourceUrl)
  } catch (error) {
    const cause = error instanceof TypeError ? error.cause : null
    if (!cause || typeof cause !== 'object' || !('code' in cause) || cause.code !== 'UND_ERR_RES_CONTENT_LENGTH_MISMATCH') throw error
    return download(sourceUrl)
  }
}

// Keep only the DB-IP country format, even after a deliberate checksum update.
function validatedCsv(bytes: Buffer): string {
  const csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const rows: string[] = []
  for (const line of csv.split(/\r?\n/)) {
    if (!line) continue
    const [start, end, code, extra] = line.split(',')
    const family = start && isIP(start)
    if (!start || !end || !family || isIP(end) !== family || start.includes('%') || end.includes('%') ||
        !code || !/^[A-Z]{2}$/.test(code) || extra !== undefined) {
      throw new Error(`Invalid GeoIP CSV row ${rows.length + 1}`)
    }
    rows.push([start, end, code].join(','))
  }
  if (!rows.length) throw new Error('Empty GeoIP CSV')
  return rows.join('\n') + '\n'
}

function validatedStreetExtract(bytes: Buffer): string {
  const csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const newline = csv.indexOf('\n')
  const header = csv.slice(0, newline).trim().split(',').map(col => col.replaceAll('"', ''))
  if (newline < 0 || !['Name', 'PostalCode', 'Locality', 'RegionalKey'].every(col => header.includes(col)) ||
      csv.includes('\0') || !/,["]?\d{5}["]?,/.test(csv)) {
    throw new Error('Invalid OpenPLZ street CSV')
  }
  return csv
}

export function fetchGeoIpDatabase(options: FetchGeoIpDatabaseOptions): Promise<void> {
  return fetchPinnedCsv(options, 'geoip')
}

export async function fetchPinnedCsv(options: FetchGeoIpDatabaseOptions, format: 'geoip' | 'openplz'): Promise<void> {
  const { sourceUrl, expectedSha256, licence, outputCsvPath, now = () => new Date() } = options
  // The operator names the source; it is asked only over https, so the pinned checksum is checked
  // against what that host sent (CodeQL #137).
  const source = URL.canParse(sourceUrl) ? new URL(sourceUrl) : null
  if (source?.protocol !== 'https:' || source.username || source.password) {
    throw new Error('fetch-geoip-database: GEOIP_SOURCE_URL must be an https URL without credentials')
  }

  const downloaded = await downloadComplete(sourceUrl)
  const actualSha256 = createHash('sha256').update(downloaded).digest('hex')
  if (actualSha256 !== expectedSha256) {
    throw new Error(
      `fetch-geoip-database: checksum mismatch for ${sourceUrl} — expected ${expectedSha256}, got ${actualSha256}. ` +
        'Refusing to write an unpinned database (ADR-0024).',
    )
  }

  const isGzip = downloaded.length > 2 && downloaded[0] === 0x1f && downloaded[1] === 0x8b
  const bytes = isGzip ? gunzipSync(downloaded, { maxOutputLength: 128 * 1024 * 1024 }) : downloaded
  const csv = format === 'openplz' ? validatedStreetExtract(bytes) : validatedCsv(bytes)

  // Only verified bytes are written, each file in one step.
  writeFileAtomic(outputCsvPath, csv)
  writeFileAtomic(
    `${outputCsvPath}.manifest.json`,
    JSON.stringify(
      { source: sourceUrl, licence, sha256: expectedSha256, fetchedAt: now().toISOString() },
      null,
      2,
    ),
  )
}

async function main(): Promise<void> {
  const sourceUrl = process.env.GEOIP_SOURCE_URL
  const expectedSha256 = process.env.GEOIP_SOURCE_SHA256
  const outputCsvPath = process.env.GEOIP_DATABASE_PATH

  if (!sourceUrl || !expectedSha256 || !outputCsvPath) {
    throw new Error(
      'fetch-geoip-database: GEOIP_SOURCE_URL, GEOIP_SOURCE_SHA256 and GEOIP_DATABASE_PATH must all be set — ' +
        'see this file\'s header comment for why there is no default to fall back to.',
    )
  }

  await fetchGeoIpDatabase({
    sourceUrl,
    expectedSha256,
    licence: process.env.GEOIP_SOURCE_LICENCE ?? 'CC BY 4.0',
    outputCsvPath,
  })
}

if (process.argv[1]?.endsWith('fetch-geoip-database.ts')) {
  await main()
}
