import { signedWholeAmountFrom, wholeEurosFrom } from '../shared/wholeEuros'
import { useState } from 'react'
import { ScrollView, View, Text, Pressable, type ViewStyle, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, Chip, DateInput, Feld, germanDateToIso, Input, isoDateToGerman, Pill, useTheme, useBreakpoint, type UiTheme } from '@steuereule/ui'
import { formatEuro, incomeTaxRefundOfAssessment } from '@steuereule/core'
import {
  useAssessmentControllerGet,
  useAssessmentControllerSetDate,
  useAssessmentControllerSetAppeal,
  useAssessmentControllerSetAppealOutcome,
  useAssessmentControllerSetField,
  useAssessmentControllerSetStatus,
  getAssessmentControllerGetQueryKey,
  type AssessmentDeviationDto,
  type AssessmentResponseDto,
  type PutAssessmentFieldDto,
  type SetAssessmentStatusDtoStatus,
  type SetAppealDtoReason,
  type SetAppealOutcomeDto,
  type SetAppealOutcomeDtoOutcome,
  type AppealDeadlineDto,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { runningTaxYear } from '../../config/taxYear'
import { ErrorState, LoadingState } from '../shared/ScreenState'
import { useApiFailureMessage } from '../../net/apiFailure'
import { SaveFailedNotice } from '../shared/SaveFailedNotice'
import { usePendingMutations } from '../shared/usePendingMutations'
import { BackButton, BackButtonSpacer } from '../shared/BackButton'
import { CalendarEntryButton } from '../shared/CalendarEntryButton'
import { screenHeaderStyles, unclearableFieldStyles } from '../shared/screenStyles'
import { triggerSaveErrorHaptic } from '../shared/saveFeedback'
import { AssessmentDiffView } from '../history/AssessmentDiffView'

type FieldId = 'einnahmen' | 'vorsorgeaufwand' | 'anrechnung' | 'festgesetzteSteuer' | 'erstattung'

const FIELDS: readonly { id: FieldId; labelKey: string }[] = [
  { id: 'einnahmen', labelKey: 'bescheid.felder.einnahmen' },
  { id: 'vorsorgeaufwand', labelKey: 'bescheid.felder.vorsorgeaufwand' },
  { id: 'anrechnung', labelKey: 'bescheid.felder.anrechnung' },
  { id: 'festgesetzteSteuer', labelKey: 'bescheid.felder.festgesetzteSteuer' },
  { id: 'erstattung', labelKey: 'bescheid.felder.erstattung' },
]

const OUTCOMES: readonly SetAppealOutcomeDtoOutcome[] = ['offen', 'stattgegeben', 'teilweise', 'abgelehnt', 'zurueckgenommen']

const REASONS: readonly { id: 'betrag-falsch' | 'beleg-nicht-beruecksichtigt' | 'sonstiges'; labelKey: string }[] = [
  { id: 'betrag-falsch', labelKey: 'bescheid.einspruch.grund.betrag-falsch' },
  { id: 'beleg-nicht-beruecksichtigt', labelKey: 'bescheid.einspruch.grund.beleg-nicht-beruecksichtigt' },
  { id: 'sonstiges', labelKey: 'bescheid.einspruch.grund.sonstiges' },
]

export interface AssessmentScreenProps {
  readonly onDone?: () => void
  readonly onBack?: () => void
  readonly taxYear?: number
}

export function AssessmentScreen({ onDone = () => {}, onBack, taxYear = runningTaxYear() }: AssessmentScreenProps) {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const query = useAssessmentControllerGet(taxYear)
  const setField = useAssessmentControllerSetField()
  const setDate = useAssessmentControllerSetDate()
  const setStatus = useAssessmentControllerSetStatus()
  const setAppeal = useAssessmentControllerSetAppeal()
  const setAppealOutcome = useAssessmentControllerSetAppealOutcome()
  // WEB-47, NC-09: a failed save is shown at once (not only a vibration), the typed value stays, and
  // „Fertig“ / back wait for pending saves and warn once about a failed one.
  const saves = usePendingMutations()
  const failureMessage = useApiFailureMessage()

  if (query.isPending) {
    return <LoadingState bp={bp} label={tr('bescheid.loading')} />
  }
  if (query.isError) {
    return (
      <ErrorState
        bp={bp}
        heading={tr('bescheid.loadError.heading')}
        message={failureMessage(query.error, { offline: tr('bescheid.loadError.message') })}
        retryLabel={tr('bescheid.loadError.retry')}
        onRetry={() => void query.refetch()}
      />
    )
  }

  const response = query.data.data

  const refetch = () => void queryClient.invalidateQueries({ queryKey: getAssessmentControllerGetQueryKey(taxYear) })

  /** Every save goes through here: tracked, refetched on success, shown on failure. */
  function save(run: () => Promise<unknown>) {
    const promise = run().then(
      () => {
        saves.clearSaveError()
        refetch()
      },
      (error: unknown) => {
        triggerSaveErrorHaptic()
        throw error
      },
    )
    saves.track(promise)
  }

  function sendField(field: FieldId, data: PutAssessmentFieldDto) {
    save(() => setField.mutateAsync({ jahr: taxYear, feld: field, data }))
  }

  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.headerRow}>
        {onBack ? <BackButton accessibilityLabel={tr('bescheid.back')} onPress={() => saves.flushThen(onBack)} testID="bescheid-zurueck" /> : <BackButtonSpacer />}
      </View>
      <Text style={styles.heading} testID="bescheid-heading">{tr('bescheid.heading')}</Text>
      <Text style={styles.help}>{tr('bescheid.help')}</Text>

      <FristBanner frist={response.frist} year={taxYear} />
      <SaveFailedNotice visible={saves.saveError !== null} error={saves.saveError} />

      {FIELDS.map((field) => (
        <AssessmentFieldEditor
          // The refund can be taken from the suggestion below: its field starts again from what is stored.
          key={field.id === 'erstattung' ? `${field.id}:${recordedValue(response, field.id) ?? ''}` : field.id}
          fieldId={field.id}
          label={tr(field.labelKey)}
          state={response.fields.find((f) => f.id === field.id)}
          onRecorded={(value) => sendField(field.id, { kind: 'erfasst', value })}
          onUnclear={() => sendField(field.id, { kind: 'unklar' })}
        />
      ))}

      <RefundSuggestion response={response} onTake={(value) => sendField('erstattung', { kind: 'erfasst', value })} />

      <DateEditor date={response.frist.assessmentDate} onSet={(date) => save(() => setDate.mutateAsync({ jahr: taxYear, data: { date } }))} />

      {response.diff ? (
        <View style={styles.section}>
          <AssessmentDiffView diff={response.diff} deadline={deadlineOf(response.frist)} assessmentDate={response.assessmentDate} testID="bescheid-abgleich" />
        </View>
      ) : (
        <ReconciliationSection response={response} />
      )}

      <StatusSection response={response} onSetStatus={(status) => save(() => setStatus.mutateAsync({ jahr: taxYear, data: { status } }))} />

      <AppealSection
        response={response}
        onAppeal={(reason, date) => save(() => setAppeal.mutateAsync({ jahr: taxYear, data: date === null ? { reason } : { reason, date } }))}
        onOutcome={(data) => save(() => setAppealOutcome.mutateAsync({ jahr: taxYear, data }))}
      />

      {saves.saveFailed ? (
        <Text style={styles.help} accessibilityRole="alert" testID="bescheid-ungespeichert">
          {tr('apiFehler.unsavedLeave')}
        </Text>
      ) : null}
      <Button onPress={() => saves.flushThen(onDone)} style={styles.cta} testID="bescheid-fertig">
        {saves.isSaving ? tr('apiFehler.pendingSave') : tr('bescheid.done')}
      </Button>
    </ScrollView>
  )
}

