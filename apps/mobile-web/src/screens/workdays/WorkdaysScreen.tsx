import { lazy, Suspense, useState } from 'react'
import { ScrollView, View, Text, Pressable, type ViewStyle, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Chip, Feld, Input, taskSurface, useTheme, useBreakpoint, type UiTheme, controlLine } from '@steuereule/ui'
import { ACCOUNT_FEES_FLAT_RATE_EUR, ISO_WEEKDAYS, calculateWorkdays, formatEuro, homeOfficeAllowance, type GermanState } from '@steuereule/core'
import { useCommuteControllerGet, useMasterDataControllerRead, type CommuteInputsDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { MaskLessonHint } from '../shared/MaskLessonHint'
import { runningTaxYear } from '../../config/taxYear'
import { BackButton, BackButtonSpacer } from '../shared/BackButton'
import { LoadFailedState, LoadingState } from '../shared/ScreenState'
import { OfficialFormLink } from '../../documents/OfficialFormLink'
import { SaveFailedNotice } from '../shared/SaveFailedNotice'
import { stateForAddress } from '../shared/postalCodePrefill'
import { TRANSPORT, useWorkdaysForm } from './useWorkdaysForm'
import { RegionPicker } from './RegionPicker'

const DayBook = lazy(() => import('./DayBook'))

function CalendarEntry({taxYear, lessonPerson, form}: { taxYear:number; lessonPerson:'A'|'B'; form:ReturnType<typeof useWorkdaysForm> }) {
  const { t: tr } = useTranslation(APP_NS)
  const [book, setBook] = useState(false)
  return <>
      <Button testID="daybook" variant="leise" onPress={() => setBook(!book)}>{tr(book ? 'dayBook.hide' : 'dayBook.show')}</Button>
      <Suspense fallback={<Text>{tr('belege.loading')}</Text>}>
        {book && <DayBook key={taxYear + lessonPerson} year={taxYear} person={lessonPerson} form={form} />}
      </Suspense>
  </>
}

function useTravelLabels(vacation: string, sick: string, homeOffice: string) {
  const { t } = useTranslation(APP_NS)
  const incomplete = [vacation, sick, homeOffice].some(value => !value.trim())
  return {
    first: t(incomplete ? 'arbeitstage.weg.fahrtage.direkt' : 'arbeitstage.weg.fahrtage.label'),
    second: t(incomplete ? 'arbeitstage.weg.fahrtage.direktZweiter' : 'arbeitstage.weg.fahrtage.labelZweiter'),
    placeholder: t(incomplete ? 'arbeitstage.weg.fahrtage.beispiel' : 'arbeitstage.weg.fahrtage.placeholder'),
  }
}

export interface WorkdaysScreenProps {
  readonly onDone?: () => void
  readonly onBack?: () => void
  readonly taxYear?: number
  readonly focusTravelDays?: 'first' | 'second'
  /** Set when Person A records the partner's commute (ADR-0054, partner without an own account). */
  readonly partnerName?: string
}

export function WorkdaysScreen({ onDone = () => {}, onBack, taxYear = runningTaxYear(), partnerName, focusTravelDays }: WorkdaysScreenProps) {
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)
  const query = useCommuteControllerGet(taxYear, partnerName === undefined ? undefined : { person: 'B' })
  // #452 slice 4: last year's commute, offered on a click, never filled in silently.
  const priorQuery = useCommuteControllerGet(taxYear - 1, partnerName === undefined ? undefined : { person: 'B' }, { query: { retry: false } })
  // #451 slice 3: the user's own address suggests the holiday region; the partner's may differ.
  const masterData = useMasterDataControllerRead({ query: { enabled: partnerName === undefined, retry: false } })

  if (query.isPending || priorQuery.isPending || (partnerName === undefined && masterData.isPending)) return <LoadingState bp={bp} label={tr('arbeitstage.loading')} />
  // WEB-3: a failed load is never an empty Mo–Fr form whose „Weiter“ would overwrite the stored commute.
  if (query.isError) return <LoadFailedState bp={bp} error={query.error} onRetry={() => void query.refetch()} />
  const saved = query.data.data.inputs ?? null
  // Last year's commute and the address only offer and prefill; when they fail, nothing is offered.
  const prior = priorQuery.data?.data.inputs ?? null
  const address = masterData.data?.data ?? null
  const addressState = address?.plz ? stateForAddress(address.plz, address.wohnort ?? '') : null
  return (
    <WorkdaysForm
      saved={saved}
      focusTravelDays={focusTravelDays}
      prior={saved === null ? prior : null}
      addressState={partnerName === undefined ? addressState : null}
      taxYear={taxYear}
      onDone={onDone}
      {...(onBack ? { onBack } : {})}
      {...(partnerName === undefined ? {} : { partnerName })}
    />
  )
}

