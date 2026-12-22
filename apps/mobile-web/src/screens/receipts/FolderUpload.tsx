import { readReceiptInbox } from '../../lib/receipts/useReceiptInbox'
import { useEffect, useRef, useState } from 'react'
import { useOptionalSetTaxYear } from '../../navigation/ShellState'
import { Platform, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, useTheme } from '@steuereule/ui'
import { getReceiptControllerListQueryKey, uploadReceiptFile } from '@steuereule/api-client'
import { ReceiptPickerButton, BUSINESS_RECEIPT_ACCEPT } from '../shared/ReceiptPickerButton'
import { APP_NS } from '../../i18n/resources'
import { uploadFailureError } from '../../lib/receipts/uploadFailure'
import { classifyApiFailure, useApiFailureMessage } from '../../net/apiFailure'
import type { ReceiptReader } from '../../lib/receipts/useReceiptReader'
import { outcomeOfParse } from '../../lib/receipts/receiptOutcome'
import { importSchedule, folderSummary, inspectFolder, runFolder, FolderReadError, states, type FolderStatus, type FolderEntry } from './folderImport'

type Props = { reader: ReceiptReader; year: number; disabled: boolean; busy: (active: boolean) => void }

// Only opaque references in this tab. The authenticated inbox must still confirm each one.
function marker(year: number, id: string, value?: string) {
  try {
    const key = 'folder.' + year + '.' + id
    if (value) globalThis.sessionStorage?.setItem(key, value)
    return globalThis.sessionStorage?.getItem(key)
  } catch { return null }
}

async function currentOriginals(year: number) {
  const prior = new Map<string, { id:string; fields:number;year?:number|null|undefined }>()
  for (const item of await readReceiptInbox()) {
    const key = marker(year, item.id)
    if (!key || item.duplicateOf || ['neu', 'nicht_lesbar'].includes(item.processing.state)) continue
    prior.set(key, { id: item.id,year:item.processing.draftsTaxYear ?? item.assignment.taxYear, fields: item.processing.pending + item.processing.applied })
  }
  return prior
}

export function FolderUpload(props: Props) {
  const { t } = useTranslation(APP_NS)
  const [open, setOpen] = useState(false)
  return <>
    <Button variant="leise" disabled={props.disabled} testID="folder-toggle" onPress={() => setOpen(!open)}>
      {t(open ? 'folderRun.close' : 'folderRun.action')}
    </Button>
    {open && <FolderRun {...props} />}
  </>
}

