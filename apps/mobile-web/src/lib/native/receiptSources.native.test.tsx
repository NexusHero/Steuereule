// The device pickers behind the receipt button: camera, photo library and the files app (ADR-0122 rule 9).
import { beforeEach, describe, expect, it, vi } from 'vitest'

const pickers = vi.hoisted(() => ({
  requestCameraPermissionsAsync: vi.fn(async () => ({ granted: true })),
  launchCameraAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
  getDocumentAsync: vi.fn(),
}))
vi.mock('expo-image-picker', () => pickers)
vi.mock('expo-document-picker', () => ({ getDocumentAsync: pickers.getDocumentAsync }))

import { receiptSources } from './receiptSources.native'

beforeEach(() => {
  pickers.requestCameraPermissionsAsync.mockResolvedValue({ granted: true })
})

describe('receiptSources (native)', () => {
  it('does not open the camera without the permission', async () => {
    pickers.requestCameraPermissionsAsync.mockResolvedValue({ granted: false })
    expect(await receiptSources.camera()).toEqual({ status: 'denied' })
    expect(pickers.launchCameraAsync).not.toHaveBeenCalled()
  })

  it('takes a photo at full resolution and names it when the device gives no name', async () => {
    pickers.launchCameraAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///a.jpg', fileName: null, mimeType: null }] })
    const result = await receiptSources.camera()
    expect(pickers.launchCameraAsync).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 0.9 })
    expect(result).toMatchObject({ status: 'picked', files: [{ uri: 'file:///a.jpg', mimeType: 'image/jpeg' }] })
    expect((result as unknown as { files: { name: string }[] }).files[0]!.name).toMatch(/^beleg-\d+-1\.jpg$/)
  })

  it('reports a cancelled camera or library as cancelled', async () => {
    pickers.launchCameraAsync.mockResolvedValueOnce({ canceled: true })
    expect(await receiptSources.camera()).toEqual({ status: 'cancelled' })
    pickers.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: true })
    expect(await receiptSources.library(true)).toEqual({ status: 'cancelled' })
  })

  it('picks several photos from the library with their own names and types', async () => {
    pickers.launchImageLibraryAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [
        { uri: 'file:///1.png', fileName: 'eins.png', mimeType: 'image/png' },
        { uri: 'file:///2.jpg', fileName: null, mimeType: null },
      ],
    })
    const result = await receiptSources.library(true)
    expect(pickers.launchImageLibraryAsync).toHaveBeenCalledWith({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 0.9 })
    expect(result).toMatchObject({ status: 'picked', files: [{ name: 'eins.png', mimeType: 'image/png' }, { mimeType: 'image/jpeg' }] })
  })

  it('picks documents of the asked types, copied into the cache', async () => {
    pickers.getDocumentAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///r.pdf', name: 'r.pdf', mimeType: 'application/pdf' }] })
    expect(await receiptSources.document(['application/pdf'], false)).toEqual({ status: 'picked', files: [{ uri: 'file:///r.pdf', name: 'r.pdf', mimeType: 'application/pdf' }] })
    expect(pickers.getDocumentAsync).toHaveBeenCalledWith({ type: ['application/pdf'], multiple: false, copyToCacheDirectory: true })
    pickers.getDocumentAsync.mockResolvedValueOnce({ canceled: true })
    expect(await receiptSources.document(['application/pdf'], false)).toEqual({ status: 'cancelled' })
  })
})