function WorkdaysForm({
  saved,
  focusTravelDays,
  prior,
  addressState,
  taxYear,
  partnerName,
  onDone,
  onBack,
}: {
  readonly saved: CommuteInputsDto | null
  readonly focusTravelDays: WorkdaysScreenProps['focusTravelDays']
  /** Last year's commute, offered via „Wie {Vorjahr} übernehmen“ while this year has none. */
  readonly prior: CommuteInputsDto | null
  /** Bundesland from the master-data address, used only while no region is saved. */
  readonly addressState: GermanState | null
  readonly taxYear: number
  readonly partnerName?: string
  readonly onDone: () => void
  readonly onBack?: () => void
}) {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const [more, setMore] = useState(false)
  const lessonPerson = partnerName === undefined ? 'A' : 'B'
  const form = useWorkdaysForm({ saved, prior, addressState, taxYear, partnerName, onDone })
  const { takenOver, moving, toggleWorkday: toggle, selectRegion, takeOverPriorYear, next, saveOnLeave, flushThen } = form
  const error = form.saveError
  const {
    workdays, vacation, setVacation, sick, setSick, homeOffice, setHomeOffice, km, setKm,
    travelDays, setTravelDays, shortest, setShortest, secondTravelDays, setSecondTravelDays, secondShortest, setSecondShortest,
    transport, setTransport, workplace, setWorkplace, changed, setChanged, firstUntil, setFirstUntil,
    secondKm, setSecondKm, secondTransport, setSecondTransport, secondWorkplace, setSecondWorkplace, secondFrom, setSecondFrom,
    bodies, setBodies, bodiesNote, setBodiesNote, tools, setTools, toolsNote, setToolsNote,
    accountFees, setAccountFees, other, setOther, otherNote, setOtherNote,
    claimHomeOffice, setClaimHomeOffice, otherWorkplaceAvailable, setOtherWorkplaceAvailable, secondRegion, selectSecondRegion,
    region, regionFromAddress, publicHolidays, setPublicHolidays,
  } = form.fields
  const travel = useTravelLabels(vacation, sick, homeOffice)
  const { open, result, unreadable, anyUnreadable, datesValid, travelInvalid, firstTravel, secondTravel, allowance } = form.derived

  const renderPreviousYear = () => {
    return (
      <>
        {prior && !takenOver ? (
          <Button variant="leise" onPress={takeOverPriorYear} style={styles.priorButton} testID="wie-vorjahr-arbeitsweg">
            {tr('vorjahr.uebernehmen', { year: taxYear - 1 })}
          </Button>
        ) : null}
        {takenOver ? (
          <Text style={styles.regionHint} accessibilityLiveRegion="polite" testID="wie-vorjahr-markiert">
            {tr('vorjahr.markiert', { year: taxYear - 1 })}
          </Text>
        ) : null}
      </>
    )
  }
  function periodEstimate() {
    const { calendar } = form.derived
    if (!calendar || open || travelInvalid || allowance === null || (!changed && firstTravel !== null)) return null
    return calendar.map(({ commuteDays, holidays, daysOff }, i) => (
      <Text key={i} style={styles.regionHint} testID={`arbeitsweg-zeitraum-${i}`}>
        {tr('arbeitstage.weg.fahrtage.schaetzung', { nr: i + 1, tage: commuteDays, feiertage: holidays, frei: daysOff })}
      </Text>
    ))
  }

  function renderAttendance() {
    return (
      <>
        {Number(homeOffice) > 0 ? (
          <Feld label={tr('arbeitstage.homeofficeAbzug')}>
            <Chip active={claimHomeOffice} onPress={() => setClaimHomeOffice(!claimHomeOffice)} testID="arbeitstage-homeoffice-abzug">
              {tr(claimHomeOffice ? 'arbeitstage.mitAbzug' : 'arbeitstage.ohneAbzug')}
            </Chip>
            <Text style={styles.honestyNote}>{tr('arbeitstage.homeofficeHinweis')}</Text>
          </Feld>
        ) : null}
        {claimHomeOffice && Number(homeOffice) > 0 && taxYear >= 2023 ? (
          <Feld label={tr('arbeitstage.arbeitsplatzFrage')}>
            <Chip active={otherWorkplaceAvailable === true} onPress={() => setOtherWorkplaceAvailable(true)} testID="arbeitstage-platz-ja">
              {tr('arbeitstage.arbeitsplatzJa')}
            </Chip>
            <Chip active={otherWorkplaceAvailable === false} onPress={() => setOtherWorkplaceAvailable(false)} testID="arbeitstage-platz-nein">
              {tr('arbeitstage.arbeitsplatzNein')}
            </Chip>
            <Text style={styles.honestyNote}>{tr(otherWorkplaceAvailable === null ? 'arbeitstage.arbeitsplatzOffen' : otherWorkplaceAvailable ? 'arbeitstage.arbeitsplatzTage' : 'arbeitstage.arbeitsplatzFahrten')}</Text>
          </Feld>
        ) : null}
        <Feld label={tr('arbeitstage.feiertage.region')}>
          <RegionPicker region={region} onSelect={selectRegion} label={tr('arbeitstage.feiertage.region')} />
          {regionFromAddress && region !== null ? (
            <Text style={styles.regionHint} testID="feiertage-region-aus-plz">
              {tr(`arbeitstage.feiertage.regionen.${region}`)} · {tr('plz.fromPostalCode')}
            </Text>
          ) : null}
        </Feld>
        <Feld label={tr('arbeitstage.feiertage.anzahl')} {...unreadableError(unreadable.publicHolidays, tr('arbeitstage.zahlUnlesbar'))}>
          <Input
            type="numeric"
            mono
            value={publicHolidays}
            onChange={setPublicHolidays}
            placeholder={tr('arbeitstage.daysPlaceholder')}
            accessibilityLabel={tr('arbeitstage.feiertage.anzahl')}
            testID="arbeitstage-feiertage-anzahl"
          />
        </Feld>

        {result !== null ? <Result result={result} showCommute={!open && firstTravel === null && !changed && [vacation, sick, homeOffice].every(v => v.trim() !== '')} /> : null}
        {open ? <Text style={styles.honestyNote} testID="arbeitstage-offen"><RouteHint form={form} /></Text> : null}
      </>
    )
  }

  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.headerRow}>
        {onBack ? <BackButton accessibilityLabel={tr('arbeitstage.back')} onPress={() => flushThen(onBack)} /> : <BackButtonSpacer />}
      </View>

      <Text style={styles.heading}>{partnerName === undefined ? tr('arbeitstage.heading') : tr('arbeitstage.headingPartner', { name: partnerName })}</Text>
      <Text style={styles.help}>{tr('arbeitstage.help')}</Text>
      {renderPreviousYear()}
      <CalendarEntry key={taxYear + lessonPerson} taxYear={taxYear} lessonPerson={lessonPerson} form={form} />

      <Text style={styles.sectionLabel}>{partnerName === undefined ? tr('arbeitstage.weekdays') : tr('arbeitstage.weekdaysPartner', { name: partnerName })}</Text>
      <View style={[styles.weekdayRow, { gap: 3 }]}>
        {ISO_WEEKDAYS.map((tag) => (
          <Pressable
            key={tag}
            accessibilityRole="button"
            aria-pressed={workdays.includes(tag)}
            onPress={() => toggle(tag)}
            style={[styles.weekday, workdays.includes(tag) ? styles.weekdayActive : null]}
          >
            <Text style={workdays.includes(tag) ? styles.weekdayActiveText : styles.weekdayText}>
              {tr(`arbeitstage.weekdayNames.${tag}`)}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={bp === 's' ? undefined : { flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space.s3 }}>
        <View style={bp === 's' ? undefined : { flexGrow: 1, flexBasis: 140 }}>
          <Feld label={tr('arbeitstage.urlaub')} {...unreadableError(unreadable.vacation, tr('arbeitstage.zahlUnlesbar'))}>
            <Input type="numeric" mono value={vacation} onChange={setVacation} placeholder={tr('arbeitstage.daysPlaceholder')} accessibilityLabel={tr('arbeitstage.urlaub')} testID="arbeitstage-urlaub" onBlur={saveOnLeave} />
          </Feld>
        </View>
        <View style={bp === 's' ? undefined : { flexGrow: 1, flexBasis: 140 }}>
          <Feld label={tr('arbeitstage.krank')} {...unreadableError(unreadable.sick, tr('arbeitstage.zahlUnlesbar'))}>
            <Input type="numeric" mono value={sick} onChange={setSick} placeholder={tr('arbeitstage.daysPlaceholder')} accessibilityLabel={tr('arbeitstage.krank')} testID="arbeitstage-krank" onBlur={saveOnLeave} />
          </Feld>
        </View>
        <View style={bp === 's' ? undefined : { flexGrow: 1, flexBasis: 140 }}>
          <Feld label={tr('arbeitstage.homeoffice')} {...unreadableError(unreadable.homeOffice, tr('arbeitstage.zahlUnlesbar'))}>
            <Input type="numeric" mono value={homeOffice} onChange={setHomeOffice} placeholder={tr('arbeitstage.daysPlaceholder')} accessibilityLabel={tr('arbeitstage.homeoffice')} testID="arbeitstage-homeoffice" onBlur={saveOnLeave} />
            <MaskLessonHint taxYear={taxYear} screen="commute" field="homeOfficeDays" person={lessonPerson} />
          </Feld>
        </View>
      </View>

      {renderAttendance()}

      <Text style={styles.sectionLabel}>{tr('arbeitstage.weg.titel')}</Text>
      <Feld label={tr('arbeitstage.weg.km')} {...unreadableError(unreadable.km, tr('arbeitstage.zahlUnlesbar'))}>
        <Input type="numeric" mono value={km} onChange={setKm} placeholder="–" accessibilityLabel={tr('arbeitstage.weg.km')} testID="arbeitstage-km" onBlur={saveOnLeave} />
        <MaskLessonHint taxYear={taxYear} screen="commute" field="oneWayKm" person={lessonPerson} />
      </Feld>
      <ShortestRoute active={shortest} onToggle={() => setShortest(!shortest)} testID="arbeitstage-kuerzeste" />
      <Feld label={travel.first}>
        <Input type="numeric" mono autoFocus={focusTravelDays === 'first'} value={travelDays} onChange={setTravelDays} placeholder={travel.placeholder} accessibilityLabel={travel.first} testID="arbeitstage-fahrtage" onBlur={saveOnLeave} />
      </Feld>
      <Feld label={tr('arbeitstage.weg.verkehrsmittel')}>
        <View style={styles.weekdayRow}>
          {TRANSPORT.map((means) => (
            <Chip key={means} active={transport === means} onPress={() => setTransport(means)} testID={`arbeitstage-transport-${means}`}>
              {tr(`arbeitstage.weg.mittel.${means}`)}
            </Chip>
          ))}
        </View>
      </Feld>
      <Feld label={tr('arbeitstage.weg.arbeitsort')}>
        <Input type="text" value={workplace} onChange={setWorkplace} placeholder={tr('arbeitstage.weg.arbeitsortPlaceholder')} accessibilityLabel={tr('arbeitstage.weg.arbeitsort')} testID="arbeitstage-arbeitsort" onBlur={saveOnLeave} />
      </Feld>

      <CommutePeriod fields={form.fields} year={taxYear} valid={datesValid} save={saveOnLeave} />
      <Feld label={tr('arbeitstage.weg.wechsel.frage')}>
        <View style={styles.weekdayRow}>
          <Chip active={changed} onPress={() => setChanged(!changed)} testID="arbeitsweg-wechsel">
            {tr('arbeitstage.weg.wechsel.ja')}
          </Chip>
        </View>
      </Feld>
      {changed ? (
        <>
          <Text style={styles.regionHint}>{tr('arbeitstage.weg.wechsel.hilfe')}</Text>
          <Feld label={tr('arbeitstage.zweiteRegion')}>
            <RegionPicker prefix="feiertage-zweiter" region={secondRegion} onSelect={selectSecondRegion} label={tr('arbeitstage.zweiteRegion')} />
          </Feld>
          <Feld label={tr('arbeitstage.weg.wechsel.bis')}>
            <Input type="text" mono value={firstUntil} onChange={setFirstUntil} placeholder={tr('arbeitstage.weg.wechsel.datumPlaceholder')} accessibilityLabel={tr('arbeitstage.weg.wechsel.bis')} testID="arbeitsweg-bis" onBlur={saveOnLeave} />
          </Feld>
          <Text style={styles.sectionLabel}>{tr('arbeitstage.weg.wechsel.titel')}</Text>
          <Feld label={tr('arbeitstage.weg.wechsel.ab')}>
            <Input type="text" mono value={secondFrom} onChange={setSecondFrom} placeholder={tr('arbeitstage.weg.wechsel.datumPlaceholder')} accessibilityLabel={tr('arbeitstage.weg.wechsel.ab')} testID="arbeitsweg-zweiter-ab" onBlur={saveOnLeave} />
          </Feld>
          {form.derived.parallelMonths.map(({ month, days }) => <Text style={styles.regionHint} key={month}>
            {tr('evidenceReview.parallelMonth', { month, days })}
          </Text>)}
          {!datesValid && !form.derived.parallelMonths.length ? (
            <View>
              <Text style={styles.widerspruchBody}>{tr('arbeitstage.weg.wechsel.datumFehler')}</Text>
              <Text style={styles.widerspruchBody}>{tr('arbeitstage.weg.wechsel.reihenfolge')}</Text>
            </View>
          ) : null}
          <Feld label={tr('arbeitstage.weg.km')} {...unreadableError(unreadable.secondKm, tr('arbeitstage.zahlUnlesbar'))}>
            <Input type="numeric" mono value={secondKm} onChange={setSecondKm} placeholder="–" accessibilityLabel={`${tr('arbeitstage.weg.wechsel.titel')}: ${tr('arbeitstage.weg.km')}`} testID="arbeitsweg-zweiter-km" onBlur={saveOnLeave} />
          </Feld>
          <ShortestRoute active={secondShortest} onToggle={() => setSecondShortest(!secondShortest)} testID="arbeitsweg-zweiter-kuerzeste" />
          <Feld label={travel.second}>
            <Input type="numeric" mono autoFocus={focusTravelDays === 'second'} value={secondTravelDays} onChange={setSecondTravelDays} placeholder={travel.placeholder} accessibilityLabel={travel.second} testID="arbeitsweg-zweiter-fahrtage" onBlur={saveOnLeave} />
          </Feld>
          <Feld label={tr('arbeitstage.weg.verkehrsmittel')}>
            <View style={styles.weekdayRow}>
              {TRANSPORT.map((means) => (
                <Chip key={means} active={secondTransport === means} onPress={() => setSecondTransport(means)} testID={`arbeitsweg-zweiter-transport-${means}`}>
                  {tr(`arbeitstage.weg.mittel.${means}`)}
                </Chip>
              ))}
            </View>
          </Feld>
          <Feld label={tr('arbeitstage.weg.arbeitsort')}>
            <Input type="text" value={secondWorkplace} onChange={setSecondWorkplace} placeholder={tr('arbeitstage.weg.arbeitsortPlaceholder')} accessibilityLabel={`${tr('arbeitstage.weg.wechsel.titel')}: ${tr('arbeitstage.weg.arbeitsort')}`} testID="arbeitsweg-zweiter-ort" onBlur={saveOnLeave} />
          </Feld>
        </>
      ) : null}
      {travelInvalid ? (
        <Text style={styles.widerspruchBody} accessibilityRole="alert" testID="arbeitstage-fahrtage-widerspruch">
          {tr('arbeitstage.weg.fahrtage.widerspruch')}
        </Text>
      ) : null}
      {firstTravel !== null && !travelInvalid ? <Row label={tr('arbeitstage.weg.fahrtage.pendlertage')} value={String(firstTravel)} /> : null}
      {secondTravel !== null && !travelInvalid ? <Row label={tr('arbeitstage.weg.fahrtage.pendlertageZweiter')} value={String(secondTravel)} /> : null}
      {periodEstimate()}
      {allowance !== null && claimHomeOffice && Number(homeOffice) > 0 ? (
        <Row label={tr('arbeitstage.homeofficeAbzug')} value={formatEuro(homeOfficeAllowance(taxYear, Number(homeOffice)))} />
      ) : null}
      {allowance !== null ? <Row label={tr('arbeitstage.weg.pauschale')} value={formatEuro(allowance)} /> : null}

      {more || [bodies, bodiesNote, tools, toolsNote, accountFees, other, otherNote].some((value) => value !== '') ? (
        <View>
          <Text style={styles.sectionLabel}>{tr('arbeitstage.weitere.titel')}</Text>
          <Text style={styles.regionHint}>{tr('arbeitstage.weitere.hilfe')}</Text>
          <Feld label={tr('arbeitstage.weitere.arbeitsmittel')} {...unreadableError(unreadable.tools, tr('betrag.unlesbar'))}>
            <Input type="numeric" mono value={tools} onChange={setTools} placeholder="–" accessibilityLabel={tr('arbeitstage.weitere.arbeitsmittel')} testID="werbungskosten-arbeitsmittel" onBlur={saveOnLeave} />
            <MaskLessonHint taxYear={taxYear} screen="commute" field="workEquipmentEur" person={lessonPerson} />
          </Feld>
          <Feld label={tr('arbeitstage.weitere.arbeitsmittelArt')}>
            <Input type="text" value={toolsNote} onChange={setToolsNote} placeholder={tr('arbeitstage.weitere.arbeitsmittelArtPlaceholder')} accessibilityLabel={tr('arbeitstage.weitere.arbeitsmittelArt')} testID="werbungskosten-arbeitsmittel-art" onBlur={saveOnLeave} />
          </Feld>
          <Feld label={tr('arbeitstage.weitere.kontofuehrung')} {...unreadableError(unreadable.accountFees, tr('betrag.unlesbar'))}>
            <Input type="numeric" mono value={accountFees} onChange={setAccountFees} placeholder="–" accessibilityLabel={tr('arbeitstage.weitere.kontofuehrung')} testID="werbungskosten-kontofuehrung" onBlur={saveOnLeave} />
            {accountFees.trim() === '' ? (
              <Button
                variant="leise"
                onPress={() => {
                  setAccountFees(String(ACCOUNT_FEES_FLAT_RATE_EUR))
                  saveOnLeave()
                }}
                testID="werbungskosten-kontofuehrung-pauschale"
              >
                {tr('arbeitstage.weitere.kontofuehrungPauschale', { betrag: ACCOUNT_FEES_FLAT_RATE_EUR })}
              </Button>
            ) : null}
          </Feld>
          <Feld label={tr('arbeitstage.weitere.verbaende')} {...unreadableError(unreadable.bodies, tr('betrag.unlesbar'))}>
            <Input type="numeric" mono value={bodies} onChange={setBodies} placeholder="–" accessibilityLabel={tr('arbeitstage.weitere.verbaende')} testID="werbungskosten-verbaende" onBlur={saveOnLeave} />
          </Feld>
          <Feld label={tr('arbeitstage.weitere.verbaendeArt')}>
            <Input type="text" value={bodiesNote} onChange={setBodiesNote} placeholder={tr('arbeitstage.weitere.verbaendeArtPlaceholder')} accessibilityLabel={tr('arbeitstage.weitere.verbaendeArt')} testID="werbungskosten-verbaende-art" onBlur={saveOnLeave} />
          </Feld>
          <Feld label={tr('arbeitstage.weitere.sonstiges')} {...unreadableError(unreadable.other, tr('betrag.unlesbar'))}>
            <Input type="numeric" mono value={other} onChange={setOther} placeholder="–" accessibilityLabel={tr('arbeitstage.weitere.sonstiges')} testID="werbungskosten-sonstiges" onBlur={saveOnLeave} />
            <MaskLessonHint taxYear={taxYear} screen="commute" field="otherWorkExpensesEur" person={lessonPerson} />
          </Feld>
          <Feld label={tr('arbeitstage.weitere.sonstigesArt')}>
            <Input type="text" value={otherNote} onChange={setOtherNote} placeholder={tr('arbeitstage.weitere.sonstigesArtPlaceholder')} accessibilityLabel={tr('arbeitstage.weitere.sonstigesArt')} testID="werbungskosten-sonstiges-art" onBlur={saveOnLeave} />
          </Feld>

        </View>
      ) : (
        <Button variant="leise" onPress={() => setMore(true)} testID="werbungskosten-weitere">
          {tr('arbeitstage.weitere.titel')}
        </Button>
      )}
      <SaveFailedNotice visible={error !== null} error={error} />

      <OfficialFormLink screen="commute" taxYear={taxYear} />

      <Button onPress={next} disabled={moving || !datesValid || result?.kind === 'widerspruch' || travelInvalid || anyUnreadable} style={styles.cta} testID="arbeitstage-weiter">
        {tr('arbeitstage.weiter')}
      </Button>
    </ScrollView>
  )
}

function RouteHint({ form }: { form:ReturnType<typeof useWorkdaysForm> }) {
  const { t: tr } = useTranslation(APP_NS)
  const {changed,vacation,sick,homeOffice,transport} = form.fields
  const {firstTravel,oneWayKm} = form.derived
    if (changed) return tr('arbeitstage.fahrtenOffen')
    const needsDays = firstTravel === null && [vacation, sick, homeOffice].some(v => !v.trim())
    return [
      oneWayKm === null && tr('arbeitstage.entfernungOffen'),
      transport === null && tr('arbeitstage.transportOffen'),
      needsDays && tr('arbeitstage.tageOffen'),
    ].filter(Boolean).join(' ')
}

function CommutePeriod({ fields, year, valid, save }: {
  fields: ReturnType<typeof useWorkdaysForm>['fields']
  year: number
  valid: boolean
  save: () => void
}) {
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(useTheme())
  const { firstFrom, setFirstFrom, lastUntil, setLastUntil } = fields
  const [editing, setEditing] = useState(Boolean(firstFrom || lastUntil))
  if (!editing) return (
    <Button variant="leise" onPress={() => setEditing(true)} testID="arbeitsweg-zeitraum">
      {tr('arbeitstage.weg.zeitraum.oeffnen')}
    </Button>
  )
  const placeholder = tr('arbeitstage.weg.wechsel.datumPlaceholder')
  return <>
    <Text style={styles.regionHint}>{tr('arbeitstage.weg.zeitraum.hilfe', { year })}</Text>
    <Feld label={tr('arbeitstage.weg.zeitraum.von')}>
      <Input type="text" mono value={firstFrom} onChange={setFirstFrom} placeholder={placeholder} accessibilityLabel={tr('arbeitstage.weg.zeitraum.von')} testID="arbeitsweg-von" onBlur={save} />
    </Feld>
    <Feld label={tr('arbeitstage.weg.zeitraum.bis')}>
      <Input type="text" mono value={lastUntil} onChange={setLastUntil} placeholder={placeholder} accessibilityLabel={tr('arbeitstage.weg.zeitraum.bis')} testID="arbeitsweg-ende" onBlur={save} />
    </Feld>
    {!valid && <Text testID="arbeitsweg-zeitraum-fehler" style={styles.widerspruchBody}>{tr('arbeitstage.weg.zeitraum.fehler', { year })}</Text>}
  </>
}

function ShortestRoute({ active, onToggle, testID }: { readonly active: boolean; readonly onToggle: () => void; readonly testID: string }) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  return (
    <View style={{ flexDirection: 'row', marginBottom: t.space.s4 }}>
      <Chip active={active} onPress={onToggle} testID={testID}>
        {tr('arbeitstage.weg.kuerzeste')}
      </Chip>
    </View>
  )
}

