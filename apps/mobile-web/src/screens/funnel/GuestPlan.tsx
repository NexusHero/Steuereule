import { Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useTheme } from '@steuereule/ui'
import { PRINTABLE_YEARS, isSupportedIncomeTaxYear } from '@steuereule/core'
import { useCapabilitiesControllerGetCapabilities } from '@steuereule/api-client'
import { runningTaxYear } from '../../config/taxYear'
import { APP_NS } from '../../i18n/resources'
import { triggerBrowserDownload } from '../../lib/browserDownload'

export function GuestPlan({ year, business, steps }: { year: number; business: boolean; steps: string[] }) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const flags = useCapabilitiesControllerGetCapabilities({ query: { retry: false } }).data?.data
  const open = year >= (flags?.runningTaxYear ?? runningTaxYear())
  const print = PRINTABLE_YEARS.includes(year)
  const title = t('guestPlan.title', { year })
  const info = [
    isSupportedIncomeTaxYear(year) ? t('guestPlan.estimate') : t('guestPlan.noEstimate'),
    business && flags?.selbststaendig === false ? t('guestPlan.business') : '',
    open ? t('guestPlan.current', { year }) : print ? t('guestPlan.printable', { year }) : t('guestPlan.limited', { year }),
    !flags ? t('guestPlan.unknown') : open ? '' : business ? t(flags.selbststaendig ? 'guestPlan.businessFiling' : 'guestPlan.manual') : flags.elsterAbgabe && print ? t('guestPlan.electronic') : t('guestPlan.manual'),
  ].filter(Boolean)
  const save = () => {
    const content = [title, ...info, t('funnel.kontoWand.honest'), '', ...steps.map(step => '☐ ' + step)].join('\n')
    void triggerBrowserDownload(new Blob([content], { type: 'text/plain' }), `SteuerEule-${year}.txt`)
  }
  return <Card>
    <Text accessibilityRole="header" style={{ ...theme.type.labelStrong, color: theme.color.tinte }}>{title}</Text>
    {info.map(line => <Text style={{ ...theme.type.small, color: theme.color.tinte2, marginVertical: theme.space.s1 }} key={line}>{line}</Text>)}
    <Button variant="leise" onPress={save}>{t('guestPlan.save')}</Button>
  </Card>
}
