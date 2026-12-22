import { useState } from 'react'
import { Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { useTranslation } from 'react-i18next'
import { inkOnFunke, Button, Sheet, useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { pickedFileToFile } from '../../lib/native/pickedFile'
import { receiptSources, type PickResult, type ReceiptSources } from '../../lib/native/receiptSources'
import { RECEIPT_ACCEPT, type ReceiptPickerButtonProps } from './receiptPicker.types'

export { RECEIPT_ACCEPT, BUSINESS_RECEIPT_ACCEPT, type ReceiptPickerButtonProps } from './receiptPicker.types'

export interface NativeReceiptPickerProps extends ReceiptPickerButtonProps {
  /** The device's pickers; the real ones unless a test passes its own. */
  readonly sources?: ReceiptSources | undefined
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

/** The document types of the files app: what `accept` allows, minus the photo types (those come from the camera and library). */
function documentTypesOf(accept: string): string[] {
  const types = accept.split(',').map((type) => type.trim()).filter((type) => type.includes('/'))
  const documents = types.filter((type) => !IMAGE_TYPES.includes(type))
  return documents.length > 0 ? documents : ['application/pdf']
}

/**
 * The receipt picker of the native app (ADR-0122 rule 9, #665): the camera, the photo library and the files app
 * replace the web's hidden file input. Whatever is chosen reaches `onFile` as the same `File` the browser hands
 * over, so the upload and the on-device OCR behind it are unchanged.
 */
export function ReceiptPickerButton({
  onFile,
  onFiles,
  multiple,
  disabled,
  testID,
  children,
  variant,
  accept = RECEIPT_ACCEPT,
  sources = receiptSources,
}: NativeReceiptPickerProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState<'denied' | 'unreadable' | null>(null)
  const offersPhotos = accept.split(',').some((type) => IMAGE_TYPES.includes(type.trim()))
  const many = multiple === true

  async function run(pick: () => Promise<PickResult>) {
    setProblem(null)
    setOpen(false)
    try {
      const result = await pick()
      if (result.status === 'denied') {
        setProblem('denied')
        return
      }
      if (result.status !== 'picked') return
      if (onFiles) return onFiles(await Promise.all(result.files.map(picked => pickedFileToFile(picked))))
      for (const picked of many ? result.files : result.files.slice(0, 1)) onFile(await pickedFileToFile(picked))
    } catch {
      setProblem('unreadable')
    }
  }

  return (
    <View style={styles.wrap}>
      <Button icon={<StrokeIcon name="upload" size={18} color={variant === 'leise' ? t.color.tinte : inkOnFunke(t)} />} {...(variant ? { variant } : {})} onPress={() => setOpen(true)} disabled={disabled === true} testID={testID}>
        {children}
      </Button>
      {problem !== null ? (
        <Text style={styles.problem} accessibilityRole="alert" testID={`${testID}-fehler`}>
          {tr(problem === 'denied' ? 'native.receiptPicker.cameraDenied' : 'native.receiptPicker.readFailed')}
        </Text>
      ) : null}
      {open ? (
        <Sheet onClose={() => setOpen(false)} closeLabel={tr('native.receiptPicker.close')} testID={`${testID}-quelle`}>
          <Text style={styles.title}>{tr('native.receiptPicker.title')}</Text>
          {offersPhotos ? (
            <>
              <Button onPress={() => void run(() => sources.camera())} testID={`${testID}-kamera`}>
                {tr('native.receiptPicker.camera')}
              </Button>
              <Button variant="leise" onPress={() => void run(() => sources.library(many))} testID={`${testID}-fotos`}>
                {tr('native.receiptPicker.library')}
              </Button>
            </>
          ) : null}
          <Button variant="leise" onPress={() => void run(() => sources.document(documentTypesOf(accept), many))} testID={`${testID}-datei`}>
            {tr('native.receiptPicker.document')}
          </Button>
        </Sheet>
      ) : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const wrap: ViewStyle = { gap: t.space.s2 }
  const problem: TextStyle = { ...t.type.small, color: t.color.fehler }
  const title: TextStyle = { ...t.type.cardTitle, color: t.color.tinte }
  return { wrap, problem, title }
}
