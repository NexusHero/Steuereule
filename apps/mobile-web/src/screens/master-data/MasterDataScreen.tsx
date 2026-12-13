import { useState, type ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, Chip, DateInput, Feld, Input, Option, useBreakpoint, useTheme, type InputAutoComplete } from '@steuereule/ui'
import {
  bankNameForIban, checkIban, suggestTaxOffices, formatGermanDate, formatIban, toIsoDate, MARITAL_STATUSES, RELIGION_KEYS } from '@steuereule/core'
import {
  getLinkControllerGetQueryKey,
  useLinkControllerGet,
  useLinkControllerSet,
  useLinkControllerJoinWithCode,
  useLinkControllerUpdatePersonB,
  useMasterDataControllerRead,
  useMasterDataControllerSave,
  type LinkPersonBDto,
  type LinkPersonBDtoReligion,
  type LinkResponseDto,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { PartnerYearConsent } from './PartnerYearConsent'
import { StepUpInline } from '../../auth/StepUpInline'
import { useConfirmAction } from '../../confirm/useConfirmAction'
import { makePrivacyStyles } from '../privacy/styles'
import { LoadFailedState, LoadingState } from '../shared/ScreenState'
import { InlineLoadFailure } from '../shared/InlineLoadFailure'
import { triggerSaveErrorHaptic } from '../shared/saveFeedback'
import { classifyApiFailure, useApiFailureMessage } from '../../net/apiFailure'
import { germanToIso, isoToGerman, toDraft, zuPutDto, type MasterDataDraft } from './masterDataMapping'
import { PostalCodeHint } from '../shared/PostalCodeHint'
import { TaxIdHint } from '../shared/TaxIdHint'
import { PartnerLinkStatus } from './PartnerLinkStatus'
import { prefillCity } from '../shared/postalCodePrefill'
import { AddressSearch } from '../shared/AddressSearch'
import { todayIso } from '../shared/today'
import type { Tr } from '../shared/tr'
import { useKnownEmployers } from './employersStore'
import { BackButton } from '../shared/BackButton'

export interface MasterDataScreenProps {
  readonly onBack: () => void
  /** The Veranlagungsart and the partner belong to one tax year — the one the cockpit shows. */
  /** The tax year of the context (WEB-43): required, so no caller falls back to a default year. */
  readonly taxYear: number
  /** Opens a regular mask for the partner's figures — only while the partner has no own account. */
  readonly onRecordPartner?: (area: 'lstb' | 'arbeitsweg' | 'schweiz' | 'rente', name: string) => void
  /** Opens the tax class calculator of the year (#651), offered to a married user. */
  readonly onOpenTaxClasses?: () => void
}

type TextField = Exclude<keyof MasterDataDraft, 'religion' | 'religionConsent' | 'familienstand'>
type DetailField = Exclude<keyof MasterDataDraft, 'religionConsent'>

/** The user's own address and birth date come from the browser's autofill (#451 slice 2). */
const MASTER_DATA_AUTOFILL: Partial<Record<TextField, InputAutoComplete>> = {
  geburtsdatum: 'bday',
  strasse: 'address-line1',
  plz: 'postal-code',
  wohnort: 'address-level2',
}

/** Shows the grouping the mask produces; zeros so nobody mistakes it for a real account. */
const IBAN_PLACEHOLDER = 'DE00 0000 0000 0000 0000 00'

export function MasterDataScreen({ onBack, taxYear, onRecordPartner, onOpenTaxClasses }: MasterDataScreenProps) {
  const bp = useBreakpoint()
  const theme = useTheme()
  const styles = makePrivacyStyles(theme)
  const { t } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const query = useMasterDataControllerRead()
  const save = useMasterDataControllerSave()
  const [draft, setDraft] = useState<MasterDataDraft | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'fehler'; text: string } | null>(null)
  const [cityPrefill, setCityPrefill] = useState<string | null>(null)
  // NM-10: leaving with unsaved changes asks once instead of dropping them silently.
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [leaveWarned, setLeaveWarned] = useState(false)
  const failureMessage = useApiFailureMessage()

  if (query.isPending) return <LoadingState bp={bp} label={t('stammdaten.loading')} />
  if (query.isError) return <LoadFailedState bp={bp} error={query.error} onRetry={() => void query.refetch()} />

  const status = query.data.data
  const form = draft ?? toDraft(status)
  const unsaved = draft !== null
  const leaveOrWarn = (leave: () => void) => {
    if (unsaved && !leaveWarned) {
      setLeaveWarned(true)
      return
    }
    leave()
  }
  const set = (patch: Partial<MasterDataDraft>) => {
    setMessage(null)
    setLeaveWarned(false)
    const next = { ...form, ...patch }
    // "12a" typed or pasted into the number belongs in two fields; a Zusatz already there is kept.
    const numberWithSuffix = patch.hausnummer !== undefined ? /^(\d+)\s*([a-zA-Z])$/.exec(patch.hausnummer.trim()) : null
    if (numberWithSuffix && next.hausnummerZusatz.trim() === '') {
      next.hausnummer = numberWithSuffix[1]!
      next.hausnummerZusatz = numberWithSuffix[2]!
    }
    if (patch.plz !== undefined) {
      // #451 slice 3: a postal code with one place fills the Ort; a typed Ort is never overwritten.
      const { city, prefill } = prefillCity({ plz: next.plz, city: next.wohnort, lastPrefill: cityPrefill })
      next.wohnort = city
      setCityPrefill(prefill)
    }
    setDraft(next)
  }
  const ibanCheck = checkIban(form.iban)
  // Offered until the field holds one of them; a Finanzamt the user typed themselves is never replaced.
  const taxOfficesOfPostalCode = suggestTaxOffices(form.plz)
  const taxOfficeSuggestions = taxOfficesOfPostalCode.includes(form.finanzamt.trim()) ? [] : taxOfficesOfPostalCode
  // A needed detail that is neither saved nor typed yet: its field says „fehlt“, its section counts it.
  const compact = onlyMissing && status.missing.length > 0
  const show = (field: DetailField) => !compact || status.missing.includes(field)
  const lacks = (field: DetailField) => status.missing.includes(field) && (form[field] ?? '') === ''
  const missingMark = (field: DetailField) => (lacks(field) ? { missing: t('stammdaten.fehlt') } : {})
  const readerOnly = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 } as const
  const sectionHeadingRow = { flexDirection: 'row', alignItems: 'center', gap: theme.space.s2, marginTop: theme.space.s5 } as const
  const sectionCount = { minWidth: 22, height: 22, paddingHorizontal: theme.space.s1, borderRadius: theme.radius.pille, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.tinte } as const
  const sectionCountText = { ...theme.type.meta, fontWeight: theme.weight.fett, color: theme.color.grund } as const
  const sectionHeading = (key: string, title: string, fields: readonly DetailField[]) => {
    const count = fields.filter(lacks).length
    return (
      <View style={sectionHeadingRow}>
        <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
        {count > 0 ? (
          <View style={sectionCount} accessible accessibilityRole="image" accessibilityLabel={t('stammdaten.abschnittFehlen', { count })} testID={`stammdaten-abschnitt-${key}-fehlen`}>
            <Text style={sectionCountText}>{count}</Text>
          </View>
        ) : null}
      </View>
    )
  }
  const textField = (field: TextField, type: 'text' | 'numeric' = 'text') => (
    <Feld label={t(`stammdaten.${field}`)} {...missingMark(field)}>
      <Input
        type={type}
        value={form[field]}
        onChange={(value) => set({ [field]: value })}
        accessibilityLabel={t(`stammdaten.${field}`)}
        {...(MASTER_DATA_AUTOFILL[field] ? { autoComplete: MASTER_DATA_AUTOFILL[field] } : {})}
        testID={`stammdaten-${field}`}
      />
    </Feld>
  )

  const dateField = (field: 'geburtsdatum' | 'familienstandSeit') => (
    <Feld label={t(`stammdaten.${field}`)} {...missingMark(field)}>
      <DateInput
        value={form[field]}
        onChange={(value) => set({ [field]: value })}
        calendarLabel={t('datum.kalender')}
        accessibilityLabel={t(`stammdaten.${field}`)}
        max={todayIso()}
        {...(field === 'geburtsdatum' ? { autoComplete: 'bday' as const } : {})}
        testID={`stammdaten-${field}`}
      />
      {form[field].trim().length >= 8 && toIsoDate(form[field].trim()) === null ? (
        <Text style={styles.errorNote} accessibilityLiveRegion="polite" testID={`stammdaten-${field}-ungueltig`}>
          {t('stammdaten.datumUngueltig')}
        </Text>
      ) : null}
    </Feld>
  )

  function submit() {
    // Art. 9 DSGVO: a religion without the consent is not sent; everything else is saved anyway (real-data run),
    // and the stored religion, consented before, stays.
    const religionWaits = form.religion !== null && !form.religionConsent
    const sent = religionWaits ? { ...form, religion: status.religion, religionConsent: status.religion !== null } : form
    save.mutate(
      { data: zuPutDto(sent) },
      {
        onSuccess: (response) => {
          queryClient.setQueryData(query.queryKey, response)
          setDraft(religionWaits ? { ...toDraft(response.data), religion: form.religion, religionConsent: false } : null)
          setLeaveWarned(false)
          if (religionWaits) triggerSaveErrorHaptic()
          setMessage(religionWaits ? { kind: 'fehler', text: t('stammdaten.ohneReligion') } : { kind: 'ok', text: t('stammdaten.gespeichert') })
        },
        onError: (error) => {
          // NM-07: a 400 names the inputs, a dropped connection the connection; 401/429/500 say what they are.
          triggerSaveErrorHaptic()
          setMessage({
            kind: 'fehler',
            text: failureMessage(error, { validation: t('stammdaten.saveError.validation'), offline: t('stammdaten.saveError.network') }),
          })
        },
      },
    )
  }

  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.appbar}>
        <BackButton accessibilityLabel={t('stammdaten.back')} onPress={() => leaveOrWarn(onBack)} testID="stammdaten-zurueck" />
        <Text style={styles.appbarTitle}>{t('stammdaten.title')}</Text>
      </View>
      {leaveWarned ? (
        <Text style={styles.errorNote} accessibilityRole="alert" testID="stammdaten-ungespeichert">
          {t('stammdaten.ungespeichertZurueck')}
        </Text>
      ) : null}
      <Text style={styles.sectionBody}>{t('stammdaten.intro')}</Text>
      {/* While something is missing the fields and the section counts show it; the sentence stays for a screen reader. */}
      <Text style={status.missing.length === 0 ? [styles.hint, { marginBottom: theme.space.s2 }] : readerOnly} accessibilityLiveRegion="polite">
        {status.missing.length === 0 ? t('stammdaten.vollstaendig') : t('stammdaten.fehlendHinweis', { count: status.missing.length })}
      </Text>

      {status.missing.length > 0 ? (
        <Button variant="ghost" testID="stammdaten-filter" onPress={() => setOnlyMissing(!onlyMissing)}>
          {t(onlyMissing ? 'stammdaten.showAll' : 'stammdaten.showMissing')}
        </Button>
      ) : null}
      {show('geburtsdatum') ? sectionHeading('person', t('stammdaten.abschnitt.person'), ['geburtsdatum']) : null}
      {show('geburtsdatum') ? dateField('geburtsdatum') : null}
      {!compact ? textField('beruf') : null}
      {show('strasse') || show('hausnummer') || show('plz') || show('wohnort') ? (
        <>
          {sectionHeading('adresse', t('stammdaten.abschnitt.adresse'), ['strasse', 'hausnummer', 'plz', 'wohnort'])}
          <AddressSearch
            postalCode={form.plz}
            testIDPrefix="stammdaten"
            onPick={(address) => {
              // The picked place is the user's choice, so the PLZ prefill must not treat the Ort as its own.
              setCityPrefill(null)
              set({
                strasse: address.street,
                plz: address.postalCode,
                wohnort: address.city,
                // A house number typed into the search wins; without one, what the form holds stays.
                ...(address.houseNumber !== null ? { hausnummer: address.houseNumber, hausnummerZusatz: address.houseNumberSuffix ?? '' } : {}),
              })
            }}
          />
          {textField('strasse')}
          <View style={{ flexDirection: 'row', gap: theme.space.s3 }}>
            <View style={{ flex: 1, minWidth: 0 }}>{textField('hausnummer', 'numeric')}</View>
            <View style={{ flex: 1, minWidth: 0 }}>{textField('hausnummerZusatz')}</View>
          </View>
          <View style={{ flexDirection: 'row', gap: theme.space.s3 }}>
            <View style={{ flex: 1 }}>{textField('plz', 'numeric')}</View>
            <View style={{ flex: 2 }}>{textField('wohnort')}</View>
          </View>
          <PostalCodeHint
            plz={form.plz}
            city={form.wohnort}
            prefill={cityPrefill}
            onChooseCity={(city) => {
              set({ wohnort: city })
              setCityPrefill(city)
            }}
            testIDPrefix="stammdaten"
            showState
            churchMember={form.religion !== null && form.religion !== 'VD'}
          />
        </>
      ) : null}
      {show('familienstand') || show('religion') ? sectionHeading('familie', t('stammdaten.abschnitt.familie'), ['familienstand', 'religion']) : null}
      {show('familienstand') ? (
        <>
          <Feld label={t('stammdaten.familienstand')} {...missingMark('familienstand')}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s2 }}>
              {MARITAL_STATUSES.map((status_) => (
                <Chip key={status_} active={form.familienstand === status_} onPress={() => set({ familienstand: status_ })} testID={`stammdaten-familienstand-${status_}`}>
                  {t(`stammdaten.familienstaende.${status_}`)}
                </Chip>
              ))}
            </View>
          </Feld>
          {form.familienstand !== null && form.familienstand !== 'ledig' ? dateField('familienstandSeit') : null}
        </>
      ) : null}
      {!compact && form.familienstand === 'verheiratet' ? (
        <TaxYearLinkSection
          taxYear={taxYear}
          {...(onRecordPartner ? { onRecordPartner: (area: PartnerArea, name: string) => leaveOrWarn(() => onRecordPartner(area, name)) } : {})}
        />
      ) : null}
      {!compact && form.familienstand === 'verheiratet' && onOpenTaxClasses ? (
        <Button variant="ghost" onPress={() => leaveOrWarn(onOpenTaxClasses)} testID="steuerklassen-rechner-oeffnen">
          {t('steuerklassenRechner.oeffnen')}
        </Button>
      ) : null}

      {show('religion') ? (
        <>
          <Feld label={t('stammdaten.religion')} {...missingMark('religion')}>
            <Text style={styles.hint}>{t('stammdaten.religionHinweis')}</Text>
            <ReligionPicker value={form.religion} onPick={(key) => set({ religion: key })} testIDPrefix="stammdaten" />
          </Feld>
          {form.religion !== null ? (
            <Option
              selected={form.religionConsent}
              onPress={() => set({ religionConsent: !form.religionConsent })}
              testID="stammdaten-einwilligung"
            >
              {t('stammdaten.einwilligung')}
            </Option>
          ) : null}
        </>
      ) : null}
      {show('iban') || show('finanzamt') ? sectionHeading('bank', t('stammdaten.abschnitt.bank'), ['iban', 'finanzamt']) : null}
      {show('iban') ? (
        <>
          <Feld label={t('stammdaten.iban')} {...missingMark('iban')}>
            <Input
              mono
              autoCapitalize="characters"
              value={form.iban}
              onChange={(value) => set({ iban: formatIban(value) })}
              placeholder={IBAN_PLACEHOLDER}
              accessibilityLabel={t('stammdaten.iban')}
              testID="stammdaten-iban"
            />
          </Feld>
          {ibanCheck !== 'empty' ? (
            <Text style={ibanCheck === 'invalid' ? styles.errorNote : styles.hint} accessibilityLiveRegion="polite" testID="stammdaten-iban-pruefung">
              {t(`stammdaten.ibanPruefung.${ibanCheck}`)}
            </Text>
          ) : null}
          {bankNameForIban(form.iban) ? (
            <Text style={styles.hint} testID="stammdaten-iban-bank">
              {t('stammdaten.bankAusIban', { bank: bankNameForIban(form.iban) })}
            </Text>
          ) : null}
        </>
      ) : null}
      {!compact ? textField('kontoinhaber') : null}
      {show('finanzamt') ? (
        <>
          {textField('finanzamt')}
          {taxOfficeSuggestions.length > 0 ? (
            <View style={{ gap: theme.space.s2, marginTop: -theme.space.s2, marginBottom: theme.space.s3 }} testID="stammdaten-finanzamt-vorschlaege">
              <Text style={styles.hint}>{t(taxOfficeSuggestions.length === 1 ? 'stammdaten.finanzamtVorschlag.einer' : 'stammdaten.finanzamtVorschlag.mehrere')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s2 }}>
                {taxOfficeSuggestions.map((office, index) => (
                  <Chip key={office} active={false} onPress={() => set({ finanzamt: office })} testID={`stammdaten-finanzamt-vorschlag-${index}`}>
                    {office}
                  </Chip>
                ))}
              </View>
            </View>
          ) : null}
        </>
      ) : null}
      {!compact ? textField('telefon') : null}

      {!compact ? <EmployersMasterDataSection /> : null}

      {message ? (
        <Text style={message.kind === 'ok' ? styles.successNote : styles.errorNote} accessibilityLiveRegion="polite">
          {message.text}
        </Text>
      ) : null}
      <View style={styles.buttonSpacer}>
        <Button onPress={submit} disabled={save.isPending} testID="stammdaten-speichern">
          {t('stammdaten.speichern')}
        </Button>
      </View>
    </ScrollView>
  )
}

