import { type ComponentRef, useEffect, useRef, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Switch, Button, Card, Chip, DateInput, Feld, Input, Option, useBreakpoint, useTheme, type InputAutoComplete } from '@steuereule/ui'
import { bankNameForIban, checkIban, suggestTaxOffices, formatIban, toIsoDate, MARITAL_STATUSES } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { makePrivacyStyles } from '../privacy/styles'
import { LoadFailedState, LoadingState } from '../shared/ScreenState'
import { fieldsOf } from './mergeDraft'
import { type MasterDataDraft } from '../../household/masterDataMapping'
import { PostalCodeHint } from '../shared/PostalCodeHint'
import { useMasterDataEditor } from './useMasterDataEditor'
import { AddressSearch } from '../shared/AddressSearch'
import { todayIso } from '../../household/today'
import { useKnownEmployers } from './employersStore'
import { BackButton } from '../shared/BackButton'
import { ReligionPicker } from '../../household/ReligionPicker'
import { TaxYearLinkSection, type PartnerArea } from '../../household/TaxYearLinkSection'

export interface MasterDataScreenProps {
  readonly onBack: () => void
  /** A correction from the submission check returns there after a successful manual save. */
  readonly fromCheck?: boolean
  /** The Veranlagungsart and the partner belong to one tax year — the one the cockpit shows. */
  /** The tax year of the context (WEB-43): required, so no caller falls back to a default year. */
  readonly taxYear: number
  /** Opens a regular mask for the partner's figures — only while the partner has no own account. */
  readonly onRecordPartner?: (area: PartnerArea, name: string) => void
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

export function MasterDataScreen(props: MasterDataScreenProps) {
  const { onBack } = props
  const bp = useBreakpoint()
  const theme = useTheme()
  const styles = makePrivacyStyles(theme)
  const { t } = useTranslation(APP_NS)
  const { query, editor } = useMasterDataEditor(props.taxYear, props.fromCheck ? onBack : undefined)
  const [onlyMissing, setOnlyMissing] = useState(false)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  useEffect(() => {
    if (editor?.conflict) scroll.current?.scrollTo({ y: 0, animated: false })
  }, [editor?.conflict])
  if (query.isError && !editor) return <LoadFailedState bp={bp} error={query.error} onRetry={() => void query.refetch()} />
  if (!editor) return <LoadingState bp={bp} label={t('stammdaten.loading')} />
  const { conflict, status, message, leaveWarned, leaveOrWarn, submit, saving } = editor
  const feedback = saveFeedback(editor, styles)
  const readerOnly = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 } as const
  const fields = formFields(editor, onlyMissing, t, theme, props.fromCheck)
  const { compact, show, sectionHeading, dateField, textField } = fields
  return (
    <ScrollView ref={scroll} contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.appbar}>
        <BackButton accessibilityLabel={t('stammdaten.back')} onPress={() => leaveOrWarn(onBack)} testID="stammdaten-zurueck" />
        <Text style={styles.appbarTitle}>{t('stammdaten.title')}</Text>
      </View>
      {conflict ? <ConflictComparison editor={editor} reloading={query.isFetching} /> : query.isError ? (
        <View>
          <Text accessibilityRole="alert" style={styles.errorNote}>{t('stammdaten.refreshFailed')}</Text>
          <Button disabled={query.isFetching} onPress={() => void query.refetch()}>{t('stammdaten.refresh')}</Button>
        </View>
      ) : <SaveSettings editor={editor} />}
      {feedback.top}
      {message && (conflict || message.kind === 'review') ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite">{message.text}</Text>
      ) : null}
      {editor.undoChoice ? (
        <Button variant="leise" onPress={editor.undoChoice}>{t('stammdaten.undoChoice')}</Button>
      ) : null}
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
      <AddressSection editor={editor} fields={fields} />
      <FamilySection editor={editor} fields={fields} navigation={props} />
      <PaymentSection editor={editor} fields={fields} />

      {!compact ? <EmployersMasterDataSection /> : null}

      {feedback.bottom}
      <View style={styles.buttonSpacer}>
        <Button onPress={submit} disabled={saving || conflict} testID="stammdaten-speichern">
          {t(props.fromCheck ? 'stammdaten.zurueckZurPruefung' : 'stammdaten.speichern')}
        </Button>
      </View>
    </ScrollView>
  )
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

type Editor = NonNullable<ReturnType<typeof useMasterDataEditor>['editor']>

