import { useReceiptAssignments } from './useReceiptAssignments'
import { useMemo, useState } from 'react'
import { FlatList, ScrollView, View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, Chip, Pill, useTheme, useBreakpoint } from '@steuereule/ui'
import { CreateReceiptDtoKind, useReceiptControllerDelete, getReceiptControllerListQueryKey, type ReceiptResponseDto, invalidateTaxYear } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { ReceiptPickerButton } from '../shared/ReceiptPickerButton'
import { BusinessReceiptUpload } from '../business/BusinessReceiptUpload'
import { detectDocumentMimeType } from '../../lib/documentOcr'
import { LoadingState, LoadFailedState } from '../shared/ScreenState'
import { triggerSaveErrorHaptic } from '../shared/saveFeedback'
import { SaveFailedNotice } from '../shared/SaveFailedNotice'
import { useApiFailureMessage } from '../../net/apiFailure'
import { ReceiptFileModal } from '../shared/ReceiptFileModal'
import { useOptionalShellTaxYear } from '../../navigation/ShellState'
import { storeReceipt } from '../../lib/receipts/storeReceipt'
import { filledFieldsByYear } from '../../lib/receipts/receiptOutcome'
import { useReceiptInbox } from '../../lib/receipts/useReceiptInbox'
import { useReceiptReader, type ReceiptReader } from '../../lib/receipts/useReceiptReader'
import { defaultTaxYear } from '../../config/taxYear'
import { makeStyles } from './ReceiptsScreen.styles'
import { ReceiptCard } from './ReceiptCard'
import { BescheidPicker } from './BescheidPicker'
import { FOLDER_LABEL_KEYS, type ReceiptFolderCategory } from './receiptFolders'
export type { ReceiptFolderCategory } from './receiptFolders'

