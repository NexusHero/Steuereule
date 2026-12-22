import type { ReceiptReader } from '../../lib/receipts/useReceiptReader'
import { lazy, Suspense, useState } from 'react'
import { Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'

const Letters = lazy(() => import('./OfficeLetters'))
export function OfficeEntry({year,reader}: {year:number;reader:ReceiptReader}) {
  const { t } = useTranslation(APP_NS)
  const [open,set] = useState(false)
  return <>
    <Button variant="ghost" testID="office-entry" onPress={() => set(!open)}>{t(open ? 'officeMail.close' : 'officeMail.open')}</Button>
    {open && <Suspense fallback={<Text>{t('belege.loading')}</Text>}><Letters year={year} reader={reader} /></Suspense>}
  </>
}
