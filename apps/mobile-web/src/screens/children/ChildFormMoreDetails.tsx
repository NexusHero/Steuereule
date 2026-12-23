// The folded further details: amounts, the child's insurance, the Swiss allowance and childcare.
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Chip, Feld, Input, Option, type UiTheme } from '@steuereule/ui'
import { useState } from 'react'
import { ageAtEndOfYear, ANNUAL_AVERAGE_RATES, CHILDCARE_PROVIDER_WIDTH_PT, cutToPrintBox, fitsPrintBox, formatEuro } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { type makeStyles } from './ChildrenScreen.styles'
import { SpouseRelationshipField } from './SpouseRelationshipField'
import { type ChildForm } from './useChildForm'
import { wholeEurosFrom } from '../../forms/wholeEuros'

export interface ChildFormMoreDetailsProps {
  readonly form: ChildForm
  readonly styles: ReturnType<typeof makeStyles>
  readonly t: UiTheme
  readonly married: boolean
  readonly partnerName?: string | undefined
  readonly taxYear: number
}

export function ChildFormMoreDetails({ form, styles, t, married, partnerName, taxYear }: ChildFormMoreDetailsProps) {
  const { t: tr } = useTranslation(APP_NS)
  // The Kinderzulage is paid in francs; the field takes euros at the year's Jahresdurchschnittskurs (Anlage N-Gre).
  const rate = ANNUAL_AVERAGE_RATES[taxYear]
  const birthdayYear = ageAtEndOfYear(form.geburtsdatum, taxYear) === 14
  const [francs, setFrancs] = useState('')
  const {
    childBenefit,
    setChildBenefit,
    swissAllowance,
    setSwissAllowance,
    swissPayer,
    setSwissPayer,
    swissDerived,
    kvBasis,
    setKvBasis,
    pv,
    setPv,
    healthAbroad,
    setHealthAbroad,
    childcare,
    setChildcare,
    childcareProvider,
    setChildcareProvider,
    providerFull,
    setProviderFull,
    childcareFrom,
    setChildcareFrom,
    childcareTo,
    setChildcareTo,
  } = form
  return (
    <>
      {married ? null : <SpouseRelationshipField styles={styles} {...(partnerName ? { partnerName } : {})} relationshipB={form.relationshipB} setRelationshipB={form.setRelationshipB} />}
      <Feld label={tr('kinder.form.kindergeldLabel')}>
        <Input
          value={childBenefit}
          onChange={setChildBenefit}
          placeholder="3000"
          type="numeric"
          accessibilityLabel={tr('kinder.form.kindergeld')}
          testID="kind-kindergeld"
        />
      </Feld>
      <Feld label={tr('kinder.form.schweizerZulageLabel')}>
        <Input
          value={swissAllowance}
          onChange={setSwissAllowance}
          placeholder={swissDerived ? tr('kinder.form.schweizerZulageAusLohnausweis', { betrag: swissDerived }) : tr('kinder.form.schweizerZulagePlaceholder')}
          type="numeric"
          accessibilityLabel={tr('kinder.form.schweizerZulage')}
          testID="kind-schweizer-kinderzulage"
        />
        {rate !== undefined && !swissDerived ? (
          <>
            <Input
              value={francs}
              onChange={(text) => {
                setFrancs(text)
                const chf = wholeEurosFrom(text)
                if (chf !== null) setSwissAllowance(String(Math.round(chf * rate)))
              }}
              placeholder={tr('kinder.form.schweizerZulageChfPlaceholder')}
              type="numeric"
              accessibilityLabel={tr('kinder.form.schweizerZulageChf')}
              testID="kind-schweizer-kinderzulage-chf"
            />
            <Text style={{ ...t.type.small, color: t.color.tinte2 }} testID="kind-schweizer-kinderzulage-kurs">
              {tr('kinder.form.schweizerZulageKurs', { jahr: taxYear, eur: (rate * 100).toFixed(2).replace('.', ',') })}
            </Text>
          </>
        ) : null}
        {/* The cross-border mask asks the same figure (real-data run 4): say that it is one figure, not two. */}
        <Text style={{ ...t.type.small, color: t.color.tinte2 }} testID="kind-kinderzulage-hinweis">
          {swissDerived ? tr('kinder.kinderzulageAusLohnausweis', { betrag: formatEuro(Number(swissDerived)) }) : tr('kinder.kinderzulageHinweis')}
        </Text>
      </Feld>
      {married ? (
        <Feld label={tr('kinder.zulageVon')}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Chip active={swissPayer === 'A'} onPress={() => setSwissPayer(swissPayer === 'A' ? null : 'A')} testID="kind-zulage-von-a">
              {tr('kinder.zulageVonMir')}
            </Chip>
            <Chip active={swissPayer === 'B'} onPress={() => setSwissPayer(swissPayer === 'B' ? null : 'B')} testID="kind-zulage-von-b">
              {partnerName ?? tr('kinder.zulageVonPartner')}
            </Chip>
          </View>
        </Feld>
      ) : null}
      <Feld label={tr('kinder.form.kvLabel')}>
        <Input
          value={kvBasis}
          onChange={setKvBasis}
          placeholder={tr('kinder.form.kvPlaceholder')}
          type="numeric"
          accessibilityLabel={tr('kinder.form.kv')}
        />
      </Feld>
      <Option selected={healthAbroad} onPress={() => setHealthAbroad(!healthAbroad)} testID="kind-kv-ausland">
        {tr('kinder.form.kvAusland')}
      </Option>
      <Feld label={tr('kinder.form.pvLabel')}>
        <Input value={pv} onChange={setPv} placeholder={tr('kinder.form.pvPlaceholder')} type="numeric" accessibilityLabel={tr('kinder.form.pv')} />
      </Feld>
      <Feld label={tr(birthdayYear ? 'kinder.form.careBeforeBirthday' : 'kinder.form.betreuungLabel')}>
        <Input value={childcare} onChange={setChildcare} placeholder={tr('kinder.form.betreuungPlaceholder')} type="numeric" accessibilityLabel={tr(birthdayYear ? 'kinder.form.careBeforeBirthday' : 'kinder.form.betreuung')} testID="kind-betreuung" />
      </Feld>
      <Feld label={tr('kinder.form.anbieterLabel')}>
        <Input
          value={childcareProvider}
          onChange={(next) => {
            // Only what fits the form's line (Anlage Kind Z. 67) — the printout would refuse the rest after payment (ADR-0090).
            if (fitsPrintBox(next.trim(), CHILDCARE_PROVIDER_WIDTH_PT)) {
              setProviderFull(null)
              setChildcareProvider(next)
              return
            }
            // Typed one character too many: nothing changes. A longer text (pasted) is cut to what fits, never dropped.
            const kept = cutToPrintBox(next, CHILDCARE_PROVIDER_WIDTH_PT)
            setProviderFull(kept === childcareProvider ? 'voll' : 'gekuerzt')
            setChildcareProvider(kept)
          }}
          placeholder={tr('kinder.form.anbieterPlaceholder')}
          accessibilityLabel={tr('kinder.form.anbieter')}
          testID="kind-betreuung-anbieter"
        />
        {providerFull ? (
          <Text style={{ ...t.type.small, color: t.color.warn }} accessibilityLiveRegion="polite" testID="kind-betreuung-anbieter-voll">
            {tr(providerFull === 'gekuerzt' ? 'kinder.anbieterGekuerzt' : 'kinder.anbieterVoll')}
          </Text>
        ) : null}
      </Feld>
      <Feld label={tr('kinder.form.betreutVomLabel')}>
        <Input value={childcareFrom} onChange={setChildcareFrom} placeholder="01.01.2025" accessibilityLabel={tr('kinder.form.betreutVom')} testID="kind-betreuung-von" />
      </Feld>
      <Feld label={tr('kinder.form.betreutBisLabel')}>
        <Input value={childcareTo} onChange={setChildcareTo} placeholder="31.12.2025" accessibilityLabel={tr('kinder.form.betreutBis')} testID="kind-betreuung-bis" />
      </Feld>
    </>
  )
}
