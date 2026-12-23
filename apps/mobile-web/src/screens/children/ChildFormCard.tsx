// The form card that adds a child or edits one.
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, Chip, DateInput, Feld, Input, type UiTheme } from '@steuereule/ui'
import { CHILD_RELATIONSHIPS, OTHER_PARENT_STATUSES, type GermanState } from '@steuereule/core'
import { todayIso } from '../../household/today'
import { TaxIdHint } from '../../household/TaxIdHint'
import { APP_NS } from '../../i18n/resources'
import { useApiFailureMessage } from '../../net/apiFailure'
import { type makeStyles } from './ChildrenScreen.styles'
import { KINSHIP_LABEL, OTHER_PARENT_LABEL } from './childrenModel'
import { ChildFormMoreDetails } from './ChildFormMoreDetails'
import { ChildFormOtherParent } from './ChildFormOtherParent'
import { SpouseRelationshipField } from './SpouseRelationshipField'
import { type ChildForm } from './useChildForm'

export interface ChildFormCardProps {
  readonly form: ChildForm
  readonly styles: ReturnType<typeof makeStyles>
  readonly t: UiTheme
  readonly taxYear: number
  readonly married: boolean
  readonly partnerName?: string | undefined
  readonly suggestedLastName: string
  readonly addressState: GermanState | null
}

