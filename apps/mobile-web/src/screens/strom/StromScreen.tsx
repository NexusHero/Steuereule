import { isNativeApp } from '../../lib/native/platform'
import { isRunningTaxYear } from '../../config/taxYear'
import { priceText } from '../shared/usePaymentConfirmation'
import { MissingForPrintout } from '../shared/MissingForPrintout'
import { CapitalEstimateForYear } from '../shared/CapitalEstimateNotice'
import { canPreview } from '../shared/guestPreview'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, View, Text, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Button, Chip, useBreakpoint, useTheme, type UiTheme } from '@steuereule/ui'
import { asksForGermanTaxClasses, formatEuro, type Answers } from '@steuereule/core'
import {
  useInterviewControllerGetInterview,
  useMasterDataControllerRead,
  useTaxEstimateControllerGet,
  usePrintoutControllerCheck,
  useUnlockControllerStatus,
  type TaxEstimateDto,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { LoadingState, LoadFailedState } from '../shared/ScreenState'
import { InlineLoadFailure } from '../../forms/InlineLoadFailure'
import { BackButton, BackButtonSpacer } from '../shared/BackButton'
import { useCockpitTileFacts } from '../cockpit/CockpitTiles'
import type { TileFacts } from '../shared/tiles'
import { PaymentBalance } from '../shared/PaymentBalance'
import { resultFigure, type ResultSide } from '../shared/resultFigure'
import { pathFromAnswers, type GuestTopic, type FunnelPath } from '../../routing/funnelPath'
import { LstbScreen } from '../lstb/LstbScreen'
import { WorkdaysScreen } from '../workdays/WorkdaysScreen'
import { ChildrenScreen } from '../children/ChildrenScreen'
import { EmbeddedMask } from '../../routing/EmbeddedMask'
import { PensionerScreen } from '../pension/PensionerScreen'
import { CrossBorderScreen } from '../cross-border/CrossBorderScreen'
import { AuswahlPage, BasisPage, TopicPage } from './StromPages'
import { useSelfEmploymentCapability } from '../../config/useSelfEmployment'
import { StromOptionsContext, useStromOptions } from './stromOptions'
import { PartnerPage } from './PartnerPage'
import { stromStepTitle } from '../shared/stromTitles'
import { useQueryClient } from '@tanstack/react-query'
import { effectOf } from './stromEffects'
import {
  isBasisDone,
  isStepOpen,
  nextOpenStep,
  slugOf,
  stepAfter,
  stepBefore,
  stepFromSlug,
  stepPosition,
  stromSteps,
  type StromMaskId,
  type StromStep,
} from '../shared/stromPlan'

export interface StromScreenProps {
  readonly taxYear: number
  /** The step's address segment; an unknown one leads to the next open step. */
  readonly slug: string | undefined
  readonly correctingForm?: boolean
  readonly isSignedIn: boolean
  readonly onGo: (step: StromStep) => void
  readonly onExit: () => void
  readonly onOpenSubmission: () => void
  readonly onOpenIncome?: (topic: GuestTopic) => void
  readonly initialGuestTopics?: readonly GuestTopic[]
  /** A null path clears the previous plan and opens the local preview without an account. */
  readonly onGuestBasisDone: (path: FunnelPath | null, topics?: readonly GuestTopic[]) => void
  /** Opens the tax class question (#651); without it the summary does not ask for the classes. */
  readonly onAnswerTaxClasses?: () => void
}

/** The Strom (ADR-0089): one continuous flow through the return, one address per step. */
export function StromScreen(props: StromScreenProps) {
  const capability = useSelfEmploymentCapability()
  return (
    <StromOptionsContext.Provider value={capability.options}>
      <StromScreenBody {...props} />
    </StromOptionsContext.Provider>
  )
}

function StromScreenBody({ taxYear, slug, correctingForm = false, isSignedIn, onGo, onExit, onOpenSubmission, onOpenIncome, initialGuestTopics, onGuestBasisDone, onAnswerTaxClasses }: StromScreenProps) {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const { interviewQuery, capability, options, interview, answers, prior, masterDataQuery, facts } = useStromFacts(taxYear, isSignedIn)
  const [topics, setTopics] = useState<readonly GuestTopic[]>(() => initialGuestTopics ?? [])
  const requested = stepFromSlug(slug)
  const settled = interview !== null && !interviewQuery.isFetching
  // An unknown address (e.g. „weiter“ from the cockpit) leads to the step the user continues with,
  // once the answers and the masks' data are in — never a guess from a half-loaded state.
  const resumeStep = () => {
    return requested === null && settled ? (isSignedIn ? nextOpenStep(answers, facts, options) : { kind: 'basis' as const }) : null
  }
  function renderIncomeStart() {
    if (isSignedIn && (!onOpenIncome || answers.job)) return null
    return isSignedIn && onOpenIncome ? (
      <View style={{ gap: t.space.s2, marginVertical: t.space.s3 }}>
        <Text style={styles.listTitle}>{tr('funnel.kontoWand.nurAnlagen')}</Text>
        {(['kapital', 'vermietung'] as const).map(topic => (
          <Button key={topic} testID={`einstieg-${topic}`} variant="ghost" onPress={() => onOpenIncome(topic)}>
            {tr(`cockpit.kachel.${topic}.titel`)}
          </Button>
        ))}
      </View>
    ) : (
      <View style={{ gap: t.space.s2, marginVertical: t.space.s3 }}>
        <Text style={styles.listTitle}>{tr('funnel.kontoWand.gastThemen')}</Text>
        {(['kapital', 'vermietung'] as const).map(topic => (
          <Chip key={topic} testID={`gast-${topic}`} active={topics.includes(topic)}
            onPress={() => setTopics(selected => selected.includes(topic) ? selected.filter(id => id !== topic) : [...selected, topic])}>
            {tr(`cockpit.kachel.${topic}.titel`)}
          </Chip>
        ))}
        <Text style={styles.rowText}>{tr('funnel.kontoWand.gastGrenze')}</Text>
      </View>
    )
  }

  const continueAt = resumeStep()
  const step = requested ?? continueAt
  // After a save the next step is worked out from the fresh answers: the selection changes the plan.
  const [advanceFrom, setAdvanceFrom] = useState<StromStep | null>(null)
  const [correction, setCorrection] = useState<CommuteCorrection | null>(null)

  useEffect(() => {
    if (requested === null && continueAt !== null) onGo(continueAt)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested === null, continueAt === null])

  // Every later step builds on the basis: while it is still open, it is where the Strom starts.
  const basisOpen = settled && interview.nextStep.kind !== 'done'
  useEffect(() => {
    if (basisOpen && requested !== null && requested.kind !== 'basis') onGo({ kind: 'basis' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basisOpen, requested?.kind])

  // Person B's data decides whether the partner page and B's masks come next: it must be in first, or
  // the step after the basis skips them (Echtdatentest 18.11.2026).
  const partnerPending = facts?.partner?.pending === true
  useEffect(() => {
    if (advanceFrom === null || !settled || (isSignedIn && (facts === null || partnerPending))) return
    setAdvanceFrom(null)
    onGo(stepAfter(advanceFrom, answers, facts, options))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advanceFrom, settled, facts === null, partnerPending, answers])

  if (interviewQuery.isPending || capability.pending) return <LoadingState bp={bp} label={tr('strom.laden')} />
  if (interviewQuery.isError || interview === null) {
    return <LoadFailedState bp={bp} error={interviewQuery.error} onRetry={() => void interviewQuery.refetch()} />
  }
  if (step === null || requested === null) return <LoadingState bp={bp} label={tr('strom.laden')} />
  // NM-15: the master data decide the plan (a married user gets the partner's steps); without them the plan
  // would be a guess.
  if (step.kind !== 'basis' && isSignedIn && masterDataQuery.isError) {
    return <LoadFailedState bp={bp} error={masterDataQuery.error} onRetry={() => void masterDataQuery.refetch()} />
  }
  if (step.kind !== 'basis' && isSignedIn && facts === null) return <LoadingState bp={bp} label={tr('strom.laden')} />

  const editing = correctionScreen(step, correction, facts, taxYear, tr, () => setCorrection(null))
  if (editing) return editing

  const goNext = () => setAdvanceFrom(step)
  const previous = stepBefore(step, answers, facts, options)
  const goBack = () => (previous === null ? onExit() : onGo(previous))

  const renderHeader = () => {
    return (
      <View style={styles.header}>
        {step.kind === 'fertig' ? <BackButtonSpacer /> : <BackButton accessibilityLabel={tr('strom.zurueck')} onPress={goBack} testID="strom-zurueck" />}
        {correctingForm ? <Text style={styles.rowText}>{tr('strom.korrektur', { year: taxYear })}</Text> : <StepCount step={step} answers={answers} facts={facts} />}
        {correctingForm || step.kind === 'fertig' ? <BackButtonSpacer /> : <PauseLink onPress={onExit} />}
      </View>
    )
  }

  // A mask is the mask itself, with its own back button and title; the Strom only decides where it leads.
  if (step.kind === 'maske') {
    return (
      <View style={styles.maskFrame} testID={`strom-schritt-${slugOf(step)}`}>
        <StepBar step={step} answers={answers} facts={facts} onPause={onExit} />
        <MaskStep
          key={slugOf(step)}
          id={step.id}
          taxYear={taxYear}
          {...(step.person === 'B' ? { partnerName: partnerNameOf(facts, tr) } : {})}
          onDone={() => goNext()}
          onBack={goBack}
        />
      </View>
    )
  }

  return (
    <ScrollView contentContainerStyle={bp === 's' ? t.layout.flow.narrow : [t.layout.flow.wide, { alignSelf: 'center', marginLeft: 0 }]} testID="screen-container">
      {renderHeader()}
      <View testID={`strom-schritt-${slugOf(step)}`}>
        {step.kind === 'basis' ? (
          <BasisPage
            key={`basis-${taxYear}`}
            taxYear={taxYear}
            stored={answers}
            beforeNext={renderIncomeStart()}
            onSaved={(latest) => {
              if (isSignedIn) goNext()
              else if (topics.length) onGuestBasisDone(pathFromAnswers(latest), topics)
              else if (canPreview(taxYear, latest)) onGuestBasisDone(null)
              else onGuestBasisDone(pathFromAnswers(latest))
            }}
          />
        ) : step.kind === 'partner' ? (
          <PartnerPage key={`partner-${taxYear}`} taxYear={taxYear} onSaved={goNext} />
        ) : step.kind === 'auswahl' ? (
          <AuswahlPage key={`auswahl-${taxYear}`} taxYear={taxYear} stored={answers} onSaved={goNext} />
        ) : step.kind === 'thema' || step.kind === 'alleinerziehend' ? (
          <TopicPage
            key={slugOf(step)}
            taxYear={taxYear}
            stored={answers}
            prior={prior}
            topic={step.kind === 'thema' ? step.id : 'alleinerziehend'}
            slug={slugOf(step)}
            correctingForm={correctingForm}
            onSaved={() => goNext()}
          />
        ) : (
          <Summary onCorrectCommute={setCorrection} taxYear={taxYear} answers={answers} facts={facts} onGo={onGo} onOpenSubmission={onOpenSubmission} onExit={onExit} onAnswerTaxClasses={onAnswerTaxClasses} />
        )}
      </View>
    </ScrollView>
  )
}

function StepCount({ step, answers, facts }: { readonly step: StromStep; readonly answers: Answers; readonly facts: TileFacts | null }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const options = useStromOptions()
  const position = stepPosition(step, answers, facts, options)
  if (position === null) return <Text style={{ ...t.type.metaLarge, color: t.color.tinte2 }} numberOfLines={1}>{tr('strom.fertigMarke')}</Text>
  // The basis page decides the path: until its answers are saved the plan is just this page, so the total
  // („1 von 1“) would be a number the app does not know yet. Name the step, and the total once it is known.
  const totalKnown = step.kind !== 'basis' || isBasisDone(answers, options)
  return (
    <Text style={{ ...t.type.metaLarge, color: t.color.tinte2, flexShrink: 1, textAlign: 'center', marginHorizontal: t.space.s2 }} testID="strom-position">
      {totalKnown ? tr('strom.position', { index: position.index, total: position.total }) : tr('strom.positionOhneGesamt', { index: position.index })}
    </Text>
  )
}

function StepBar({ step, answers, facts, onPause }: { readonly step: StromStep; readonly answers: Answers; readonly facts: TileFacts | null; readonly onPause: () => void }) {
  const t = useTheme()
  const bp = useBreakpoint()
  const column = bp === 's' ? t.layout.flow.narrow
    : bp === 'l' && step.kind === 'maske' && step.id === 'lstb' ? t.layout.overview.wide : t.layout.flow.wide
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        alignSelf: step.kind === 'maske' ? column.alignSelf : 'center',
        marginLeft: step.kind === 'maske' ? column.marginLeft : 0,
        width: '100%',
        maxWidth: column.maxWidth,
        paddingHorizontal: t.space.s5,
        paddingTop: t.space.s2,
      }}
    >
      <StepCount step={step} answers={answers} facts={facts} />
      <PauseLink onPress={onPause} />
    </View>
  )
}

