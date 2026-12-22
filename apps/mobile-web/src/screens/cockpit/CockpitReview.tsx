import { useCockpitLayout } from './HorizonFrame'
import { estimateMissingItems, missingItemText } from './cockpitFormat'
import { ReviewEvidence, useReviewSources } from './ReviewEvidence'
import { TaskActions } from './CockpitTask'
import { Reading } from './Reading'
import { useQueryClient } from '@tanstack/react-query'
import { invalidateTaxYear, type ReceiptLinkDto, type TaxEstimateDto } from '@steuereule/api-client'
import { useApiFailureMessage } from '../../net/apiFailure'
import { ReviewChoice } from './ReviewChoice'
import { StaleReview, writeChange, type Decision } from './reviewWrite'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Pressable, Text, View } from 'react-native'
import { Button, useTheme } from '@steuereule/ui'
import { useYearDraftControllerGet } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { tileById, type TileFacts } from '../shared/tiles'
import type { CockpitLoadedProps } from './CockpitLoaded'
import { ReviewRow } from './ReviewRow'
import { reviewTopics, travel, type Person, type Topic } from './reviewTopics'

function useCalendar(year: number, person: Person, enabled: boolean) {
  const result = useYearDraftControllerGet(year, 'calendar', { person }, { query: { enabled, retry: false } })
  return { payload: enabled && !result.isError ? result.data?.data.payload : undefined,
    pending: enabled && result.isPending, failed: enabled && result.isError, retry: result.refetch }
}

type Props = { view: string; show: (next: string) => void; links: ReceiptLinkDto[]; linkStatus: 'pending' | 'error' | 'success'; retryLinks: () => void; page: CockpitLoadedProps; estimate: TaxEstimateDto | null; facts: TileFacts; filed: boolean; children: (quiet?: boolean) => ReactNode }

