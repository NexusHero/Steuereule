import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { HerkunftsChip, useTheme } from '@steuereule/ui'
import { formatEuro, UNCERTAINTY_PER_ITEM } from '@steuereule/core'
import type { CockpitStatusDto, CockpitSummaryDto } from '@steuereule/api-client'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { APP_NS } from '../../i18n/resources'
import { isLongHeroFigure, makeStyles } from './CockpitScreen.styles'
import { heroDisplay } from './cockpitFormat'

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
  const styles = makeStyles(t)
  const [expanded, setExpanded] = useState(false)
  const calculationPath =
    status.kind === 'spanne'
      ? tr('cockpit.hero.herkunftRechenweg', { count: status.openItems ?? 0, perItem: formatEuro(UNCERTAINTY_PER_ITEM) })
      : undefined
  const source = calculationPath === undefined ? { rule: tr('cockpit.hero.herkunftRegel') } : { rule: tr('cockpit.hero.herkunftRegel'), calculationPath }
  const display = heroDisplay(status, tr('cockpit.hero.nochOffen'))
  const details = (
    <>
      {byPerson ? (
        <Text style={styles.offenePosten} testID="cockpit-einkommen-personen">
          {tr('cockpit.hero.proPerson', { du: formatEuro(byPerson.a), name: partnerName, partner: formatEuro(byPerson.b) })}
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