export function ReceiptsScreen() {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const { assign, busy, failure } = useReceiptAssignments()
  const deleteReceipt = useReceiptControllerDelete()
  const openYear = useOptionalShellTaxYear() ?? defaultTaxYear()
  // Every Beleg is read after its upload (ADR-0097 §4): the reader keeps each one's progress and question.
  const reader = useReceiptReader({ taxYear: openYear })

  const [previewReceipt, setPreviewReceipt] = useState<{ readonly id: string; readonly fileName: string } | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deleteErrorId, setDeleteErrorId] = useState<string | null>(null)
  const [deleteResult, setDeleteResult] = useState<string | null>(null)
  const [activeFolder, setActiveFolder] = useState<ReceiptFolderCategory>('alle')
  // The server filters by folder and counts over every Beleg; the screen only shows the pages it loaded.
  const query = useReceiptInbox({ folder: activeFolder === 'alle' ? undefined : activeFolder })

  const receipts = useMemo(() => query.data?.pages.flatMap(page => page.items) ?? [], [query.data])

  if (query.isPending) {
    return <LoadingState bp={bp} label={tr('belege.loading')} />
  }
  if (query.isError || query.data === undefined) {
    return <LoadFailedState bp={bp} error={query.error} onRetry={() => void query.refetch()} />
  }

  const counts = query.data.pages[0]!.counts
  // „Offen“ is what is not fully processed yet (ADR-0097 §1), no longer what has no year.
  const open = counts.open

  // Proposals that only wait for a yes: one tap takes them all (a conflict stays the user's own decision).
  const proposals = counts.proposals

  const failedYears = new Map(failure?.failed.map(({ id, taxYear }) => [id, taxYear]))
  const retry = failure ? proposals.filter(({ id, taxYear }) => failedYears.get(id) === taxYear) : []

  async function handleDelete(receipt: ReceiptResponseDto, takeBackValues: boolean) {
    const id = receipt.id
    setDeleteErrorId(null)
    setDeleteResult(null)
    try {
      const response = await deleteReceipt.mutateAsync({ id, params: { takeBackValues } })
      setConfirmDeleteId(null)
      if (previewReceipt?.id === id) {
        setPreviewReceipt(null)
      }
      setDeleteResult(deleteResultText(receipt, takeBackValues, response.data))
      // Values taken back leave the years they were filled in; the inbox itself belongs to every year.
      const years = new Set([openYear, ...filledFieldsByYear(receipt.filledFields).map((group) => group.taxYear)])
      await Promise.all([...years].map((year) => invalidateTaxYear(queryClient, year)))
    } catch {
      triggerSaveErrorHaptic()
      setDeleteErrorId(id)
    }
  }

  /** What the delete did, honestly: how many values went, how many drafts were withdrawn, what stays. */
  function deleteResultText(receipt: ReceiptResponseDto, takeBackValues: boolean, data: { readonly takenBack?: number; readonly withdrawn?: number }): string {
    const hadValues = receipt.filledFields.length > 0 || receipt.processing.pending > 0
    if (!hadValues) return tr('belege.delete.ergebnis.geloescht', { datei: receipt.fileName })
    if (!takeBackValues) return tr('belege.delete.ergebnis.werteBleiben', { datei: receipt.fileName })
    const takenBack = data.takenBack ?? 0
    const withdrawn = data.withdrawn ?? 0
    const parts = [
      tr('belege.delete.ergebnis.geloescht', { datei: receipt.fileName }),
      ...(takenBack > 0 ? [tr('belege.delete.ergebnis.entfernt', { count: takenBack })] : []),
      ...(withdrawn > 0 ? [tr('belege.delete.ergebnis.zurueckgezogen', { count: withdrawn })] : []),
    ]
    const changedSince = takenBack < receipt.filledFields.length
    return [parts.join(' · '), ...(changedSince ? [tr('belege.delete.ergebnis.geaendert')] : [])].join(' ')
  }

  const header = (
    <>
      <Appbar open={open} />
      <UploadCard reader={reader} />
      {busy ? <Text accessibilityLiveRegion="polite">{tr('belege.sammel.busy')}</Text> : null}
      <SaveFailedNotice visible={failure !== null} error={failure?.error} />
      {failure && (failure.total > 1 || retry.length > 0) ? (
        <View style={styles.bulkRow}>
          <Text accessibilityLiveRegion="polite" style={styles.bulkText}>
            {tr('belege.sammel.result', { done: failure.total - failure.failed.length, total: failure.total })}
          </Text>
          {retry.length > 0 && (
            <Button disabled={busy} onPress={() => void assign(retry)} style={styles.compactButton}>
              {tr('belege.sammel.retry', { count: retry.length })}
            </Button>
          )}
        </View>
      ) : null}
      {deleteResult !== null ? (
        <Text style={styles.deleteResultText} accessibilityLiveRegion="polite" testID="belege-delete-ergebnis">
          {deleteResult}
        </Text>
      ) : null}
      {proposals.length > 1 && !retry.length && !query.isPlaceholderData ? (
        <View style={styles.bulkRow} testID="belege-sammel-zuordnung">
          <Text style={styles.bulkText}>{tr('belege.sammel.text', { count: proposals.length })}</Text>
          <Button
            onPress={() => void assign(proposals)}
            disabled={busy}
            style={styles.compactButton}
            testID="belege-alle-zuordnen"
          >
            {tr('belege.sammel.cta', { count: proposals.length })}
          </Button>
        </View>
      ) : null}
      <FolderFilter counts={counts} activeFolder={activeFolder} setActiveFolder={setActiveFolder} />
      <ReceiptFileModal
        receiptId={previewReceipt?.id ?? null}
        {...(previewReceipt?.fileName ? { fileName: previewReceipt.fileName } : {})}
        onClose={() => setPreviewReceipt(null)}
      />
      {query.isPlaceholderData ? (
        <Text accessibilityLiveRegion="polite">{tr('belege.loading')}</Text>
      ) : counts.total === 0 ? (
        <Empty />
      ) : receipts.length === 0 ? (
        <View>
          <Text accessibilityLiveRegion="polite">{tr('belege.ordner.empty')}</Text>
          <Button onPress={() => setActiveFolder('alle')}>{tr('belege.ordner.alle')}</Button>
        </View>
      ) : null}
    </>
  )
  return (
    <FlatList
      contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen}
      testID="screen-container"
      data={query.isPlaceholderData ? [] : receipts}
      keyExtractor={(receipt) => receipt.id}
      ListHeaderComponent={header}
      windowSize={7}
      initialNumToRender={12}
      renderItem={({ item: receipt }) => (
        <ReceiptCard
          receipt={receipt}
          reader={reader}
          openYear={openYear}
          onAssign={(id, taxYear, proposalDismissed = false) => void assign([{ id, taxYear, proposalDismissed }])}
          assigning={busy}
          onPreview={(r) => setPreviewReceipt({ id: r.id, fileName: r.fileName })}
          confirmingDelete={confirmDeleteId === receipt.id}
          deleting={deleteReceipt.isPending && confirmDeleteId === receipt.id}
          deleteFailed={deleteErrorId === receipt.id}
          onRequestDelete={() => {
            setDeleteErrorId(null)
            setDeleteResult(null)
            setConfirmDeleteId(receipt.id)
          }}
          onCancelDelete={() => {
            setDeleteErrorId(null)
            setConfirmDeleteId(null)
          }}
          onConfirmDelete={(takeBackValues) => void handleDelete(receipt, takeBackValues)}
        />
      )}
      ListFooterComponent={!query.isPlaceholderData && query.hasNextPage ? (
        <Button onPress={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage} style={styles.compactButton} testID="belege-mehr-laden">
          {tr(query.isFetchingNextPage ? 'belege.mehrLaden.laedt' : 'belege.mehrLaden.cta')}
        </Button>
      ) : <></>}
    />
  )
}