function invitationNotice(code: string, validUntil: string | null, t: Tr): string {
  const to = validUntil ? t('stammdaten.kopplung.codeGueltigBis', { datum: formatGermanDate(validUntil.slice(0, 10)) }) : ''
  return t('stammdaten.kopplung.codeAnzeige', { code, bis: to })
}

type PartnerArea = 'lstb' | 'arbeitsweg' | 'schweiz' | 'rente'

function TaxYearLinkSection({
  taxYear,
  onRecordPartner,
}: {
  readonly taxYear: number
  readonly onRecordPartner?: (area: PartnerArea, name: string) => void
}) {
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const linkQuery = useLinkControllerGet(taxYear)
  const card = (children: ReactNode) => <Card style={{ marginVertical: theme.space.s3, padding: theme.space.s4 }}>{children}</Card>

  if (linkQuery.isPending) {
    return card(<Text style={{ ...theme.type.small, color: theme.color.tinte2 }}>{t('stammdaten.kopplungStand.loading')}</Text>)
  }
  // NM-02 / WEB-36: a failed load is not „keine Veranlagungsart“ with a choice to make — nothing is offered.
  if (linkQuery.isError) {
    return card(
      <InlineLoadFailure what={t('stammdaten.kopplungStand.loadError')} error={linkQuery.error} onRetry={() => void linkQuery.refetch()} testID="kopplung-ladefehler" />,
    )
  }
  return card(<LoadedLinkSection taxYear={taxYear} current={linkQuery.data.data} {...(onRecordPartner ? { onRecordPartner } : {})} />)
}

