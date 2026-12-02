import { useTranslation } from 'react-i18next'
import { APP_NS } from '../../i18n/resources'
import { PrepaymentPanel } from '../shared/PrepaymentPanel'
import { BusinessFrame } from './BusinessFrame'
import type { BusinessPageProps } from './BusinessScreen'

/**
 * The income tax prepayments in the book (§ 37 EStG, #652, ADR-0119): the same notice and proposal as
 * the page of the tax year, since a profit that falls or rises is the usual reason to adjust them.
 */
export function IncomeTaxPrepaymentsPage({ taxYear, onBack }: BusinessPageProps) {
  const { t: tr } = useTranslation(APP_NS)
  return (
    <BusinessFrame title={tr('business.seite.est-vorauszahlungen')} onBack={onBack}>
      <PrepaymentPanel taxYear={taxYear} testID="buch-vorauszahlungen" />
    </BusinessFrame>
  )
}
