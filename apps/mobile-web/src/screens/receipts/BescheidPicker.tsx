import { useState } from 'react'
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { useTheme } from '@steuereule/ui'
import { CreateReceiptDtoKind, getReceiptControllerListQueryKey } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { ReceiptPickerButton } from '../../documents/ReceiptPickerButton'
import { detectDocumentMimeType } from '../../lib/documentOcr'
import { triggerSaveErrorHaptic } from '../../forms/saveFeedback'
import { useApiFailureMessage } from '../../net/apiFailure'
import { storeReceipt } from '../../lib/receipts/storeReceipt'
import { type ReceiptReader } from '../../lib/receipts/useReceiptReader'

/** Stores a file in the Belege inbox; the caller reads it right after (ADR-0097 §4). Null when it could not be stored. */
/** The tax assessment has its own kind and folder: a quiet second way in, inside the upload bar. */
export function BescheidPicker({ reader, year }: { readonly reader: ReceiptReader; readonly year: number }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const [checking, setChecking] = useState(false)
  const [checkResult, setCheckResult] = useState<{ readonly kind: 'ok' | 'error'; readonly text: string } | null>(null)
  const failureMessage = useApiFailureMessage()

  async function handleBescheidFile(file: File | undefined) {
    if (!file) return
    setCheckResult(null)
    const detectedMime = detectDocumentMimeType(new Uint8Array(0), file.type, file.name)
    if (detectedMime === null) {
      triggerSaveErrorHaptic()
      setCheckResult({ kind: 'error', text: tr('belege.upload.errorUnsupported') })
      return
    }
    setChecking(true)
    try {
      const stored = await storeReceipt(file, CreateReceiptDtoKind.Steuerbescheid)
      if (!stored.ok) {
        triggerSaveErrorHaptic()
        setCheckResult({ kind: 'error', text: failureMessage(stored.error, { offline: tr('belege.upload.errorFailed') }) })
        return
      }
      void queryClient.invalidateQueries({ queryKey: getReceiptControllerListQueryKey() })
      // The same pipeline as every other upload: what the reading found shows on the Beleg's card.
      const result = await reader.read(stored.id, file, stored.id)
      const notice = result.ok ? result.response.assessmentNotice : null
      const printed = notice?.taxYearOnDocument
      const datei = file.name.normalize('NFC')
      if (!printed || !notice?.read?.length) {
        setCheckResult({ kind: 'error', text: tr('belege.bescheid.ungeprueft', { datei }) })
        return
      }
      const filenameYear = /(?:^|\D)(20\d\d)(?=\D|$)/.exec(datei)?.[1]
      const different = printed !== year || (filenameYear !== undefined && Number(filenameYear) !== printed)
      setCheckResult({ kind: different ? 'error' : 'ok', text: tr(different ? 'belege.bescheid.abweichend' : 'belege.bescheid.gespeichert', { datei, jahr: printed, offen: year }) })
    } finally {
      setChecking(false)
    }
  }

  return (
    <View style={{ gap: t.space.s2, alignItems: 'flex-start' }} testID="belege-bescheid-check-card">
      <ReceiptPickerButton
        onFile={(file) => void handleBescheidFile(file)}
        disabled={checking}
        variant="leise"
        testID="belege-bescheid-upload-cta"
        inputTestID="belege-bescheid-file-input"
      >
        {checking ? tr('belege.upload.uploading') : tr('belege.bescheid.cta')}
      </ReceiptPickerButton>
      {checkResult !== null ? (
        <Text
          style={{ ...t.type.small, color: checkResult.kind === 'ok' ? t.color.tinte : t.color.warn }}
          accessibilityLiveRegion="polite"
          testID="belege-bescheid-check-status"
        >
          {checkResult.text}
        </Text>
      ) : null}
    </View>
  )
}
