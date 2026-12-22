import { lazy, Suspense, useState } from 'react'
import { Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button } from '@steuereule/ui'
import { APP_NS } from '../../../i18n/resources'

const Decisions = lazy(() => import('../ReceiptDecisions'))
export function DecisionEntry({ year, focus }: { year: number; focus?: (id: string) => void }) {
  const { t } = useTranslation(APP_NS)
  const [open, setOpen] = useState(false)
  return <>
    <Button variant="ghost" testID="receipt-decisions" onPress={() => setOpen(!open)}>{t(open ? 'decisions.close' : 'decisions.toggle')}</Button>
    {open && <Suspense fallback={<Text>{t('belege.loading')}</Text>}>
      <Decisions key={year} year={year} focus={focus && (id => { setOpen(false); focus(id) })} />
    </Suspense>}
  </>
}
