// ADR-0122 rule 9 / #665: the native picker hands the app the same File the browser's input does.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderInApp } from '../../../test/test-render'
import { ReceiptPickerButton } from './ReceiptPickerButton.native'
import type { PickResult, ReceiptSources } from '../../lib/native/receiptSources'

vi.mock('../../lib/native/pickedFile', () => ({
  pickedFileToFile: async (picked: { name: string }) => new File(['x'], picked.name),
}))

function sources(result: PickResult): ReceiptSources & { camera: ReturnType<typeof vi.fn>; library: ReturnType<typeof vi.fn>; document: ReturnType<typeof vi.fn> } {
  return { camera: vi.fn(async () => result), library: vi.fn(async () => result), document: vi.fn(async () => result) }
}

const picked = (...names: string[]): PickResult => ({
  status: 'picked',
  files: names.map((name) => ({ uri: `file:///${name}`, name, mimeType: undefined })),
})

async function openSheet() {
  fireEvent.click(await screen.findByTestId('beleg'))
}

describe('the native receipt picker', () => {
  it('offers camera, photos and files for the default types', async () => {
    renderInApp(<ReceiptPickerButton testID="beleg" onFile={() => undefined} sources={sources(picked())}>Beleg</ReceiptPickerButton>)
    await openSheet()
    expect(screen.getByTestId('beleg-kamera')).toBeTruthy()
    expect(screen.getByTestId('beleg-fotos')).toBeTruthy()
    expect(screen.getByTestId('beleg-datei')).toBeTruthy()
  })

  it('hands a photo from the camera over as a File', async () => {
    const onFile = vi.fn()
    const s = sources(picked('foto.jpg'))
    renderInApp(<ReceiptPickerButton testID="beleg" onFile={onFile} sources={s}>Beleg</ReceiptPickerButton>)
    await openSheet()
    fireEvent.click(screen.getByTestId('beleg-kamera'))
    await waitFor(() => expect(onFile).toHaveBeenCalledTimes(1))
    expect(onFile.mock.calls[0]![0].name).toBe('foto.jpg')
  })

  it('takes one file unless several are allowed, then every file in order', async () => {
    const one = vi.fn()
    const { unmount } = renderInApp(<ReceiptPickerButton testID="beleg" onFile={one} sources={sources(picked('a.pdf', 'b.pdf'))}>Beleg</ReceiptPickerButton>)
    await openSheet()
    fireEvent.click(screen.getByTestId('beleg-datei'))
    await waitFor(() => expect(one).toHaveBeenCalledTimes(1))
    unmount()

    const many = vi.fn()
    renderInApp(<ReceiptPickerButton testID="beleg" multiple onFile={many} sources={sources(picked('a.pdf', 'b.pdf'))}>Beleg</ReceiptPickerButton>)
    await openSheet()
    fireEvent.click(screen.getByTestId('beleg-datei'))
    await waitFor(() => expect(many).toHaveBeenCalledTimes(2))
    expect(many.mock.calls.map((c) => c[0].name)).toEqual(['a.pdf', 'b.pdf'])
  })

  it('does not offer photos where only documents are accepted', async () => {
    renderInApp(<ReceiptPickerButton testID="beleg" accept="application/pdf" onFile={() => undefined} sources={sources(picked())}>Beleg</ReceiptPickerButton>)
    await openSheet()
    expect(screen.queryByTestId('beleg-kamera')).toBeNull()
    expect(screen.getByTestId('beleg-datei')).toBeTruthy()
  })

  it('says so when the camera permission is refused, and delivers nothing', async () => {
    const onFile = vi.fn()
    renderInApp(<ReceiptPickerButton testID="beleg" onFile={onFile} sources={sources({ status: 'denied' })}>Beleg</ReceiptPickerButton>)
    await openSheet()
    fireEvent.click(screen.getByTestId('beleg-kamera'))
    expect(await screen.findByTestId('beleg-fehler')).toBeTruthy()
    expect(onFile).not.toHaveBeenCalled()
  })

  it('says so when a picked file cannot be read', async () => {
    const s = sources(picked('a.pdf'))
    const onFile = vi.fn(() => {
      throw new Error('boom')
    })
    renderInApp(<ReceiptPickerButton testID="beleg" onFile={onFile} sources={s}>Beleg</ReceiptPickerButton>)
    await openSheet()
    fireEvent.click(screen.getByTestId('beleg-datei'))
    expect(await screen.findByTestId('beleg-fehler')).toBeTruthy()
  })

  it('stays quiet when the user cancels', async () => {
    const onFile = vi.fn()
    renderInApp(<ReceiptPickerButton testID="beleg" onFile={onFile} sources={sources({ status: 'cancelled' })}>Beleg</ReceiptPickerButton>)
    await openSheet()
    fireEvent.click(screen.getByTestId('beleg-kamera'))
    await waitFor(() => expect(screen.queryByTestId('beleg-kamera')).toBeNull())
    expect(screen.queryByTestId('beleg-fehler')).toBeNull()
    expect(onFile).not.toHaveBeenCalled()
  })
})
