import { ScrollView, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button, Card, useBreakpoint, useTheme } from '@steuereule/ui'
import {
  useBusinessControllerBusinesses,
  useLinkControllerGet,
  useConfirmationControllerConfirmAnnex,
  useConfirmationControllerDecideProposal,
  useConfirmationControllerDecideTask,
  useConfirmationControllerGet,
  useWageTaxAllowanceControllerGet,
  type AnnexConfirmationDto,
  type AssistantTaskDto,
  type ProvenanceDto,
  type FieldProvenanceDto,
  invalidateTaxYear,
} from '@steuereule/api-client'
import { businessOfInstance } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { WageTaxAllowanceNotice } from '../shared/WageTaxAllowanceNotice'
import { useConfirmAction } from '../../confirm/useConfirmAction'
import { makePrivacyStyles } from '../privacy/styles'
import { ErrorState, LoadingState } from '../shared/ScreenState'
import { triggerSaveErrorHaptic } from '../../forms/saveFeedback'
import { fieldLabelText, instanceText, valueText } from '../shared/confirmationText'
import { classifyApiFailure, useApiFailureMessage } from '../../net/apiFailure'
import { BackButton } from '../shared/BackButton'

/** The masks „Einzeln ändern“ can open. A booking has none: its draft is taken or dropped on this screen. */
export type ConfirmationForm = Exclude<FieldProvenanceDto['screen'], 'buchung'>

export interface ConfirmationScreenProps {
  readonly year: number
  readonly onBack: () => void
  /** Opens the mask a value lives on; `field` says which one (the interview's page). */
  readonly onOpenScreen: (screen: ConfirmationForm, field?: string) => void
}

type Tr = ReturnType<typeof useTranslation>['t']


function provenanceText(tr: Tr, h: ProvenanceDto): string {
  switch (h.kind) {
    case 'nutzer':
      return tr('bestaetigung.herkunft.nutzer')
    case 'uebernahme':
      return tr('bestaetigung.herkunft.uebernahme', { vorjahr: h.lastYear })
    case 'assistent':
      return h.receiptId ? tr('bestaetigung.herkunft.assistentBeleg', { name: h.name }) : tr('bestaetigung.herkunft.assistent', { name: h.name })
    case 'beleg':
      return tr('bestaetigung.herkunft.beleg')
    case 'finanzamt':
      return tr('bestaetigung.herkunft.finanzamt')
  }
}

// Resolve names in the app, so a change of name never changes the stored posting target.
function BookingTarget({ year, instance }: { year: number; instance: string }) {
  const { t } = useTranslation(APP_NS)
  const { person, business } = businessOfInstance(instance)
  const profiles = useBusinessControllerBusinesses(year, person === 'B' ? { person } : undefined)
  const household = useLinkControllerGet(year, { query: { enabled: person === 'B' } })
  const name = profiles.data?.data.find((item) => item.business === business)?.name?.trim()
  const partner = person === 'B' ? household.data?.data.personB?.firstName?.trim() : undefined
  const who = partner || t('bestaetigung.buchung.person', { person })
  return name
    ? t('bestaetigung.buchung.benannt', { who, name, business })
    : t('bestaetigung.buchung.ziel', { who, business })
}