function LoadedLinkSection({
  taxYear,
  current,
  onRecordPartner,
}: {
  readonly taxYear: number
  readonly current: LinkResponseDto
  readonly onRecordPartner?: (area: PartnerArea, name: string) => void
}) {
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const failureMessage = useApiFailureMessage()
  const setLink = useLinkControllerSet()
  const join = useLinkControllerJoinWithCode()
  const [code, setCode] = useState('')
  const [joinError, setJoinError] = useState<string | null>(null)
  // Joining shows the own data to Person A: on an older session it needs the step-up first (API-12).
  const [joinStepUp, setJoinStepUp] = useState(false)
  const [kindError, setKindError] = useState<string | null>(null)
  // A new invitation code lets whoever holds it reach this year: on an older session it needs the step-up first.
  const [kindStepUp, setKindStepUp] = useState<'zusammen' | null>(null)
  const confirmSingle = useConfirmAction('singleAssessment')
  // The server stores only a hash of the code, so the code exists in the answer that minted it and nowhere else:
  // it stays on this screen until it is left (audit 2026-12-02).
  const [issued, setIssued] = useState<{ readonly code: string; readonly validUntil: string | null } | null>(null)
  const [replaceInvitation, setReplaceInvitation] = useState(false)

  const filingType = current.filingType
  const personB = current.personB ?? null
  const validUntil = current.invitationCodeValidUntil ? new Date(current.invitationCodeValidUntil) : null
  const invitationOpen = validUntil !== null && validUntil > new Date()
  const invitationExpired = validUntil !== null && !invitationOpen
  const partnerDisplayName = personB?.firstName || t('stammdaten.kopplung.deinPartner')

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getLinkControllerGetQueryKey(taxYear) })
  }

  const selectKind = (kind: 'zusammen' | 'einzel', replace = false) => {
    setKindError(null)
    setReplaceInvitation(replace)
    setLink.mutate(
      { jahr: taxYear, data: { filingType: kind, ...(replace ? { newInvitation: true } : {}) } },
      {
        onSuccess: (response) => {
          setKindStepUp(null)
          setReplaceInvitation(false)
          const minted = response.data.invitationCode
          setIssued(kind === 'zusammen' && minted ? { code: minted, validUntil: response.data.invitationCodeValidUntil ?? null } : null)
          invalidate()
        },
        onError: (error) => {
          if (kind === 'zusammen' && classifyApiFailure(error).kind === 'step-up') return setKindStepUp('zusammen')
          triggerSaveErrorHaptic()
          setKindError(failureMessage(error))
        },
      },
    )
  }

  const redeemCode = () => {
    const cleaned = code.trim().toUpperCase()
    if (cleaned === '') return
    setJoinError(null)
    join.mutate(
      { jahr: taxYear, data: { code: cleaned } },
      {
        onSuccess: () => {
          setCode('')
          setJoinStepUp(false)
          invalidate()
        },
        onError: (error) => {
          if (classifyApiFailure(error).kind === 'step-up') return setJoinStepUp(true)
          triggerSaveErrorHaptic()
          setJoinError(joinErrorText(error, failureMessage, t))
        },
      },
    )
  }

  const joinBlock = (
    <View>
      <Text style={{ ...theme.type.small, color: theme.color.tinte2, marginBottom: theme.space.s2 }}>
        {t('stammdaten.kopplung.beitretenHinweis', { jahr: taxYear })}
      </Text>
      <Feld label={t('stammdaten.kopplung.codeLabel')}>
        <Input value={code} onChange={setCode} testID="kopplung-code" accessibilityLabel={t('stammdaten.kopplung.codeLabel')} />
      </Feld>
      {joinError ? (
        <Text style={{ ...theme.type.small, color: theme.color.tinte }} accessibilityRole="alert">
          {joinError}
        </Text>
      ) : null}
      {joinStepUp ? (
        <StepUpInline testID="kopplung-beitreten-stepup" onConfirmed={redeemCode} onCancel={() => setJoinStepUp(false)} />
      ) : (
        <Button variant="ghost" onPress={redeemCode} disabled={join.isPending} testID="kopplung-beitreten">
          {t('stammdaten.kopplung.beitreten')}
        </Button>
      )}
    </View>
  )

  return (
    <>
      <Feld label={t('stammdaten.kopplung.veranlagungsart', { jahr: taxYear })}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s2, marginBottom: theme.space.s3 }}>
          <Chip active={filingType === 'zusammen'} onPress={() => selectKind('zusammen')} testID="kopplung-zusammen">
            {t('stammdaten.kopplung.zusammen')}
          </Chip>
          <Chip active={filingType === 'einzel'} onPress={() => (filingType === 'zusammen' ? confirmSingle.ask(() => selectKind('einzel'), { jahr: taxYear }) : selectKind('einzel'))} testID="kopplung-einzel">
            {t('stammdaten.kopplung.einzel')}
          </Chip>
        </View>
        {kindStepUp ? <StepUpInline testID="kopplung-einladung-stepup" onConfirmed={() => selectKind('zusammen', replaceInvitation)} onCancel={() => setKindStepUp(null)} /> : null}
        {kindError ? (
          <Text style={{ ...theme.type.small, color: theme.color.tinte }} accessibilityRole="alert" testID="kopplung-art-fehler">
            {kindError}
          </Text>
        ) : null}
      </Feld>
      {confirmSingle.dialog}
      <PartnerLinkStatus taxYear={taxYear} onChanged={invalidate} />
      <PartnerYearConsent taxYear={taxYear} current={current} onChanged={invalidate} />
      {filingType === 'zusammen' && current.personBHasOwnAccount ? (
        <Text style={{ ...theme.type.small, color: theme.color.tinte2 }}>
          {t('stammdaten.kopplung.eigenesKonto', { name: [personB?.firstName, personB?.lastName].filter(Boolean).join(' ') || t('stammdaten.kopplung.personB') })}
        </Text>
      ) : filingType === 'zusammen' ? (
        <View>
          {issued ? (
            <Text style={{ ...theme.type.meta, color: theme.color.tinte2, marginBottom: theme.space.s2 }} testID="kopplung-code-anzeige">
              {invitationNotice(issued.code, issued.validUntil, t)}
            </Text>
          ) : invitationOpen ? (
            <View>
              <Text style={{ ...theme.type.meta, color: theme.color.tinte2, marginBottom: theme.space.s2 }} testID="kopplung-einladung-offen">
                {t('stammdaten.kopplung.einladungOffen', { datum: formatGermanDate((current.invitationCodeValidUntil ?? '').slice(0, 10)) })}
              </Text>
              {!kindStepUp ? (
                <Button variant="ghost" onPress={() => selectKind('zusammen', true)} disabled={setLink.isPending} testID="kopplung-einladung-neu">
                  {t('stammdaten.kopplung.einladungNeu')}
                </Button>
              ) : null}
            </View>
          ) : !kindStepUp ? (
            <View>
              {invitationExpired ? (
                <Text style={{ ...theme.type.meta, color: theme.color.tinte2, marginBottom: theme.space.s2 }}>{t('stammdaten.kopplung.codeAbgelaufenNeu')}</Text>
              ) : null}
              <Button variant="ghost" onPress={() => selectKind('zusammen')} disabled={setLink.isPending} testID="kopplung-einladung-erstellen">
                {t('stammdaten.kopplungStand.einladungErstellen')}
              </Button>
            </View>
          ) : null}
          {/* Keyed by the stored values: the fields start from what is stored and follow it after a save. */}
          <PersonBForm key={JSON.stringify(personB)} taxYear={taxYear} personB={personB} onSaved={invalidate} />
          {onRecordPartner ? (
            <>
              <Text style={{ ...theme.type.small, color: theme.color.tinte2, marginTop: theme.space.s3 }}>
                {t('stammdaten.kopplung.ohneKonto')}
              </Text>
              <Button variant="ghost" onPress={() => onRecordPartner('lstb', partnerDisplayName)} testID="partner-lstb">
                {t('stammdaten.kopplung.erfassen.lstb', { name: partnerDisplayName })}
              </Button>
              <Button variant="ghost" onPress={() => onRecordPartner('schweiz', partnerDisplayName)} testID="partner-schweiz">
                {t('stammdaten.kopplung.erfassen.schweiz', { name: partnerDisplayName })}
              </Button>
              <Button variant="ghost" onPress={() => onRecordPartner('arbeitsweg', partnerDisplayName)} testID="partner-arbeitsweg">
                {t('stammdaten.kopplung.erfassen.arbeitsweg', { name: partnerDisplayName })}
              </Button>
              <Button variant="ghost" onPress={() => onRecordPartner('rente', partnerDisplayName)} testID="partner-rente">
                {t('stammdaten.kopplung.erfassen.rente', { name: partnerDisplayName })}
              </Button>
            </>
          ) : null}
          {/* The interview set this joint return up (UX review H3); a partner who already created theirs can still be joined. */}
          {joinBlock}
        </View>
      ) : (
        joinBlock
      )}
    </>
  )
}