function Appbar({ open }: { readonly open: number }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  return (
    <View style={s.appbar}>
      <Text style={s.appbarTitle} accessibilityRole="header">{tr('belege.appbarTitle')}</Text>
      <Pill>{tr('belege.offen', { count: open })}</Pill>
    </View>
  )
}

/**
 * One way in for every document: no kind to pick, the reading recognises it (ADR-0097 §4). Each file is
 * stored, then read with its drafts staged, like a chat upload; the card of the Beleg says what came of it.
 */
function UploadCard({ reader }: { readonly reader: ReceiptReader }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const queryClient = useQueryClient()
  const [uploading, setUploading] = useState(false)
  const [statusMessage, setStatusMessage] = useState<{ readonly kind: 'ok' | 'error'; readonly text: string } | null>(null)
  const uploadYear = useOptionalShellTaxYear() ?? defaultTaxYear()
  const failureMessage = useApiFailureMessage()

  async function handleFileSelected(file: File | undefined) {
    if (!file) return
    setStatusMessage(null)

    const detectedMime = detectDocumentMimeType(new Uint8Array(0), file.type, file.name)
    if (detectedMime === null) {
      triggerSaveErrorHaptic()
      setStatusMessage({ kind: 'error', text: tr('belege.upload.errorUnsupported') })
      return
    }

    setUploading(true)
    const stored = await storeReceipt(file, CreateReceiptDtoKind.Sonstiges)
    setUploading(false)
    if (!stored.ok) {
      // WEB-10: a 413 names the 10 MB limit, a 429 says when to retry, only a dropped request blames the connection.
      triggerSaveErrorHaptic()
      setStatusMessage({ kind: 'error', text: failureMessage(stored.error, { offline: tr('belege.upload.errorFailed') }) })
      return
    }
    setStatusMessage({ kind: 'ok', text: tr('belege.upload.success') })
    void queryClient.invalidateQueries({ queryKey: getReceiptControllerListQueryKey() })
    await reader.read(stored.id, file, stored.id)
  }

  return (
    <Card style={s.uploadCard} testID="belege-upload-card">

      <View style={s.uploadControls}>
        <ReceiptPickerButton
          onFile={(file) => void handleFileSelected(file)}
          disabled={uploading}
          testID="belege-upload-cta"
          inputTestID="belege-file-input"
        >
          {uploading ? tr('belege.upload.uploading') : tr('belege.upload.cta')}
        </ReceiptPickerButton>
      </View>

      <Text style={s.uploadBody} testID="belege-upload-grenze">{tr('belege.upload.limit')}</Text>

      {statusMessage !== null && (
        <Text style={statusMessage.kind === 'ok' ? s.uploadOkText : s.uploadErrText} accessibilityLiveRegion="polite" testID="belege-upload-status">
          {statusMessage.text}
        </Text>
      )}
      <BescheidPicker reader={reader} />
      <BusinessReceiptUpload taxYear={uploadYear} onlyForSelfEmployed />
    </Card>
  )
}

function Empty() {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  return (
    <View style={s.emptyBlock}>
      <Text style={s.emptyHeading}>{tr('belege.empty.heading')}</Text>
      <Text style={s.emptyBody}>{tr('belege.empty.message')}</Text>
    </View>
  )
}

function FolderFilter({ counts, activeFolder, setActiveFolder }: {
  counts: { total: number; folders: Record<Exclude<ReceiptFolderCategory, 'alle'>, number> }
  activeFolder: ReceiptFolderCategory
  setActiveFolder: (folder: ReceiptFolderCategory) => void
}) {
  const styles = makeStyles(useTheme())
  const { t: tr } = useTranslation(APP_NS)
  if (counts.total === 0) return null
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.folderScroll}
      contentContainerStyle={styles.folderRow}
      testID="belege-ordner-filter"
    >
      {(['alle', 'einkuenfte', 'vorsorge', 'bescheide', 'weitere'] as const).map((folder) => {
        const count = folder === 'alle' ? counts.total : counts.folders[folder]
        return (
          <Chip
            key={folder}
            active={activeFolder === folder}
            onPress={() => setActiveFolder(folder)}
            testID={`belege-ordner-${folder}`}
          >
            {`${tr(FOLDER_LABEL_KEYS[folder])} (${count})`}
          </Chip>
        )
      })}
    </ScrollView>
  )
}
