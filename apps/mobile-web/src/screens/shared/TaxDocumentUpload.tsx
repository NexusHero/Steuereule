import { useState } from 'react'
import { Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Card, useTheme, type UiTheme } from '@steuereule/ui'
import type { Screen } from '@steuereule/core'
import { CreateReceiptDtoKind } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { detectDocumentMimeType } from '../../lib/documentOcr'
import { storeReceipt } from '../../lib/receipts/storeReceipt'
import { useReceiptReader } from '../../lib/receipts/useReceiptReader'
import { useOptionalSetTaxYear, useOptionalSwitchToTab } from '../../navigation/ShellState'
import { useApiFailureMessage } from '../../net/apiFailure'
import { DocumentAssignmentCard } from './DocumentAssignmentCard'
import { ReceiptOutcomeLines } from './ReceiptOutcomeLines'
import { ReceiptPickerButton } from './ReceiptPickerButton'
import { triggerSaveErrorHaptic } from './saveFeedback'

/** The documents a mask reads itself (§ 22a, § 37, § 45a EStG), with the Beleg kind each is filed as. */
const DOCUMENTS = {
  rentenbezug: { mask: 'rente', receiptKind: CreateReceiptDtoKind.Rentenbezugsmitteilung, title: 'dokumentLesen.rente.titel', text: 'dokumentLesen.rente.text' },
  kapitalbescheinigung: { mask: 'kapital', receiptKind: CreateReceiptDtoKind.Steuerbescheinigung, title: 'dokumentLesen.kapital.titel', text: 'dokumentLesen.kapital.text' },
  vorauszahlungsbescheid: { mask: 'vorauszahlung', receiptKind: CreateReceiptDtoKind.Sonstiges, title: 'dokumentLesen.vorauszahlung.titel', text: 'dokumentLesen.vorauszahlung.text' },
} as const satisfies Record<string, { mask: Screen; receiptKind: string; title: string; text: string }>

export type TaxDocumentKind = keyof typeof DOCUMENTS

export interface TaxDocumentUploadProps {
  readonly document: TaxDocumentKind
  readonly taxYear: number
  /** Person B's mask: the document is read for B. */
  readonly forPartner?: boolean
  readonly testID: string
}

/**
 * „Dokument hochladen“ on a mask (ADR-0097 §4): the one Beleg pipeline with the mask's document as context. A
 * fixed rule reads it; its figures become owl drafts for this mask (Zero-Write), what was not read stays empty.
 */
export function TaxDocumentUpload({ document, taxYear, forPartner = false, testID }: TaxDocumentUploadProps) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const failureMessage = useApiFailureMessage()
  const switchToTab = useOptionalSwitchToTab()
  const setTaxYear = useOptionalSetTaxYear()
  const { mask, receiptKind, title, text } = DOCUMENTS[document]
  const reader = useReceiptReader({ taxYear, context: { kind: document, expectedKind: document, mask, ...(forPartner ? { area: 'B' as const } : {}) } })
  const [key, setKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const entry = key === null ? null : (reader.entries[key] ?? null)

  async function handleFile(file: File) {
    setError(null)
    if (detectDocumentMimeType(new Uint8Array(0), file.type, file.name) === null) {
      triggerSaveErrorHaptic()
      setError(tr('belege.upload.errorUnsupported'))
      return
    }
    setBusy(true)
    try {
      const stored = await storeReceipt(file, receiptKind)
      if (!stored.ok) {
        triggerSaveErrorHaptic()
        setError(failureMessage(stored.error, { offline: tr('belege.upload.errorFailed') }))
        return
      }
      setKey(stored.id)
      await reader.read(stored.id, file, stored.id)
    } finally {
      setBusy(false)
    }
  }

  const notRead = entry?.response?.taxDocument?.notRead ?? []
  return (
    <Card variant="default" testID={testID}>
      <View style={s.row}>
        <View style={s.text}>
          <Text style={s.title}>{tr(title)}</Text>
          <Text style={s.body}>{tr(text)}</Text>
        </View>
        <ReceiptPickerButton onFile={(file) => void handleFile(file)} disabled={busy} variant="leise" testID={`${testID}-cta`} inputTestID={`${testID}-datei`}>
          {busy ? tr(entry?.phase ? 'dokumentLesen.liest' : 'belege.upload.uploading') : tr('dokumentLesen.hochladen')}
        </ReceiptPickerButton>
      </View>
      {error !== null ? (
        <Text style={s.error} accessibilityRole="alert" testID={`${testID}-fehler`}>
          {error}
        </Text>
      ) : null}
      {entry?.outcome != null && entry.phase === null ? (
        <View style={s.result}>
          <ReceiptOutcomeLines
            outcome={entry.outcome}
            openYear={taxYear}
            testIDPrefix={`${testID}-ergebnis`}
            asking={entry.question !== null}
            onSwitchYear={setTaxYear ?? undefined}
            onOpenDrafts={switchToTab ? () => switchToTab('Owl') : undefined}
          />
          {notRead.length > 0 && entry.outcome.pending > 0 ? (
            <Text style={s.body} testID={`${testID}-nicht-gelesen`}>
              {tr('dokumentLesen.nichtGelesen', { count: notRead.length })}
            </Text>
          ) : null}
        </View>
      ) : null}
      {entry?.question != null && key !== null ? (
        <DocumentAssignmentCard
          question={entry.question.question}
          printed={entry.question.printed}
          busy={entry.phase !== null}
          error={entry.error}
          onChoose={(holder) => void reader.choose(key, holder)}
          onCreate={(role, details) => void reader.create(key, role, details)}
          onConfirmSelf={(takeName) => void reader.confirmSelf(key, takeName)}
        />
      ) : null}
    </Card>
  )
}

function makeStyles(t: UiTheme) {
  const row: ViewStyle = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: t.space.s3 }
  const text: ViewStyle = { flex: 1, minWidth: 200, gap: 2 }
  const title: TextStyle = { ...t.type.labelStrong, color: t.color.tinte }
  const body: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  const error: TextStyle = { ...t.type.small, color: t.color.fehler, marginTop: t.space.s2 }
  const result: ViewStyle = { gap: t.space.s2, borderTopWidth: 1, borderTopColor: t.color.linieWeich, paddingTop: t.space.s2, marginTop: t.space.s2 }
  return { row, text, title, body, error, result }
}