export function ChildFormCard({ form, styles, t, taxYear, married, partnerName, suggestedLastName, addressState }: ChildFormCardProps) {
  const { t: tr } = useTranslation(APP_NS)
  const failureMessage = useApiFailureMessage()
  const {
    kinder,
    firstName,
    setFirstName,
    lastName,
    setLastName,
    copiedFrom,
    geburtsdatum,
    setBirthDate,
    taxId,
    setTaxId,
    saving,
    saveError,
    relationship,
    setRelationship,
    familyBenefitsOffice,
    setFamilyBenefitsOffice,
    inland,
    setInland,
    ae,
    setAe,
    registered,
    setRegistered,
    childBenefitToMe,
    setChildBenefitToMe,
    edited,
    moreOpen,
    setMoreOpen,
    opKnown,
    typedOffice,
    officeSuggestions,
    copyFromSibling,
    handleSave,
  } = form
  return (
    <Card style={styles.formCard}>
      <Text style={styles.formTitle}>
        {edited ? tr('kinder.editTitle') : tr('kinder.addTitle')}
      </Text>
      {edited === null && kinder.length > 0 ? (
        <View style={styles.copyBox} testID="kind-geschwister">
          <Text style={styles.kindDetail}>
            {copiedFrom !== null
              ? tr('kinder.geschwister.uebernommen', { name: copiedFrom })
              : tr('kinder.geschwister.frage')}
          </Text>
          <View style={styles.chips}>
            {kinder.map((k, index) => (
              <Chip key={k.id} active={false} onPress={() => copyFromSibling(k)} testID={`kind-geschwister-${index}`}>
                {tr('kinder.geschwister.von', { name: k.firstName })}
              </Chip>
            ))}
          </View>
        </View>
      ) : null}
      <Feld label={tr('kinder.form.vorname')}>
        <Input value={firstName} onChange={setFirstName} placeholder={tr('kinder.form.vornamePlaceholder')} accessibilityLabel={tr('kinder.form.vorname')} autoComplete="given-name" testID="kind-vorname" />
      </Feld>
      <Feld label={tr('kinder.form.nachname')}>
        <Input value={lastName} onChange={setLastName} placeholder={tr('kinder.form.nachnamePlaceholder')} accessibilityLabel={tr('kinder.form.nachname')} autoComplete="family-name" testID="kind-nachname" />
      </Feld>
      {edited === null && suggestedLastName !== '' && lastName === suggestedLastName && copiedFrom === null ? (
        <Text style={styles.suggestion} testID="kind-nachname-vorschlag">
          {tr('kinder.nachnameVorschlag')}
        </Text>
      ) : null}
      <Feld label={tr('kinder.form.geburtsdatumLabel')}>
        <DateInput
          showFormatHint={false}
          value={geburtsdatum}
          onChange={setBirthDate}
          calendarLabel={tr('datum.kalender')}
          accessibilityLabel={tr('kinder.form.geburtsdatum')}
          max={todayIso()}
          testID="kind-geburtsdatum"
        />
      </Feld>
      <Feld label={tr('kinder.form.steuerId')}>
        <Input
          value={taxId}
          onChange={setTaxId}
          placeholder={tr('kinder.form.steuerIdPlaceholder')}
          type="numeric"
          accessibilityLabel={tr('kinder.form.steuerId')}
          testID="kind-steuerid"
        />
        <TaxIdHint value={taxId} testID="kind-steuerid-hinweis" />
      </Feld>
      <Feld label={tr('kinder.form.verhaeltnisZuDir')}>
        <View style={styles.chips}>
          {CHILD_RELATIONSHIPS.map((value) => (
            <Chip key={value} active={relationship === value} onPress={() => setRelationship(value)} testID={`kind-verhaeltnis-${value}`}>
              {tr(KINSHIP_LABEL[value])}
            </Chip>
          ))}
        </View>
      </Feld>
      {married ? <SpouseRelationshipField styles={styles} {...(partnerName ? { partnerName } : {})} relationshipB={form.relationshipB} setRelationshipB={form.setRelationshipB} /> : null}
      <Feld label={tr('kinder.form.familienkasseLabel')}>
        <Input
          value={familyBenefitsOffice}
          onChange={setFamilyBenefitsOffice}
          placeholder={tr('kinder.form.familienkassePlaceholder')}
          accessibilityLabel={tr('kinder.form.familienkasse')}
          testID="kind-familienkasse"
        />
      </Feld>
      {officeSuggestions.length > 0 ? (
        <View style={styles.officeBox} testID="kind-familienkasse-vorschlaege">
          <Text style={styles.kindDetail}>
            {typedOffice === '' && addressState !== null
              ? tr('kinder.familienkasse.ausAdresse')
              : tr('kinder.familienkasse.waehlen')}
          </Text>
          <View style={styles.chips}>
            {officeSuggestions.map((name, index) => (
              <Chip key={name} active={false} onPress={() => setFamilyBenefitsOffice(name)} testID={`kind-familienkasse-vorschlag-${index}`}>
                {name.replace('Familienkasse ', '')}
              </Chip>
            ))}
          </View>
        </View>
      ) : null}
      <Feld label={tr('kinder.form.inlandFrage', { jahr: taxYear })}>
        <View style={styles.chips}>
          <Chip active={inland === true} onPress={() => setInland(true)} testID="kind-inland-ja">
            {tr('kinder.ja')}
          </Chip>
          <Chip active={inland === false} onPress={() => setInland(false)} testID="kind-inland-nein">
            {tr('kinder.nein')}
          </Chip>
        </View>
      </Feld>
      <Feld label={tr('kinder.form.andererElternteil')}>
        <View style={styles.chips}>
          {OTHER_PARENT_STATUSES.map((status) => (
            <Chip key={status} active={ae === status} onPress={() => setAe(status)} testID={`kind-ae-${status}`}>
              {tr(OTHER_PARENT_LABEL[status])}
            </Chip>
          ))}
        </View>
      </Feld>
      {opKnown ? <ChildFormOtherParent form={form} styles={styles} /> : null}
      {married ? null : (
      <>
      <Text style={styles.formTitle}>{tr('kinder.entlastungTitel')}</Text>
      <Text style={styles.kindDetail}>
        {tr('kinder.entlastungHilfe')}
      </Text>
      <Feld label={tr('kinder.form.gemeldetFrage', { jahr: taxYear })}>
        <View style={styles.chips}>
          <Chip active={registered === true} onPress={() => setRegistered(true)} testID="kind-gemeldet-ja">
            {tr('kinder.ja')}
          </Chip>
          <Chip active={registered === false} onPress={() => setRegistered(false)} testID="kind-gemeldet-nein">
            {tr('kinder.nein')}
          </Chip>
        </View>
      </Feld>
      <Feld label={tr('kinder.form.kindergeldAnMichFrage', { jahr: taxYear })}>
        <View style={styles.chips}>
          <Chip active={childBenefitToMe === true} onPress={() => setChildBenefitToMe(true)} testID="kind-kindergeld-an-mich-ja">
            {tr('kinder.ja')}
          </Chip>
          <Chip active={childBenefitToMe === false} onPress={() => setChildBenefitToMe(false)} testID="kind-kindergeld-an-mich-nein">
            {tr('kinder.nein')}
          </Chip>
        </View>
      </Feld>
      </>
      )}
      <Button
        variant="ghost"
        onPress={() => setMoreOpen(!moreOpen)}
        style={styles.toggleButton}
        testID="kind-weitere-angaben"
      >
        {moreOpen
          ? tr('kinder.wenigerAngaben')
          : tr('kinder.weitereAngaben')}
      </Button>
      {moreOpen ? <ChildFormMoreDetails form={form} styles={styles} t={t} married={married} taxYear={taxYear} {...(partnerName ? { partnerName } : {})} /> : null}
      {saveError !== null ? (
        <Text style={{ ...t.type.small, color: t.color.fehler, marginTop: t.space.s2 }} accessibilityRole="alert" testID="kind-speichern-fehler">
          {saveError === 'server'
            ? `${tr('kinder.nichtGespeichert')} ${failureMessage(form.saveFailure, { validation: tr('kinder.speichernFehler') })}`
            : tr(saveError === 'pflicht' ? 'kinder.pflichtFehlt' : 'kinder.datumFalsch')}
        </Text>
      ) : null}
      <Button onPress={handleSave} disabled={saving} style={styles.addButton} testID="kind-speichern">
        {saving ? tr('kinder.speichert') : tr('kinder.save')}
      </Button>
    </Card>
  )
}
