import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ScrollView, View, Text, type ViewStyle, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Chip, Input, Option, useTheme, useBreakpoint, type UiTheme } from '@steuereule/ui'
import {
  formatEuro,
  formatDraftValue,
  AMOUNT_LATER,
  isValidAnswer,
  ENTRIES,
  entryForStep,
  LATER_ALLOWED_STEPS,
  QUESTIONS,
  nextStepFor,
  remainingStepsFor,
  type Answers,
  type CatalogueEntry,
  type EntryStepId,
} from '@steuereule/core'
import {
  useInterviewControllerGetInterview,
  useInterviewControllerPostAnswer,
  useLinkControllerGet,
  getCockpitControllerGetCockpitSummaryQueryKey,
  getInterviewControllerGetInterviewQueryKey,
  getTaxEstimateControllerGetQueryKey,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { wageInputText } from '../../forms/germanNumber'
import { interviewNumber, roundedInterviewAmount } from '../../forms/interviewNumber'
import { usePendingMutations } from '../../forms/usePendingMutations'
import { classifyApiFailure, useApiFailureMessage } from '../../net/apiFailure'
import { MaskLessonHint } from '../shared/MaskLessonHint'
import { runningTaxYear } from '../../config/taxYear'
import type { CatalogEntryParam } from '../../routing/routes'
import { LoadingState, LoadFailedState } from '../shared/ScreenState'
import { BackButton, BackButtonSpacer } from '../shared/BackButton'
import { GlossaryHint } from '../shared/GlossaryHint'
import { RiesterIncomeSuggestion } from '../shared/RiesterIncomeSuggestion'
import { triggerSaveErrorHaptic } from '../../forms/saveFeedback'
import { clearStepAndFollowUps } from '../interview/clearStepAndFollowUps'

const LATER_ALLOWED_SET: ReadonlySet<EntryStepId> = new Set<EntryStepId>(LATER_ALLOWED_STEPS)

function clearLaterAnswers(answers: Answers, walked: readonly EntryStepId[]): Answers {
  const next: Answers = { ...answers }
  for (const id of walked) {
    if (next[id] === AMOUNT_LATER) delete next[id]
  }
  return next
}

/**
 * The entry's steps already answered, in the order the engine asks them. The walk starts from the answers outside the
 * entry, not from none: a step asked only on another page's answer (`askedWhen`, the tax classes of a married couple
 * where both earn wages) is walked as the engine would ask it, and a revisit reopens it (#651).
 */
function walkedStepsFor(entry: CatalogueEntry, answers: Answers): readonly EntryStepId[] {
  const walked: EntryStepId[] = []
  // As isReachableFor in the core: the answers of the other entries stay in view.
  let reached: Answers = Object.fromEntries(Object.entries(answers).filter(([id]) => entryForStep(id as EntryStepId) !== entry.id))
  for (;;) {
    const step = nextStepFor(entry, reached)
    if (step.kind === 'done') return walked
    const id = step.id
    const answer = answers[id]
    if (answer === undefined) return walked
    if (walked.includes(id)) return walked
    walked.push(id)
    reached = { ...reached, [id]: answer }
  }
}

/** The pages of the cockpit's tunnel, and the ones only the interview and the owl workbench show. */
export type CatalogScreenEntry = CatalogEntryParam | 'minimal-gate' | 'segment-2' | 'segment-ch' | 'berufsprofil'

export interface CatalogScreenProps {
  readonly entry: CatalogScreenEntry
  /**
   * With `revisit`: opens the page at this step instead of at its last one, so a link from the owl
   * ("Maske ansehen") lands on the question the draft is about (#488).
   */
  readonly focusStep?: EntryStepId | undefined
  readonly onDone?: () => void
  readonly onBack?: () => void
  readonly taxYear?: number
  readonly revisit?: boolean
}

/** Steps whose amounts count for the couple together in a joint return — whose they are changes nothing. */
const JOINT_STEPS: readonly EntryStepId[] = ['spenden', 'spenden-betrag']

/** Entries each spouse answers for themselves; in a joint return the user picks whose answers these are (ADR-0088). */
const PERSONAL_ENTRIES: readonly CatalogScreenEntry[] = ['lebenslagen', 'sonderausgaben']

export function CatalogScreen(props: CatalogScreenProps) {
  const { entry, taxYear = runningTaxYear() } = props
  const t = useTheme()
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)
  const personal = PERSONAL_ENTRIES.includes(entry)
  const link = useLinkControllerGet(taxYear, { query: { enabled: personal, retry: false } })
  const [person, setPerson] = useState<'A' | 'B'>('A')
  // NM-15: whose answers these are depends on the link; a failed link would file the partner's answers under A.
  if (personal && link.isPending) return <LoadingState bp={bp} label={tr('katalog.loading')} />
  if (personal && link.isError) return <LoadFailedState bp={bp} error={link.error} onRetry={() => void link.refetch()} />
  const coupling = link.data?.data ?? null
  const partnerFirstName = coupling?.personB?.firstName?.trim() || null
  const partnerName = coupling?.filingType === 'zusammen' && coupling.personBHasOwnAccount !== true ? partnerFirstName ?? tr('katalog.fuerWen.partnerFallback') : null
  if (!personal || partnerName === null) return <CatalogFlow {...props} person="A" />
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2, alignItems: 'center', paddingHorizontal: t.space.s4, paddingTop: t.space.s3 }} testID="katalog-fuer-wen">
        <Text style={{ ...t.type.body, color: t.color.tinte }}>{tr('katalog.fuerWen.label')}</Text>
        <Chip active={person === 'A'} onPress={() => setPerson('A')} testID="katalog-fuer-a">
          {tr('katalog.fuerWen.mich')}
        </Chip>
        <Chip active={person === 'B'} onPress={() => setPerson('B')} testID="katalog-fuer-b">
          {tr('katalog.fuerWen.partner', { name: partnerName })}
        </Chip>
      </View>
      <CatalogFlow key={person} {...props} person={person} partnerName={partnerName} partnerNamed={partnerFirstName !== null} />
    </>
  )
}

