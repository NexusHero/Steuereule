import { BankRegister } from './BankRegister'
import { CapitalEstimateNotice } from '../shared/CapitalEstimateNotice'
import { CertificateEdits, commitAll, patchQueue } from '../../forms/certificateEdits'
import { useState } from 'react'
import { ScrollView, View, Text, type ViewStyle, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, Chip, Feld, useTheme, useBreakpoint, type UiTheme } from '@steuereule/ui'
import {
  getCapitalControllerGetMostFavourableCheckQueryKey,
  getCapitalControllerGetQueryKey,
  getCockpitControllerGetCockpitSummaryQueryKey,
  getTaxEstimateControllerGetQueryKey,
  useCapitalControllerGet,
  useCapitalControllerSetField,
  useCapitalControllerSetOwner,
  useLinkControllerGet,
  useCapitalControllerGetMostFavourableCheck,
  type KapitalFeldDto,
  type KapitalResponseDto,
  type GuenstigerpruefungDto,
} from '@steuereule/api-client'
import { formatEuro, isWithheldCapitalTax, type CapitalFieldId } from '@steuereule/core'
import { TaxDocumentUpload } from '../../documents/TaxDocumentUpload'
import { WithholdingSuggestions } from './WithholdingSuggestions'
import { APP_NS } from '../../i18n/resources'
import { UnclearableNumberField } from '../../forms/UnclearableNumberField'
import { screenHeaderStyles } from '../../forms/screenStyles'
import { ItemNotice } from '../shared/ItemNotice'
import { runningTaxYear } from '../../config/taxYear'
import { missingItems } from '../cockpit/estimateMissing'
import { CatalogScreen } from '../catalog/CatalogScreen'
import { LoadingState, LoadFailedState } from '../shared/ScreenState'
import { InlineLoadFailure } from '../../forms/InlineLoadFailure'
import { BackButton, BackButtonSpacer } from '../shared/BackButton'
import { usePendingMutations } from '../../forms/usePendingMutations'
import { SaveFailedNotice } from '../shared/SaveFailedNotice'
import { watchSaveResult } from '../../forms/saveFeedback'
import { useTrackField } from '../../forms/useTrackField'

export interface CapitalScreenProps {
  readonly onDone?: () => void
  readonly onBack?: () => void
  readonly taxYear?: number
}

