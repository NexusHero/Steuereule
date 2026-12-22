import { useOptionalSubmissionGate } from '../../../navigation/SubmissionGateContext'
import { isRunningTaxYear } from '../../../config/taxYear'
import { usePlausibility } from '../usePlausibility'

export function useFilingReadiness(year:number) {
  const running = isRunningTaxYear(year)
  const state = usePlausibility(year,{printout:running?'unavailable':'required'})
  const gate = useOptionalSubmissionGate()
  const clear = state.status==='ready' && !state.conflicts.length && (!state.notices.length || !!gate?.areNoticesConfirmed(year,state.notices))
  return { paper:!running && state.missingForPrintout===0, clear }
}
