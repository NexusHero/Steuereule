// Files of the app in its cache: the PDF reader's page images and the download that becomes a share sheet.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const fs = vi.hoisted(() => ({ exists: false, created: 0, deleted: 0, written: null as Uint8Array | null }))
vi.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  File: class {
    uri = 'file:///cache/f'
    get exists() {
      return fs.exists
    }
    create() {
      fs.created += 1
    }
    write(bytes: Uint8Array) {
      fs.written = bytes
    }
    delete() {
      fs.deleted += 1
    }
  },
}))
const sharing = vi.hoisted(() => ({ isAvailableAsync: vi.fn(async () => true), shareAsync: vi.fn(async () => undefined) }))
vi.mock('expo-sharing', () => sharing)
const net = vi.hoisted(() => ({ apiFetch: vi.fn() }))
vi.mock('../../net/apiFetch', () => net)
vi.mock('./pdfEngine/pdfEngine', () => ({ pdfEngine: { id: 'engine' } }))
vi.mock('./textRecognition', () => ({ textRecognition: { id: 'recognition' } }))

import { Blob as NodeBlob } from 'node:buffer'
import { devicePdfReaderDeps } from './pdfReaderDevice.native'
import { triggerBrowserDownload } from '../browserDownload.native'

beforeEach(() => {
  fs.exists = false
  fs.created = 0
  fs.deleted = 0
  fs.written = null
  sharing.isAvailableAsync.mockResolvedValue(true)
  sharing.shareAsync.mockClear()
})

describe('devicePdfReaderDeps', () => {
  it('uses the web view engine and the system recognition', () => {
    expect(devicePdfReaderDeps.engine).toEqual({ id: 'engine' })
    expect(devicePdfReaderDeps.textRecognition).toEqual({ id: 'recognition' })
  })

  it('reads the bytes of a file through the app fetch', async () => {
    net.apiFetch.mockResolvedValueOnce({ arrayBuffer: async () => new Uint8Array([7, 8]).buffer })
    expect([...(await devicePdfReaderDeps.readBytes('file:///a.pdf'))]).toEqual([7, 8])
  })

  it('keeps a page image as a file for the length of its use and removes it afterwards, also when the use fails', async () => {
    fs.exists = true
    const result = await devicePdfReaderDeps.withPageImage('data:image/png;base64,AQID', async (uri) => `${uri}!`)
    expect(result).toBe('file:///cache/f!')
    expect([...fs.written!]).toEqual([1, 2, 3])
    expect(fs.deleted).toBe(1)
    await expect(devicePdfReaderDeps.withPageImage('data:image/png;base64,AQID', async () => Promise.reject(new Error('ocr failed')))).rejects.toThrow('ocr failed')
    expect(fs.deleted).toBe(2)
  })
})

describe('triggerBrowserDownload (native)', () => {
  const blob = new NodeBlob(['abc'], { type: 'text/csv' }) as unknown as Blob

  it('writes the file, offers it to the share sheet with its type and deletes it again', async () => {
    fs.exists = true
    await triggerBrowserDownload(blob, 'export.csv')
    expect([...fs.written!]).toEqual([97, 98, 99])
    expect(sharing.shareAsync).toHaveBeenCalledWith('file:///cache/f', { mimeType: 'text/csv' })
    expect(fs.deleted).toBe(2)
  })

  it('shares without a type for an untyped blob, and not at all on a device without a share sheet', async () => {
    await triggerBrowserDownload(new NodeBlob(['x']) as unknown as Blob, 'a.bin')
    expect(sharing.shareAsync).toHaveBeenCalledWith('file:///cache/f', {})
    sharing.shareAsync.mockClear()
    sharing.isAvailableAsync.mockResolvedValue(false)
    await triggerBrowserDownload(blob, 'a.csv')
    expect(sharing.shareAsync).not.toHaveBeenCalled()
  })

  it('swallows a share the user cancelled', async () => {
    sharing.shareAsync.mockRejectedValueOnce(new Error('cancelled'))
    await expect(triggerBrowserDownload(blob, 'a.csv')).resolves.toBeUndefined()
  })
})