function FolderRun({ reader, year, busy, disabled }: Props) {
  const { t } = useTranslation(APP_NS)
  const switchYear = useOptionalSetTaxYear()
  const failureMessage = useApiFailureMessage()
  const theme = useTheme()
  const client = useQueryClient()
  const [entries, setEntries] = useState<FolderEntry[]>([])
  const [filter, setFilter] = useState<FolderStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [pause, setPause] = useState(0)
  const stop = useRef(false)
  useEffect(() => () => { stop.current = true }, [])
  const totals = folderSummary(entries)
  const supportsFolder = Platform.OS === 'web' && typeof document !== 'undefined' && 'webkitdirectory' in document.createElement('input')
  async function select(files: File[]) {
    setLoading(true)
    setEntries([])
    setError('')
    setFilter(null)
    try {
      const prior = await currentOriginals(year)
      setEntries(await inspectFolder(files, key => prior.get(key)))
      if (!files.length) setError(t('folderRun.empty'))
    } catch (reason) { setError(failureMessage(reason)) }
    finally { setLoading(false) }
  }
  function rejected(reason:unknown) {
    const failure = classifyApiFailure(reason)
    if (['rate-limited','offline','session-expired','account-required','conflict'].includes(failure.kind)) stop.current = true
    return new FolderReadError(failureMessage(reason))
  }
  async function processFile(file: File) {
    const result = await uploadReceiptFile({ file, fileName: file.name.normalize('NFC'), kind: 'Sonstiges', resume: true })
    if (!result.ok) throw rejected(uploadFailureError(result))
    const { id, processing, assignment } = result.data
    if (!['neu', 'nicht_lesbar'].includes(processing.state) || (assignment.taxYear != null && assignment.taxYear !== year)) return { id, year:processing.draftsTaxYear ?? assignment.taxYear, fields: processing.applied + processing.pending }
    // A user pause finishes the current file, leaving the next one untouched.
    const parsed = await reader.read(id, file, id)
    if (!parsed.ok) throw parsed.error ? rejected(parsed.error) : new FolderReadError(t('folderRun.missing'))
    const outcome = outcomeOfParse(parsed.response)
    if (outcome.state === 'nicht_lesbar') throw new FolderReadError(t('folderRun.missing'))
    return { id, year:outcome.draftsTaxYear, fields: outcome.pending + outcome.applied }
  }
  async function execute() {
    stop.current = false
    setRunning(true)
    busy(true)
    const schedule = importSchedule()
    async function ready() {
      while (!stop.current && schedule.wait()>0) {
        setPause(Math.ceil(schedule.wait()/1000))
        await new Promise(resolve=>setTimeout(resolve,Math.min(schedule.wait(),1000)))
      }
      setPause(0)
      return !stop.current
    }
    try {
      await runFolder(entries, processFile, item => {
        schedule.finished()
        if (item.id && item.key) marker(year, item.id, item.key)
        setEntries([...entries])
      }, () => stop.current, ready)
    } finally {
      busy(false)
      setRunning(false)
      void client.invalidateQueries({ queryKey: getReceiptControllerListQueryKey() })
    }
  }
  const picker = { multiple: true, accept: BUSINESS_RECEIPT_ACCEPT, disabled: disabled || loading, onFiles: (files: File[]) => void select(files), onFile: (file: File) => void select([file]) }
  return <View style={{ gap: theme.space.s2 }}>
    <Text>{t('folderRun.explain')}</Text>
    {supportsFolder && <ReceiptPickerButton {...picker} testID="folder-pick" directory>{t('folderRun.folder')}</ReceiptPickerButton>}
    <ReceiptPickerButton {...picker} testID="folder-files" variant="leise">{t('folderRun.files')}</ReceiptPickerButton>
    {loading && <Text>{t('folderRun.scanning')}</Text>}
    {!!error && <Text accessibilityRole="alert">{error}</Text>}
    {!!entries.length && <>
      <Text testID="folder-summary" accessibilityLiveRegion="polite">{t('folderRun.info', { count: entries.length, fields: totals.fields, year })}</Text>
      {pause>0 && <Text>{t('folderRun.pause',{seconds:pause})}</Text>}
      {running ? <Button testID="folder-stop" onPress={() => { stop.current = true }}>{t('folderRun.stop')}</Button> :
        <Button testID="folder-start" disabled={disabled || !totals.open && !totals.failed} onPress={() => void execute()}>
          {t(totals.recognized || totals.failed ? 'folderRun.resume' : 'folderRun.start')}
        </Button>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s1 }}>
        {states.map(state => <Button key={state} testID={'folder-' + state} variant={filter === state ? 'leise' : 'ghost'} onPress={() => setFilter(filter === state ? null : state)}>
          {t(`folderRun.${state}`) + ' · ' + totals[state]}
        </Button>)}
      </View>
      {filter && <Button variant="ghost" onPress={() => setFilter(null)}>{t('folderRun.more')}</Button>}
      {entries.map((entry, index) => !filter || entry.state === filter ?
        <View key={index}><Text>{index + 1} · {entry.file.webkitRelativePath || entry.file.name} · {t(`folderRun.${entry.state}`)}{entry.issue ? ' · ' + entry.issue : ''}</Text>
        {entry.year && entry.year !== year && <Button variant="ghost" disabled={running || !switchYear} onPress={() => switchYear?.(entry.year!)}>{t('folderRun.year',{year:entry.year})}</Button>}</View> : null)}
    </>}
  </View>
}