/** The Einspruchsfrist as the shared Abgleich shows it; none until the Bescheiddatum is set. */
function deadlineOf(frist: AssessmentResponseDto['frist']): AppealDeadlineDto | null {
  if (frist.deadlineEnd === null || frist.remainingDays === null) return null
  return { endsOn: frist.deadlineEnd, remainingDays: frist.remainingDays, running: frist.running ?? frist.remainingDays >= 0 }
}

function FristBanner({ frist, year }: { readonly frist: AssessmentResponseDto['frist']; readonly year: number }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  if (frist.assessmentDate === null) {
    return (
      <Card>
        <Text style={s.fristHeading}>{tr('bescheid.frist.nochKeinDatum')}</Text>
      </Card>
    )
  }
  const expired = (frist.remainingDays ?? 0) < 0
  return (
    <Card>
      <Text style={s.fristHeading}>{tr('bescheid.frist.heading')}</Text>
      {expired ? (
        <Text style={s.fristBody}>{tr('bescheid.frist.abgelaufen', { ende: frist.deadlineEnd === null ? '' : isoDateToGerman(frist.deadlineEnd) })}</Text>
      ) : (
        <Text style={s.fristBody}>{tr('bescheid.frist.verbleibend', { tage: frist.remainingDays, ende: frist.deadlineEnd === null ? '' : isoDateToGerman(frist.deadlineEnd) })}</Text>
      )}
      {!expired && frist.deadlineEnd !== null ? (
        <CalendarEntryButton
          entry={{
            uid: `einspruchsfrist-${year}@steuereule`,
            day: frist.deadlineEnd,
            title: tr('fristen.kalenderTitel.einspruch', { jahr: year }),
            description: tr('fristen.kalenderText.einspruch', { jahr: year }),
            remindDaysBefore: [7, 2],
          }}
          fileName={`steuereule-einspruchsfrist-${year}`}
          testID="bescheid-frist-kalender"
        />
      ) : null}
    </Card>
  )
}