function CatalogFlow({
  entry,
  focusStep,
  onDone = () => {},
  onBack,
  taxYear = runningTaxYear(),
  revisit = false,
  person,
  partnerName = null,
  partnerNamed = false,
}: CatalogScreenProps & { readonly person: 'A' | 'B'; readonly partnerName?: string | null; readonly partnerNamed?: boolean }) {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  // Person B's personal answers live in B's record (ADR-0088).
  const params = person === 'B' ? ({ eintrag: entry, person: 'B' } as const) : { eintrag: entry }
  const interviewQuery = useInterviewControllerGetInterview(taxYear, params)
  // #452 slice 4: last year's amounts (Spenden, Riester), offered on a click.
  const priorQuery = useInterviewControllerGetInterview(taxYear - 1, params, { query: { retry: false } })
  // Last year's amounts only offer a value; when they fail to load, nothing is offered.
  const priorAnswers = (priorQuery.data?.data.answers ?? {}) as Answers
  const postAnswer = useInterviewControllerPostAnswer()

  const [answers, setAnswers] = useState<Answers>({})
  const [history, setHistory] = useState<readonly EntryStepId[]>([])
  const [seeded, setSeeded] = useState(false)
  const [conflict, setConflict] = useState(false)
  /** The last answer in line: the next one is sent once it settled, so the server sees them in order. */
  const mutationQueue = useRef<Promise<unknown>>(Promise.resolve())
  // WEB-41: a refused or lost answer is said, not taken back silently.
  const [saveError, setSaveError] = useState<string | null>(null)
  const failureMessage = useApiFailureMessage()
  // The stored answers the page was opened with: a revisited amount question shows its stored amount (NM-16).
  const [storedAnswers, setStoredAnswers] = useState<Answers>({})
  // WEB-40: closing the sheet while an answer is on its way waits for it, and stays once when it failed.
  const { track, clearSaveError, isSaving } = usePendingMutations()

  useEffect(() => {
    if (!seeded && interviewQuery.isFetchedAfterMount && interviewQuery.isSuccess) {
      const loaded = interviewQuery.data.data.answers as Answers
      setStoredAnswers(loaded)
      const walked = walkedStepsFor(ENTRIES[entry], loaded)
      const focusIndex = revisit && focusStep !== undefined ? walked.indexOf(focusStep) : -1
      if (focusIndex !== -1 && focusStep !== undefined) {
        setHistory(walked.slice(0, focusIndex))
        setAnswers(clearStepAndFollowUps(loaded, focusStep))
      } else if (revisit && nextStepFor(ENTRIES[entry], loaded).kind === 'done' && walked.length > 0) {
        const firstLaterIdx = walked.findIndex((id) => loaded[id] === AMOUNT_LATER)
        if (firstLaterIdx !== -1) {
          setHistory(walked.slice(0, firstLaterIdx))
          setAnswers(clearLaterAnswers(loaded, walked))
        } else {
          const last = walked[walked.length - 1]
          if (last !== undefined) {
            setHistory(walked.slice(0, -1))
            setAnswers(clearStepAndFollowUps(loaded, last))
          } else {
            setHistory(walked)
            setAnswers(loaded)
          }
        }
      } else {
        setHistory(walked)
        setAnswers(loaded)
      }
      setSeeded(true)
    }
  }, [seeded, interviewQuery.isFetchedAfterMount, interviewQuery.data, entry, revisit, focusStep])

  const current = seeded ? nextStepFor(ENTRIES[entry], answers) : null

  useEffect(() => {
    if (current?.kind === 'done' && !isSaving && !postAnswer.isPending) onDone()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.kind, isSaving, postAnswer.isPending])

  if (interviewQuery.isPending) {
    return <LoadingState bp={bp} label={tr('katalog.loading')} />
  }
  if (interviewQuery.isError) return <LoadFailedState bp={bp} error={interviewQuery.error} onRetry={() => void interviewQuery.refetch()} />
  if (!seeded || current === null) {
    return <LoadingState bp={bp} label={tr('katalog.loading')} />
  }

  function answer(stepId: EntryStepId, value: string) {
    setConflict(false)
    setSaveError(null)
    const previousAnswers = answers
    const previousHistory = history
    setHistory((h) => [...h, stepId])
    setAnswers((a) => ({ ...a, [stepId]: value }))
    const attempt = mutationQueue.current.then(async () => {
      try {
        await postAnswer.mutateAsync({ jahr: taxYear, data: { questionId: stepId, value }, ...(person === 'B' ? { params: { person: 'B' as const } } : {}) })
      } catch (error) {
        triggerSaveErrorHaptic()
        const failure = classifyApiFailure(error)
        if (failure.kind === 'conflict' || failure.kind === 'validation') {
          // The server and this page disagree about the answers: start again from the stored state.
          setConflict(true)
          setHistory([])
          setSeeded(false)
          void interviewQuery.refetch()
        } else {
          // NM-07: a 401, 429, 500 or a lost connection says what it is, and that the question is back.
          setAnswers(previousAnswers)
          setHistory(previousHistory)
          setSaveError(`${failureMessage(error)} ${tr('katalog.antwortZurueck')}`)
        }
        throw error
      }
      // The latest answer decides whether leaving waits once more: a later success outweighs an earlier failure.
      setStoredAnswers(saved => ({ ...saved, [stepId]: value }))
      clearSaveError()
      void queryClient.invalidateQueries({ queryKey: getCockpitControllerGetCockpitSummaryQueryKey(taxYear) })
      void queryClient.invalidateQueries({ queryKey: getTaxEstimateControllerGetQueryKey(taxYear) })
      void queryClient.invalidateQueries({ queryKey: getInterviewControllerGetInterviewQueryKey(taxYear), exact: true })
      void queryClient.invalidateQueries({
        queryKey: getInterviewControllerGetInterviewQueryKey(taxYear, params),
        refetchType: 'none',
      })
    })
    mutationQueue.current = attempt.catch(() => undefined)
    track(attempt)
  }

  function back() {
    setConflict(false)
    setHistory((h) => {
      if (h.length === 0) return h
      const prev = h[h.length - 1]
      if (prev === undefined) return h
      setAnswers((a) => clearStepAndFollowUps(a, prev))
      return h.slice(0, -1)
    })
  }

  if (current.kind === 'done') {
    return null
  }

  const step = current.id as EntryStepId
  const decl = QUESTIONS[step]
  const hint = tr(`katalog.hints.${step}`, { defaultValue: '' })
  const handleBack = history.length > 0 ? back : onBack
  const savedChoice = () => {
    const show = (key: EntryStepId, label: string) => {
      const index = history.indexOf(key)
      if (index < 0 || step === key) return null
      return <Button variant="ghost" disabled={isSaving} onPress={() => {
        setHistory(history.slice(0, index))
        setAnswers(clearStepAndFollowUps(answers, key))
      }}>{tr('katalog.editSaved', { value: label })}</Button>
    }
    const donation = storedAnswers['spenden-betrag']
    if (entry === 'sonderausgaben' && storedAnswers.spenden === 'Ja' && donation && donation !== AMOUNT_LATER) {
      const amount = formatDraftValue('interview', 'spenden-betrag', donation)
      return show('spenden-betrag', tr('strom.thema.spenden') + ' · ' + amount)
    }
    const income = storedAnswers.einkuenfte
    if (entry === 'einkuenfte' && income && income !== 'Nein') {
      return show('einkuenfte', income === 'Beides' ? tr('katalog.bothIncomeTypes') : tr(`katalog.options.${income}`, { defaultValue: income }))
    }
    return null
  }

  const renderQuestion = () => {
    return (
      decl.form.kind === 'enum' ? (
        decl.form.values.map((value) => (
          <Option key={value} selected={storedAnswers[step] === value} onPress={() => answer(step, value)} testID={`katalog-option-${step}-${value}`}>
            {tr(`katalog.options.${value}`, { defaultValue: value })}
          </Option>
        ))
      ) : (
        <IntegerFollowUp
          key={step}
          step={step}
          whole={!decl.form.money}
          storedValue={storedAmount(step, storedAnswers[step])}
          onAnswer={(value) => answer(step, value)}
          priorYear={taxYear - 1}
          priorValue={PRIOR_YEAR_STEPS.has(step) ? priorAmount(step, priorAnswers[step]) : null}
          {...(step === 'riester-einnahmen-vorjahr' ? { suggestion: (take: (value: number) => void) => <RiesterIncomeSuggestion wageYear={taxYear - 1} person={person} onTake={take} /> } : {})}
        />
      )
    )
  }
  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.headerRow}>
        {handleBack ? <BackButton accessibilityLabel={tr('katalog.back')} onPress={handleBack} stepsBack={history.length > 0} /> : <BackButtonSpacer />}
        <Text style={styles.stepPill}>
          {tr('katalog.progress', { done: history.length + 1, total: history.length + remainingStepsFor(ENTRIES[entry], answers) })}
        </Text>
      </View>

      {conflict ? (
        <Text style={styles.conflict} accessibilityRole="alert">
          {tr('katalog.conflict')}
        </Text>
      ) : null}
      {saveError !== null ? (
        <Text style={styles.conflict} accessibilityRole="alert" testID="katalog-speichern-fehler">
          {saveError}
        </Text>
      ) : null}

      {savedChoice()}
      {/* UX review H7: on the partner's side every question says whose answers these are. */}
      {person === 'B' && partnerName !== null ? (
        <Text style={styles.hint} testID="katalog-fuer-partner">
          {partnerNamed ? tr('katalog.fuerWen.frageFuer', { name: partnerName }) : tr('katalog.fuerWen.frageFuerOhneName')}
        </Text>
      ) : null}
      <Text style={styles.heading}>{tr(`katalog.questions.${step}`, { defaultValue: step })}</Text>
      <SavedAnswer step={step} value={storedAnswers[step]} style={styles.hint} />
      <GlossaryHint stepId={step} />
      {decl.form.kind === 'enum' ? null : <MaskLessonHint taxYear={taxYear} screen="interview" field={step} person={person} />}
      {hint !== '' ? <Text style={styles.hint} testID={`katalog-hinweis-${step}`}>{hint}</Text> : null}
      {partnerName !== null && JOINT_STEPS.includes(step) ? (
        <Text style={styles.hint} testID={`katalog-gemeinsam-${step}`}>
          {tr('katalog.fuerWen.gemeinsam')}
        </Text>
      ) : null}

      {renderQuestion()}
    </ScrollView>
  )
}