function Result({ result, showCommute }: { readonly showCommute: boolean; readonly result: ReturnType<typeof calculateWorkdays> }) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)

  if (result.kind === 'widerspruch') {
    return (
      <View style={styles.widerspruchBlock}>
        <Text style={styles.widerspruchHeading}>{tr('arbeitstage.widerspruch')}</Text>
        <Text style={styles.widerspruchBody}>{tr('arbeitstage.widerspruchBody')}</Text>
      </View>
    )
  }

  return (
    <View style={styles.ergebnisBlock}>
      <Row label={tr('arbeitstage.wochentage')} value={String(result.weekdays)} />
      <Row label={tr('arbeitstage.werktage')} value={String(result.workdays)} />
      {showCommute ? <Row label={tr('arbeitstage.pendlertage')} value={String(result.commuteDays)} /> : null}
      <Text style={styles.honestyNote}>{tr('arbeitstage.honestyNote')}</Text>
    </View>
  )
}

function Row({ label, value }: { readonly label: string; readonly value: string }) {
  const t = useTheme()
  const styles = makeStyles(t)
  return (
    <View style={styles.resultRow}>
      <Text style={styles.resultLabel}>{label}</Text>
      <Text style={styles.resultValue}>{value}</Text>
    </View>
  )
}

function unreadableError(unreadable: boolean, message: string): { readonly error?: string } {
  return unreadable ? { error: message } : {}
}

