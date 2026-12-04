import { describe, expect, it } from 'vitest'
import { mimeTypeOfPicked, pickDocumentFiles, pickedFileToFile } from './pickedFile'

describe('picked files', () => {
  it('prefers the type the picker reported', () => {
    expect(mimeTypeOfPicked({ uri: 'file:///a', name: 'a.bin', mimeType: 'image/png' })).toBe('image/png')
  })
  it('falls back to the extension, then to a generic type', () => {
    expect(mimeTypeOfPicked({ uri: 'file:///a', name: 'Rechnung.PDF', mimeType: undefined })).toBe('application/pdf')
    expect(mimeTypeOfPicked({ uri: 'file:///a', name: 'foto.jpeg', mimeType: '' })).toBe('image/jpeg')
    expect(mimeTypeOfPicked({ uri: 'file:///a', name: 'x.zzz', mimeType: undefined })).toBe('application/octet-stream')
  })
  it('hands the rest of the app a File with the chosen name, type and bytes', async () => {
    const file = await pickedFileToFile(
      { uri: 'file:///cache/beleg.jpg', name: 'beleg.jpg', mimeType: undefined },
      { readBlob: async () => new Blob(['abc']) },
    )
    expect(file.name).toBe('beleg.jpg')
    expect(file.type).toBe('image/jpeg')
    expect(file.size).toBe(3)
  })

  it('returns no files when the user cancels the document picker', async () => {
    expect(await pickDocumentFiles(['text/csv'], false, { document: async () => ({ status: 'cancelled' }) })).toEqual([])
  })

  it('hands over each chosen document as a File', async () => {
    const files = await pickDocumentFiles(['text/csv'], false, {
      document: async () => ({ status: 'picked', files: [{ uri: 'file:///x/auszug.csv', name: 'auszug.csv', mimeType: 'text/csv' }] }),
    }, { readBlob: async () => new Blob(['a;b']) })
    expect(files.map((f) => f.name)).toEqual(['auszug.csv'])
  })
})
