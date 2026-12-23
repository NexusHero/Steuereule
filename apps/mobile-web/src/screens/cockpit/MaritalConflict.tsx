import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { useStromSave } from '../../forms/useStromSave'
import { makeStyles } from './CockpitScreen.styles'

interface Props {
  year: number
  canConfirm: boolean
  onReview: (() => void) | undefined
}

export function MaritalConflict({ year, canConfirm, onReview }: Props) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const styles = makeStyles(theme)
  const { save, saving } = useStromSave(year)
  const [failed, setFailed] = useState(false)
  const confirm = async () => {
    setFailed(false)
    const result = await save([{ questionId: 'familienstand', value: 'Verheiratet' }])
    setFailed(result !== 'ok')
  }
  return (
    <View testID="cockpit-familienstand" style={[styles.runningYearNotice, { gap: theme.space.s2 }]}>
      <Text accessibilityRole="alert" style={styles.runningYearText}>{t('cockpit.familienstandAbweichend', { year })}</Text>
      {failed && <Text testID="cockpit-familienstand-fehler" accessibilityRole="alert" style={styles.runningYearText}>{t('cockpit.familienstandFehler')}</Text>}
      {canConfirm && (
        <Button testID="cockpit-familienstand-uebernehmen" disabled={saving} onPress={() => void confirm()}>
          {t('cockpit.familienstandUebernehmen', { year })}
        </Button>
      )}
      {onReview && <Button testID="cockpit-familienstand-pruefen" variant="ghost" disabled={saving} onPress={onReview}>{t('cockpit.familienstandPruefen')}</Button>}
    </View>
  )
}
