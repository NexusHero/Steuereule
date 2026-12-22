import { useCockpitLayout } from './HorizonFrame'
import type { TileFacts } from '../shared/tiles'
import type { TFunction } from 'i18next'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { HerkunftsChip, useTheme } from '@steuereule/ui'
import { formatEuro, formatEuroCents, UNCERTAINTY_PER_ITEM } from '@steuereule/core'
import { useCapitalControllerGet, useRentalControllerGet, type CockpitStatusDto, type CockpitSummaryDto } from '@steuereule/api-client'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { APP_NS } from '../../i18n/resources'
import { isLongHeroFigure, makeStyles } from './CockpitScreen.styles'
import { formatCockpitAmount, heroDisplay } from './cockpitFormat'

type IncomeLabel = TFunction<typeof APP_NS>
type IncomeStyles = ReturnType<typeof makeStyles>

/** Show gross entries separately. Neither the rent nor the broker's figure is the taxable surplus. */
export function renderAssetIncome(facts: Pick<TileFacts, 'capital' | 'rental'>, tr: IncomeLabel, styles: IncomeStyles) {
  const capital = facts.capital?.kapitalertraege
  const income = capital?.kind === 'erfasst' ? capital.value : undefined
  const rents = (facts.rental?.properties ?? []).flatMap((property, index) => {
    const rent = property.mieteinnahmen
    const street = property.strasse?.trim()
    const label = street ? [street, property.hausnummer?.trim()].filter(Boolean).join(' ') : tr('cockpit.hero.property', { number: index + 1 })
    return rent.kind === 'erfasst' && rent.value !== undefined ? [{ id: property.id, label, amount: rent.value }] : []
  })
  if (income === undefined && !rents.length) return null
  return <>
    {income !== undefined ? <>
      <Text style={styles.heroLabel}>{tr('cockpit.hero.capital')}</Text>
      <Text style={styles.heroValueSmall}>{formatEuroCents(income)}</Text>
    </> : null}
    {rents.map(({ id, label, amount }) => <View key={id}>
      <Text style={styles.heroLabel}>{tr('cockpit.hero.rent', { label })}</Text>
      <Text style={styles.heroValueSmall}>{formatEuroCents(amount)}</Text>
    </View>)}
  </>
}

/** Direct entries can exist before a job is chosen and the regular tile queries start. */
export function DirectIncome({ year }: { readonly year: number }) {
  const capital = useCapitalControllerGet(year)
  const rental = useRentalControllerGet(year)
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(useTheme())
  const amounts = renderAssetIncome({
    capital: capital.isError ? null : capital.data?.data,
    rental: rental.isError ? null : rental.data?.data,
  }, tr, styles)
  return <>
    {amounts}
    {capital.isError || rental.isError ? <Text style={styles.help}>{tr('cockpit.bereicheFehler')}</Text>
      : amounts === null ? <>
        <Text style={styles.heroLabel}>{tr('cockpit.hero.label')}</Text>
        <Text style={styles.heroValueSmall}>{tr('cockpit.hero.nochOffen')}</Text>
      </> : null}
  </>
}

export function NumericHero({
  status,
  compact = false,
  byPerson,
  partnerName,
}: {
  readonly status: CockpitStatusDto
  readonly compact?: boolean
  /** A joint return: the recorded wages of each person (Echtdatentest 18.11.2026). */
  readonly byPerson?: CockpitSummaryDto['byPerson']
  readonly partnerName: string
}) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t, useCockpitLayout().bp)
  const [expanded, setExpanded] = useState(false)
  const calculationPath =
    status.kind === 'spanne'
      ? tr('cockpit.hero.herkunftRechenweg', { count: status.openItems ?? 0, perItem: formatEuro(UNCERTAINTY_PER_ITEM) })
      : undefined
  const source = calculationPath === undefined ? { rule: tr('cockpit.hero.herkunftRegel') } : { rule: tr('cockpit.hero.herkunftRegel'), calculationPath }
  const display = heroDisplay(status, tr('cockpit.hero.nochOffen'))
  const details = (
    <>
      {byPerson && !(status.kind === 'spanne' && !status.from && !byPerson.a && !byPerson.b) ? (
        <Text style={styles.offenePosten} testID="cockpit-einkommen-personen">
          {tr('cockpit.hero.proPerson', { du: formatCockpitAmount(byPerson.a), name: partnerName, partner: formatCockpitAmount(byPerson.b) })}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: t.space.s1 }}>
        <HerkunftsChip source={source} />
        <Text style={styles.help}>{tr('cockpit.hero.sourceHint')}</Text>
      </View>
    </>
  )
  // Under the refund the income is one line; how it came about is a tap away.
  if (compact) {
    return (
      <>
        <Pressable accessibilityRole="button" aria-expanded={expanded} onPress={() => setExpanded((open) => !open)} style={styles.incomeRow} testID="cockpit-einkommen-details">
          <Text style={styles.incomeLabel}>{tr('cockpit.hero.label')}</Text>
          <Text style={styles.heroValueSmall} testID="cockpit-einkommen">{display}</Text>
          <StrokeIcon name={expanded ? 'chevronUp' : 'chevronDown'} size={16} color={t.color.tinte2} />
        </Pressable>
        {expanded ? details : null}
      </>
    )
  }
  return (
    <>
      <Text style={isLongHeroFigure(display) ? styles.heroValueLong : styles.heroValue} testID="cockpit-einkommen">
        {display}
      </Text>
      {details}
    </>
  )
}

export function GatedHero({ status }: { readonly status: CockpitStatusDto }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  return (
    <>
      <Text style={styles.gatedHeading}>{tr('cockpit.hero.gatedHeading')}</Text>
      {(status.gated ?? []).map((name) => (
        <Text key={name} style={styles.gatedBody}>
          {tr('cockpit.hero.gatedBody', { name })}
        </Text>
      ))}
    </>
  )
}
