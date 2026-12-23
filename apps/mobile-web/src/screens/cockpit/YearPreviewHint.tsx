import { Text, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useTheme } from '@steuereule/ui'
import { useYearPreviewControllerGet, type YearPreviewDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { resultFigure } from '../shared/resultFigure'

export interface YearPreviewHintProps {
  readonly taxYear: number
  readonly onOpen: () => void
  readonly testID?: string
}

/** The preview, when it has something to hint at; null otherwise. */
export function useYearPreviewHint(taxYear: number, enabled = true): YearPreviewDto | null {
  const preview = useYearPreviewControllerGet(taxYear, { query: { enabled } }).data?.data
  if (!enabled || preview === undefined || preview.estimate.kind !== 'spanne' || preview.estimate.result === undefined) return null
  return preview.standIns.length > 0 || preview.levers.length > 0 ? preview : null
}

/**
 * The hint in the cockpit of the running year (ADR-0129): only when the preview has something the cockpit
 * does not show already — a figure that rests on last year's values, or something that still lowers the
 * tax before the year ends. Nothing otherwise, and nothing while the preview has no estimate.
 */
export function YearPreviewHint({ taxYear, onOpen, testID = 'vorschau-hinweis' }: YearPreviewHintProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const preview = useYearPreviewHint(taxYear)
  if (preview?.estimate.result === undefined) return null
  const fromLastYear = preview.standIns.length > 0
  const text: TextStyle = { ...t.type.bodyStrong, color: t.color.tinte }
  const figure = resultFigure(preview.estimate.result, tr)
  return (
    <Card variant="default" testID={testID}>
      <Text style={text}>
        {fromLastYear
          ? tr(`vorschau.hinweis.mitVorjahr.${figure.side}`, { jahr: taxYear, vorjahr: preview.basedOnYear, betrag: figure.value })
          : tr('vorschau.hinweis.hebel', { jahr: taxYear, count: preview.levers.length })}
      </Text>
      <Button variant="ghost" onPress={onOpen} testID={`${testID}-oeffnen`}>
        {tr('vorschau.hinweis.oeffnen')}
      </Button>
    </Card>
  )
}