function SavedAnswer({ step, value, style }: { step: EntryStepId; value: string | undefined; style: TextStyle }) {
  const { t: tr } = useTranslation(APP_NS)
  const status = () => {
    if (value === AMOUNT_LATER) return tr('katalog.vertagt')
    if (QUESTIONS[step].form.kind !== 'enum') return null
    if (!value) return tr('katalog.offen')
    if (value === 'Nein') return tr('katalog.nein')
    return tr('katalog.antwort', { wert: tr(`katalog.options.${value}`, { defaultValue: value }) })
  }
  const label = status()
  return label && <Text style={style} testID={`katalog-status-${step}`}>{label}</Text>
}

/** Amounts that rarely change and may be taken over from last year (#452 decision 8). */
const PRIOR_YEAR_STEPS: ReadonlySet<EntryStepId> = new Set<EntryStepId>(['spenden-betrag', 'riester-betrag'])

/** The stored answer of an amount question, shown when the page is revisited (NM-16). */
function storedAmount(step: EntryStepId, raw: string | undefined): string {
  return raw === undefined || raw === AMOUNT_LATER || !isValidAnswer(step, raw) ? '' : raw
}

function priorAmount(step: EntryStepId, raw: string | undefined): number | null {
  const value = Number(storedAmount(step, raw))
  return value > 0 ? value : null
}