export function CapitalScreen({ onDone = () => {}, onBack, taxYear = runningTaxYear() }: CapitalScreenProps) {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const query = useCapitalControllerGet(taxYear)
  const setField = useCapitalControllerSetField()
  const setOwner = useCapitalControllerSetOwner()
  const link = useLinkControllerGet(taxYear)
  const [edits] = useState(() => new Set<() => boolean>())
  const [queue] = useState(() => patchQueue<Partial<Record<CapitalFieldId, KapitalFeldDto>>>())
  const { track, flushThen, saveFailed, saveError, clearSaveError } = usePendingMutations({
    requireSuccess: true,
    flushHeld: () => {
      if (!commitAll(edits)) return false
      const retry = queue.retry(write)
      if (retry) trackField('amounts', retry)
      return true
    },
  })
  const trackField = useTrackField(track, clearSaveError)
  const joint = link.data?.data.filingType === 'zusammen'

  // The depot / the kind of letting is a catalogue answer; the mask can ask it right here.
  const [banksOpen, setBanksOpen] = useState(false)
  const [questionOpen, setQuestionOpen] = useState(false)

  if (query.isPending) {
    return <LoadingState bp={bp} label={tr('kapital.loading')} />
  }
  if (query.isError) return <LoadFailedState bp={bp} error={query.error} onRetry={() => void query.refetch()} />

  const response = query.data.data

  const registered = !!response.certificates?.length
  if (joint && (link.data?.data.consentGivenByMe || link.data?.data.consentRequestedFromMe)) return <View style={styles.screen}>
    <Text style={styles.heading}>{tr('kapital.heading')}</Text>
    <Text style={styles.help}>{tr('banks.managedByA')}</Text>
    <Button onPress={onBack ?? onDone}>{tr('kapital.back')}</Button>
  </View>
  if (banksOpen) return <BankRegister key={taxYear} year={taxYear} response={response} joint={joint} cancel={() => setBanksOpen(false)}
    saved={value => {
      queryClient.setQueryData(getCapitalControllerGetQueryKey(taxYear), { ...query.data, data: value })
      setBanksOpen(false)
      invalidate()
    }} />

  if (questionOpen) {
    const back = () => {
      setQuestionOpen(false)
      void query.refetch()
    }
    return <CatalogScreen taxYear={taxYear} entry="einkuenfte" revisit focusStep="kap-depot" onDone={back} onBack={back} />
  }

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: getCapitalControllerGetQueryKey(taxYear) })
    void queryClient.invalidateQueries({ queryKey: getCapitalControllerGetMostFavourableCheckQueryKey(taxYear) })
    void queryClient.invalidateQueries({ queryKey: getCockpitControllerGetCockpitSummaryQueryKey(taxYear) })
    void queryClient.invalidateQueries({ queryKey: getTaxEstimateControllerGetQueryKey(taxYear) })
  }

  function send(field: CapitalFieldId, data: KapitalFeldDto) {
    trackField('amounts', queue.enqueue({ [field]: data }, write))
  }

  async function write(values: Partial<Record<CapitalFieldId, KapitalFeldDto>>) {
    for (const [field, data] of Object.entries(values)) {
      await watchSaveResult(setField.mutateAsync({ jahr: taxYear, feld: field as CapitalFieldId, data }))
    }
    invalidate()
  }

  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.headerRow}>
        {onBack ? <BackButton accessibilityLabel={tr('kapital.back')} onPress={() => flushThen(onBack)} /> : <BackButtonSpacer />}
      </View>
      <Text style={styles.heading}>{tr('kapital.heading')}</Text>
      <Text style={styles.help}>{tr('kapital.help')}</Text>
      {!registered && <TaxDocumentUpload document="kapitalbescheinigung" taxYear={taxYear} testID="kapital-dokument" />}
      {response.bankRegisterEnabled !== false && (registered || response.depot.kind === 'deutscher-broker') && <Button testID="banks-edit" variant="ghost" onPress={() => flushThen(() => setBanksOpen(true))}>{tr('banks.edit')}</Button>}
      {response.certificates?.map(row => <Text key={row.name} style={styles.help}>{row.name} · {tr(`kapital.inhaber.${row.inhaber}`)} · {formatEuro(row.kapitalertraege)}</Text>)}

      <DepotNotice kind={response.depot.kind} withheld={withheldTax(response)} />
      {response.depot.kind === 'unbekannt' && !query.isFetching ? (
        <Button variant="ghost" onPress={() => setQuestionOpen(true)} testID="kapital-frage-beantworten">
          {tr('katalog.einkuenfteBeantworten')}
        </Button>
      ) : null}

      {link.isError ? (
        // NM-15: without the link the owner question would vanish silently and the depot count as A's.
        <InlineLoadFailure what={tr('kapital.inhaberLadefehler')} error={link.error} onRetry={() => void link.refetch()} testID="kapital-inhaber-ladefehler" />
      ) : null}
      {!registered && <>
      {joint ? (
        <Feld label={tr('kapital.inhaber.frage')}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 }}>
            {(['A', 'B', 'gemeinsam'] as const).map((inhaber) => (
              <Chip
                key={inhaber}
                active={(response.inhaber ?? 'A') === inhaber}
                onPress={() => trackField('inhaber', watchSaveResult(setOwner.mutateAsync({ jahr: taxYear, data: { inhaber } })).then(invalidate))}
                testID={`kapital-inhaber-${inhaber}`}
              >
                {tr(`kapital.inhaber.${inhaber}`)}
              </Chip>
            ))}
          </View>
        </Feld>
      ) : null}

      <CertificateEdits.Provider value={edits}>
      {response.requiredFields.map((field) => (
        <UnclearableNumberField
          key={field}
          cents={isWithheldCapitalTax(field)}
          label={field === 'kapitalertraege' ? tr('kapital.feld.label') : tr(`kapital.felder.${field}`)}
          state={response[field]}
          placeholder={isWithheldCapitalTax(field) ? tr('kapital.feld.placeholderCent') : tr('kapital.feld.placeholder')}
          unclearLabel={tr('kapital.feld.unklar')}
          testID={`kapital-${field}`}
          onRecorded={(value) => send(field, { kind: 'erfasst', value })}
          onUnclear={() => send(field, { kind: 'unklar' })}
        />
      ))}

      </CertificateEdits.Provider>
      <WithholdingSuggestions response={response} taxYear={taxYear} joint={joint} send={send} />

      </>}
      <SaveFailedNotice visible={saveFailed || saveError !== null} error={saveError} />
      <Button onPress={() => flushThen(onDone)} style={styles.cta} testID="kapital-weiter">
        {tr('kapital.weiter')}
      </Button>

      <NetIncomeHint response={response} />

      <ItemNotice
        amount={response.items[0]?.amount}
        openLabel={tr('kapital.posten.offen')}
        heading={tr('kapital.posten.heading')}
        source={tr('kapital.posten.herkunft')}
      />

      <MostFavourableCheckSection taxYear={taxYear} />
    </ScrollView>
  )
}