function recordedValue(response: AssessmentResponseDto, id: FieldId): number | null {
  const field = response.fields.find((f) => f.id === id)
  return field?.kind === 'erfasst' && field.value !== undefined ? field.value : null
}

/** The refund follows from the credited and the assessed tax (ADR-0101 §22); offered until one is recorded. */
function RefundSuggestion({ response, onTake }: { readonly response: AssessmentResponseDto; readonly onTake: (value: number) => void }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  if (recordedValue(response, 'erstattung') !== null) return null
  const credited = recordedValue(response, 'anrechnung')
  const assessed = recordedValue(response, 'festgesetzteSteuer')
  const refund = incomeTaxRefundOfAssessment(credited, assessed)
  if (refund === null || credited === null || assessed === null) return null
  return (
    <View testID="bescheid-erstattung-vorschlag">
      <Text style={s.help}>{tr('bescheid.erstattungBerechnet.hinweis', { anrechnung: formatEuro(credited), festgesetzt: formatEuro(assessed) })}</Text>
      <Button variant="leise" onPress={() => onTake(refund)} testID="bescheid-erstattung-uebernehmen">
        {refund >= 0
          ? tr('bescheid.erstattungBerechnet.erstattung', { betrag: formatEuro(refund) })
          : tr('bescheid.erstattungBerechnet.nachzahlung', { betrag: formatEuro(-refund) })}
      </Button>
    </View>
  )
}

function AssessmentFieldEditor({
  fieldId,
  label,
  state,
  onRecorded,
  onUnclear,
}: {
  readonly fieldId: FieldId
  readonly label: string
  readonly state: { kind: 'erfasst' | 'offen' | 'unklar'; value?: number } | undefined
  readonly onRecorded: (value: number) => void
  readonly onUnclear: () => void
}) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const kind = state?.kind ?? 'offen'
  const [text, setText] = useState(kind === 'erfasst' ? String(state?.value) : '')

  function commit() {
    // The notice prints cents; the mask keeps whole euros, rounded.
    const value = fieldId === 'erstattung' ? signedWholeAmountFrom(text) : wholeEurosFrom(text)
    if (value === null) return
    if (String(value) !== text.trim()) setText(String(value))
    if (state?.kind === 'erfasst' && state.value === value) return
    onRecorded(value)
  }

  return (
    <Feld label={label}>
      <View style={s.feldRow}>
        <Input
          type="numeric"
          mono
          value={kind === 'unklar' ? '' : text}
          onChange={setText}
          placeholder={tr('bescheid.feld.placeholder')}
          onSubmit={commit}
          onBlur={commit}
          accessibilityLabel={`${label} (${tr('bescheid.feld.einheit')})`}
          testID={`bescheid-feld-${fieldId}`}
        />
        <Pressable accessibilityRole="button" onPress={onUnclear} style={s.unklarButton} testID={`bescheid-unklar-${fieldId}`}>
          <Text style={kind === 'unklar' ? s.unklarActive : s.unklarLabel}>{tr('bescheid.feld.unklar')}</Text>
        </Pressable>
      </View>
    </Feld>
  )
}

