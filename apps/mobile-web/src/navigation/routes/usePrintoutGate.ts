import { useEffect } from 'react'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { runningTaxYear } from '../../config/taxYear'
import { usePlausibility } from '../../screens/plausibility/usePlausibility'
import { useSubmissionGate } from '../SubmissionGateContext'
import type { RootStackParamList } from '../routes'

export type PrintoutGate = 'invalid-year' | 'loading' | 'blocked' | 'open'

/**
 * The submission gate in front of the printout (§ 3.4–3.6): a year that is not one goes to the app; a conflict,
 * an unconfirmed notice or a failed check goes to the Abgabe of that year, which says why. Only `open` may show
 * the printout.
 */
export function usePrintoutGate(year: number, navigation: NativeStackNavigationProp<RootStackParamList, 'Printout'>): PrintoutGate {
  const validYear = Number.isInteger(year)
  const plausibility = usePlausibility(validYear ? year : runningTaxYear(), { enabled: validYear })
  const { areNoticesConfirmed } = useSubmissionGate()

  const gateBlocked =
    validYear &&
    (plausibility.status === 'error' ||
      (plausibility.status === 'ready' &&
        (plausibility.conflicts.length > 0 || !areNoticesConfirmed(year, plausibility.notices))))

  useEffect(() => {
    if (!validYear) {
      navigation.replace('App')
      return
    }
    if (gateBlocked) {
      navigation.replace('App', {
        screen: 'Cockpit',
        params: { screen: 'Submission', params: { year } },
      })
    }
  }, [validYear, gateBlocked, year, navigation])

  if (!validYear) return 'invalid-year'
  if (plausibility.status === 'loading') return 'loading'
  if (gateBlocked || plausibility.status !== 'ready') return 'blocked'
  return 'open'
}