/** „Später weiter“: a quiet text link back to the cockpit — the page's own Weiter stays the one button. */
function PauseLink({ onPress }: { readonly onPress: () => void }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={12} style={{ minHeight: 44, justifyContent: 'center' }} testID="strom-pause">
      <Text style={{ ...t.type.label, color: t.color.tinte, textDecorationLine: 'underline' }}>{tr('strom.pause')}</Text>
    </Pressable>
  )
}

/** Person B's first name for the masks' headings; a neutral word while it is not entered yet. */
function partnerNameOf(facts: TileFacts | null, tr: TFunction<typeof APP_NS>): string {
  return facts?.partner?.name?.trim() || tr('cockpit.bereich.partnerFallback')
}

/** A mask of the Strom; with `partnerName` it records Person B's data (the same screens as the partner tiles). */
function MaskStep({
  id,
  taxYear,
  partnerName,
  onDone,
  onBack,
}: {
  readonly id: StromMaskId
  readonly taxYear: number
  readonly partnerName?: string
  readonly onDone: () => void
  readonly onBack: () => void
}) {
  const partner = partnerName === undefined ? {} : { partnerName }
  switch (id) {
    case 'kapital':
    case 'vermietung':
      return <EmbeddedMask mask={id} taxYear={taxYear} onBack={onBack} onDone={onDone} />
    case 'lstb':
      return <LstbScreen taxYear={taxYear} {...partner} onDone={onDone} onBack={onBack} />
    case 'arbeitsweg':
      return <WorkdaysScreen taxYear={taxYear} {...partner} onDone={onDone} onBack={onBack} />
    case 'kinder':
      return <ChildrenScreen taxYear={taxYear} onDone={onDone} onBack={onBack} />
    case 'rente':
      return <PensionerScreen taxYear={taxYear} {...partner} onDone={onDone} onBack={onBack} />
    case 'ch':
      return <CrossBorderScreen taxYear={taxYear} {...partner} onDone={onDone} onBack={onBack} />
  }
}