function displayValue(t: Translate, draft: MasterDataDraft, key: keyof MasterDataDraft) {
  const raw = draft[key]
  if (typeof raw === 'boolean') return raw ? t('stammdaten.consentYes') : t('stammdaten.consentNo')
  if (!raw) return t('stammdaten.emptyValue')
  if (key === 'familienstand') return t(`stammdaten.familienstaende.${raw}`)
  if (key === 'religion') return t(`stammdaten.religionen.${raw}`)
  return raw
}

function ConflictComparison({ editor, reloading }: { editor: Editor; reloading: boolean }) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const styles = makePrivacyStyles(theme)
  const { reload, comparison, choose } = editor
  const group = comparison?.disputed[0]
  const heading = useRef<ComponentRef<typeof View>>(null)
  useEffect(() => { heading.current?.focus() }, [group])
  return (
    <View style={{ gap: theme.space.s3, marginBottom: theme.space.s4 }}>
      <View ref={heading} tabIndex={-1}>
        {group ? (
          <>
            <Text accessibilityRole="header" style={styles.offerHeading}>
              {t('stammdaten.resolve', { field: t(`stammdaten.compareLabel.${group}`), count: comparison.disputed.length })}
            </Text>
            <Text style={styles.hint}>{t('stammdaten.chooseHint')}</Text>
          </>
        ) : <Text accessibilityRole="alert" style={styles.errorNote}>{t('stammdaten.conflict')}</Text>}
      </View>
      {group && comparison ? (
        <View>
          <View style={{ gap: theme.space.s3 }}>
            {(['local', 'remote'] as const).map(source => {
              const draft = source === 'local' ? comparison.draft : comparison.remote
              return (
                <Card key={source} style={{ gap: theme.space.s2, padding: theme.space.s3 }}>
                  {fieldsOf(group).map(key => (
                    <Text key={key} style={{ ...theme.type.emphasis, color: theme.color.tinte }}>
                      {fieldsOf(group).length === 1 ? displayValue(t, draft, key) : t('stammdaten.compareValue', {
                        field: t(`stammdaten.compareLabel.${key}`),
                        value: displayValue(t, draft, key),
                      })}
                    </Text>
                  ))}
                  <Button variant="ghost" disabled={reloading} onPress={() => choose(source)}>
                    {source === 'local' ? t('stammdaten.keepLocal') : t('stammdaten.takeSaved')}
                  </Button>
                </Card>
              )
            })}
          </View>
        </View>
      ) : (
        <Button disabled={reloading} onPress={() => void reload('compare')}>{t('stammdaten.compare')}</Button>
      )}
      {!group ? (
        <Button variant="ghost" disabled={reloading} onPress={() => void reload('discard')} testID="stammdaten-reload">
          {t('stammdaten.discardReload')}
        </Button>
      ) : null}
    </View>
  )
}

// Confirm next to the control that initiated this write, even if the
// switch changed while the request was in flight. One live region only.
function saveFeedback({ message, conflict, saving }: Editor, styles: ReturnType<typeof makePrivacyStyles>) {
  if (!message || conflict || saving || message.kind === 'review') return { top: null, bottom: null }
  const automatic = 'automatic' in message && message.automatic
  const note = (
    <Text
      testID={automatic ? 'stammdaten-autosave-status' : 'stammdaten-save-status'}
      style={message.kind === 'ok' ? styles.successNote : styles.errorNote}
      accessibilityLiveRegion="polite"
    >
      {message.text}
    </Text>
  )
  return automatic ? { top: note, bottom: null } : { top: null, bottom: note }
}

function SaveSettings({ editor }: { editor: Editor }) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const styles = makePrivacyStyles(theme)
  const { status, autosave, setAutosave, saving, unsaved, message, paused } = editor
  if (!status.revision || message?.kind === 'review') return null
  return (
    <>
      <Switch label={t('stammdaten.autosave')} checked={autosave} onChange={setAutosave} testID="stammdaten-autosave" />
      {saving || (autosave && unsaved && !message) ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite">
          {saving ? t('stammdaten.saving') : paused ? t('stammdaten.paused', { field: t(`stammdaten.pauseLabel.${paused}`) }) : t('stammdaten.waiting')}
        </Text>
      ) : null}
    </>
  )
}