function DateEditor({ date, onSet }: { readonly date: string | null; readonly onSet: (dateText: string | null) => void }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const [text, setText] = useState(isoDateToGerman(date ?? ''))

  function commit(value: string = text) {
    const iso = germanDateToIso(value)
    if (iso !== null && iso !== date) onSet(iso)
  }

  return (
    <Feld label={tr('bescheid.datum.label')}>
      <View style={s.feldRow}>
        <View style={{ flex: 1 }}>
          <DateInput
            value={text}
            onChange={(value) => {
              setText(value)
              // A complete date — picked in the calendar or typed to the last digit — is saved at once.
              if (value.length === 10 && value !== text) commit(value)
            }}
            calendarLabel={tr('datum.kalender')}
            onSubmit={() => commit()}
            onBlur={() => commit()}
            accessibilityLabel={tr('bescheid.datum.label')}
            testID="bescheid-datum"
          />
        </View>
      </View>
    </Feld>
  )
}

function ReconciliationSection({ response }: { readonly response: AssessmentResponseDto }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const deviations = response.reconciliation.deviations

  return (
    <View style={s.section}>
      <Text style={s.sectionHeading}>{tr('bescheid.abgleich.heading')}</Text>
      {response.reconciliation.calculationIncomplete ? (
        <Text style={s.muted}>{tr('bescheid.abgleich.unvollstaendig')}</Text>
      ) : null}
      {deviations.length === 0 ? (
        <Text style={s.ok}>{tr('bescheid.abgleich.stimmt')}</Text>
      ) : (
        deviations.map((a) => <DeviationRow key={a.field} a={a} />)
      )}
    </View>
  )
}

function DeviationRow({ a }: { readonly a: AssessmentDeviationDto }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  return (
    <Card>
      <View style={s.abweichungHead}>
        <Text style={s.abweichungFeld}>{tr(`bescheid.felder.${a.field}`)}</Text>
        <Text style={s.abweichungDelta}>{a.difference > 0 ? '+' : ''}{formatEuro(a.difference)}</Text>
      </View>
      <Text style={s.abweichungBody}>
        {tr('bescheid.abgleich.zeile', { bescheid: formatEuro(a.assessment), berechnet: formatEuro(a.calculated) })}
      </Text>
    </Card>
  )
}

function StatusSection({ response, onSetStatus }: { readonly response: AssessmentResponseDto; readonly onSetStatus: (status: SetAssessmentStatusDtoStatus) => void }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const next = response.nextStates.filter((z) => z === 'geprüft' || z === 'einspruch-eingelegt') as SetAssessmentStatusDtoStatus[]
  return (
    <View style={s.section}>
      <Text style={s.sectionHeading}>{tr('bescheid.status.heading')}</Text>
      <View style={s.statusRow}>
        <Pill>{tr(`bescheid.status.${response.status}`)}</Pill>
      </View>
      {next.includes('geprüft') ? (
        <Button onPress={() => onSetStatus('geprüft')} style={s.cta}>
          {tr('bescheid.status.alsGeprueft')}
        </Button>
      ) : null}
    </View>
  )
}

