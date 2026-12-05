import { File, Paths } from 'expo-file-system'
import { apiFetch } from '../../net/apiFetch'
import { pdfEngine } from './pdfEngine/pdfEngine'
import type { PdfReaderDeps } from './pdfReader'
import { textRecognition } from './textRecognition'

function bytesOfDataAddress(address: string): Uint8Array {
  const binary = atob(address.slice(address.indexOf(',') + 1))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

/** What the reader uses on a device: the web view engine, the system recognition, files in the app's cache. */
export const devicePdfReaderDeps: PdfReaderDeps = {
  engine: pdfEngine,
  textRecognition,
  readBytes: async (uri) => new Uint8Array(await (await apiFetch(uri)).arrayBuffer()),
  withPageImage: async (dataAddress, use) => {
    const file = new File(Paths.cache, `seite-${Date.now()}.png`)
    try {
      file.create()
      file.write(bytesOfDataAddress(dataAddress))
      return await use(file.uri)
    } finally {
      if (file.exists) file.delete()
    }
  },
}
