import { type ReceiptFolder } from '@steuereule/core'

export type ReceiptFolderCategory = 'alle' | ReceiptFolder

export const FOLDER_LABEL_KEYS = {
  alle: 'belege.ordner.alle',
  einkuenfte: 'belege.ordner.einkuenfte',
  vorsorge: 'belege.ordner.vorsorge',
  bescheide: 'belege.ordner.bescheide',
  weitere: 'belege.ordner.weitere',
} as const satisfies Readonly<Record<ReceiptFolderCategory, string>>