function IbanHint({ iban }: { iban: string }) {
  const { t } = useTranslation(APP_NS)
  const styles = makePrivacyStyles(useTheme())
  const ibanCheck = checkIban(iban)
  const bank = bankNameForIban(iban)
  return (
    <>
      {ibanCheck !== 'empty' ? (
        <Text style={ibanCheck === 'invalid' ? styles.errorNote : styles.hint} accessibilityLiveRegion="polite" testID="stammdaten-iban-pruefung">
          {t(`stammdaten.ibanPruefung.${ibanCheck}`)}
        </Text>
      ) : null}
      {bank ? (
        <Text style={styles.hint} testID="stammdaten-iban-bank">
          {t('stammdaten.bankAusIban', { bank })}
        </Text>
      ) : null}
    </>
  )
}

type Translate = ReturnType<typeof useTranslation>['t']
type Theme = ReturnType<typeof useTheme>

function formFields(editor: Editor, onlyMissing: boolean, t: Translate, theme: Theme, fromCheck = false) {
  const { form, status, set } = editor
  const styles = makePrivacyStyles(theme)
  // A needed detail that is neither saved nor typed yet: its field says „fehlt“, its section counts it.
  const compact = onlyMissing && status.missing.length > 0
  const show = (field: DetailField) => !compact || status.missing.includes(field)
  const firstMissing = fromCheck
    ? (['geburtsdatum', 'strasse', 'hausnummer', 'plz', 'wohnort', 'familienstand', 'religion', 'iban', 'finanzamt'] as const).find(field => status.missing.includes(field))
    : undefined
  const lacks = (field: DetailField) => status.missing.includes(field) && (form[field] ?? '') === ''
  const missingMark = (field: DetailField) => (lacks(field) ? { missing: t('stammdaten.fehlt') } : {})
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
        autoFocus={firstMissing === field}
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
        showFormatHint={false}
        autoFocus={firstMissing === field}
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

  return { compact, show, sectionHeading, missingMark, dateField, textField, firstMissing }
}

type SectionProps = { editor: Editor; fields: ReturnType<typeof formFields> }

function AddressSection({ editor, fields }: SectionProps) {
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const { form, set, cityPrefill, setCityPrefill } = editor
  const { show, sectionHeading, textField } = fields
  return (
    <>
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
    </>
  )
}

function FamilySection({ editor, fields, navigation }: SectionProps & { navigation: MasterDataScreenProps }) {
  const theme = useTheme()
  const styles = makePrivacyStyles(theme)
  const { t } = useTranslation(APP_NS)
  const { form, set, leaveOrWarn } = editor
  const { compact, show, sectionHeading, dateField, missingMark } = fields
  const { taxYear, onRecordPartner, onOpenTaxClasses } = navigation
  return (
    <>
      {show('familienstand') || show('religion') ? sectionHeading('familie', t('stammdaten.abschnitt.familie'), ['familienstand', 'religion']) : null}
      {show('familienstand') ? (
        <>
          <Feld label={t('stammdaten.familienstand')} {...missingMark('familienstand')}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s2 }}>
              {MARITAL_STATUSES.map((status_, index) => (
                <Chip autoFocus={fields.firstMissing === 'familienstand' && index === 0} key={status_} active={form.familienstand === status_} onPress={() => set({ familienstand: status_ })} testID={`stammdaten-familienstand-${status_}`}>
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
            <ReligionPicker focusFirst={fields.firstMissing === 'religion'} value={form.religion} onPick={(key) => set({ religion: key })} testIDPrefix="stammdaten" />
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
    </>
  )
}

function PaymentSection({ editor, fields }: SectionProps) {
  const theme = useTheme()
  const styles = makePrivacyStyles(theme)
  const { t } = useTranslation(APP_NS)
  const { form, set } = editor
  const { compact, show, sectionHeading, textField, missingMark } = fields
  // Offered until the field holds one of them; a Finanzamt the user typed themselves is never replaced.
  const taxOfficesOfPostalCode = suggestTaxOffices(form.plz)
  const taxOfficeSuggestions = taxOfficesOfPostalCode.includes(form.finanzamt.trim()) ? [] : taxOfficesOfPostalCode
  return (
    <>
      {show('iban') || show('finanzamt') ? sectionHeading('bank', t('stammdaten.abschnitt.bank'), ['iban', 'finanzamt']) : null}
      {show('iban') ? (
        <>
          <Feld label={t('stammdaten.iban')} {...missingMark('iban')}>
            <Input
              mono
              autoCapitalize="characters"
              autoFocus={fields.firstMissing === 'iban'}
              value={form.iban}
              onChange={(value) => set({ iban: formatIban(value) })}
              placeholder={IBAN_PLACEHOLDER}
              accessibilityLabel={t('stammdaten.iban')}
              testID="stammdaten-iban"
            />
          </Feld>
          <IbanHint iban={form.iban} />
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
    </>
  )
}
