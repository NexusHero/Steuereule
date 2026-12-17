// fetchGeoIpDatabase's own logic (#238 task 0b) — checksum verification and manifest
// writing — against a *mocked* fetch. Never a real network call in a test (this repo
// has no network access to db-ip.com in CI either, and shouldn't need one to prove
// this function's behaviour is correct).
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchGeoIpDatabase, fetchPinnedCsv } from '../scripts/fetch-geoip-database.js'
import type { GeoIpManifest } from '../src/device/region/geoip-database.js'

const CSV = '203.0.113.0,203.0.113.255,DE\n'

function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

describe('fetchGeoIpDatabase', () => {
  let dir: string
  let outputCsvPath: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fetch-geoip-test-'))
    outputCsvPath = join(dir, 'geoip-country-lite.csv')
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
    vi.unstubAllGlobals()
  })

  it.each([true, false])('retries a truncated response exactly once and publishes only a verified file (recovered %s)', async recovered => {
    const broken = () => new Response(new ReadableStream({
      start(controller) {
        controller.error(new TypeError('terminated', { cause: { code: 'UND_ERR_RES_CONTENT_LENGTH_MISMATCH' } }))
      },
    }))
    const fetch = vi.fn().mockResolvedValueOnce(broken()).mockImplementation(() => recovered ? new Response(CSV) : broken())
    vi.stubGlobal('fetch', fetch)
    const result = fetchGeoIpDatabase({
      sourceUrl: 'https://example.invalid/streets.csv', licence: 'ODbL', expectedSha256: sha256(Buffer.from(CSV)), outputCsvPath,
    })
    if (recovered) {
      await result
      expect(readFileSync(outputCsvPath, 'utf8')).toBe(CSV)
    } else {
      await expect(result).rejects.toThrow('terminated')
      expect(readdirSync(dir)).toEqual([])
    }
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('writes the CSV and a manifest recording source/licence/checksum/fetchedAt', async () => {
    const body = Buffer.from(CSV)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 200 })))

    const fixedNow = new Date('2026-08-01T00:00:00.000Z')
    await fetchGeoIpDatabase({
      sourceUrl: 'https://example.invalid/dbip-country-lite-test.csv',
      expectedSha256: sha256(body),
      licence: 'CC BY 4.0',
      outputCsvPath,
      now: () => fixedNow,
    })

    expect(readFileSync(outputCsvPath, 'utf-8')).toBe(CSV)
    const manifest = JSON.parse(readFileSync(`${outputCsvPath}.manifest.json`, 'utf-8')) as GeoIpManifest
    expect(manifest).toEqual({
      source: 'https://example.invalid/dbip-country-lite-test.csv',
      licence: 'CC BY 4.0',
      sha256: sha256(body),
      fetchedAt: fixedNow.toISOString(),
    })
  })

  it('transparently gunzips a gzip-compressed response', async () => {
    const gzipped = gzipSync(Buffer.from(CSV))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(gzipped, { status: 200 })))

    await fetchGeoIpDatabase({
      sourceUrl: 'https://example.invalid/dbip-country-lite-test.csv.gz',
      expectedSha256: sha256(gzipped),
      licence: 'CC BY 4.0',
      outputCsvPath,
    })

    expect(readFileSync(outputCsvPath, 'utf-8')).toBe(CSV)
  })

  it('refuses to write anything on a checksum mismatch — never trusts an unpinned download', async () => {
    const body = Buffer.from(CSV)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 200 })))

    await expect(
      fetchGeoIpDatabase({
        sourceUrl: 'https://example.invalid/dbip-country-lite-test.csv',
        expectedSha256: 'deliberately-wrong-checksum',
        licence: 'CC BY 4.0',
        outputCsvPath,
      }),
    ).rejects.toThrow(/checksum mismatch/)

    expect(existsSync(outputCsvPath)).toBe(false)
    expect(existsSync(`${outputCsvPath}.manifest.json`)).toBe(false)
  })

  it('surfaces a non-2xx response as an error rather than writing an error page as if it were data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Not Found', { status: 404, statusText: 'Not Found' })))

    await expect(
      fetchGeoIpDatabase({
        sourceUrl: 'https://example.invalid/missing.csv',
        expectedSha256: 'irrelevant',
        licence: 'CC BY 4.0',
        outputCsvPath,
      }),
    ).rejects.toThrow(/404/)
    expect(existsSync(outputCsvPath)).toBe(false)
  })

  // CodeQL #137: the database is fetched only over https and written in one step.
  it('refuses a source that is not https, before asking it', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    for (const sourceUrl of ['http://example.invalid/db.csv', 'file:///etc/passwd', 'not a url', 'https://user:example@example.invalid/db.csv']) {
      await expect(fetchGeoIpDatabase({ sourceUrl, expectedSha256: 'x', licence: 'CC BY 4.0', outputCsvPath })).rejects.toThrow(/https/)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['', 'unexpected markup', CSV + '192.0.2.1,192.0.2.2,DE,unexpected', '192.0.2.1,::1,DE'])('rejects invalid CSV even with a matching digest (%s)', async (text) => {
    const body = Buffer.from(text)
    const fetchMock = vi.fn().mockResolvedValue(new Response(body))
    vi.stubGlobal('fetch', fetchMock)
    writeFileSync(outputCsvPath, 'old')
    await expect(fetchGeoIpDatabase({ sourceUrl: 'https://example.invalid/db.csv', expectedSha256: sha256(body), licence: 'CC BY 4.0', outputCsvPath })).rejects.toThrow(text === '' ? /Empty download/ : /GeoIP CSV/)
    expect(fetchMock).toHaveBeenCalledWith('https://example.invalid/db.csv', { redirect: 'error' })
    expect(readFileSync(outputCsvPath, 'utf8')).toBe('old')
    expect(readdirSync(dir)).toEqual(['geoip-country-lite.csv'])
  })

  it('checks the pinned street extract as OpenPLZ data and keeps the two formats separate', async () => {
    const streets = 'Name,PostalCode,Locality,RegionalKey,Borough,Suburb\nHauptstr.,50667,Köln,05315000,,\n'
    const options = { sourceUrl: 'https://example.invalid/streets.csv', expectedSha256: sha256(Buffer.from(streets)), licence: 'ODbL', outputCsvPath }
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => new Response(streets)))
    await expect(fetchGeoIpDatabase(options)).rejects.toThrow(/GeoIP/)
    await fetchPinnedCsv(options, 'openplz')
    expect(readFileSync(outputCsvPath, 'utf8')).toBe(streets)
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => new Response(CSV)))
    await expect(fetchPinnedCsv({ ...options, expectedSha256: sha256(Buffer.from(CSV)) }, 'openplz')).rejects.toThrow(/OpenPLZ/)
    expect(readFileSync(outputCsvPath, 'utf8')).toBe(streets)
  })

  it('replaces an existing database in one step and leaves no temp file behind', async () => {
    writeFileSync(outputCsvPath, 'old\n')
    const body = Buffer.from(CSV)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 200 })))
    await fetchGeoIpDatabase({ sourceUrl: 'https://example.invalid/db.csv', expectedSha256: sha256(body), licence: 'CC BY 4.0', outputCsvPath })
    expect(readFileSync(outputCsvPath, 'utf-8')).toBe(CSV)
    expect(readdirSync(dir).sort()).toEqual(['geoip-country-lite.csv', 'geoip-country-lite.csv.manifest.json'])
  })
})