function makeStyles(t: UiTheme) {
  const screen: ViewStyle = t.layout.flow.narrow
  const wideScreen: ViewStyle = t.layout.flow.wide
  const headerRow: ViewStyle = { flexDirection: 'row', alignItems: 'center', marginBottom: t.space.s4 }
  const heading: TextStyle = {
    ...t.type.title,
    color: t.color.tinte,
    marginBottom: t.space.s2,
  }
  const help: TextStyle = { ...t.type.body, color: t.color.tinte2, marginBottom: t.space.s4 }
  const sectionLabel: TextStyle = { ...t.type.label, color: t.color.tinte, marginBottom: t.space.s2 }
  const weekdayRow: ViewStyle = { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2, marginBottom: t.space.s4 }
  const weekday: ViewStyle = {
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: t.space.s2,
    paddingVertical: t.space.s2,
    borderWidth: t.space.kontur,
    borderColor: controlLine(t),
    borderRadius: t.radius.s,
    alignItems: 'center',
  }
  const weekdayActive: ViewStyle = { backgroundColor: taskSurface(t), borderColor: t.color.tinte }
  const weekdayText: TextStyle = { ...t.type.small, color: t.color.tinte }
  const weekdayActiveText: TextStyle = { ...t.type.label, color: t.color.tinte }
  const resultBlock: ViewStyle = { marginTop: t.space.s4, padding: t.space.s4, backgroundColor: t.color.karte, borderWidth: t.space.kontur, borderColor: t.color.linie, borderRadius: t.radius.s }
  const resultRow: ViewStyle = { flexDirection: 'row', justifyContent: 'space-between', marginBottom: t.space.s2 }
  const resultLabel: TextStyle = { ...t.type.body, color: t.color.tinte2 }
  const resultValue: TextStyle = { ...t.type.figure, color: t.color.tinte, fontVariant: ['tabular-nums'] }
  const honestyNote: TextStyle = { ...t.type.small, color: t.color.tinte2, marginTop: t.space.s2 }
  const conflictBlock: ViewStyle = { marginTop: t.space.s4, padding: t.space.s4, borderWidth: t.space.kontur, borderColor: t.color.warn, borderRadius: t.radius.s }
  const conflictHeading: TextStyle = { ...t.type.itemTitle, color: t.color.tinte, marginBottom: t.space.s2 }
  const conflictBody: TextStyle = { ...t.type.small, color: t.color.tinte }
  const cta: ViewStyle = { marginTop: t.space.s4 }
  const priorButton: ViewStyle = { marginBottom: t.space.s4 }
  const regionHint: TextStyle = { ...t.type.label, color: t.color.tinte2, marginTop: -t.space.s2 }
  return {
    priorButton,
    regionHint,
    screen, wideScreen, headerRow, heading, help, sectionLabel, weekdayRow, weekday, weekdayActive, weekdayText, weekdayActiveText,
    ergebnisBlock: resultBlock, resultRow, resultLabel, resultValue, honestyNote, widerspruchBlock: conflictBlock, widerspruchHeading: conflictHeading, widerspruchBody: conflictBody, cta,
  }
}