function AppealSection({
  response,
  onAppeal,
  onOutcome,
}: {
  readonly response: AssessmentResponseDto
  readonly onAppeal: (reason: SetAppealDtoReason, date: string | null) => void
  readonly onOutcome: (outcome: SetAppealOutcomeDto) => void
}) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const [dateText, setDateText] = useState('')

  if (!response.nextStates.includes('einspruch-eingelegt')) {
    if (response.status === 'einspruch-eingelegt') {
      return (
        <View style={s.section}>
          <Text style={s.sectionHeading}>{tr('bescheid.einspruch.heading')}</Text>
          <Text style={s.ok}>{tr('bescheid.einspruch.eingelegt', { grund: tr(`bescheid.einspruch.grund.${response.appealReason ?? 'sonstiges'}`) })}</Text>
          {response.appealDate ? (
            <Text style={s.muted} testID="bescheid-einspruch-eingelegt-am">
              {tr('bescheid.einspruch.eingelegtAm', { datum: isoDateToGerman(response.appealDate) })}
            </Text>
          ) : null}
          <AppealOutcome response={response} onOutcome={onOutcome} />
        </View>
      )
    }
    return null
  }

  // ADR-0099 §8: the day it was lodged, today when left empty.
  const date = dateText.trim() === '' ? null : germanDateToIso(dateText)
  return (
    <View style={s.section}>
      <Text style={s.sectionHeading}>{tr('bescheid.einspruch.heading')}</Text>
      <Text style={s.muted}>{tr('bescheid.einspruch.help')}</Text>
      <Feld label={tr('bescheid.einspruch.datum')}>
        <Text style={s.muted}>{tr('bescheid.einspruch.datumHilfe')}</Text>
        <DateInput value={dateText} onChange={setDateText} calendarLabel={tr('datum.kalender')} accessibilityLabel={tr('bescheid.einspruch.datum')} testID="bescheid-einspruch-datum" />
      </Feld>
      {REASONS.map((g) => (
        <Button key={g.id} variant="ghost" onPress={() => onAppeal(g.id, date)} style={s.grundButton} testID={`bescheid-einspruch-grund-${g.id}`}>
          {tr(g.labelKey)}
        </Button>
      ))}
    </View>
  )
}