function IntegerFollowUp({
  step,
  whole = false,
  storedValue = '',
  onAnswer,
  priorYear,
  priorValue = null,
  suggestion,
}: {
  readonly step: EntryStepId
  /** A count (km, days): digits only. Otherwise a euro amount, typed the German way („1.200“). */
  readonly whole?: boolean
  readonly storedValue?: string
  readonly onAnswer: (value: string) => void
  readonly priorYear?: number
  readonly priorValue?: number | null
  /** A value the app works out from what it holds (ADR-0101 §22), offered above the field; it fills the field when pressed. */
  readonly suggestion?: (take: (value: number) => void) => ReactNode
}) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const [text, setText] = useState(wageInputText(storedValue))
  const [takenOver, setTakenOver] = useState(false)
  const [unreadable, setUnreadable] = useState(false)
  const parsed = interviewNumber(step, text)
  const rounded = roundedInterviewAmount(text, parsed)
  const label = tr(`katalog.questions.${step}`, { defaultValue: step })
  const canEnterLater = LATER_ALLOWED_SET.has(step)
  // Leaving the field saves the amount (#443 AC 7: closing the sheet must not lose it); the button
  // and Enter save the same answer, so it is sent once.
  const sent = useRef(false)

  function submit() {
    if (parsed === null || sent.current) return
    // WEB-12: text the app cannot read is named, not silently ignored.
    if (parsed === 'unreadable') {
      setUnreadable(true)
      return
    }
    sent.current = true
    onAnswer(String(parsed))
  }

  return (
    <View>
      {priorValue !== null && priorYear !== undefined && !takenOver ? (
        <Button
          variant="leise"
          onPress={() => {
            setText(wageInputText(priorValue))
            setTakenOver(true)
          }}
          style={styles.later}
          testID={`wie-vorjahr-${step}`}
        >
          {tr('vorjahr.betrag', { year: priorYear, amount: formatEuro(priorValue) })}
        </Button>
      ) : null}
      {suggestion?.((value) => {
        setText(String(value))
        setTakenOver(false)
      }) ?? null}
      {takenOver && priorYear !== undefined ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite" testID={`wie-vorjahr-markiert-${step}`}>
          {tr('vorjahr.markiert', { year: priorYear })}
        </Text>
      ) : null}
      <Input
        type={whole ? "numeric" : "decimal"}
        mono
        value={text}
        onChange={(next) => {
          setText(next)
          setTakenOver(false)
          setUnreadable(false)
        }}
        placeholder={tr('katalog.amountPlaceholder')}
        onSubmit={submit}
        onBlur={submit}
        accessibilityLabel={whole ? label : `${label} (${tr('katalog.amountEinheit')})`}
        testID={`katalog-input-${step}`}
      />
      {rounded !== null ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite">{tr('katalog.rounded', { amount: formatEuro(rounded) })}</Text>
      ) : null}
      {unreadable ? (
        <Text style={styles.conflict} accessibilityRole="alert" testID={`katalog-unlesbar-${step}`}>
          {tr(whole ? 'arbeitstage.zahlUnlesbar' : 'betrag.unlesbar')}
        </Text>
      ) : null}
      <Button onPress={submit} disabled={parsed === null} style={styles.weiter} testID={`katalog-submit-${step}`}>
        {tr('katalog.weiter')}
      </Button>
      {canEnterLater ? (
        <Button
          variant="leise"
          onPress={() => onAnswer(AMOUNT_LATER)}
          style={styles.later}
          testID={`katalog-later-${step}`}
        >
          {tr('katalog.amountLater')}
        </Button>
      ) : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const screen: ViewStyle = t.layout.flow.narrow
  const wideScreen: ViewStyle = t.layout.flow.wide
  const headerRow: ViewStyle = { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: t.space.s4 }
  const stepPill: TextStyle = { ...t.type.metaLarge, color: t.color.tinte2 }
  const conflict: TextStyle = { ...t.type.small, color: t.color.warn, marginBottom: t.space.s3 }
  const heading: TextStyle = {
    ...t.type.title,
    color: t.color.tinte,
    marginBottom: t.space.s4,
  }
  const hint: TextStyle = {
    ...t.type.small,
    color: t.color.tinte2,
    marginBottom: t.space.s4,
  }
  const next: ViewStyle = { marginTop: t.space.s4 }
  const later: ViewStyle = { marginTop: t.space.s2 }
  return { screen, wideScreen, headerRow, stepPill, conflict, heading, hint, weiter: next, later }
}
