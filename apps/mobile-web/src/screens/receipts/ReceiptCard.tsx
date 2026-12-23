import type { Assignment } from './useReceiptAssignments'
import { useState } from 'react'
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, Chip, useTheme } from '@steuereule/ui'
import { type ReceiptResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { ReceiptHolderSection } from './ReceiptHolderSection'
import { DocumentAssignmentCard } from '../../documents/DocumentAssignmentCard'
import { ReceiptFormLinks } from '../../documents/ReceiptFormLinks'
import { ReceiptOutcomeLines } from '../../documents/ReceiptOutcomeLines'
import { useOptionalSetTaxYear, useOptionalShellTaxYear, useOptionalSwitchToTab } from '../../routing/ShellState'
import { storedReceiptFile } from '../../lib/receipts/storedReceiptFile'
import { canReadAgain, filledFieldsByYear, outcomeOfReceipt } from '../../lib/receipts/receiptOutcome'
import { type ReceiptReader } from '../../lib/receipts/useReceiptReader'
import { receiptFolderOfKind, toGermanDate } from '@steuereule/core'
import { defaultTaxYear } from '../../config/taxYear'
import { makeStyles } from './ReceiptsScreen.styles'
import { AssignmentSection } from './AssignmentSection'
import { FOLDER_LABEL_KEYS } from './receiptFolders'

const KIND_LABEL_KEYS: Readonly<Record<string, string>> = {
  Lohnausweis: 'belege.art.lohnausweis',
  Lohnsteuerbescheinigung: 'belege.art.lstb',
  Quellensteuer: 'belege.art.quellensteuer',
  Pensionskasse: 'belege.art.pensionskasse',
  Saeule3a: 'belege.art.saeule3a',
  Krankenkasse: 'belege.art.krankenkasse',
  Familienzulage: 'belege.art.familienzulage',
  Rentenbezugsmitteilung: 'belege.art.rentenbezugsmitteilung',
  Steuerbescheinigung: 'belege.art.steuerbescheinigung',
  Steuerbescheid: 'belege.art.steuerbescheid',
  Sonstiges: 'belege.art.sonstiges',
}

/** „Spenden 3.135 € · Steuerjahr 2025“ for every year a Beleg filled values in. */
function useFilledText(): (receipt: ReceiptResponseDto) => string | null {
  const { t: tr } = useTranslation(APP_NS)
  return (receipt) => {
    const groups = filledFieldsByYear(receipt.filledFields)
    if (groups.length === 0) return null
    return groups.map((g) => tr('belege.stand.gefuelltJahr', { felder: g.values.join(', '), jahr: g.taxYear })).join('; ')
  }
}

interface ReceiptCardProps {
  readonly receipt: ReceiptResponseDto
  readonly reader: ReceiptReader
  readonly openYear: number
  readonly assigning: boolean
  readonly onAssign: (assignment: Assignment) => void
  readonly onPreview: (receipt: ReceiptResponseDto) => void
  readonly confirmingDelete: boolean
  readonly deleting: boolean
  readonly assignmentFailed: boolean
  readonly deleteFailed: boolean
  readonly onRequestDelete: () => void
  readonly onCancelDelete: () => void
  readonly onConfirmDelete: (takeBackValues: boolean) => void
}

function ReceiptHeader({ receipt, failed }: { receipt: ReceiptResponseDto; failed: boolean }) {
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(useTheme())
  const kindKey = receipt.kind === null ? undefined : KIND_LABEL_KEYS[receipt.kind]
  const kindLabel = kindKey !== undefined ? tr(kindKey) : receipt.kind === null ? tr('belege.art.generic') : receipt.kind
  const folderCategory = receiptFolderOfKind(receipt.kind)
  // The folder shows the year the Beleg belongs to: the one it is assigned to, else the one its drafts went to.
  const folderYear = (receipt.assignment.kind === 'zugeordnet' ? receipt.assignment.taxYear : null) ?? receipt.processing.draftsTaxYear
  return (
    <>
      <View style={s.cardHead}>
        <Text style={s.cardTitle} numberOfLines={2}>
          {receipt.fileName}
        </Text>
        <Chip variant="src">{kindLabel}</Chip>
      </View>
      {failed ? (
        <Text style={s.konfliktBody} testID={`assignment-failed-${receipt.id}`}>
          {tr('belege.sammel.failedReceipt', { fileName: receipt.fileName })}
        </Text>
      ) : null}
      {/* One wrapped line of facts instead of a block each: folder, stored original, the two dates. */}
      <View style={s.metaRow}>
        <Text style={s.metaText} testID={`receipt-folder-${receipt.id}`}>
          {folderYear != null ? `${folderYear} / ` : ''}{tr(FOLDER_LABEL_KEYS[folderCategory])}
        </Text>
        {receipt.belegdatum !== null && (
          <Text style={s.metaText}>
            {tr('belege.datum.belegdatum')}: <Text style={s.metaMono}>{toGermanDate(receipt.belegdatum) ?? receipt.belegdatum}</Text>
          </Text>
        )}
        {receipt.zahlungsdatum !== null && receipt.zahlungsdatum !== receipt.belegdatum && (
          <Text style={s.metaText}>
            {tr('belege.datum.zahlungsdatum')}: <Text style={s.metaMono}>{toGermanDate(receipt.zahlungsdatum) ?? receipt.zahlungsdatum}</Text>
          </Text>
        )}
      </View>
    </>
  )
}

function ReceiptOwner({ receipt }: { receipt: ReceiptResponseDto }) {
  const shellYear = useOptionalShellTaxYear()
  // The bank register handles A, B and joint ownership in one place.
  if (receipt.processing.reason === 'bankliste') return null
  const year = receipt.holderTaxYear ?? shellYear ?? (receipt.assignment.kind === 'zugeordnet' ? receipt.assignment.taxYear : null) ?? defaultTaxYear()
  return <ReceiptHolderSection receipt={receipt} taxYear={year} />
}

export function ReceiptCard({
  receipt,
  reader,
  openYear,
  assigning,
  onAssign,
  onPreview,
  confirmingDelete,
  deleting,
  assignmentFailed,
  deleteFailed,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: ReceiptCardProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  // A Beleg with nothing for the return needs no year (ADR-0097): the assignment line would only add noise.
  const needsYear = receipt.processing.reason === 'bankliste' || (receipt.processing.state !== 'nichts_verwertbar' && receipt.processing.state !== 'verworfen')
  const switchToTab = useOptionalSwitchToTab()
  const setTaxYear = useOptionalSetTaxYear()
  const filledText = useFilledText()
  const [fileMissing, setFileMissing] = useState(false)
  const entry = reader.entries[receipt.id]
  const reading = entry?.phase != null
  const outcome = outcomeOfReceipt(receipt)
  const filled = filledText(receipt)
  const hasValues = receipt.filledFields.length > 0 || receipt.processing.pending > 0

  // Reads the stored original again on the device, here in the tab; its drafts wait in the owl.
  async function readAgain() {
    setFileMissing(false)
    const file = await storedReceiptFile(receipt)
    if (file === null) {
      setFileMissing(true)
      return
    }
    await reader.read(receipt.id, file, receipt.id)
  }

  function openDrafts() {
    if (outcome.draftsTaxYear !== null && outcome.draftsTaxYear !== openYear) setTaxYear?.(outcome.draftsTaxYear)
    switchToTab?.('Owl')
  }

  return (
    <Card style={s.receiptCard}>
      <ReceiptHeader receipt={receipt} failed={assignmentFailed} />

      {/* What became of the Beleg (ADR-0097): from the server's state, never from a guess in the app. */}
      {reading ? (
        <Text style={s.processingText} accessibilityLiveRegion="polite" testID={`receipt-${receipt.id}-liest`}>
          {tr('belege.stand.liest')}
        </Text>
      ) : (
        <ReceiptOutcomeLines
          outcome={outcome}
          openYear={openYear}
          testIDPrefix={`receipt-${receipt.id}`}
          asking={entry?.question != null}
          onSwitchYear={setTaxYear ?? undefined}
          onOpenDrafts={switchToTab ? openDrafts : undefined}
        />
      )}
      {filled !== null ? (
        <Text style={s.filledText} testID={`receipt-${receipt.id}-gefuellt`}>
          {tr('belege.stand.gefuellt', { werte: filled })}
        </Text>
      ) : null}
      <ReceiptFormLinks fields={receipt.filledFields} />
      {entry?.question != null ? (
        <View testID={`receipt-${receipt.id}-zuordnung`}>
          <DocumentAssignmentCard
            question={entry.question.question}
            printed={entry.question.printed}
            busy={reading}
            error={entry.error}
            onChoose={(holder) => void reader.choose(receipt.id, holder)}
            onCreate={(role, details) => void reader.create(receipt.id, role, details)}
            onConfirmSelf={(takeName) => void reader.confirmSelf(receipt.id, takeName)}
          />
        </View>
      ) : null}
      {entry?.question == null && entry?.error != null ? (
        <Text style={s.konfliktBody} accessibilityRole="alert" testID={`receipt-${receipt.id}-lesefehler`}>
          {entry.error}
        </Text>
      ) : null}
      {needsYear ? <AssignmentSection busy={assigning} receipt={receipt} onAssign={onAssign} /> : null}
      <ReceiptOwner receipt={receipt} />

      <View style={s.cardFooter}>
        {receipt.hasFile && (
          <Button
            variant="ghost"
            onPress={() => onPreview(receipt)}
            style={s.compactButton}
            testID={`receipt-preview-${receipt.id}`}
          >
            {tr('belege.preview.open')}
          </Button>
        )}
        {receipt.hasFile && canReadAgain(outcome) && entry?.question == null ? (
          <Button
            variant="ghost"
            onPress={() => void readAgain()}
            disabled={reading}
            style={s.compactButton}
            testID={`receipt-eule-${receipt.id}`}
          >
            {tr(reading ? 'belege.eule.liest' : 'belege.eule.lesen')}
          </Button>
        ) : null}
        {!confirmingDelete ? (
          <Button
            variant="leise"
            onPress={onRequestDelete}
            style={s.compactButton}
            testID={`receipt-delete-${receipt.id}`}
          >
            {tr('belege.delete.button')}
          </Button>
        ) : null}
      </View>
      {confirmingDelete ? (
        <DeleteConfirm receipt={receipt} filled={filled} hasValues={hasValues} deleting={deleting} onConfirm={onConfirmDelete} onCancel={onCancelDelete} />
      ) : null}
      {fileMissing && (
        <Text style={s.konfliktBody} accessibilityLiveRegion="polite" testID={`receipt-eule-fehler-${receipt.id}`}>
          {tr('belege.eule.ergebnis.unreadable')}
        </Text>
      )}
      {deleteFailed && <Text style={s.konfliktBody}>{tr('belege.delete.error')}</Text>}
    </Card>
  )
}

/**
 * Deleting a Beleg that filled values (ADR-0097 §6): the app names them and asks whether they go too,
 * „ja“ first. A Beleg without values keeps the plain two-step confirmation.
 */
function DeleteConfirm({
  receipt,
  filled,
  hasValues,
  deleting,
  onConfirm,
  onCancel,
}: {
  readonly receipt: ReceiptResponseDto
  readonly filled: string | null
  readonly hasValues: boolean
  readonly deleting: boolean
  readonly onConfirm: (takeBackValues: boolean) => void
  readonly onCancel: () => void
}) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const pending = receipt.processing.pending
  if (!hasValues) {
    return (
      <View style={s.deleteConfirmRow}>
        <Text style={s.deleteConfirmText}>{tr('belege.delete.confirmQuestion')}</Text>
        <Button onPress={() => onConfirm(false)} disabled={deleting} style={s.compactButton} testID={`receipt-delete-confirm-${receipt.id}`}>
          {deleting ? tr('belege.delete.deleting') : tr('belege.delete.confirmYes')}
        </Button>
        <Button variant="ghost" onPress={onCancel} disabled={deleting} style={s.compactButton}>
          {tr('belege.delete.confirmCancel')}
        </Button>
      </View>
    )
  }
  const question =
    filled !== null
      ? [tr('belege.delete.mitWerten', { werte: filled }), ...(pending > 0 ? [tr('belege.delete.auchVorschlaege', { count: pending })] : [])].join(' ')
      : tr('belege.delete.mitVorschlaegen', { count: pending })
  return (
    <View style={s.deleteConfirmBlock} testID={`receipt-delete-frage-${receipt.id}`}>
      <Text style={s.deleteConfirmText}>{question}</Text>
      <View style={s.deleteConfirmRow}>
        <Button onPress={() => onConfirm(true)} disabled={deleting} style={s.compactButton} testID={`receipt-delete-werte-${receipt.id}`}>
          {deleting ? tr('belege.delete.deleting') : tr('belege.delete.werteEntfernen')}
        </Button>
        <Button variant="leise" onPress={() => onConfirm(false)} disabled={deleting} style={s.compactButton} testID={`receipt-delete-nur-beleg-${receipt.id}`}>
          {tr('belege.delete.nurBeleg')}
        </Button>
        <Button variant="ghost" onPress={onCancel} disabled={deleting} style={s.compactButton}>
          {tr('belege.delete.confirmCancel')}
        </Button>
      </View>
    </View>
  )
}