const SUMMARY_LABEL = {
  even: 'strom.fertig.ergebnis',
  refund: 'strom.fertig.erstattung',
  backPayment: 'strom.fertig.nachzahlung',
  either: 'strom.fertig.ergebnis',
} as const satisfies Record<ResultSide, string>

/** The estimate as the summary's hero: the figure the cockpit shows for the same result (`resultFigure`). */
function refundLine(estimate: TaxEstimateDto | null, tr: TFunction<typeof APP_NS>): { readonly label: string; readonly value: string } | null {
  if (estimate?.kind !== 'spanne' || estimate.result == null) return null
  const { side, value } = resultFigure(estimate.result, tr)
  return { label: tr(SUMMARY_LABEL[side]), value }
}

type CommuteCorrection = { person: 'A' | 'B'; focus: 'first' | 'second' | null }

function correctionScreen(step: StromStep, correction: CommuteCorrection | null, facts: TileFacts | null, taxYear: number, tr: TFunction<typeof APP_NS>, back: () => void) {
  // A correction goes back to the same summary without walking through later steps again.
  if (step.kind === 'fertig' && correction && (correction.person === 'A' || facts?.partner?.joint)) {
    return <WorkdaysScreen taxYear={taxYear} onBack={back} onDone={back}
      {...(correction.focus ? { focusTravelDays: correction.focus } : {})}
      {...(correction.person === 'B' ? { partnerName: partnerNameOf(facts, tr) } : {})} />
  }
  return null
}

