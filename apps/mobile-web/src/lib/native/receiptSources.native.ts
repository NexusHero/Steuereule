import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import type { PickedFile, PickResult, ReceiptSources } from './receiptSources'

export type { PickedFile, PickResult }

/** A photo of a receipt is OCR input: full resolution, JPEG at high quality (the text is small). */
const PHOTO_QUALITY = 0.9

function fromImageAssets(assets: readonly ImagePicker.ImagePickerAsset[]): PickResult {
  return {
    status: 'picked',
    files: assets.map((asset, index) => ({
      uri: asset.uri,
      name: asset.fileName ?? `beleg-${Date.now()}-${index + 1}.jpg`,
      mimeType: asset.mimeType ?? 'image/jpeg',
    })),
  }
}

export const receiptSources: ReceiptSources = {
  camera: async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync()
    if (!permission.granted) return { status: 'denied' }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: PHOTO_QUALITY })
    return result.canceled ? { status: 'cancelled' } : fromImageAssets(result.assets)
  },
  library: async (multiple) => {
    // The system photo picker needs no permission to read the photos the user chooses.
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: multiple, quality: PHOTO_QUALITY })
    return result.canceled ? { status: 'cancelled' } : fromImageAssets(result.assets)
  },
  document: async (mimeTypes, multiple) => {
    const result = await DocumentPicker.getDocumentAsync({ type: [...mimeTypes], multiple, copyToCacheDirectory: true })
    if (result.canceled) return { status: 'cancelled' }
    return {
      status: 'picked',
      files: result.assets.map((asset) => ({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType })),
    }
  },
}