function erfasst(state: KapitalResponseDto['kapitalertraege']): number | null {
  return state.kind === 'erfasst' && state.value !== undefined ? state.value : null
}

/** The withheld capital gains tax as entered: a German bank only „has withheld“ it once it is above 0. */
function withheldTax(response: KapitalResponseDto): number | null {
  return erfasst(response.kapitalertragsteuer)
}

/**
 * The estimate takes the income before the allowance and deducts the full Sparer-Pauschbetrag itself.
 * An allowance used that is larger than the income means the amount after it was entered (682 € over
 * the exemption order instead of 2.682 €): then the tax on it would be 0 € (Echtdatentest 18.11.2026).
 */
function NetIncomeHint({ response }: { readonly response: KapitalResponseDto }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const income = erfasst(response.kapitalertraege)
  const used = erfasst(response.sparerPauschbetrag)
  if (income === null || used === null || used <= income) return null
  return (
    <Text style={s.depotText} accessibilityRole="alert" testID="kapital-plausi-netto">
      {tr('kapital.feld.plausiNetto', { brutto: formatEuro(income + used) })}
    </Text>
  )
}

function DepotNotice({ kind, withheld }: { readonly kind: KapitalResponseDto['depot']['kind']; readonly withheld: number | null }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const text =
    kind === 'deutscher-broker'
      ? withheld !== null && withheld > 0
        ? tr('kapital.depot.deutscherBroker')
        : tr('kapital.depot.deutscherBrokerOhneSteuer')
      : kind === 'auslaendischer-broker'
        ? tr('kapital.depot.auslaendischerBroker')
        : kind === 'krypto'
          ? tr('kapital.depot.krypto')
          : tr('kapital.depot.unbekannt')
  return (
    <Text style={s.depotText} testID="kapital-depot-hinweis">
      {text}
    </Text>
  )
}

function MostFavourableCheckSection({ taxYear }: { readonly taxYear: number }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)
  const query = useCapitalControllerGetMostFavourableCheck(taxYear, undefined)

  if (query.isPending) return null
  if (query.isError) {
    return <InlineLoadFailure what={tr('kapital.guenstigerpruefungLadefehler')} error={query.error} onRetry={() => void query.refetch()} testID="guenstigerpruefung-ladefehler" />
  }
  const dto = query.data.data
  if (dto === null) return null

  return (
    <View style={s.resultBlock}>
      <Text style={s.resultHeading}>{tr('kapital.guenstigerpruefung.heading')}</Text>
      <Result dto={dto} />
    </View>
  )
}