function commuteCorrections(facts: TileFacts | null, print: readonly string[], estimate: readonly string[]): CommuteCorrection[] {
  const issues: CommuteCorrection[] = []
  for (const person of ['A', 'B'] as const) {
    const partner = person === 'B'
    if (partner && (!facts?.partner?.joint || facts.partner.pending || facts.partner.failed)) continue
    const blocked = print.includes(partner ? 'arbeitswegUnvollstaendigB' : 'arbeitswegUnvollstaendig')
      || estimate.includes(partner ? 'personB.entfernungspauschale' : 'entfernungspauschale')
    if (!blocked) continue
    const input = (partner ? facts?.partner : facts)?.commute?.inputs
    const unknown = input && [input.sickDaysKnown, input.vacationDaysKnown, input.homeOfficeDaysKnown].includes(false)
    let focus: CommuteCorrection['focus'] = null
    if (unknown && input.oneWayKm != null && input.transport && input.travelDays == null) focus = 'first'
    else if (unknown && input.secondOneWayKm != null && input.secondTransport && input.secondTravelDays == null) focus = 'second'
    issues.push({ person, focus })
  }
  return issues
}

function Summary({
  onCorrectCommute,
  taxYear,
  answers,
  facts,
  onGo,
  onOpenSubmission,
  onExit,
  onAnswerTaxClasses,
}: {
  readonly taxYear: number
  readonly answers: Answers
  readonly facts: TileFacts | null
  readonly onCorrectCommute: (target: CommuteCorrection) => void
  readonly onGo: (step: StromStep) => void
  readonly onOpenSubmission: () => void
  readonly onExit: () => void
  readonly onAnswerTaxClasses: (() => void) | undefined
}) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const estimateQuery = useTaxEstimateControllerGet(taxYear)
  const estimate = estimateQuery.data?.data ?? null
  const options = useStromOptions()
  const printout = usePrintoutControllerCheck(taxYear, { query: { retry: false } })
  const missing = printout.isFetching || printout.isError ? null : printout.data?.data.missing
  const corrections = commuteCorrections(facts, missing ?? [], estimateQuery.isFetching || estimateQuery.isError ? [] : estimate?.missing ?? [])
  const steps = facts === null ? [] : stromSteps(answers, facts, options).filter((s) => s.kind !== 'basis' && s.kind !== 'partner' && s.kind !== 'auswahl' && s.kind !== 'fertig')
  const correctionFor = (step: StromStep) => step.kind === 'maske' && step.id === 'arbeitsweg'
    && corrections.some(c => c.person === (step.person ?? 'A'))
  const open = facts === null ? [] : steps.filter(s => !correctionFor(s) && isStepOpen(s, answers, facts, options))
  const awaitingIncome = open.some(step => step.kind === 'maske' && ['kapital', 'vermietung', 'rente', 'lstb', 'ch'].includes(step.id))
  const refund = awaitingIncome || estimateQuery.isError || estimateQuery.isFetching ? null : refundLine(estimate, tr)
  // The broker/property choice routes to the actual masks. Keep it actionable while open,
  // but list only the capital and rental records as financial results.
  const taken = steps.filter((s) => !open.includes(s) && !correctionFor(s) && !(s.kind === 'thema' && s.id === 'einkuenfte'))
  const titleOf = (s: StromStep) => stromStepTitle(s, tr, partnerNameOf(facts, tr))
  // #651: with both spouses earning wages the classes decide the filing duty (§ 46 Abs. 2 Nr. 3a EStG).
  const asksTaxClasses = onAnswerTaxClasses !== undefined && asksForGermanTaxClasses(answers) && answers.steuerklassen === undefined

  function renderEstimate() {
    return (
      <>
        <View style={styles.hero} testID="strom-fertig-erstattung">
          {estimateQuery.isError ? (
            // NM-15: a failed estimate is said, not shown as „the estimate comes once your wage is in“.
            <InlineLoadFailure what={tr('strom.fertig.schaetzungLadefehler')} error={estimateQuery.error} onRetry={() => void estimateQuery.refetch()} testID="strom-schaetzung-ladefehler" />
          ) : (
            <Text style={styles.heroLabel}>{estimateQuery.isFetching ? tr('strom.laden') : refund?.label ?? tr('strom.fertig.ohneSchaetzung')}</Text>
          )}
          {refund !== null ? <Text style={styles.heroValue}>{refund.value}</Text> : null}
        </View>
        {corrections.length > 0 ? (
          <View style={styles.list}>
            {corrections.some(c => c.focus) ? <Text style={styles.rowText}>{tr('strom.fertig.warumFahrten')}</Text> : null}
            {corrections.map(c => (
              <Button key={c.person} variant="ghost" style={styles.openButton}
                onPress={() => onCorrectCommute(c)} testID={`strom-fahrten-${c.person}`}>
                {tr(c.focus ? 'strom.fertig.fahrtenFehlen' : 'strom.fertig.wegFehlt', { person: c.person })}
              </Button>
            ))}
          </View>
        ) : null}
        {refund && !estimateQuery.isError ? <PaymentBalance estimate={estimate} /> : null}
        {refund && facts?.capital?.kapitalertraege?.kind === 'erfasst' ? <CapitalEstimateForYear year={taxYear} style={styles.rowText} /> : null}
        {printout.isError ? (
          <InlineLoadFailure what={tr('strom.fertig.druckpruefung')} error={printout.error} onRetry={() => void printout.refetch()} testID="strom-druck-fehler" />
        ) : missing?.length ? (
          <MissingForPrintout fields={missing} count={missing.length} style={styles.rowText} testID="strom-druck-offen" />
        ) : null}
        {estimate?.churchTax?.kind === 'none' ? <Text style={styles.rowText}>{tr('strom.fertig.keineKirchensteuer')}</Text> : null}
        {estimate?.churchTax?.reason === 'konfession-fehlt' ? <Text style={styles.rowText}>{tr('cockpit.erstattung.kirchensteuerOffen.konfession-fehlt')}</Text> : null}
      </>
    )
  }

  return (
    <View>
      {renderEstimate()}
      {taken.length > 0 ? (
        <View style={styles.list}>
          <Text style={styles.listTitle}>{tr('strom.fertig.uebernommen')}</Text>
          {taken.map((s) => {
            const paid = s.kind === 'thema' && s.id === 'vorauszahlungen-gate' ? estimate?.prepayments : null
            const effect = paid != null ? null : effectOf(queryClient, taxYear, slugOf(s))
            return (
              <View key={slugOf(s)} style={styles.row} testID={`strom-uebernommen-${slugOf(s)}`}>
                <Text style={styles.rowText}>{titleOf(s)}</Text>
                {paid != null ? <Text style={styles.effect}>{formatEuro(paid)}</Text> : effect === null ? <Text style={styles.rowText}>{tr('strom.fertig.keinEinzeleffekt')}</Text> : null}
                {effect === 0 ? <Text style={styles.rowText}>{tr('strom.fertig.unveraendert')}</Text> : null}
                {effect !== null && effect !== 0 ? <Text style={styles.effect}>{`${effect > 0 ? '+' : '−'}${formatEuro(Math.abs(effect))}`}</Text> : null}
              </View>
            )
          })}
        </View>
      ) : null}
      {open.length > 0 ? (
        <View style={styles.list}>
          <Text style={styles.listTitle}>{tr('strom.fertig.offen')}</Text>
          {open.map((s) => (
            <Button key={slugOf(s)} variant="ghost" onPress={() => onGo(s)} style={styles.openButton} testID={`strom-offen-${slugOf(s)}`}>
              {titleOf(s)}
            </Button>
          ))}
        </View>
      ) : null}
      {asksTaxClasses ? (
        <View style={styles.list}>
          <Text style={styles.listTitle}>{tr('strom.fertig.steuerklassenHinweis')}</Text>
          <Button variant="ghost" onPress={onAnswerTaxClasses} style={styles.openButton} testID="strom-steuerklassen">
            {tr('strom.fertig.steuerklassen')}
          </Button>
        </View>
      ) : null}
      {missing && !missing.includes('personADruckt') && !isRunningTaxYear(taxYear) ? (
        <PrintAccess year={taxYear} style={styles.rowText} />
      ) : null}
      <Button onPress={onOpenSubmission} testID="strom-abgabe">
        {tr(!missing || missing.length || open.length || corrections.length ? 'strom.fertig.druckpruefung' : 'strom.fertig.abgabe')}
      </Button>
      <Button variant="leise" onPress={onExit} style={styles.openButton} testID="strom-cockpit">
        {tr('strom.fertig.cockpit')}
      </Button>
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const header: ViewStyle = { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: t.space.s4 }
  const maskFrame: ViewStyle = { flex: 1 }
  const hero: ViewStyle = { paddingBottom: t.space.s4, marginBottom: t.space.s4, borderBottomWidth: 1, borderBottomColor: t.color.tinte2 }
  const heroLabel: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  const heroValue: TextStyle = { ...t.type.hero, color: t.color.tinte }
  const list: ViewStyle = { marginBottom: t.space.s4 }
  const listTitle: TextStyle = { ...t.type.label, color: t.color.tinte2, marginBottom: t.space.s2 }
  const row: ViewStyle = { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: t.space.s2 }
  const rowText: TextStyle = { ...t.type.body, color: t.color.tinte }
  const effect: TextStyle = { ...t.type.bodyStrong, color: t.color.tinte }
  const openButton: ViewStyle = { marginTop: t.space.s2 }
  return { header, maskFrame, hero, heroLabel, heroValue, list, listTitle, row, rowText, effect, openButton }
}

