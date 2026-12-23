import { useState } from 'react'
import { Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Feld, Input, useTheme, type UiTheme } from '@steuereule/ui'
import { annualStatutoryPension, formatEuro, isPensionType } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { eurosWithCentsOrUnreadable } from '../../forms/amountField'
import { integerFrom } from '../../forms/integer'

/**
 * The year's amount from the monthly pension (ADR-0101 §22): who has no Rentenbezugsmitteilung at hand still knows the
 * December payment. The months before July are counted at the Rentenwert of the year before; offered on a click.
 */
export function MonthlyPensionHelper({
  taxYear,
  kind,
  startYear,
  onTake,
}: {
  readonly taxYear: number
  readonly kind: string | null
  readonly startYear: number | null
  readonly onTake: (amount: number) => void
}) {
  const { t: tr } = useTranslation(APP_NS)
  const s = makeStyles(useTheme())
  const [monthlyText, setMonthlyText] = useState('')
  const [firstMonthText, setFirstMonthText] = useState('')
  if (kind === null || !isPensionType(kind)) return null
  const beganThisYear = startYear === taxYear
  const monthly = eurosWithCentsOrUnreadable(monthlyText)
  const firstMonth = beganThisYear ? integerFrom(firstMonthText) : 1
  const annual =
    typeof monthly === 'number' && firstMonth !== null ? annualStatutoryPension({ year: taxYear, kind, decemberMonthlyEur: monthly, firstMonth }) : null
  // A year or a kind the Rentenwert does not cover offers nothing to work it out with.
  if (annualStatutoryPension({ year: taxYear, kind, decemberMonthlyEur: 1, firstMonth: 1 }) === null) return null

  return (
    <View style={s.box} testID="rente-monatsrente">
      <Text style={s.hint}>{tr('rente.monatsrente.hinweis', { jahr: taxYear })}</Text>
      <Feld label={tr('rente.monatsrente.label', { jahr: taxYear })} {...(monthly === 'unreadable' ? { error: tr('betrag.unlesbar') } : {})}>
        <Input
          type="numeric"
          mono
          value={monthlyText}
          onChange={setMonthlyText}
          placeholder="1.450,00"
          accessibilityLabel={tr('rente.monatsrente.label', { jahr: taxYear })}
          testID="rente-monatsrente-betrag"
        />
      </Feld>
      {beganThisYear ? (
        <Feld label={tr('rente.monatsrente.ersterMonat')}>
          <Input type="numeric" mono value={firstMonthText} onChange={setFirstMonthText} placeholder="1–12" accessibilityLabel={tr('rente.monatsrente.ersterMonat')} testID="rente-monatsrente-erster-monat" />
        </Feld>
      ) : null}
      {annual !== null ? (
        <Button variant="leise" onPress={() => onTake(annual)} testID="rente-monatsrente-uebernehmen">
          {tr('rente.monatsrente.uebernehmen', { betrag: formatEuro(annual) })}
        </Button>
      ) : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const box: ViewStyle = { gap: t.space.s2, marginBottom: t.space.s3 }
  const hint: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  return { box, hint }
}