type PersonB = NonNullable<LinkResponseDto['personB']>

/**
 * Person B's details, started from what is stored (NM-01). „Partner-Angaben übernehmen“ sends only what the
 * user changed (WEB-29): the server keeps an absent field, so a Steuer-ID or confession the user never touched
 * is never sent as null and wiped.
 */
function PersonBForm({ taxYear, personB, onSaved }: { readonly taxYear: number; readonly personB: PersonB | null; readonly onSaved: () => void }) {
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const failureMessage = useApiFailureMessage()
  const updatePersonB = useLinkControllerUpdatePersonB()
  const stored = {
    firstName: personB?.firstName ?? '',
    lastName: personB?.lastName ?? '',
    steuerId: personB?.steuerId ?? '',
    geburtsdatum: isoToGerman(personB?.geburtsdatum ?? null),
    beruf: personB?.beruf ?? '',
    religion: personB?.religion ?? null,
  }
  const [firstNameB, setFirstNameB] = useState(stored.firstName)
  const [lastNameB, setLastNameB] = useState(stored.lastName)
  const [taxIdB, setTaxIdB] = useState(stored.steuerId)
  const [birthDateB, setBirthDateB] = useState(stored.geburtsdatum)
  const [occupationB, setOccupationB] = useState(stored.beruf)
  // Person B's confession decides the church tax of the joint return (§ 51a EStG); Art. 9 DSGVO asks for consent.
  const [religionB, setReligionB] = useState<string | null>(stored.religion)
  const [religionConsentB, setReligionConsentB] = useState(false)
  const [religionConsentMissing, setReligionConsentMissing] = useState(false)
  const [message, setMessage] = useState<{ readonly kind: 'ok' | 'fehler'; readonly text: string } | null>(null)

  const changedText = (typed: string, before: string): string | null | undefined => {
    const value = typed.trim()
    if (value === before.trim()) return undefined
    return value === '' ? null : value
  }

  const savePersonB = () => {
    setMessage(null)
    const religionChanged = religionB !== stored.religion
    if (religionChanged && religionB !== null && !religionConsentB) {
      setReligionConsentMissing(true)
      return
    }
    setReligionConsentMissing(false)
    const data: LinkPersonBDto = {}
    const firstName = changedText(firstNameB, stored.firstName)
    const lastName = changedText(lastNameB, stored.lastName)
    const steuerId = changedText(taxIdB, stored.steuerId)
    const beruf = changedText(occupationB, stored.beruf)
    const birth = changedText(birthDateB, stored.geburtsdatum)
    if (firstName !== undefined) data.firstName = firstName
    if (lastName !== undefined) data.lastName = lastName
    if (steuerId !== undefined) data.steuerId = steuerId
    if (beruf !== undefined) data.beruf = beruf
    if (birth !== undefined) data.geburtsdatum = birth === null ? null : germanToIso(birth)
    if (religionChanged) {
      data.religion = religionB as LinkPersonBDtoReligion
      if (religionB !== null) data.religionConsent = true
    }
    if (Object.keys(data).length === 0) {
      setMessage({ kind: 'ok', text: t('stammdaten.kopplungStand.personBUnveraendert') })
      return
    }
    updatePersonB.mutate(
      { jahr: taxYear, data },
      {
        onSuccess: () => {
          setMessage({ kind: 'ok', text: t('stammdaten.kopplungStand.personBGespeichert') })
          onSaved()
        },
        onError: (error) => {
          triggerSaveErrorHaptic()
          setMessage({ kind: 'fehler', text: `${t('apiFehler.saveHeading')} ${failureMessage(error)} ${t('apiFehler.saveKept')}` })
        },
      },
    )
  }

  return (
    <>
      <Feld label={t('stammdaten.personB.vorname')}>
        <Input value={firstNameB} onChange={setFirstNameB} autoComplete="off" accessibilityLabel={t('stammdaten.personB.vorname')} testID="personb-vorname" />
      </Feld>
      <Feld label={t('stammdaten.personB.nachname')}>
        <Input value={lastNameB} onChange={setLastNameB} autoComplete="off" accessibilityLabel={t('stammdaten.personB.nachname')} testID="personb-nachname" />
      </Feld>
      <Feld label={t('stammdaten.personB.steuerId')}>
        <Input type="numeric" value={taxIdB} onChange={setTaxIdB} accessibilityLabel={t('stammdaten.personB.steuerId')} testID="personb-steuerid" />
        <TaxIdHint value={taxIdB} testID="personb-steuerid-hinweis" />
      </Feld>
      <Feld label={t('stammdaten.personB.geburtsdatum')}>
        <DateInput
          value={birthDateB}
          onChange={setBirthDateB}
          calendarLabel={t('datum.kalender')}
          max={todayIso()}
          accessibilityLabel={t('stammdaten.personB.geburtsdatum')}
          testID="personb-geburtsdatum"
        />
      </Feld>
      <Feld label={t('stammdaten.personB.beruf')}>
        <Input value={occupationB} onChange={setOccupationB} accessibilityLabel={t('stammdaten.personB.beruf')} testID="personb-beruf" />
      </Feld>
      <Feld label={t('stammdaten.religionPartner')}>
        <ReligionPicker value={religionB} onPick={setReligionB} testIDPrefix="personb" />
      </Feld>
      {religionB !== null && religionB !== stored.religion ? (
        <Option selected={religionConsentB} onPress={() => setReligionConsentB(!religionConsentB)} testID="personb-einwilligung">
          {t('stammdaten.einwilligungPartner')}
        </Option>
      ) : null}
      {religionConsentMissing ? (
        <Text style={{ ...theme.type.small, color: theme.color.warn }} accessibilityLiveRegion="polite" testID="personb-einwilligung-fehlt">
          {t('stammdaten.einwilligungFehlt')}
        </Text>
      ) : null}
      {message ? (
        <Text
          style={{ ...theme.type.small, color: message.kind === 'ok' ? theme.color.tinte2 : theme.color.tinte }}
          {...(message.kind === 'fehler' ? { accessibilityRole: 'alert' as const } : { accessibilityLiveRegion: 'polite' as const })}
          testID="personb-meldung"
        >
          {message.text}
        </Text>
      ) : null}
      <Button variant="ghost" onPress={savePersonB} disabled={updatePersonB.isPending} testID="personb-speichern">
        {t('stammdaten.personB.uebernehmen')}
      </Button>
    </>
  )
}