function useStromFacts(taxYear: number, isSignedIn: boolean) {
  const interviewQuery = useInterviewControllerGetInterview(taxYear)
  const capability = useSelfEmploymentCapability()
  const options = capability.options
  const priorQuery = useInterviewControllerGetInterview(taxYear - 1, undefined, { query: { retry: false, enabled: isSignedIn } })
  const masterDataQuery = useMasterDataControllerRead({ query: { enabled: isSignedIn } })
  const interview = interviewQuery.data?.data ?? null
  const answers = (interview?.answers ?? {}) as Answers
  // Last year's answers only offer values; a failed read offers none.
  const prior = (priorQuery.data?.data.answers ?? {}) as Answers
  const masterData = masterDataQuery.data?.data ?? null
  const path = interview?.nextStep.kind === 'done' ? pathFromAnswers(answers) : null
  const facts = useCockpitTileFacts(taxYear, isSignedIn, path, answers, masterData)
  return { interviewQuery, capability, options, interview, answers, prior, masterDataQuery, facts }
}

// Quote the configured price before leaving the interview. The store supplies its own
// price on native devices. This read-only summary never starts a purchase or recovery.
function PrintAccess({ year, style }: { year: number; style: TextStyle }) {
  const { t: tr, i18n } = useTranslation(APP_NS)
  const status = useUnlockControllerStatus(year, { query: { retry: false } })
  if (status.isPending) return null
  const access = status.data?.data
  function message() {
    if (status.isError || !access) return tr('strom.fertig.downloadStatus')
    if (access.status === 'freigeschaltet') return tr('zahlung.schonBezahlt', { year })
    if (access.status === 'nicht-verfuegbar' && !isNativeApp()) return tr('strom.fertig.downloadNichtVerfuegbar')
    const preis = isNativeApp() ? null : priceText(access.price, i18n.language)
    return preis ? tr('strom.fertig.downloadKosten', { preis, year }) : tr('strom.fertig.downloadOhnePreis')
  }
  return <Text style={style} testID="strom-druck-zugang">{message()}</Text>
}
