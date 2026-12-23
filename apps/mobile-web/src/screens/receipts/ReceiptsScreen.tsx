import { OfficeEntry } from './OfficeEntry'
import { DecisionEntry } from '../../documents/DecisionEntry'
import { type Assignment, useReceiptAssignments } from './useReceiptAssignments'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, ScrollView, View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, Chip, Pill, useTheme, useBreakpoint } from '@steuereule/ui'
import { CreateReceiptDtoKind, useReceiptControllerDelete, getReceiptControllerListQueryKey, type ReceiptResponseDto, invalidateTaxYear } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { FolderUpload } from './FolderUpload'
import { EvidenceReview } from './EvidenceReview'
import { ReceiptPickerButton } from '../../documents/ReceiptPickerButton'
import { BusinessReceiptUpload } from '../business/BusinessReceiptUpload'
import { detectDocumentMimeType } from '../../lib/documentOcr'
import { LoadingState, LoadFailedState } from '../shared/ScreenState'
import { triggerSaveErrorHaptic } from '../../forms/saveFeedback'
import { SaveFailedNotice } from '../shared/SaveFailedNotice'
import { useApiFailureMessage } from '../../net/apiFailure'
import { ReceiptFileModal } from '../../documents/ReceiptFileModal'
import type { AppTabParamList } from '../../routing/routes'
import { useOptionalShellTaxYear } from '../../routing/ShellState'
import { UnreadableReceiptFile } from '../../net/uploadFailure'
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

function useVisibleReceipts(openYear: number, filterRequest?: AppTabParamList['Receipts']) {
  const [activeFolder, setActiveFolder] = useState<ReceiptFolderCategory>('alle')
  const [focused, setFocused] = useState<string | null>(null)
  useEffect(() => setFocused(null), [openYear])
  const [unassigned, setUnassigned] = useState(filterRequest?.unassigned === true)
  useEffect(() => {
    if (filterRequest) {
      setFocused(null)
      setActiveFolder('alle')
      setUnassigned(filterRequest.unassigned === true)
    }
  }, [filterRequest])
  // The server filters by folder and counts over every Beleg; the screen only shows the pages it loaded.
  const query = useReceiptInbox({ folder: activeFolder === 'alle' ? undefined : activeFolder })

  const loaded = useMemo(() => query.data?.pages.flatMap(page => page.items) ?? [], [query.data])
  const selected = focused && loaded.find(doc => doc.id === focused)
  const receipts = selected ? [selected] : unassigned ? loaded.filter((receipt) => receipt.assignment.kind !== 'zugeordnet') : loaded
  const looking = shouldFetchUnassigned()
  function shouldFetchUnassigned() {
    return unassigned && !receipts.length && query.hasNextPage && !query.isError && !query.isPlaceholderData
  }
  useEffect(() => {
    if (looking && !query.isFetching) void query.fetchNextPage()
  }, [looking, query.isFetching, query.fetchNextPage, loaded.length])
  return { activeFolder, setActiveFolder, setFocused, unassigned, setUnassigned, query, selected, receipts, looking }
}