export function ConfirmationScreen({ year, onBack, onOpenScreen }: ConfirmationScreenProps) {
  const bp = useBreakpoint()
  const theme = useTheme()
  const styles = makePrivacyStyles(theme)
  const { t } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const overview = useConfirmationControllerGet(year)
  // #650: where last year's values are taken over, the Freibetrag they support is said too.
  const wageTaxAllowance = useWageTaxAllowanceControllerGet(year).data?.data ?? null
  // The confirmation overview is the actual snapshot the user is reviewing. After
  // a stale response the existing retry flow redraws it before another click.
  const baseline = overview.data?.headers?.get?.('x-case-revision')
  const options = baseline ? { request: { headers: { 'x-case-revision': baseline } } } : undefined
  const confirm = useConfirmationControllerConfirmAnnex(options)
  const decide = useConfirmationControllerDecideProposal(options)
  const decideTask = useConfirmationControllerDecideTask(options)
  const confirmProposalDiscard = useConfirmAction('proposalDiscard')
  const confirmTaskDiscard = useConfirmAction('taskDiscard')
  const [error, setError] = useState<unknown>(null)
  const [stale, setStale] = useState(false)
  const failureMessage = useApiFailureMessage()

  if (overview.isPending) return <LoadingState bp={bp} label={t('bestaetigung.loading')} />
  if (overview.isError || overview.data === undefined) {
    return (
      <ErrorState
        bp={bp}
        heading={t('bestaetigung.loadError.heading')}
        message={t('bestaetigung.loadError.message')}
        retryLabel={t('bestaetigung.loadError.retry')}
        onRetry={() => void overview.refetch()}
      />
    )
  }
  const { annexes } = overview.data.data
  // An API of before #547 answers without tasks.
  const tasks: readonly AssistantTaskDto[] = overview.data.data.tasks ?? []

  const afterChange = async (action: () => Promise<unknown>) => {
    setError(null)
    setStale(false)
    try {
      // A refusal rejects with an ApiError (WEB-28); a resolved action succeeded.
      await action()
    } catch (failure) {
      triggerSaveErrorHaptic()
      // A value changed after the screen was drawn (MCP-4, 409 CONFIRMATION_STALE): nothing was confirmed,
      // the user looks again. Every other failure in the shared wording.
      if (classifyApiFailure(failure).kind === 'conflict') setStale(true)
      else setError(failure)
    }
    await invalidateTaxYear(queryClient, year)
  }

  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.appbar}>
        <BackButton accessibilityLabel={t('bestaetigung.back')} onPress={onBack} testID="bestaetigung-zurueck" />
        <Text style={styles.appbarTitle}>{t('bestaetigung.title', { jahr: year })}</Text>
      </View>

      <WageTaxAllowanceNotice year={year} allowance={wageTaxAllowance} />
      {annexes.length > 0 ? (
        <Text style={styles.sectionBody}>{t('bestaetigung.intro')}</Text>
      ) : tasks.length === 0 ? (
        <Text style={styles.sectionBody}>{t('bestaetigung.leer')}</Text>
      ) : null}
      {error !== null ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite" accessibilityRole="alert" testID="bestaetigung-fehler">
          {failureMessage(error, { unknown: t('bestaetigung.fehler') })}
        </Text>
      ) : null}
      {stale ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite" testID="bestaetigung-veraendert">
          {t('bestaetigung.veraendert')}
        </Text>
      ) : null}

      {tasks.length > 0 ? (
        <Card style={{ marginBottom: theme.space.s4 }} testID="aufgaben">
          <Text style={styles.sectionTitle}>{t('bestaetigung.aufgaben.title')}</Text>
          <Text style={styles.hint}>{t('bestaetigung.aufgaben.intro')}</Text>
          {tasks.map((task) => (
            <View key={task.id} style={{ gap: theme.space.s1, marginTop: theme.space.s3 }} testID={`aufgabe-${task.id}`}>
              <Text style={styles.sectionTitle}>{t(`bestaetigung.aufgaben.art.${task.kind}`, { defaultValue: t('bestaetigung.aufgaben.art.sonstiges') })}</Text>
              {/* What an assistant wrote: a text node only, never markup or a link. */}
              <Text style={styles.sectionBody}>{task.text}</Text>
              <Text style={styles.hint}>{t('bestaetigung.aufgaben.von', { name: task.assistant })}</Text>
              <View style={{ flexDirection: 'row', gap: theme.space.s2 }}>
                <Button
                  variant="ghost"
                  disabled={decideTask.isPending}
                  testID={`aufgabe-erledigt-${task.id}`}
                  onPress={() => void afterChange(() => decideTask.mutateAsync({ jahr: year, id: task.id, data: { decision: 'erledigt' } }))}
                >
                  {t('bestaetigung.aufgaben.erledigt')}
                </Button>
                <Button
                  variant="ghost"
                  disabled={decideTask.isPending}
                  testID={`aufgabe-verwerfen-${task.id}`}
                  onPress={() => confirmTaskDiscard.ask(() => void afterChange(() => decideTask.mutateAsync({ jahr: year, id: task.id, data: { decision: 'verworfen' } })))}
                >
                  {t('bestaetigung.aufgaben.verwerfen')}
                </Button>
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      {annexes.map((annex: AnnexConfirmationDto) => {
        const annexName = t(`bestaetigung.anlagen.${annex.annex}`)
        // Every mask the Anlage's values live on (the Hauptvordruck holds several): one way to each (H2-2, WEB-18).
        const masks = annex.values
          .filter((w, i, all) => all.findIndex((other) => other.screen === w.screen) === i)
          .flatMap((w) => (w.screen === 'buchung' ? [] : [{ screen: w.screen, field: w.field }]))
        const shown = annex.values.filter((w) => !w.confirmed).map((w) => ({ key: w.key, version: w.version, ...(w.person === 'B' ? { person: 'B' as const } : {}) }))
        return (
          <Card key={annex.annex} style={{ marginBottom: theme.space.s4 }} testID={`anlage-${annex.annex}`}>
            <Text style={styles.sectionTitle}>{annexName}</Text>
            <Text style={styles.hint}>
              {annex.unconfirmed > 0 ? t('bestaetigung.unbestaetigt', { count: annex.unconfirmed }) : t('bestaetigung.nurVorschlaege')}
            </Text>
            {annex.values.map((w) => {
              // A field can be the user's and Person B's at once (ADR-0054): the person is part of its identity.
              const id = w.person === 'B' ? `B-${w.key}` : w.key
              const decision = (d: 'annehmen' | 'verwerfen') => ({ decision: d, ...(w.person === 'B' ? { person: 'B' as const } : {}) })
              // A booking draft waits in an empty place: there is no value of the user to show beside it.
              const instance = w.screen === 'buchung' && w.instance ? <BookingTarget year={year} instance={w.instance} /> : instanceText(t, w)
              const draftOnly = w.screen === 'buchung' && w.value === null && w.proposal !== null
              return (
              <View key={id} style={{ gap: theme.space.s1, marginTop: theme.space.s3 }}>
                {w.person === 'B' ? <Text style={styles.hint}>{t('bestaetigung.personB')}</Text> : null}
                {instance ? <Text style={styles.hint} testID={`instanz-${id}`}>{instance}</Text> : null}
                <Text style={styles.sectionBody}>{fieldLabelText(t, w)}</Text>
                {draftOnly ? null : (
                  <>
                    <Text style={styles.sectionTitle}>{valueText(t, w, w.value)}</Text>
                    <Text style={styles.hint}>{provenanceText(t, w.provenance)}</Text>
                  </>
                )}
                {w.proposal ? (
                  <View style={{ gap: theme.space.s2 }}>
                    <Text style={styles.sectionBody}>
                      {draftOnly
                        ? t('bestaetigung.buchung.vorschlag', { herkunft: provenanceText(t, w.proposal.provenance), buchung: valueText(t, w, w.proposal.value) })
                        : t('bestaetigung.vorschlag', {
                            herkunft: provenanceText(t, w.proposal.provenance),
                            neu: valueText(t, w, w.proposal.value),
                            alt: valueText(t, w, w.value),
                          })}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: theme.space.s2 }}>
                      <Button
                        variant="ghost"
                        disabled={decide.isPending}
                        testID={`vorschlag-annehmen-${id}`}
                        onPress={() => void afterChange(() => decide.mutateAsync({ jahr: year, key: w.key, data: decision('annehmen') }))}
                      >
                        {t('bestaetigung.vorschlagAnnehmen')}
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={decide.isPending}
                        testID={`vorschlag-verwerfen-${id}`}
                        onPress={() => confirmProposalDiscard.ask(() => void afterChange(() => decide.mutateAsync({ jahr: year, key: w.key, data: decision('verwerfen') })))}
                      >
                        {t('bestaetigung.vorschlagVerwerfen')}
                      </Button>
                    </View>
                  </View>
                ) : null}
              </View>
              )
            })}
            <View style={{ gap: theme.space.s2, marginTop: theme.space.s4 }}>
              {annex.unconfirmed > 0 ? (
                <Button
                  disabled={confirm.isPending}
                  testID={`bestaetige-${annex.annex}`}
                  onPress={() => void afterChange(() => confirm.mutateAsync({ jahr: year, anlage: annex.annex, data: { values: shown } }))}
                >
                  {t('bestaetigung.anlageBestaetigen', { anlage: annexName })}
                </Button>
              ) : null}
              {/* A booking is changed by taking or dropping its draft here; there is no mask to open for it. */}
              {masks.map((w) => (
                <Button key={w.screen} variant="ghost" testID={`aendern-${annex.annex}-${w.screen}`} onPress={() => onOpenScreen(w.screen, w.field)}>
                  {masks.length === 1 ? t('bestaetigung.einzelnAendern') : t('bestaetigung.aendernIn', { maske: t(`bestaetigung.masken.${w.screen}`) })}
                </Button>
              ))}
            </View>
          </Card>
        )
      })}
      {confirmProposalDiscard.dialog}
      {confirmTaskDiscard.dialog}
    </ScrollView>
  )
}