/** The server names why a code did not work (KopplungService.joinWithCode); say it in plain words. */
function joinErrorText(error: unknown, failureMessage: (error: unknown) => string, t: Tr): string {
  const failure = classifyApiFailure(error)
  if (failure.code === 'INVITATION_CODE_EXPIRED') return t('stammdaten.kopplung.fehler.abgelaufen')
  if (failure.code === 'INVITATION_IS_OWN') return t('stammdaten.kopplung.fehler.eigenerCode')
  if (failure.kind === 'offline') return t('stammdaten.kopplung.fehler.offline')
  // NM-02: only an unknown or malformed code is „unknown“; a 409, 429 or 500 says what it is.
  if (failure.kind === 'not-found' || failure.kind === 'validation') return t('stammdaten.kopplungStand.codeUnbekannt')
  return failureMessage(error)
}

/**
 * The employers already recorded on the household's Swiss salary certificates (Echtdatentest 18.11.2026).
 * Shown only — an employer is entered on the certificate itself; a fresh account shows none.
 */
function EmployersMasterDataSection() {
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const employers = useKnownEmployers()
  if (employers.length === 0) return null
  return (
    <Card style={{ marginVertical: theme.space.s3, padding: theme.space.s4 }} testID="stammdaten-unternehmen-card">
      <Text style={{ ...theme.type.cardTitle, color: theme.color.tinte, marginBottom: theme.space.s1 }}>{t('stammdaten.arbeitgeber.titel')}</Text>
      <Text style={{ ...theme.type.small, color: theme.color.tinte2, marginBottom: theme.space.s3 }}>
        {t('stammdaten.arbeitgeber.hinweis')}
      </Text>
      <View style={{ gap: theme.space.s2 }}>
        {employers.map((emp) => (
          <View key={emp.id} style={{ padding: theme.space.s3, borderRadius: theme.radius.s, backgroundColor: theme.color.grund }} testID={`stammdaten-unternehmen-eintrag-${emp.id}`}>
            <Text style={{ ...theme.type.emphasis, color: theme.color.tinte }}>{emp.name}</Text>
            <Text style={{ ...theme.type.small, color: theme.color.tinte2 }}>{[emp.strasse, emp.plzOrt].filter(Boolean).join(' · ')}</Text>
          </View>
        ))}
      </View>
    </Card>
  )
}