export function ReceiptsScreen({ filterRequest }: { readonly filterRequest?: AppTabParamList['Receipts'] } = {}) {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const assignments = useReceiptAssignments()
  const { assign, busy, failure } = assignments
  const deleteReceipt = useReceiptControllerDelete()
  const openYear = useOptionalShellTaxYear() ?? defaultTaxYear()
  // Every Beleg is read after its upload (ADR-0097 §4): the reader keeps each one's progress and question.
  const reader = useReceiptReader({ taxYear: openYear })

  const [previewReceipt, setPreviewReceipt] = useState<{ readonly id: string; readonly fileName: string } | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deleteErrorId, setDeleteErrorId] = useState<string | null>(null)
  const [deleteResult, setDeleteResult] = useState<string | null>(null)
  const { activeFolder, setActiveFolder, setFocused, unassigned, setUnassigned, query, selected, receipts, looking } = useVisibleReceipts(openYear, filterRequest)

  const list = useRef<FlatList<ReceiptResponseDto>>(null)
  useEffect(() => {
    if (filterRequest) list.current?.scrollToOffset({ offset: 0, animated: false })
  }, [filterRequest])

  if (query.isPending) {
    return <LoadingState bp={bp} label={tr('belege.loading')} />
  }
  if (query.isError || query.data === undefined) {
    return <LoadFailedState bp={bp} error={query.error} onRetry={() => void query.refetch()} />
  }

  const counts = query.data.pages[0]!.counts
  // „Offen“ is what is not fully processed yet (ADR-0097 §1), no longer what has no year.
  const open = !unassigned && activeFolder === 'alle' ? counts.open : 0

  const failedIds = new Set(failure?.failed.map(item => item.id))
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

  const upload = !selected && <UploadCard key={openYear} reader={reader} />
  const header = (
    <>
      <Appbar open={open} />
      {filterRequest?.upload && upload}
      <UnassignedFilter count={counts.unassigned} active={unassigned} toggle={() => {
        setFocused(null)
        setActiveFolder('alle')
        setUnassigned(!unassigned)
      }} />
      <DecisionEntry year={openYear} focus={id => { setActiveFolder('alle'); setUnassigned(false); setFocused(id) }} />
      <OfficeEntry reader={reader} key={'post-' + openYear} year={openYear} />
      <EvidenceReview key={'review-' + openYear} year={openYear} focus={r => {
        setActiveFolder('alle')
        setUnassigned(false)
        setFocused(r.id)
      }} preview={r => setPreviewReceipt({ id: r.id, fileName: r.fileName })} />
      {selected ? <Button testID="evidence-reset" onPress={() => setFocused(null)}>{tr('evidenceReview.reset')}</Button> :
        !filterRequest?.upload && upload}
      <AssignmentActions state={assignments} proposals={counts.proposals} refreshing={query.isFetching} placeholder={query.isPlaceholderData} />
      {deleteResult !== null ? (
        <Text style={styles.deleteResultText} accessibilityLiveRegion="polite" testID="belege-delete-ergebnis">
          {deleteResult}
        </Text>
      ) : null}
      {selected ? null : unassigned ? <Text style={styles.deleteResultText}>{tr('cockpit.eingang.belege', { count: counts.unassigned })}</Text> : <FolderFilter counts={counts} activeFolder={activeFolder} setActiveFolder={setActiveFolder} />}
      <ReceiptFileModal
        receiptId={previewReceipt?.id ?? null}
        {...(previewReceipt?.fileName ? { fileName: previewReceipt.fileName } : {})}
        onClose={() => setPreviewReceipt(null)}
      />
      <ListStatus loading={query.isPlaceholderData || looking} total={counts.total} empty={!receipts.length}
        reset={() => { setUnassigned(false); setActiveFolder('alle') }} />
    </>
  )
  return (
    <FlatList
      ref={list}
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
          onAssign={assignment => void assign([assignment])}
          assignmentFailed={failedIds.has(receipt.id)}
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
      ListFooterComponent={!selected && !query.isPlaceholderData && query.hasNextPage ? (
        <Button onPress={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage} style={styles.compactButton} testID="belege-mehr-laden">
          {tr(query.isFetchingNextPage ? 'belege.mehrLaden.laedt' : 'belege.mehrLaden.cta')}
        </Button>
      ) : <></>}
    />
  )
}

function UnassignedFilter({ count, active, toggle }: { count: number; active: boolean; toggle: () => void }) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  if (!count && !active) return null
  return <Button variant="ghost" testID="belege-ohne-jahr" style={{ marginBottom: t.space.s3 }} onPress={toggle}>
    {active ? tr('belege.alleAnzeigen') : tr('cockpit.eingang.belege', { count })}
  </Button>
}

function ListStatus({ loading, total, empty, reset }: { loading: boolean; total: number; empty: boolean; reset: () => void }) {
  const { t: tr } = useTranslation(APP_NS)
  if (loading) return <Text accessibilityLiveRegion="polite">{tr('belege.loading')}</Text>
  if (total === 0) return <Empty />
  if (!empty) return null
  return <View>
    <Text accessibilityLiveRegion="polite">{tr('belege.ordner.empty')}</Text>
    <Button onPress={reset}>{tr('belege.ordner.alle')}</Button>
  </View>
}