/** ADR-0099 §8: how the Einspruch ended and what it changed, for the appeal history in „Unterlagen“. */
function AppealOutcome({ response, onOutcome }: { readonly response: AssessmentResponseDto; readonly onOutcome: (outcome: SetAppealOutcomeDto) => void }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const outcome = response.appealOutcome ?? 'offen'
  const [amountText, setAmountText] = useState(response.appealOutcomeAmount === null ? '' : String(response.appealOutcomeAmount))
  // With the refund of the first notice recorded, the change is the new notice's refund less it (minus = Nachzahlung).
  const firstRefund = response.fields.find((f) => f.id === 'erstattung')
  const oldRefund = firstRefund?.kind === 'erfasst' && firstRefund.value !== undefined ? firstRefund.value : null
  const [newRefundText, setNewRefundText] = useState(oldRefund === null || response.appealOutcomeAmount === null ? '' : String(oldRefund + response.appealOutcomeAmount))

  function commitNewRefund() {
    if (oldRefund === null) return
    const newRefund = signedWholeAmountFrom(newRefundText)
    if (newRefundText.trim() === '') {
      if (response.appealOutcomeAmount !== null) onOutcome({ outcome, amount: null })
      return
    }
    if (newRefund === null) return
    const change = newRefund - oldRefund
    if (change !== response.appealOutcomeAmount) onOutcome({ outcome, amount: change })
  }
  const typedNewRefund = signedWholeAmountFrom(newRefundText)
  const shownChange = oldRefund === null || typedNewRefund === null ? null : typedNewRefund - oldRefund

  function commitAmount() {
    if (amountText.trim() === '') {
      if (response.appealOutcomeAmount !== null) onOutcome({ outcome, amount: null })
      return
    }
    // The shared German parser (WEB-46): „1.400“ is fourteen hundred, „−140,50“ is read too.
    const amount = signedWholeAmountFrom(amountText)
    if (amount === null) return
    if (amount !== response.appealOutcomeAmount) onOutcome({ outcome, amount })
  }

  return (
    <View testID="bescheid-einspruch-ergebnis">
      <Text style={s.sectionHeading}>{tr('bescheid.einspruch.ergebnisTitel')}</Text>
      <View style={s.outcomeRow}>
        {OUTCOMES.map((o) => (
          <Chip key={o} active={o === outcome} style={s.outcomeChip} onPress={() => onOutcome({ outcome: o, amount: response.appealOutcomeAmount })} testID={`bescheid-einspruch-ergebnis-${o}`}>
            {tr(`bescheid.einspruch.ergebnis.${o}`)}
          </Chip>
        ))}
      </View>
      {(outcome === 'stattgegeben' || outcome === 'teilweise') && oldRefund !== null ? (
        <Feld label={tr('bescheid.einspruch.neueErstattung')}>
          <Input
            type="text"
            mono
            value={newRefundText}
            onChange={setNewRefundText}
            placeholder={String(oldRefund)}
            onBlur={commitNewRefund}
            onSubmit={commitNewRefund}
            accessibilityLabel={tr('bescheid.einspruch.neueErstattung')}
            testID="bescheid-einspruch-neue-erstattung"
          />
          {shownChange !== null ? (
            <Text style={s.muted} testID="bescheid-einspruch-aenderung">
              {tr('bescheid.einspruch.aenderung', { betrag: `${shownChange > 0 ? '+' : ''}${formatEuro(shownChange)}` })}
            </Text>
          ) : null}
        </Feld>
      ) : null}
      {(outcome === 'stattgegeben' || outcome === 'teilweise') && oldRefund === null ? (
        <Feld label={tr('bescheid.einspruch.betrag')}>
          <Input type="text" mono value={amountText} onChange={setAmountText} placeholder="140" onBlur={commitAmount} onSubmit={commitAmount} accessibilityLabel={tr('bescheid.einspruch.betrag')} testID="bescheid-einspruch-betrag" />
        </Feld>
      ) : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const screen: ViewStyle = t.layout.overview.narrow
  const wideScreen: ViewStyle = t.layout.overview.wide
  const section: ViewStyle = { marginTop: t.space.s4 }
  const sectionHeading: TextStyle = { ...t.type.bodyStrong, color: t.color.tinte, marginBottom: t.space.s2 }
  const muted: TextStyle = { ...t.type.small, color: t.color.tinte2, marginBottom: t.space.s2 }
  const ok: TextStyle = { ...t.type.small, color: t.color.tinte, marginBottom: t.space.s2 }
  const fristHeading: TextStyle = { ...t.type.meta, color: t.color.tinte2, textTransform: 'uppercase', letterSpacing: 0.08 * t.size.xs, marginBottom: t.space.s2 }
  const fristBody: TextStyle = { ...t.type.small, color: t.color.tinte2, }
  const deviationHead: ViewStyle = { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: t.space.s3 }
  const deviationField: TextStyle = { ...t.type.label, color: t.color.tinte }
  const deviationDelta: TextStyle = { ...t.type.figure, color: t.color.warn, fontWeight: t.weight.schwer }
  const deviationBody: TextStyle = { ...t.type.small, color: t.color.tinte2, marginTop: t.space.s2 }
  const statusRow: ViewStyle = { flexDirection: 'row', gap: t.space.s2, marginBottom: t.space.s2 }
  const cta: ViewStyle = { marginTop: t.space.s4 }
  const reasonButton: ViewStyle = { marginTop: t.space.s2 }
  const outcomeChip: ViewStyle = { minHeight: 44 }
  const outcomeRow: ViewStyle = { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2, marginBottom: t.space.s2 }
  return {
    screen, wideScreen, ...screenHeaderStyles(t), ...unclearableFieldStyles(t),
    section, sectionHeading, muted, ok, fristHeading, fristBody, abweichungHead: deviationHead, abweichungFeld: deviationField,
    abweichungDelta: deviationDelta, abweichungBody: deviationBody, statusRow, cta, grundButton: reasonButton, outcomeRow, outcomeChip,
  }
}