function Result({ dto }: { readonly dto: GuenstigerpruefungDto }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(t)

  if (dto.kind === 'nicht-anwendbar') {
    const text =
      dto.reason === 'keine-abgeltung-einbehalten'
        ? tr('kapital.guenstigerpruefung.keineAbgeltungEinbehalten')
        : dto.reason === 'krypto-gegated'
          ? tr('kapital.guenstigerpruefung.kryptoGegated')
          : dto.reason === 'keine-kapitalertraege'
            ? tr('kapital.guenstigerpruefung.keineKapitalertraege')
            : dto.reason === 'schaetzung-offen'
              ? tr('kapital.guenstigerpruefung.schaetzungOffen', { liste: missingList(dto.missing ?? [], tr) })
              : dto.reason === 'schaetzung-nicht-moeglich'
                ? tr('kapital.guenstigerpruefung.schaetzungNichtMoeglich', { grund: tr(`cockpit.erstattung.grund.${dto.estimateReason ?? 'unbekannt'}`) })
                : tr('kapital.guenstigerpruefung.kapDepotNichtBeantwortet')
    return <Text style={s.aussage}>{text}</Text>
  }

  const statement =
    dto.kind === 'eindeutig'
      ? dto.recommendation === 'persoenlich'
        ? tr('kapital.guenstigerpruefung.eindeutigPersoenlich')
        : tr('kapital.guenstigerpruefung.eindeutigAbgeltung')
      : dto.kind === 'zu-knapp'
        ? tr('kapital.guenstigerpruefung.zuKnapp')
        : tr('kapital.guenstigerpruefung.unbestimmt')

  return (
    <View>
      <Text style={s.aussage} testID="guenstigerpruefung-aussage">
        {statement}
      </Text>

      <Card>
        <Text style={s.zahlLabel}>{tr('kapital.guenstigerpruefung.abgeltung')}</Text>
        <Text style={s.zahl} testID="guenstigerpruefung-abgeltung">{dto.flatRateTax == null ? '—' : formatEuro(dto.flatRateTax)}</Text>
      </Card>

      <Card>
        <Text style={s.zahlLabel}>{tr('kapital.guenstigerpruefung.persoenlich')}</Text>
        <Text style={s.zahl} testID="guenstigerpruefung-persoenlich">{dto.personal == null ? '—' : formatEuro(dto.personal)}</Text>
      </Card>

      <Card>
        <Text style={s.zahlLabel}>{tr('kapital.guenstigerpruefung.unterschied')}</Text>
        <Text style={s.zahl} testID="guenstigerpruefung-unterschied">{dto.delta == null ? '—' : formatEuro(Math.abs(dto.delta))}</Text>
      </Card>

      <CapitalEstimateNotice dto={dto} style={s.hinweis} />

      {dto.uncertainty?.kind === 'unbestimmt' ? (
        <Text style={s.hinweis}>{tr('kapital.guenstigerpruefung.progressionsvorbehaltHinweis')}</Text>
      ) : null}
    </View>
  )
}

/** The estimate's missing ids in the Cockpit's own words; Person B's with a prefix. */
function missingList(ids: readonly string[], tr: ReturnType<typeof useTranslation<typeof APP_NS>>['t']): string {
  return missingItems(ids)
    .map((item) => {
      const was =
        item.id === 'veranlagungsart'
          ? tr('kapital.guenstigerpruefung.fehltVeranlagungsart')
          : tr(item.known ? `cockpit.erstattung.fehlt.${item.id}` : 'cockpit.erstattung.fehlt.sonstiges')
      return item.person === 'B' ? tr('kapital.guenstigerpruefung.fehltPartner', { was }) : was
    })
    .join(', ')
}

function makeStyles(t: UiTheme) {
  const screen: ViewStyle = t.layout.flow.narrow
  const wideScreen: ViewStyle = t.layout.flow.wide
  const depotText: TextStyle = { ...t.type.body, color: t.color.tinte, marginBottom: t.space.s3 }
  const resultBlock: ViewStyle = { marginTop: t.space.s4 }
  const resultHeading: TextStyle = { ...t.type.bodyStrong, color: t.color.tinte, marginBottom: t.space.s2 }
  const statement: TextStyle = { ...t.type.subhead, color: t.color.tinte, marginBottom: t.space.s3 }
  const numberLabel: TextStyle = { ...t.type.meta, color: t.color.tinte2, textTransform: 'uppercase', letterSpacing: 0.08 * t.size.xs, marginBottom: t.space.s1 }
  const number: TextStyle = { ...t.type.headline, color: t.color.tinte, fontVariant: ['tabular-nums'], marginBottom: t.space.s2 }
  const notice: TextStyle = { ...t.type.small, color: t.color.tinte2, marginTop: t.space.s3 }
  const cta: ViewStyle = { marginTop: t.space.s4 }
  return {
    screen,
    wideScreen,
    ...screenHeaderStyles(t),
    depotText,
    resultBlock,
    resultHeading,
    aussage: statement,
    zahlLabel: numberLabel,
    zahl: number,
    hinweis: notice,
    cta,
  }
}