function Appbar({ open }: { readonly open: number }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  return (
    <View style={s.appbar}>
      <Text style={s.appbarTitle} accessibilityRole="header">{tr('belege.appbarTitle')}</Text>
      {open > 0 ? <Pill>{tr('belege.offen', { count: open })}</Pill> : null}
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
  type BatchEntry = { name: string; error?: string; retry?: File; stored?: boolean; read?: boolean }
  const [results, setResults] = useState<Record<number, BatchEntry>>({})
  const nextId = useRef(0)
  const uploadYear = useOptionalShellTaxYear() ?? defaultTaxYear()
  const failureMessage = useApiFailureMessage()

  const queue = useRef<Promise<void>>(Promise.resolve())
  const waiting = useRef(0)
  function enqueue(file: File, retry?: number) {
    if (retry !== undefined && waiting.current > 0) return
    if (waiting.current === 0 && retry === undefined) setResults({})
    const id = retry ?? ++nextId.current
    const name = file.name.normalize('NFC')
    const update = (outcome: Omit<BatchEntry, 'name'>) => setResults(previous => ({ ...previous, [id]: { name, ...outcome } }))
    update({})
    waiting.current += 1
    setUploading(true)
    queue.current = queue.current.then(async () => {
      let storedId: string | null = null
      try {
        if (detectDocumentMimeType(new Uint8Array(0), file.type, name) === null) {
          triggerSaveErrorHaptic()
          update({ error: tr('belege.upload.errorUnsupported') })
          return
        }
        const stored = await storeReceipt(file, CreateReceiptDtoKind.Sonstiges)
        if (!stored.ok) {
          triggerSaveErrorHaptic()
          update({ ...(stored.error instanceof UnreadableReceiptFile ? {} : { retry: file }), error: failureMessage(stored.error, { offline: tr('belege.upload.errorFailed') }) })
          return
        }
        // Once stored, a retry must read the card's original, never upload another copy.
        storedId = stored.id
        update({ stored: true })
        void queryClient.invalidateQueries({ queryKey: getReceiptControllerListQueryKey() })
        const result = await reader.read(stored.id, file, stored.id)
        update({ stored: true, read: result.ok })
      } catch {
        update(storedId ? { stored: true, read: false } : { retry: file, error: tr('belege.upload.errorFailed') })
      } finally {
        waiting.current -= 1
        if (!waiting.current) setUploading(false)
      }
    })
  }
  const batch = Object.entries(results)
  return (
    <Card style={s.uploadCard} testID="belege-upload-card">

      <View style={s.uploadControls}>
        <ReceiptPickerButton
          multiple
          onFile={enqueue}
          disabled={uploading}
          testID="belege-upload-cta"
          inputTestID="belege-file-input"
        >
          {uploading ? tr('belege.upload.uploading') : tr('belege.upload.cta')}
        </ReceiptPickerButton>
      </View>

      <FolderUpload year={uploadYear} reader={reader} disabled={uploading} busy={setUploading} />
      <Text style={s.uploadBody} testID="belege-upload-grenze">{tr('belege.upload.limit')}</Text>

      {batch.length > 0 ? (
        <View testID="belege-upload-status" accessibilityLiveRegion="polite">
          {batch.map(([id, entry], index) => (
            <View key={id} style={{ gap: t.space.s1 }}>
              {batch.length > 1 || entry.error ? <Text style={s.uploadBody}>{batch.length > 1 ? `${index + 1}/${batch.length} · ` : ''}{entry.name}</Text> : null}
              {entry.error ? (
                <Text accessibilityRole="alert" style={s.uploadErrText}>{entry.error}</Text>
              ) : (
                <Text style={entry.read === false ? s.uploadErrText : s.uploadOkText}>
                  {tr(entry.read === false ? 'belege.eule.ergebnis.unreadable' : entry.stored ? 'belege.upload.success' : 'belege.upload.uploading')}
                </Text>
              )}
              {entry.retry ? (
                <Button variant="ghost" disabled={uploading} testID={`belege-upload-retry-${id}`} onPress={() => enqueue(entry.retry!, Number(id))}>
                  {tr('belege.upload.retry', { datei: entry.name })}
                </Button>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      <BescheidPicker reader={reader} year={uploadYear} />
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
  const bp = useBreakpoint()
  if (counts.total === 0) return null
  const folders = (['alle', 'einkuenfte', 'vorsorge', 'bescheide', 'weitere'] as const).map((folder) => {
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
})
  return bp === 's' ? (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.folderScroll}
      contentContainerStyle={styles.folderRow} testID="belege-ordner-filter">
      {folders}
    </ScrollView>
  ) : (
    <View style={[styles.folderScroll, styles.folderRow, { flexWrap: 'wrap' }]} testID="belege-ordner-filter">
      {folders}
    </View>
  )
}

function matchingProposals(proposals: readonly Assignment[], failed?: readonly Assignment[]) {
  if (!failed) return []
  const years = new Map(failed.filter(item => !item.proposalDismissed).map(item => [item.id, item.taxYear]))
  return proposals.filter(({ id, taxYear }) => years.get(id) === taxYear)
}

function AssignmentActions({ state, proposals, refreshing, placeholder }: {
  state: ReturnType<typeof useReceiptAssignments>
  proposals: readonly Assignment[]
  refreshing: boolean
  placeholder: boolean
}) {
  const styles = makeStyles(useTheme())
  const { t: tr } = useTranslation(APP_NS)
  const { assign, busy, failure } = state
  // Only transient failures of still-current suggestions can be retried.
  // Choosing a different year or dismissing a suggestion stays a manual decision.
  const retry = matchingProposals(proposals, failure?.retryable)
  const blocked = busy || placeholder || refreshing
  return (
    <>
      {busy ? <Text accessibilityLiveRegion="polite">{tr('belege.sammel.busy')}</Text> : null}
      <SaveFailedNotice visible={failure !== null} error={failure?.error} />
      {failure && (failure.total > 1 || retry.length > 0) ? (
        <View style={styles.bulkRow}>
          <Text accessibilityLiveRegion="polite" style={styles.bulkText}>
            {tr('belege.sammel.result', { done: failure.total - failure.failed.length, total: failure.total })}
          </Text>
          {retry.length > 0 && (
            <Button disabled={blocked} onPress={() => void assign(retry)} style={styles.compactButton}>
              {tr('belege.sammel.retry', { count: retry.length })}
            </Button>
          )}
        </View>
      ) : null}
      {proposals.length > 1 && !failure && !placeholder ? (
        <View style={styles.bulkRow} testID="belege-sammel-zuordnung">
          <Text style={styles.bulkText}>{tr('belege.sammel.text', { count: proposals.length })}</Text>
          <Button
            onPress={() => void assign(proposals)}
            disabled={blocked}
            style={styles.compactButton}
            testID="belege-alle-zuordnen"
          >
            {tr('belege.sammel.cta', { count: proposals.length })}
          </Button>
        </View>
      ) : null}
    </>
  )
}