export function CockpitReview({ page, links: receipts, linkStatus, retryLinks, facts, filed, children, estimate, view, show }: Props) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const { year, onOpenReceipts, onOpenSubmission, onOpenOwl } = page
  const a = useCalendar(year, 'A', !filed && !!facts.commute?.inputs)
  const b = useCalendar(year, 'B', !filed && !!facts.partner?.joint && !facts.partner.pending && !!facts.partner.commute?.inputs)
  const topics = reviewTopics(tr, year, facts, a.payload, b.payload)
  const proof = useReviewSources(year, topics, receipts)
  const [resolved, setResolved] = useState<Record<string, string>>({})
  const [deferred, setDeferred] = useState<string[]>([])
  const [why, setWhy] = useState(false)
  const [dates, setDates] = useState(false)
  const client = useQueryClient()
  const message = useApiFailureMessage()
  const [history, setHistory] = useState<Decision[]>([])
  const [failure, setFailure] = useState('')
  const [restoring, setRestoring] = useState(false)
  function setView(next: string) {
    setWhy(false)
    setDates(false)
    show(next)
  }
  const last = history[0]
  const reversible = history.find(entry => entry.change && entry.revision)
  const signature = (row: Topic, decision?: Decision) => {
    const data = row.data
    const value = decision?.after ?? row.value
    if (data.kind === 'days') return JSON.stringify([value, data.count, data.distance, data.dates, data.unresolved])
    return JSON.stringify([value, data.kind === 'allowance' ? [data.amountChf, data.grossChf] : data.propertyId, proof.evidenceKey(row)])
  }
  function record(decision: Decision) {
    setHistory([decision, ...history])
    const selected = topics.find(row => row.id === decision.id)
    if (selected) setResolved({ ...resolved, [decision.id]: signature(selected, decision) })
    setDeferred(deferred.filter(id => id !== decision.id))
    setFailure('')
    setView('saved')
  }
  async function undo() {
    const previous = reversible
    if (!previous || !previous.change || !previous.revision || restoring) return
    setRestoring(true)
    try {
      await writeChange(year, previous.change, previous.revision, true)
      await invalidateTaxYear(client, year)
      setHistory([{ ...previous, before: previous.after, after: previous.before, change: null, revision: null }, ...history.map(item => ({ ...item, revision: null }))])
      setResolved({ ...resolved, [previous.id]: '' })
      setDeferred(deferred.filter(id => id !== previous.id))
      setView('home')
    } catch (reason) { setFailure(reason instanceof StaleReview ? tr('cockpit.reading.stale') : message(reason)) }
    finally { setRestoring(false) }
  }
  const needsCheck = (row: Topic) => row.needsCheck || proof.savedConflict(row)
  const first = topics.find(row => needsCheck(row) && !deferred.includes(row.id) && resolved[row.id] !== signature(row))
  const selected = topics.find(row => row.id === view)
  const overline = { ...t.type.small, color: t.color.tinte2 }
  const heading = { ...(useCockpitLayout().short ? t.type.cardTitle : t.type.headline), color: t.color.tinte }
  const body = { ...t.type.body, color: t.color.tinte2, fontVariant: ['tabular-nums'] as ['tabular-nums'] }
  const back = <Button variant="ghost" onPress={() => setView('home')}>{tr('cockpit.reading.back')}</Button>
  const sources = onOpenReceipts && <ReviewRow testID="cockpit-sources" label={tr('cockpit.reading.source')} onPress={onOpenReceipts} />
  const postponed = topics.filter(row => needsCheck(row) && deferred.includes(row.id))
  const links = <>
    {postponed.map(row => <ReviewRow key={row.id} label={tr('cockpit.reading.deferred', { topic: row.label + ' · ' + row.person })} onPress={() => setView(row.id)} />)}
    <ReviewRow testID="cockpit-read" label={tr('cockpit.reading.read')} onPress={() => setView('read')} />
    {sources}
    {last && <ReviewRow label={tr('cockpit.reading.history')} onPress={() => setView('history')} />}
  </>
  const quiet = { minHeight: 44, justifyContent: 'center' } as const
  const quietText = { ...t.type.label, color: t.color.tinte2 }
  const more = (item: Topic) => <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
    <Pressable accessibilityRole="button" aria-expanded={why} style={quiet} onPress={() => setWhy(!why)}>
      <Text style={quietText}>{tr('cockpit.reading.why')}</Text>
    </Pressable>
    <Pressable accessibilityRole="button" style={quiet} testID="cockpit-review-later" onPress={() => {
      setDeferred([...deferred, item.id])
      setView('home')
    }}><Text style={quietText}>{tr('cockpit.reading.later')}</Text></Pressable>
    {why ? <Text style={body}>{item.reason}</Text> : null}
  </View>
  function editor(item: Topic) {
    const data = item.data
    const calendar = item.person === 'A' ? a : b
    const refreshing = data.kind !== 'days' && proof.refreshing
    const unavailable = linkStatus === 'error' || (data.kind === 'days' ? calendar.failed : proof.failed)
    const loading = linkStatus === 'pending' || (data.kind === 'days' ? calendar.pending : proof.pending)
    return <View style={{ gap: t.space.s2 }} testID="cockpit-review-editor">
      <Text style={overline}>{tr('cockpit.reading.who', { person: item.person, year })}</Text>
      <Text style={heading} accessibilityRole="header">{item.question}</Text>
      <ReviewRow label={data.kind === 'allowance' ? tr('cockpit.reading.chGross') : item.label} detail={data.kind === 'allowance' ? data.gross : item.value} onPress={() => {
        if (item.person === 'B') page.onOpenPartner?.(data.kind === 'allowance' ? 'schweiz' : 'arbeitsweg', page.partnerName)
        else page.onOpenTile(tileById(data.kind === 'allowance' ? 'ch' : data.kind === 'rent' ? 'vermietung' : 'arbeitsweg'), true)
      }} />
      {data.kind === 'days' && data.count !== null && <ReviewRow label={tr('cockpit.reading.calendar')} detail={travel(tr, data.count)} onPress={() => setDates(!dates)} />}
      {data.kind === 'days' && dates && <Text style={body}>{data.dates.join(' · ')}</Text>}
      {data.kind === 'days' && data.unresolved && <Text style={body}>{tr('cockpit.reading.dayIssue')}</Text>}
      {data.kind !== 'days' && sources}
      {refreshing && <Text style={body} testID="review-refreshing" accessibilityLiveRegion="polite">{tr('verlauf.aktualisierung')}</Text>}
      {unavailable ? <>
        <Text style={body} accessibilityRole="alert">{tr('cockpit.reading.unavailable')}</Text>
        <Button onPress={() => { retryLinks(); if (proof.failed) void proof.retry(); if (calendar.failed) void calendar.retry() }}>{tr('cockpit.reading.retry')}</Button>
      </> : loading ? <Text style={body}>{tr('cockpit.reading.loading')}</Text> :
        <ReviewEvidence documents={proof.documents} key={item.id} year={year} item={item} links={receipts}>
          {contradiction => !filed && <ReviewChoice refreshing={refreshing} key={signature(item)} item={item} year={year} estimate={estimate} onDone={record} contradiction={contradiction} />}
        </ReviewEvidence>}
      {!filed && more(item)}
      {back}
    </View>
  }
  function reading() {
    return <View testID="cockpit-reading" style={{ gap: t.space.s3 }}>
      <Text style={overline}>{tr('cockpit.reading.year', { year })}</Text>
      <Text style={heading} accessibilityRole="header">{tr('cockpit.reading.check')}</Text>
      <Reading page={page} topics={topics} facts={facts} select={setView} />
      {estimate?.missing?.includes('veranlagungsart') && <Text style={body}>{tr('verlauf.wahlOffen')}</Text>}
      {estimateMissingItems(estimate).map(missing => <Text style={body} key={missing.raw}>
        {missingItemText(missing, tr, page.partnerName)}
      </Text>)}
      {filed && <ReviewRow label={tr('cockpit.reading.assessment')} onPress={page.onOpenAssessment} />}
      {page.onOpenConfirmation && <ReviewRow label={tr('cockpit.reading.checks')} onPress={page.onOpenConfirmation} />}
      {onOpenSubmission && !filed && !page.filedViaElster && <Text style={body}>{tr('cockpit.reading.readEnd')}</Text>}
      {onOpenSubmission && !filed && <Button onPress={onOpenSubmission} testID="cockpit-reading-print">{tr(page.filedViaElster ? 'abgabe.zurAusfuellhilfe' : 'cockpit.reading.print')}</Button>}
      {back}
      {sources}
      {onOpenOwl && <ReviewRow label={tr('cockpit.reading.owl')} onPress={onOpenOwl} />}
    </View>
  }
  function changes() {
    if (!last) return back
    return <>
      <Text style={overline}>{tr('cockpit.reading.session')}</Text>
      <Text accessibilityRole="header" style={heading}>{view === 'saved' ? tr(last.change ? 'cockpit.reading.saved' : 'cockpit.reading.kept') : tr('cockpit.reading.history')}</Text>
      {(view === 'saved' ? [last] : history).map((entry, i) => <Text style={body} key={i}>
        {entry.label} · {entry.before === entry.after ? entry.before : entry.before + ' → ' + entry.after}
      </Text>)}
      <Button onPress={() => setView('read')}>{tr('cockpit.reading.read')}</Button>
      {!!failure && <Text accessibilityRole="alert" style={body}>{failure}</Text>}
      {reversible && (view === 'history' || last === reversible) && !filed && <Button variant="leise" testID="review-undo" disabled={restoring} onPress={() => void undo()}>{tr('cockpit.reading.undo')}</Button>}
      {back}
    </>
  }
  function start() {
    if (!first || filed) return <>
      {!filed && estimate?.kind === 'spanne' && <Reading summary page={page} topics={topics} facts={facts} select={setView} />}
      {children()}{links}
    </>
    return <>
      <Text style={overline}>{tr('cockpit.reading.nextOpen')} · {first.label}</Text>
      <Text style={heading} accessibilityRole="header">{first.question}</Text>
      <Text style={body}>{proof.savedConflict(first) ? tr('cockpit.reading.checkSource') : first.explanation}</Text>
      <TaskActions add={onOpenReceipts}>
        <Button testID="cockpit-review-now" onPress={() => setView(first.id)}>{first.action}</Button>
      </TaskActions>
      {more(first)}
      {children(true)}
      {links}
    </>
  }
  return <View style={{ gap: t.space.s2, marginVertical: t.space.s3 }}>
    {(proof.failed || a.failed || b.failed || linkStatus === 'error') && !selected && <Text accessibilityRole="alert" style={body}>{tr('cockpit.reading.unavailable')}</Text>}
    {view === 'saved' || view === 'history' ? changes() : view === 'read' ? reading() : selected ? editor(selected) : view === 'home' ? start() : back}
  </View>
}