/** The religions nearly everyone picks; the smaller communities (Kultussteuer, Freireligiöse) fold out. */
const COMMON_RELIGIONS = ['VD', 'EV', 'RK'] as const

/**
 * The Religion am 31.12. without a wall of fifteen chips (#682): the three common answers, then „Andere“,
 * which folds out the rest. A stored answer from the rest keeps the list open, so it is always visible.
 */
function ReligionPicker({ value, onPick, testIDPrefix }: { readonly value: string | null; readonly onPick: (key: (typeof RELIGION_KEYS)[number]) => void; readonly testIDPrefix: string }) {
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const isCommon = (key: string) => (COMMON_RELIGIONS as readonly string[]).includes(key)
  const [othersOpen, setOthersOpen] = useState(value !== null && !isCommon(value))
  const others = RELIGION_KEYS.filter((key) => !isCommon(key))
  const showOthers = othersOpen || (value !== null && !isCommon(value))
  return (
    <View style={{ gap: theme.space.s2, marginTop: theme.space.s2 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s2 }}>
        {RELIGION_KEYS.filter(isCommon).map((key) => (
          <Chip key={key} active={value === key} onPress={() => onPick(key)} testID={`${testIDPrefix}-religion-${key}`}>
            {t(`stammdaten.religionen.${key}`)}
          </Chip>
        ))}
        <Chip
          active={value !== null && !isCommon(value)}
          onPress={() => setOthersOpen((open) => !open)}
          testID={`${testIDPrefix}-religion-andere`}
        >
          {t('stammdaten.religionAndere')}
        </Chip>
      </View>
      {showOthers ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s2 }} testID={`${testIDPrefix}-religion-andere-liste`}>
          {others.map((key) => (
            <Chip key={key} active={value === key} onPress={() => onPick(key)} testID={`${testIDPrefix}-religion-${key}`}>
              {t(`stammdaten.religionen.${key}`)}
            </Chip>
          ))}
        </View>
      ) : null}
    </View>
  )
}
