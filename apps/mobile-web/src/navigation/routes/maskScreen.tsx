import type { ReactElement } from 'react'
import { locateQuestion } from '@steuereule/core'
import { MasterDataScreen } from '../../screens/master-data/MasterDataScreen'
import { CrossBorderScreen } from '../../screens/cross-border/CrossBorderScreen'
import { CapitalScreen } from '../../screens/capital/CapitalScreen'
import { RentalScreen } from '../../screens/rental/RentalScreen'
import { ChildrenScreen } from '../../screens/children/ChildrenScreen'
import { LstbScreen } from '../../screens/lstb/LstbScreen'
import { WorkdaysScreen } from '../../screens/workdays/WorkdaysScreen'
import { PensionerScreen } from '../../screens/pension/PensionerScreen'
import { CatalogScreen, type CatalogScreenEntry } from '../../screens/catalog/CatalogScreen'
import { AssessmentScreen } from '../../screens/assessment/AssessmentScreen'
import { PrepaymentScreen } from '../../screens/prepayment/PrepaymentScreen'
import type { Mask } from '../masks'

export interface MaskScreenOptions {
  /** Capital and rental continue to the next interview step after an explicit save. */
  readonly onDone?: () => void
  readonly partnerName?: string
  /** For `interview`: the question whose page opens; without it the interview starts at its minimal gate (#488). */
  readonly field?: string | undefined
  /** For `lstb`: the route follows a year switched inside the LStB. Without it the LStB offers no switch. */
  readonly onSwitchTaxYear?: ((year: number) => void) | undefined
}

/**
 * The screen of a mask a root route opens in place (H2-2, WEB-18). Done and back both call `back`, which returns
 * to the route's own screen. WEB-43: every mask works on the route's year, never a default.
 */
export function maskScreenFor(mask: Mask, year: number, back: () => void, options: MaskScreenOptions = {}): ReactElement {
  const partner = options.partnerName === undefined ? {} : { partnerName: options.partnerName }
  switch (mask) {
    case 'stammdaten':
      return <MasterDataScreen taxYear={year} onBack={back} />
    case 'commute':
      return <WorkdaysScreen {...partner} taxYear={year} onDone={back} onBack={back} />
    case 'chLohnausweis':
      return <CrossBorderScreen {...partner} taxYear={year} onDone={back} onBack={back} />
    case 'kind':
      return <ChildrenScreen taxYear={year} onDone={back} onBack={back} />
    case 'assessment':
      return <AssessmentScreen taxYear={year} onDone={back} onBack={back} />
    case 'lstb':
      return options.onSwitchTaxYear ? (
        <LstbScreen taxYear={year} onDone={back} onBack={back} onSwitchTaxYear={options.onSwitchTaxYear} />
      ) : (
        <LstbScreen taxYear={year} onDone={back} onBack={back} />
      )
    case 'rente':
      return <PensionerScreen taxYear={year} onDone={back} onBack={back} />
    case 'kapital':
      return <CapitalScreen taxYear={year} onDone={options.onDone ?? back} onBack={back} />
    case 'vermietung':
      return <RentalScreen taxYear={year} onDone={options.onDone ?? back} onBack={back} />
    case 'vorauszahlung':
      return <PrepaymentScreen taxYear={year} onBack={back} />
    case 'sonderausgaben':
      return <CatalogScreen entry="sonderausgaben" taxYear={year} revisit onDone={back} onBack={back} />
    case 'interview': {
      // The interview is several pages; the field says which one holds the question (#488).
      const located = options.field ? locateQuestion(options.field) : null
      return located ? (
        <CatalogScreen entry={located.entry as CatalogScreenEntry} focusStep={located.step} taxYear={year} revisit onDone={back} onBack={back} />
      ) : (
        <CatalogScreen entry="minimal-gate" taxYear={year} revisit onDone={back} onBack={back} />
      )
    }
  }
}
